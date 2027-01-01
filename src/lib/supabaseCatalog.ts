import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from './database.types';
import { supabase } from './supabase';
import { buildBlanchisserieCatalogEntries } from './blanchisserie';
import { getGarmentById, getGarmentCatalog } from './garmentCatalog';
import { buildPressingCatalogEntries } from './pressing';
import type { ShopSettings } from '../types';

type Client = SupabaseClient<Database>;

/**
 * Ligne de catalogue normalisé (`service_catalog_items`) telle qu'elle est
 * poussée par `public.sync_service_catalog` et relue par l'espace client.
 */
export interface RemoteCatalogItem {
  id: string;
  legacyKey: string | null;
  name: string;
  audienceCategory: string;
  serviceCategory: 'pressing' | 'blanchisserie' | 'both';
  pricingType: 'unit' | 'kilo';
  unitPriceXof: number;
  unitLabel: string | null;
  description: string | null;
  sortOrder: number;
}

export interface SyncCatalogResult {
  shopId: string;
  syncedCount: number;
  deactivatedCount: number;
}

const requireSupabaseClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) {
    throw new Error('Supabase n’est pas configuré dans cet environnement.');
  }
  return resolved;
};

/**
 * Construit le lot complet des lignes à refléter côté serveur depuis les
 * Paramètres courants du pressing : prestations pressing (à la pièce, au
 * kilo et au forfait) puis grille blanchisserie. Les clés sont exactement
 * celles que le panier POS utilise (`pressing:<service>:<article>`,
 * `bf:<prestation>:<suffixe>`), donc `create_order` retrouve les mêmes prix
 * que ceux affichés au comptoir.
 */
export const buildRemoteCatalogEntries = (
  shopSettings: ShopSettings
): Array<Record<string, unknown>> => {
  const entries: Array<Record<string, unknown>> = [];

  for (const entry of buildPressingCatalogEntries(
    getGarmentCatalog(shopSettings),
    shopSettings.pressing
  )) {
    entries.push({
      legacy_key: entry.legacyKey,
      name: entry.name,
      audience_category: 'all',
      service_category: 'pressing',
      pricing_type: entry.pricingType,
      unit_price_xof: entry.unitPrice,
      unit_label: entry.unitLabel,
      description: entry.serviceType,
      sort_order: entry.sortOrder,
    });
  }

  for (const entry of buildBlanchisserieCatalogEntries(
    shopSettings.blanchisserie,
    (garmentId) => {
      const garment = getGarmentById(shopSettings, garmentId);
      return garment
        ? { name: garment.name, unitLabel: garment.unitLabel ?? 'pièce' }
        : undefined;
    }
  )) {
    entries.push({
      legacy_key: entry.legacyKey,
      name: entry.name,
      audience_category: entry.audienceCategory,
      service_category: entry.serviceCategory,
      pricing_type: entry.pricingType,
      unit_price_xof: entry.unitPrice,
      unit_label: entry.unitLabel,
      description: entry.description,
      sort_order: entry.sortOrder,
    });
  }

  return entries;
};

/**
 * Pousse le catalogue des Paramètres vers `service_catalog_items` via la RPC
 * serveur (propriétaire/gérant uniquement côté base). Un caissier ne peut pas
 * synchroniser : l'appelant doit traiter cet échec comme non bloquant tant
 * que le catalogue déjà en base suffit à créer la commande.
 */
export async function syncRemoteCatalog(
  shopId: string,
  shopSettings: ShopSettings,
  client?: Client | null
): Promise<SyncCatalogResult> {
  const resolved = requireSupabaseClient(client);
  const items = buildRemoteCatalogEntries(shopSettings);
  if (items.length === 0) {
    throw new Error('Aucune prestation tarifée à synchroniser pour le moment.');
  }

  const { data, error } = await resolved.rpc('sync_service_catalog', {
    p_shop_id: shopId,
    p_items: items as unknown as Json,
  });
  if (error) throw new Error(error.message);

  const payload = (data ?? {}) as { synced_count?: unknown; deactivated_count?: unknown };
  return {
    shopId,
    syncedCount: typeof payload.synced_count === 'number' ? payload.synced_count : items.length,
    deactivatedCount:
      typeof payload.deactivated_count === 'number' ? payload.deactivated_count : 0,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readNumber = (record: Record<string, unknown>, key: string): number => {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Réponse catalogue invalide : champ ${key}.`);
  }
  return value;
};

const readNullableString = (
  record: Record<string, unknown>,
  key: string
): string | null => {
  const value = record[key];
  return typeof value === 'string' ? value : null;
};

/**
 * Catalogue réel de l'agence pour un client lié (ou un membre du personnel).
 * La formule `customer_portal` est vérifiée côté serveur : l'erreur renvoyée
 * permet à l'espace client d'afficher un panneau « non activé » plutôt qu'une
 * liste vide trompeuse.
 */
export async function listMyServiceCatalog(
  shopId: string,
  client?: Client | null
): Promise<RemoteCatalogItem[]> {
  const resolved = requireSupabaseClient(client);
  const { data, error } = await resolved.rpc('list_my_service_catalog', {
    p_shop_id: shopId,
  });
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) {
    throw new Error('Réponse de catalogue invalide.');
  }

  return data.map((raw) => {
    if (!isRecord(raw)) throw new Error('Réponse de catalogue invalide.');
    const serviceCategory = raw.service_category;
    const pricingType = raw.pricing_type;
    if (
      serviceCategory !== 'pressing' &&
      serviceCategory !== 'blanchisserie' &&
      serviceCategory !== 'both'
    ) {
      throw new Error('Réponse de catalogue invalide : catégorie inconnue.');
    }
    if (pricingType !== 'unit' && pricingType !== 'kilo') {
      throw new Error('Réponse de catalogue invalide : tarification inconnue.');
    }
    return {
      id: String(raw.id ?? ''),
      legacyKey: readNullableString(raw, 'legacy_key'),
      name: String(raw.name ?? 'Prestation'),
      audienceCategory: String(raw.audience_category ?? 'all'),
      serviceCategory,
      pricingType,
      unitPriceXof: readNumber(raw, 'unit_price_xof'),
      unitLabel: readNullableString(raw, 'unit_label'),
      description: readNullableString(raw, 'description'),
      sortOrder: readNumber(raw, 'sort_order'),
    };
  });
}
