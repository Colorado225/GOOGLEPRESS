import type { LogisticsTask } from '../types';
import { isServerLogisticsTaskId, mergeRemoteLogisticsTask } from './supabaseLogisticsActions';

/** Une mission est gérée par le serveur si c'est un ramassage à identifiant uuid. */
export const isServerPickupTask = (task: LogisticsTask): boolean =>
  task.kind === 'pickup' && isServerLogisticsTaskId(task.id);

/** Une livraison issue d'une demande client est également pilotée par le serveur. */
export const isServerDeliveryTask = (task: LogisticsTask): boolean =>
  task.kind === 'delivery' && isServerLogisticsTaskId(task.id);

/**
 * Remplace les ramassages serveur par la liste lue (RLS), en conservant les
 * champs locaux. Les missions purement locales sont gardées telles quelles.
 * Une mission absente de la lecture disparaît : elle n'est plus visible pour
 * cette session (réaffectée, supprimée ou hors périmètre).
 */
export function mergeServerPickupTasks(
  previous: readonly LogisticsTask[],
  remote: readonly LogisticsTask[]
): LogisticsTask[] {
  const byId = new Map(previous.map((t) => [t.id, t]));
  const kept = previous.filter((t) => !isServerPickupTask(t));
  const fromServer = remote.map((r) => mergeRemoteLogisticsTask(byId.get(r.id), r));
  return [...kept, ...fromServer];
}
