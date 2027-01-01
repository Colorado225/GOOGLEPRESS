/**
 * Reçu texte d'une demande de ramassage, envoyé par le pressing dans la
 * messagerie interne après vérification des vêtements (aucun WhatsApp).
 *
 * Le montant est saisi par le personnel après contrôle : le client ne le
 * calcule pas et ne voit aucun prix avant ce reçu.
 */

export interface PickupReceiptLine {
  name: string;
  serviceLabel: string;
  quantity: number;
}

export interface PickupReceiptInput {
  requestedDate: string;
  lines: PickupReceiptLine[];
  /** Montant saisi par le personnel après contrôle (FCFA), ou null. */
  totalXof: number | null;
  /** Remarque libre pour le client (option). */
  note?: string | null;
}

export const MAX_RECEIPT_LENGTH = 8000;

/**
 * Lit un montant saisi par le personnel : chiffres seulement (espaces et
 * séparateurs tolérés). Retourne null si vide ou invalide.
 */
export const parseReceiptAmount = (input: string): number | null => {
  const digits = input.replace(/[\s.,\u202f\u00a0]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  const value = Number(digits);
  return value > 0 ? value : null;
};

export const buildPickupReceiptText = (input: PickupReceiptInput): string => {
  const lines = input.lines.map(
    (line) => `- ${line.quantity} × ${line.name} (${line.serviceLabel})`
  );
  const parts = [
    `Reçu de votre demande de ramassage du ${input.requestedDate}.`,
    'Vêtements vérifiés au pressing :',
    ...lines,
  ];
  if (input.totalXof !== null) {
    parts.push(`Montant à régler : ${input.totalXof.toLocaleString('fr-FR')} FCFA`);
  }
  const note = input.note?.trim();
  if (note) parts.push(note);
  return parts.join('\n').slice(0, MAX_RECEIPT_LENGTH);
};
