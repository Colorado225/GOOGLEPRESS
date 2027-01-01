/**
 * Détection des nouvelles demandes de ramassage à traiter, à partir de la
 * liste renvoyée par le serveur. Sert aux alertes du pressing (bannière,
 * notification, titre d'onglet) sans notifier deux fois la même demande.
 */
export interface PickupAlertCandidate {
  id: string;
  status: string;
  contact_name: string;
}

export const isPendingPickup = (request: PickupAlertCandidate): boolean =>
  request.status === 'pending';

/** Demandes « à traiter » présentes maintenant. */
export const countPendingPickups = (requests: readonly PickupAlertCandidate[]): number =>
  requests.filter(isPendingPickup).length;

/**
 * Demandes en attente qui n'étaient pas encore connues. À l'ouverture
 * (`seenIds` vide et `initialised` faux), rien n'est considéré comme nouveau :
 * le gérant ne reçoit pas d'alerte pour ce qui attendait déjà.
 */
export const diffNewPendingPickups = <T extends PickupAlertCandidate>(
  requests: readonly T[],
  seenIds: ReadonlySet<string>,
  initialised: boolean
): T[] => {
  if (!initialised) return [];
  return requests.filter((request) => isPendingPickup(request) && !seenIds.has(request.id));
};
