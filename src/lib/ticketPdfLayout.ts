/**
 * Géométrie du PDF ticket : une seule page, jamais plus haute qu'une feuille.
 *
 * Le ticket est rendu en image (capture du composant `ReceiptTicket`) puis
 * posé sur une page de 80 mm de large — le format thermique historique.
 * Deux garanties :
 *  - la hauteur de page est déduite du **ratio** du canvas, pas de ses
 *    pixels bruts : le calcul est donc indépendant du facteur d'échelle de
 *    capture (l'ancien calcul multipliait la hauteur en pixels par
 *    `scale`, produisant des pages ~3 fois trop hautes, presque vides) ;
 *  - la hauteur est plafonnée à `TICKET_SHEET_MAX_HEIGHT_MM` : au-delà, le
 *    ticket entier est réduit proportionnellement pour tenir sur une seule
 *    feuille (A4 : 297 mm moins les marges d'impression ≈ 277 mm utiles).
 *    Le PDF a donc toujours exactement une page.
 */

/** Largeur de page du ticket PDF (format thermique 80 mm). */
export const TICKET_PDF_PAGE_WIDTH_MM = 80;

/** Hauteur maximale de page : tient sur une feuille A4 avec marges courantes. */
export const TICKET_SHEET_MAX_HEIGHT_MM = 275;

export interface TicketPdfLayout {
  pageWidthMm: number;
  pageHeightMm: number;
  /** Coin haut-gauche de l'image du ticket sur la page (mm). */
  imageXmm: number;
  imageYmm: number;
  imageWidthMm: number;
  imageHeightMm: number;
  /** Réduction appliquée pour tenir sur une feuille (1 = aucune). */
  scale: number;
}

/**
 * Calcule la page et le placement de l'image du ticket pour un canvas donné.
 * L'image conserve son ratio, occupe toute la largeur (80 mm) sauf si sa
 * hauteur dépasserait une feuille, auquel cas elle est réduite et centrée.
 */
export const computeTicketPdfLayout = (
  canvasWidthPx: number,
  canvasHeightPx: number,
  maxHeightMm: number = TICKET_SHEET_MAX_HEIGHT_MM,
): TicketPdfLayout => {
  if (
    !Number.isFinite(canvasWidthPx) ||
    !Number.isFinite(canvasHeightPx) ||
    canvasWidthPx <= 0 ||
    canvasHeightPx <= 0
  ) {
    throw new RangeError(
      `Dimensions du ticket invalides : ${canvasWidthPx}×${canvasHeightPx}px.`,
    );
  }
  if (!Number.isFinite(maxHeightMm) || maxHeightMm <= 0) {
    throw new RangeError(`Hauteur maximale de feuille invalide : ${maxHeightMm}mm.`);
  }

  const fullHeightMm = (canvasHeightPx * TICKET_PDF_PAGE_WIDTH_MM) / canvasWidthPx;
  const scale = Math.min(1, maxHeightMm / fullHeightMm);
  const imageWidthMm = TICKET_PDF_PAGE_WIDTH_MM * scale;
  const imageHeightMm = fullHeightMm * scale;

  return {
    pageWidthMm: TICKET_PDF_PAGE_WIDTH_MM,
    pageHeightMm: imageHeightMm,
    imageXmm: (TICKET_PDF_PAGE_WIDTH_MM - imageWidthMm) / 2,
    imageYmm: 0,
    imageWidthMm,
    imageHeightMm,
    scale,
  };
};
