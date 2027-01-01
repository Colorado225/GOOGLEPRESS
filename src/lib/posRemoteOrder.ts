import {
  createLocalId,
  loadPersistedState,
  persistState,
  removePersistedValue,
} from './localPersistence';
import type { CreateRemoteOrderInput, CreateRemoteOrderLineInput, RemoteOrder } from './supabaseOrders';
import type {
  RemotePaymentMethod,
  RemotePaymentProvider,
} from './supabasePayments';
import type {
  OrderLine,
  PaymentMethod,
  ServiceCategory,
  ShopSettings,
} from '../types';

/**
 * Pont POS → commande normalisée.
 *
 * Le panier local référence les prestations par `clothingItemId` (vêtement)
 * + `serviceType` (libellé de prestation). Le serveur exige une clé de
 * catalogue stable : ce module traduit sans jamais envoyer de prix — les
 * montants restent ceux de `service_catalog_items`, recalculés par
 * `create_order`.
 */

export const mapPosLineToRemoteLine = (
  line: OrderLine,
  shopSettings: ShopSettings,
  serviceCategory: ServiceCategory
): CreateRemoteOrderLineInput => {
  let legacyKey = line.clothingItemId;

  if (serviceCategory === 'pressing' && !line.clothingItemId.startsWith('pressing:')) {
    // Ligne pressing à la pièce : `clothingItemId` est l'identifiant du
    // vêtement. L'identifiant stable du traitement fait foi quand il est
    // connu ; à défaut, on retrouve la prestation par son libellé (lignes
    // historiques antérieures à la dimension traitement explicite).
    const service = line.treatmentId
      ? shopSettings.pressing.services.find((candidate) => candidate.id === line.treatmentId)
      : shopSettings.pressing.services.find((candidate) => candidate.label === line.serviceType);
    const resolvedId = service?.id ?? line.treatmentId;
    if (resolvedId) {
      legacyKey = `pressing:${resolvedId}:${line.clothingItemId}`;
    }
  }

  return {
    legacyKey,
    quantity: line.quantity,
    color: line.color ?? null,
    serviceType: line.serviceType || null,
    isExpress: line.isExpress ?? null,
    treatmentId: line.treatmentId ?? null,
    finishes:
      line.finishes && line.finishes.length > 0
        ? line.finishes.map((finish) => ({
            finishId: finish.finishId,
            label: finish.label,
            unitPrice: finish.unitPrice,
          }))
        : null,
  };
};

export interface PosRemoteOrderBuildInput extends Omit<CreateRemoteOrderInput, 'lines' | 'customerId'> {
  /** Identifiant UUID de la fiche normalisée (résolu depuis `legacy_id`). */
  remoteCustomerId: string;
  cartLines: readonly OrderLine[];
  shopSettings: ShopSettings;
  serviceCategory: ServiceCategory;
}

export const buildPosRemoteOrderInput = (
  input: PosRemoteOrderBuildInput
): CreateRemoteOrderInput => {
  const {
    remoteCustomerId,
    cartLines,
    shopSettings,
    serviceCategory,
    ...rest
  } = input;
  return {
    ...rest,
    customerId: remoteCustomerId,
    lines: cartLines.map((line) =>
      mapPosLineToRemoteLine(line, shopSettings, serviceCategory)
    ),
  };
};

/** Correspondance POS (`especes/wave/momo/om`) → journal `payments`. */
export const mapLocalPaymentToRemote = (
  method: PaymentMethod
): { method: RemotePaymentMethod; provider: RemotePaymentProvider } => {
  switch (method) {
    case 'especes':
      return { method: 'cash', provider: 'cash' };
    case 'wave':
      return { method: 'mobile_money', provider: 'wave' };
    case 'momo':
      return { method: 'mobile_money', provider: 'mtn_momo' };
    case 'om':
      return { method: 'mobile_money', provider: 'orange_money' };
  }
};

/**
 * Empreinte stable d'une intention de commande POS. Une reprise après perte
 * de réponse réseau doit présenter exactement la même clé d'idempotence ;
 * dès que le panier, le client ou les montants changent, une nouvelle
 * intention (donc une nouvelle clé) est créée.
 */
