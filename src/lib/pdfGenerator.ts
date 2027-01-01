import html2canvas from "html2canvas";
import jsPDF from "jspdf";

export async function generateTicketPDF(ticketNumber: string): Promise<Blob> {
  const printArea = document.getElementById("receipt-print-area");
  if (!printArea) throw new Error("Zone de réception non trouvée");

  const canvas = await html2canvas(printArea, {
    scale: 3,
    useCORS: true,
    backgroundColor: "#ffffff",
    logging: false,
  });

  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [80, canvas.height * 0.26458],
  });

  const imgWidth = 80;
  const imgHeight = (canvas.height * imgWidth) / canvas.width;
  pdf.addImage(imgData, "PNG", 0, 0, imgWidth, imgHeight);

  return pdf.output("blob");
}

export function downloadPDF(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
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
  if (
    navigator.canShare &&
    navigator.canShare({
      files: [new File([blob], filename, { type: "application/pdf" })],
    })
  ) {
    const file = new File([blob], filename, { type: "application/pdf" });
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
