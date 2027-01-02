import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { supabase } from './supabase';
import type { Employee } from '../types';

type Client = SupabaseClient<Database>;

const requireClient = (client?: Client | null): Client => {
  const resolved = client ?? supabase;
  if (!resolved) throw new Error('Supabase n’est pas configuré dans cet environnement.');
  return resolved;
};

/**
 * Envoie une fiche employé au serveur (RPC sync_employee_roster, réservée au
 * propriétaire et au gérant). Renvoie l'identifiant serveur stable, utilisé
 * ensuite pour les affectations de coursier. L'identifiant local reste la clé
 * de rattachement (employees.legacy_id).
 */
export async function syncEmployeeRoster(
  shopId: string,
  employee: Employee,
  client?: Client | null
): Promise<string> {
  const resolved = requireClient(client);
  const { data, error } = await resolved.rpc('sync_employee_roster', {
    p_shop_id: shopId,
    p_local_id: employee.id,
    p_full_name: employee.fullName,
    p_phone: employee.phone ?? undefined,
    p_position: employee.position,
    p_status: employee.status,
    p_hired_on: employee.hiredAt ?? undefined,
    p_notes: employee.notes ?? undefined,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('La synchronisation du personnel n’a renvoyé aucun identifiant.');
  return data;
}

/**
 * Empreinte des champs envoyés au serveur. Comparée à remoteSyncedFor, elle
 * détecte toute modification, même deux changements dans la même seconde.
 */
export const rosterFingerprint = (e: Employee): string =>
  JSON.stringify([e.fullName, e.phone ?? null, e.position, e.status, e.hiredAt ?? null, e.notes ?? null]);

/** Une fiche doit être envoyée si elle n'a pas de référence serveur ou si elle a changé. */
export const needsRosterSync = (employee: Employee): boolean =>
  !employee.remoteId || employee.remoteSyncedFor !== rosterFingerprint(employee);
