import type { RemoteCatalogItem } from './supabaseCatalog';
import type { PickupDeclaredItem } from './supabaseCustomerServices';

/** Ligne réceptionnée renvoyée par `pickup_intake_lines`. */
export interface PickupIntakeLineRecord {
  id: string;
  intake_id: string;
  line_index: number;
  declared_catalog_item_id: string | null;
  catalog_item_id: string;
  declared_name: string | null;
  name: string;
  declared_service_label: string | null;
  service_label: string;
  declared_quantity: number | null;
  received_quantity: number;
  unit_price_xof: number | null;
  subtotal_xof: number | null;
  price_certain: boolean;
  discrepancy_type:
    | 'none'
    | 'quantity_diff'
    | 'item_missing'
    | 'item_added'
    | 'treatment_changed';
  note: string | null;
}

export type PickupIntakeStatus =
  | 'received'
  | 'verifying'
  | 'verified'
  | 'quote_pending'
  | 'converted'
  | 'cancelled';

export interface PickupIntakeDetail {
  id: string;
  taskId: string;
  collectedBags: number | null;
  countedBags: number;
  anomalyNote: string | null;
  status: PickupIntakeStatus;
  quoteTotalXof: number | null;
  quoteApprovedAt: string | null;
  orderId: string | null;
  receivedAt: string;
  lines: PickupIntakeLineRecord[];
}

/** Ligne saisie par le comptoir pour `record_pickup_intake_lines`. */
export interface PickupIntakeLineInput {
  /** Ligne déclarée à laquelle cette ligne se substitue (traitement modifié). */
  declared_catalog_item_id?: string | null;
  catalog_item_id: string;
  received_quantity: number;
  note?: string | null;
}

/** État d'une ligne dans l'écran de comparaison déclaration / contrôle. */
export interface IntakeComparisonRow {
  key: string;
  declaredCatalogItemId: string | null;
  catalogItemId: string;
  declaredName: string;
  declaredServiceLabel: string;
  declaredQuantity: number | null;
  receivedQuantity: string;
  note: string;
  isAdded: boolean;
}

export const DISCREPANCY_LABELS: Record<PickupIntakeLineRecord['discrepancy_type'], string> = {
  none: 'Conforme',
  quantity_diff: 'Quantité modifiée',
  item_missing: 'Article manquant',
  item_added: 'Article ajouté',
  treatment_changed: 'Traitement modifié',
};

export const INTAKE_STATUS_LABELS: Record<PickupIntakeStatus, string> = {
  received: 'Sacs comptés',
  verifying: 'Contrôle en cours',
  verified: 'Articles vérifiés',
  quote_pending: 'Devis corrigé à valider',
  converted: 'Commande émise',
  cancelled: 'Devis refusé',
};

/** Construit les lignes de contrôle à partir de la déclaration figée. */
export function buildIntakeComparisonRows(
  declaredItems: readonly PickupDeclaredItem[]
): IntakeComparisonRow[] {
  return declaredItems.map((item, index) => ({
    key: `${item.catalog_item_id}-${index}`,
    declaredCatalogItemId: item.catalog_item_id,
    catalogItemId: item.catalog_item_id,
    declaredName: item.name,
    declaredServiceLabel: item.service_label,
    declaredQuantity: item.quantity,
    receivedQuantity: String(item.quantity),
    note: '',
    isAdded: false,
  }));
}

/** Ajoute une ligne pour un vêtement réellement remis mais non déclaré. */
export function addIntakeComparisonRow(
  rows: readonly IntakeComparisonRow[],
  catalogItem: Pick<RemoteCatalogItem, 'id'>
): IntakeComparisonRow[] {
  if (rows.some((row) => row.catalogItemId === catalogItem.id)) return [...rows];
  return [
    ...rows,
    {
      key: `added-${catalogItem.id}`,
      declaredCatalogItemId: null,
      catalogItemId: catalogItem.id,
      declaredName: 'Non déclaré',
      declaredServiceLabel: '—',
      declaredQuantity: null,
      receivedQuantity: '1',
      note: '',
      isAdded: true,
    },
  ];
}

/**
 * Convertit les lignes saisies en payload RPC. Chaque quantité est validée
 * localement pour éviter un envoi inutile, mais le serveur reste l'autorité.
 */
export function compileIntakeLineInputs(
  rows: readonly IntakeComparisonRow[]
): { lines: PickupIntakeLineInput[]; error: string | null } {
  if (rows.length === 0) {
    return { lines: [], error: 'Ajoutez au moins un article contrôlé.' };
  }
  const seen = new Set<string>();
  const lines: PickupIntakeLineInput[] = [];
  for (const row of rows) {
    if (seen.has(row.catalogItemId)) {
      return { lines: [], error: 'Une même prestation ne peut pas être contrôlée deux fois.' };
    }
    seen.add(row.catalogItemId);
    const raw = row.receivedQuantity.trim().replace(',', '.');
    const qty = Number(raw);
    if (raw === '' || !Number.isFinite(qty) || qty < 0 || qty > 999) {
      return {
        lines: [],
        error: `Quantité reçue invalide pour « ${row.declaredName} » (0 à 999).`,
      };
    }
    lines.push({
      declared_catalog_item_id: row.declaredCatalogItemId,
      catalog_item_id: row.catalogItemId,
      received_quantity: qty,
      note: row.note.trim() || null,
    });
  }
  return { lines, error: null };
}

/** Compte les écarts à partir des lignes enregistrées sur le serveur. */
export function countIntakeDiscrepancies(lines: readonly PickupIntakeLineRecord[]): number {
  return lines.filter((line) => line.discrepancy_type !== 'none').length;
}

/** Somme des montants certaines d'un devis serveur figé. */
export function pickupEstimateKnownTotal(estimate: unknown): number | null {
  if (!estimate || typeof estimate !== 'object') return null;
  const value = (estimate as { known_total_xof?: unknown }).known_total_xof;
  return typeof value === 'number' ? value : null;
}

export function pickupEstimateHasToWeigh(estimate: unknown): boolean {
  if (!estimate || typeof estimate !== 'object') return false;
  return (estimate as { has_to_weigh?: unknown }).has_to_weigh === true;
}