export const fingerprintPosOrderIntent = (input: {
  shopId: string;
  localCustomerId: string;
  lines: readonly OrderLine[];
  total: number;
  deposit: number;
  paymentMethod: PaymentMethod;
}): string => {
  const parts = [
    input.shopId,
    input.localCustomerId,
    String(input.total),
    String(input.deposit),
    input.paymentMethod,
    ...input.lines.map(
      (line) =>
        `${line.clothingItemId}|${line.treatmentId ?? ''}|${line.serviceType}|${(line.finishes ?? [])
          .map((finish) => `${finish.finishId}:${finish.unitPrice}`)
          .sort()
          .join(',')}|${line.quantity}|${line.color ?? ''}|${line.isExpress ? 'x' : ''}|${line.weightKg ?? ''}`
    ),
  ];
  const joined = parts.join(';');
  let hash = 5381;
  for (let index = 0; index < joined.length; index += 1) {
    hash = ((hash << 5) + hash + joined.charCodeAt(index)) >>> 0;
  }
  return `${joined.length}-${hash.toString(36)}`;
};

interface PosOrderIntentRecord {
  key: string;
  fingerprint: string;
}

const intentStorageKey = (storageKey: (name: string) => string, shopId: string): string =>
  storageKey(`pressingpro_pos_order_intent_${shopId.replace(/[^a-zA-Z0-9-]/g, '')}`);

/**
 * Récupère (ou crée) la clé d'idempotence de l'intention courante. La clé est
 * persistée dans le navigateur de l'agence : un rechargement entre la
 * création serveur et la perte de sa réponse ne crée pas de doublon.
 */
export const getOrCreatePosOrderIntentKey = (input: {
  storageKey: (name: string) => string;
  shopId: string;
  fingerprint: string;
}): string => {
  const key = intentStorageKey(input.storageKey, input.shopId);
  const saved = loadPersistedState<PosOrderIntentRecord | null>(key, null);
  if (
    saved &&
    typeof saved.key === 'string' &&
    saved.key.length >= 8 &&
    saved.key.length <= 120 &&
    saved.fingerprint === input.fingerprint
  ) {
    return saved.key;
  }
  const created: PosOrderIntentRecord = {
    key: `pos-${createLocalId('order')}`,
    fingerprint: input.fingerprint,
  };
  persistState(key, created);
  return created.key;
};

export const clearPosOrderIntentKey = (input: {
  storageKey: (name: string) => string;
  shopId: string;
}): void => {
  removePersistedValue(intentStorageKey(input.storageKey, input.shopId));
};

/** Lignes canoniques renvoyées par le serveur, relues pour le ticket local. */
export const remoteOrderLinesToOrderLines = (order: RemoteOrder): OrderLine[] | null => {
  const rawLines: unknown = order.lines;
  if (!Array.isArray(rawLines)) return null;

  const lines: OrderLine[] = [];
  for (const raw of rawLines) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const line = raw as Record<string, unknown>;
    const name = typeof line.name === 'string' ? line.name : null;
    const quantity = typeof line.quantity === 'number' ? line.quantity : null;
    const unitPrice = typeof line.unitPrice === 'number' ? line.unitPrice : null;
    const subtotal = typeof line.subtotal === 'number' ? line.subtotal : null;
    if (!name || quantity === null || unitPrice === null || subtotal === null) return null;
    const legacyKey = typeof line.legacyKey === 'string' ? line.legacyKey : '';
    const finishes = Array.isArray(line.finishes)
      ? line.finishes.flatMap((rawFinish) => {
          if (!rawFinish || typeof rawFinish !== 'object' || Array.isArray(rawFinish)) return [];
          const finish = rawFinish as Record<string, unknown>;
          const finishId = typeof finish.finishId === 'string' ? finish.finishId : '';
          const finishLabel = typeof finish.label === 'string' ? finish.label : '';
          const finishPrice = typeof finish.unitPrice === 'number' ? finish.unitPrice : null;
          return finishId && finishLabel && finishPrice !== null
            ? [{ finishId, label: finishLabel, unitPrice: finishPrice }]
            : [];
        })
      : [];
    lines.push({
      id: createLocalId('cl'),
      ...(typeof line.treatmentId === 'string' && line.treatmentId
        ? { treatmentId: line.treatmentId }
        : {}),
      ...(finishes.length > 0 ? { finishes } : {}),
      clothingItemId:
        legacyKey ||
        (typeof line.catalogItemId === 'string' ? line.catalogItemId : name),
      name,
      quantity,
      unitPrice,
      pricingType: line.pricingType === 'kilo' ? 'kilo' : 'unit',
      subtotal,
      serviceType: typeof line.serviceType === 'string' ? line.serviceType : '',
      isExpress: typeof line.isExpress === 'boolean' ? line.isExpress : undefined,
      color: typeof line.color === 'string' && line.color ? line.color : undefined,
      unitLabel: typeof line.unitLabel === 'string' ? line.unitLabel : undefined,
    });
  }
  return lines.length > 0 ? lines : null;
};
