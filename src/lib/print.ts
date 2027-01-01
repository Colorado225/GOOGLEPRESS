import { TICKET_SHEET_MAX_HEIGHT_MM } from './ticketPdfLayout';

/**
 * Impression ciblée : ajoute une classe sur <body> le temps de l'impression
 * pour que le CSS (@media print dans index.css) n'imprime que la zone visée
 * (reçu thermique 80 mm ou rapport A4), sans le reste de l'application.
 *
 * Reçu : le ticket doit tenir sur **une seule feuille**. Sa hauteur
 * naturelle peut dépasser une page A4 (beaucoup de lignes) ; on applique
 * alors une réduction globale (`--receipt-print-scale`, lue par le CSS
 * print) calculée à partir de la hauteur réelle de la zone, pour que le
 * contenu tienne sur une feuille tout en restant centré et lisible.
 */
export type PrintKind = 'receipt' | 'report';

const PRINT_CLASSES: Record<PrintKind, string> = {
  receipt: 'printing-receipt',
  report: 'printing-report',
};

const PX_TO_MM = 25.4 / 96;

/**
 * Échelle qui fait tenir une hauteur de contenu sur une feuille.
 * 1 = aucune réduction (le contenu tient déjà sur une feuille).
 */
export const computeReceiptPrintScale = (
  contentHeightMm: number,
  maxHeightMm: number = TICKET_SHEET_MAX_HEIGHT_MM,
): number => {
  if (
    !Number.isFinite(contentHeightMm) ||
    !Number.isFinite(maxHeightMm) ||
    contentHeightMm <= 0 ||
    maxHeightMm <= 0
  ) {
    return 1;
  }
  return Math.min(1, maxHeightMm / contentHeightMm);
};

export function printDocument(kind: PrintKind): void {
  const cls = PRINT_CLASSES[kind];
  document.body.classList.add(cls);

  let appliedScale = false;
  if (kind === 'receipt') {
    const area = document.getElementById('receipt-print-area');
    if (area) {
      const heightMm = Math.max(area.offsetHeight, area.scrollHeight) * PX_TO_MM;
      const scale = computeReceiptPrintScale(heightMm);
      if (scale < 1) {
        document.body.style.setProperty('--receipt-print-scale', scale.toFixed(4));
        appliedScale = true;
      }
    }
  }

  const cleanup = () => {
    document.body.classList.remove(cls);
    if (appliedScale) document.body.style.removeProperty('--receipt-print-scale');
  };
  window.addEventListener('afterprint', cleanup, { once: true });
  // Sécurité : certains navigateurs ne déclenchent pas afterprint si la
  // boîte de dialogue est annulée très vite — on retire la classe quand même.
  window.setTimeout(cleanup, 60_000);

  window.print();
}
