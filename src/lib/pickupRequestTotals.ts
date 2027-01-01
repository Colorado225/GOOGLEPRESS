/**
 * Montant automatique d'une demande de ramassage déclarée sans prix.
 *
 * Le client ne voit ni ne saisit de prix : il envoie des lignes
 * `catalog_item_id` + quantité. Le pressing retrouve chaque prestation dans
 * son propre catalogue et applique le tarif à la pièce. Une ligne au kilo, ou
 * une prestation introuvable, rend le total incertain : on renvoie alors
 * `null` pour que le gérant saisisse le montant après contrôle.
 */
export interface DeclaredPriceLine {
  catalog_item_id: string;
  quantity: number;
}

export interface CatalogPriceEntry {
  id: string;
  unitPriceXof: number;
  pricingType: 'unit' | 'kilo';
}

export interface PickupRequestTotal {
  /** Total en FCFA, ou `null` si une ligne ne peut pas être chiffrée. */
  totalXof: number | null;
  pricedLines: number;
  unpricedLines: number;
}

export const computePickupRequestTotal = (
  lines: readonly DeclaredPriceLine[],
  catalog: readonly CatalogPriceEntry[]
): PickupRequestTotal => {
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  let total = 0;
  let pricedLines = 0;
  let unpricedLines = 0;

  for (const line of lines) {
    const entry = byId.get(line.catalog_item_id);
    const quantity = Math.trunc(line.quantity);
    const priceOk =
      entry !== undefined &&
      entry.pricingType === 'unit' &&
      Number.isFinite(entry.unitPriceXof) &&
      entry.unitPriceXof >= 0;
    if (!priceOk || !Number.isFinite(quantity) || quantity < 1) {
      unpricedLines += 1;
      continue;
    }
    total += entry.unitPriceXof * quantity;
    pricedLines += 1;
  }

  const complete = pricedLines > 0 && unpricedLines === 0;
  return {
    totalXof: complete ? Math.round(total) : null,
    pricedLines,
    unpricedLines,
  };
};
