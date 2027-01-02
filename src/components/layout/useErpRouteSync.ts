import { useEffect, useRef, useState } from 'react';
import { useApp, type ScreenId } from '../../context/AppContext';
import {
  erpPathForScreen,
  getErpNotFoundTitle,
  getErpScreenTitle,
  parseErpRoute,
} from '../../lib/routes';
import { resolveShopDisplayName } from '../../lib/shopIdentity';
import { resolveAccessibleScreen } from '../../lib/roleAccess';

export interface ErpRouteSync {
  /** Chemin demandé qui ne correspond à aucun écran (afficher « Page introuvable »). */
  unknownPath: string | null;
  /** Navigation explicite vers un écran (bouton de retour de la page introuvable). */
  goToScreen: (screen: ScreenId) => void;
}

/**
 * Synchronise l'écran ERP actif (`activeScreen` du contexte) avec l'URL :
 *
 * - **URL → écran** au chargement (lien profond, actualisation) et sur les
 *   boutons Précédent/Suivant du navigateur (`popstate`) ;
 * - **Écran → URL** lors des navigations internes existantes (barre
 *   latérale, raccourcis clavier, actions rapides), sans réécrire l'URL
 *   si elle désigne déjà l'écran actif — alias compris — afin de ne pas
 *   polluer l'historique ;
 * - un chemin inconnu n'est plus absorbé silencieusement : il est exposé
 *   via `unknownPath` pour afficher l'écran « Page introuvable » ;
 * - un écran ERP hors des autorisations du rôle connecté (lien profond,
 *   retour arrière, changement de vue du propriétaire) est remplacé par
 *   l'écran d'arrivée du rôle, en `replaceState` pour ne pas boucler dans
 *   l'historique.
 *
 * Le titre du document suit l'écran affiché.
 */
export const useErpRouteSync = (): ErpRouteSync => {
  const {
    activeScreen,
    setActiveScreen,
    shopSettings,
    workspace,
    allowedScreens,
    homeScreen,
  } = useApp();
  const brandName = resolveShopDisplayName(shopSettings, workspace);
  const [unknownPath, setUnknownPath] = useState<string | null>(() =>
    parseErpRoute(window.location.pathname) === null
      ? window.location.pathname
      : null
  );
  const skipFirstPush = useRef(true);
  // Écran en cours d'application depuis l'URL : tant qu'il n'est pas
  // absorbé par l'état, le sens écran → URL reste silencieux (robuste y
  // compris face à un double montage type StrictMode).
  const pendingFromUrl = useRef<ScreenId | null>(null);

  useEffect(() => {
    const applyFromUrl = () => {
      const screen = parseErpRoute(window.location.pathname);
      if (screen) {
        // Lien profond vers l'écran d'un autre rôle : on atterrit sur
        // l'accueil du rôle connecté, sans empiler d'entrée d'historique.
        const resolved = resolveAccessibleScreen(screen, allowedScreens, homeScreen);
        if (resolved !== screen) {
          window.history.replaceState({}, '', erpPathForScreen(resolved));
        }
        pendingFromUrl.current = resolved;
        setUnknownPath(null);
        setActiveScreen(resolved);
      } else {
        pendingFromUrl.current = null;
        setUnknownPath(window.location.pathname);
      }
    };
    applyFromUrl();
    window.addEventListener('popstate', applyFromUrl);
    return () => window.removeEventListener('popstate', applyFromUrl);
  }, [allowedScreens, homeScreen, setActiveScreen]);

  // La vue change (sélecteur du propriétaire) ou les rôles se chargent :
  // l'écran courant peut devenir interdit — on bascule sur l'accueil de la
  // vue, toujours en remplacement silencieux de l'URL.
  useEffect(() => {
    if (unknownPath || allowedScreens.includes(activeScreen)) return;
    pendingFromUrl.current = homeScreen;
    window.history.replaceState({}, '', erpPathForScreen(homeScreen));
    setActiveScreen(homeScreen);
  }, [activeScreen, allowedScreens, homeScreen, setActiveScreen, unknownPath]);

  useEffect(() => {
    // Au premier rendu, seul le sens URL → écran s'applique : ne jamais
    // réécrire l'adresse demandée (notamment une route inconnue).
    if (skipFirstPush.current) {
      skipFirstPush.current = false;
      // L'écran initial correspond déjà à l'URL (accueil, lien profond) :
      // `setActiveScreen` n'a donc rien changé et le marqueur resterait
      // armé, bloquant toute réécriture d'adresse ensuite. On le libère.
      if (pendingFromUrl.current === activeScreen) pendingFromUrl.current = null;
      return;
    }
    if (pendingFromUrl.current !== null) {
      if (activeScreen === pendingFromUrl.current) {
        pendingFromUrl.current = null;
      }
      return;
    }
    if (parseErpRoute(window.location.pathname) === activeScreen) return;
    window.history.pushState({}, '', erpPathForScreen(activeScreen));
    setUnknownPath(null);
  }, [activeScreen]);

  useEffect(() => {
    document.title = unknownPath
      ? getErpNotFoundTitle(brandName)
      : getErpScreenTitle(activeScreen, brandName);
  }, [activeScreen, unknownPath, brandName]);

  const goToScreen = (screen: ScreenId) => {
    setUnknownPath(null);
    setActiveScreen(screen);
    const canonicalPath = erpPathForScreen(screen);
    if (window.location.pathname !== canonicalPath) {
      window.history.pushState({}, '', canonicalPath);
    }
  };

  return { unknownPath, goToScreen };
};
