/**
 * Contexte transmis de l'écran Commandes à la messagerie : identifiant de la
 * commande distante à ouvrir. Stocké pour une seule lecture, le temps de la
 * navigation interne (pas de paramètre d'URL, donc rien de sensible exposé).
 */

const FOCUS_KEY = 'pressingpro_messaging_focus_order';

export function requestMessagingFocus(remoteOrderId: string): void {
  try {
    window.sessionStorage.setItem(FOCUS_KEY, remoteOrderId);
  } catch {
    /* stockage indisponible : la messagerie s'ouvre sans contexte. */
  }
}

/** Lit puis efface le contexte demandé, pour qu'il ne s'applique qu'une fois. */
export function takeMessagingFocus(): string | null {
  try {
    const value = window.sessionStorage.getItem(FOCUS_KEY);
    window.sessionStorage.removeItem(FOCUS_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}
