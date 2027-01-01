import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { computeTicketPdfLayout } from "./ticketPdfLayout";

/**
 * Génère le PDF du ticket actuellement affiché dans la zone
 * `#receipt-print-area` (aperçu du reçu client ou fiche atelier).
 *
 * Qualité d'impression :
 * - le ticket est capturé **en entier**, même s'il dépasse la zone
 *   défilante de l'aperçu : on clone le nœud dans un conteneur hors écran,
 *   à sa largeur réelle, le temps de la capture ;
 * - le thème **clair** est forcé pendant la capture : un PDF (comme une
 *   impression) est toujours sur fond blanc, même si l'application est en
 *   mode sombre ;
 * - la page fait 80 mm de large et sa hauteur suit le contenu **sans jamais
 *   dépasser une feuille A4** (voir `ticketPdfLayout.ts`) : le PDF tient
 *   toujours sur une seule page.
 */
export async function generateTicketPDF(ticketNumber: string): Promise<Blob> {
  const printArea = document.getElementById("receipt-print-area");
  if (!printArea) throw new Error("Zone de réception non trouvée");

  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  root.classList.remove("dark");

  const ticketEl = printArea.firstElementChild as HTMLElement | null;
  const clone = printArea.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  clone.setAttribute("aria-hidden", "true");
  const captureWidthPx = Math.max(
    ticketEl?.offsetWidth ?? 0,
    printArea.offsetWidth,
    1,
  );
  Object.assign(clone.style, {
    position: "fixed",
    left: "0",
    top: "0",
    width: `${captureWidthPx}px`,
    margin: "0",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "-1",
  });
  document.body.appendChild(clone);

  try {
    if (document.fonts?.ready) await document.fonts.ready;
    // Deux frames : laisse le navigateur appliquer les styles du clone
    // déménagé (polices, mise en page) avant la mesure et la capture.
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    const widthPx = Math.max(clone.offsetWidth, clone.scrollWidth, 1);
    const heightPx = Math.max(clone.offsetHeight, clone.scrollHeight, 1);
    const canvas = await html2canvas(clone, {
      scale: 3,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
      width: widthPx,
      height: heightPx,
      windowWidth: widthPx,
      windowHeight: heightPx + 40,
    });

    const layout = computeTicketPdfLayout(canvas.width, canvas.height);
    const pdf = new jsPDF({
      orientation: layout.pageHeightMm >= layout.pageWidthMm ? "portrait" : "landscape",
      unit: "mm",
      format: [layout.pageWidthMm, layout.pageHeightMm],
    });
    pdf.setProperties({ title: `Ticket ${ticketNumber}` });
    pdf.addImage(
      canvas.toDataURL("image/png"),
      "PNG",
      layout.imageXmm,
      layout.imageYmm,
      layout.imageWidthMm,
      layout.imageHeightMm,
    );

    return pdf.output("blob");
  } finally {
    clone.remove();
    if (wasDark) root.classList.add("dark");
  }
}

export function downloadPDF(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Révocation différée : révoquer aussitôt peut annuler le téléchargement
  // sur certains navigateurs.
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function shareViaWhatsApp(
  phone: string,
  ticketNumber: string,
  shopName: string,
  message?: string,
): void {
  const cleanPhone = phone.replace(/\D/g, "");
  const defaultMessage = `Bonjour ! Voici votre ticket n°${ticketNumber} de ${shopName}. Merci pour votre confiance !`;
  const finalMessage = encodeURIComponent(message || defaultMessage);
  window.open(`https://wa.me/${cleanPhone}?text=${finalMessage}`, "_blank");
}

export async function sharePDF(blob: Blob, filename: string): Promise<boolean> {
  const file = new File([blob], filename, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        title: filename,
        files: [file],
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
