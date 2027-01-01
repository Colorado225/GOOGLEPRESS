/**
 * Règle commune « une seule feuille » pour le ticket.
 *
 * Le ticket (impression navigateur comme PDF) fait 80 mm de large — le
 * format thermique historique. Sa hauteur suit le contenu, mais elle ne
 * doit jamais dépasser une feuille A4 (297 mm moins les marges
 * d'impression ≈ 277 mm utiles) : au-delà, le contenu est réduit
 * proportionnellement pour tenir sur une seule page.
 */

/** Largeur du ticket (format thermique 80 mm). */
export const TICKET_PDF_PAGE_WIDTH_MM = 80;

/** Hauteur maximale du ticket : tient sur une feuille A4 avec marges courantes. */
export const TICKET_SHEET_MAX_HEIGHT_MM = 275;

/**
 * Échelle qui fait tenir une hauteur de contenu sur une feuille.
 * 1 = aucune réduction (le contenu tient déjà sur une feuille) ;
 * les entrées invalides donnent 1 (jamais de zoom aberrant).
 */
export const fitToSheetScale = (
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
