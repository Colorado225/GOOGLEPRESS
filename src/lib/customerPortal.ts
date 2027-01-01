import type { OrderStatus } from '../types';

/**
 * Navigation de l'espace client : sections d'activité affichées dans la
 * barre latérale (et dans la barre d'onglets mobile).
 *
 * Chaque section possède sa propre URL sous `/client/…` : les liens sont
 * profonds (favori, retour du navigateur, partage), la section active est
 * toujours lisible dans l'adresse, et `/client` seul reste l'accueil —
 * exactement comme avant la refonte, où tout tenait en une longue page.
 * L'alias hérité `/espace-client/…` est canonicalisé en amont
 * (`getCanonicalCustomerPath`), il n'est donc pas répété ici.
 */

export type CustomerSectionId =
  | 'accueil'
  | 'commandes'
  | 'nouvelle-commande'
  | 'ramassage'
  | 'pressings'
  | 'messages'
  | 'notifications'
  | 'compte';

export interface CustomerSectionDefinition {
  id: CustomerSectionId;
  /** Libellé court du menu latéral. */
  label: string;
  /** Phrase d'accroche affichée en tête de la section. */
  description: string;
  /** Titre de document (« onglet du navigateur ») de la section. */
  title: string;
  path: string;
}

export const CUSTOMER_SECTIONS: readonly CustomerSectionDefinition[] = [
  {
    id: 'accueil',
    label: 'Accueil',
    description: 'Vue d’ensemble de vos commandes, de vos pressings et de ce qui vous attend.',
    title: 'Mon espace',
    path: '/client',
  },
  {
    id: 'commandes',
    label: 'Mes commandes',
    description: 'Suivez l’avancement de chaque dépôt, de la réception à la remise.',
    title: 'Mes commandes',
    path: '/client/commandes',
  },
  {
    id: 'nouvelle-commande',
    label: 'Nouvelle commande',
    description: 'Composez votre déclaration de linge depuis le catalogue de votre pressing.',
    title: 'Nouvelle commande',
    path: '/client/nouvelle-commande',
  },
  {
    id: 'ramassage',
    label: 'Ramassage à domicile',
    description: 'Demandez le passage d’un coursier, avec votre position GPS si vous le souhaitez.',
    title: 'Ramassage à domicile',
    path: '/client/ramassage',
  },
  {
    id: 'pressings',
    label: 'Mes pressings',
    description: 'Vos fiches liées et vos demandes de rattachement, pressing par pressing.',
    title: 'Mes pressings',
    path: '/client/pressings',
  },
  {
    id: 'messages',
    label: 'Messages',
    description: 'Échangez avec votre pressing : questions sur une commande, retrait ou livraison.',
    title: 'Messages',
    path: '/client/messages',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    description: 'Les messages de vos pressings : approbations, refus et mises à jour.',
    title: 'Notifications',
    path: '/client/notifications',
  },
  {
    id: 'compte',
    label: 'Mon compte',
    description: 'Vos coordonnées de dépôt et les informations de votre session.',
    title: 'Mon compte',
    path: '/client/compte',
  },
] as const;

const sectionById = new Map<CustomerSectionId, CustomerSectionDefinition>(
  CUSTOMER_SECTIONS.map((section) => [section.id, section])
);

const sectionByPath = new Map<string, CustomerSectionDefinition>(
  CUSTOMER_SECTIONS.map((section) => [section.path, section])
);

export const isCustomerSectionId = (value: unknown): value is CustomerSectionId =>
  typeof value === 'string' && sectionById.has(value as CustomerSectionId);

export const getCustomerSection = (
  id: CustomerSectionId
): CustomerSectionDefinition => sectionById.get(id) ?? CUSTOMER_SECTIONS[0];

/** Chemin canonique d'une section (lien profond du menu latéral). */
export const customerPathForSection = (id: CustomerSectionId): string =>
  getCustomerSection(id).path;

const trimTrailingSlashes = (pathname: string): string =>
  pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

/**
 * Section désignée par un chemin `/client/…`, ou `null` quand le chemin
 * relève d'une autre page de l'espace client (connexion, inscription…) ou
 * ne correspond à rien : l'appelant conserve alors son comportement
 * historique (redirection ou page introuvable).
 */
export const customerSectionForPath = (pathname: string): CustomerSectionId | null => {
  const normalized = trimTrailingSlashes(pathname || '/client');
  return sectionByPath.get(normalized)?.id ?? null;
};

/* ------------------------------------------------------------------------- */
/* Commandes : recherche, filtres et résumé — fonctions pures                */
/* ------------------------------------------------------------------------- */

export type CustomerOrderFilter = 'toutes' | 'en-cours' | 'pretes' | 'livrees' | 'a-payer';

export const CUSTOMER_ORDER_FILTERS: ReadonlyArray<{
  id: CustomerOrderFilter;
  label: string;
}> = [
  { id: 'toutes', label: 'Toutes' },
  { id: 'en-cours', label: 'En cours' },
  { id: 'pretes', label: 'Prêtes' },
  { id: 'livrees', label: 'Livrées' },
  { id: 'a-payer', label: 'À payer' },
] as const;

/**
 * Forme minimale sur laquelle portent recherche et filtres. La page
 * enrichit chaque commande distante (`status`, solde restant calculé,
 * texte recherchable = ticket + articles + pressing) avant de l'y passer :
 * aucune donnée métier supplémentaire n'est invented ici.
 */
export interface CustomerOrderFilterable {
  status: OrderStatus;
  remainingXof: number;
  searchText: string;
}

const normalizeSearchText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export const matchesCustomerOrderFilter = (
  order: CustomerOrderFilterable,
  filter: CustomerOrderFilter
): boolean => {
  switch (filter) {
    case 'toutes':
      return true;
    case 'en-cours':
      return order.status !== 'delivered';
    case 'pretes':
      return order.status === 'ready';
    case 'livrees':
      return order.status === 'delivered';
    case 'a-payer':
      return order.remainingXof > 0;
  }
};

/** Recherche plein texte (insensible aux accents) + filtre de statut. */
export const filterCustomerOrders = <T extends CustomerOrderFilterable>(
  orders: readonly T[],
  filter: CustomerOrderFilter,
  query: string
): T[] => {
  const needle = normalizeSearchText(query);
  return orders.filter((order) => {
    if (!matchesCustomerOrderFilter(order, filter)) return false;
    if (!needle) return true;
    return normalizeSearchText(order.searchText).includes(needle);
  });
};

export interface CustomerOrdersSummary {
  total: number;
  enCours: number;
  pretes: number;
  livrees: number;
  /** Nombre de commandes avec un solde restant à régler. */
  aPayerCount: number;
  resteAPayerXof: number;
}

/** Compteurs de l'accueil et des pastilles du menu, calculés sur les commandes visibles. */
export const summarizeCustomerOrders = (
  orders: readonly CustomerOrderFilterable[]
): CustomerOrdersSummary => {
  let enCours = 0;
  let pretes = 0;
  let livrees = 0;
  let aPayerCount = 0;
  let resteAPayerXof = 0;
  for (const order of orders) {
    if (order.status === 'delivered') livrees += 1;
    else enCours += 1;
    if (order.status === 'ready') pretes += 1;
    if (order.remainingXof > 0) {
      aPayerCount += 1;
      resteAPayerXof += order.remainingXof;
    }
  }
  return {
    total: orders.length,
    enCours,
    pretes,
    livrees,
    aPayerCount,
    resteAPayerXof,
  };
};
