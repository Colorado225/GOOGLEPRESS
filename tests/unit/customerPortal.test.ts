import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_SECTIONS,
  customerPathForSection,
  customerSectionForPath,
  filterCustomerOrders,
  getCustomerSection,
  isCustomerSectionId,
  summarizeCustomerOrders,
  type CustomerOrderFilterable,
} from '../../src/lib/customerPortal';
import type { OrderStatus } from '../../src/types';

const order = (
  status: OrderStatus,
  remainingXof: number,
  searchText: string
): CustomerOrderFilterable => ({ status, remainingXof, searchText });

const sampleOrders: CustomerOrderFilterable[] = [
  order('received', 3000, '#TK-12 Chemise bleue Pressing Coco'),
  order('washing', 0, '#TK-13 Pantalon Pressing Coco'),
  order('ready', 1500, '#TK-14 Robe Pressing Émeraude'),
  order('delivered', 0, '#TK-15 Costume Pressing Coco'),
  order('delivered', 2500, '#TK-16 Boubou Pressing Émeraude'),
];

describe('customerPortal sections (barre latérale)', () => {
  it('expose les huit sections d’activité dans l’ordre du menu', () => {
    expect(CUSTOMER_SECTIONS.map((section) => section.id)).toEqual([
      'accueil',
      'commandes',
      'nouvelle-commande',
      'ramassage',
      'pressings',
      'messages',
      'notifications',
      'compte',
    ]);
  });

  it('chaque section a une URL profonde unique et stable', () => {
    const paths = CUSTOMER_SECTIONS.map((section) => section.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(customerPathForSection('accueil')).toBe('/client');
    expect(customerPathForSection('commandes')).toBe('/client/commandes');
    expect(customerPathForSection('nouvelle-commande')).toBe('/client/nouvelle-commande');
    expect(customerPathForSection('ramassage')).toBe('/client/ramassage');
    expect(customerPathForSection('pressings')).toBe('/client/pressings');
    expect(customerPathForSection('notifications')).toBe('/client/notifications');
    expect(customerPathForSection('compte')).toBe('/client/compte');
  });

  it('retrouve la section depuis le chemin, slash final toléré', () => {
    for (const section of CUSTOMER_SECTIONS) {
      expect(customerSectionForPath(section.path)).toBe(section.id);
      expect(customerSectionForPath(`${section.path}/`)).toBe(section.id);
    }
    expect(customerSectionForPath('/client/inconnu')).toBeNull();
    expect(customerSectionForPath('/client/connexion')).toBeNull();
    expect(customerSectionForPath('/commandes')).toBeNull();
    expect(customerSectionForPath('')).toBe('accueil');
  });

  it('valide les identifiants de section et fournit libellé et titre', () => {
    expect(isCustomerSectionId('commandes')).toBe(true);
    expect(isCustomerSectionId('commande')).toBe(false);
    expect(isCustomerSectionId(null)).toBe(false);
    expect(getCustomerSection('ramassage').label).toBe('Ramassage à domicile');
    expect(getCustomerSection('accueil').title).toBe('Mon espace');
  });
});

describe('customerPortal filtres de commandes', () => {
  it('filtre par statut : en cours, prêtes, livrées', () => {
    expect(filterCustomerOrders(sampleOrders, 'toutes', '').length).toBe(5);
    expect(filterCustomerOrders(sampleOrders, 'en-cours', '').map((o) => o.searchText)).toEqual([
      sampleOrders[0].searchText,
      sampleOrders[1].searchText,
      sampleOrders[2].searchText,
    ]);
    expect(filterCustomerOrders(sampleOrders, 'pretes', '').map((o) => o.searchText)).toEqual([
      sampleOrders[2].searchText,
    ]);
    expect(filterCustomerOrders(sampleOrders, 'livrees', '').length).toBe(2);
  });

  it('filtre « à payer » sur le solde restant réel', () => {
    const payable = filterCustomerOrders(sampleOrders, 'a-payer', '');
    expect(payable.map((o) => o.remainingXof)).toEqual([3000, 1500, 2500]);
  });

  it('recherche insensible à la casse et aux accents, combinée au filtre', () => {
    expect(filterCustomerOrders(sampleOrders, 'toutes', 'emeraude').length).toBe(2);
    expect(filterCustomerOrders(sampleOrders, 'toutes', 'ÉMERAUDE').length).toBe(2);
    expect(filterCustomerOrders(sampleOrders, 'livrees', 'boubou').map((o) => o.searchText)).toEqual([
      sampleOrders[4].searchText,
    ]);
    expect(filterCustomerOrders(sampleOrders, 'pretes', 'chemise')).toEqual([]);
    expect(filterCustomerOrders(sampleOrders, 'toutes', '   ').length).toBe(5);
  });

  it('résume les compteurs de l’accueil et du menu', () => {
    expect(summarizeCustomerOrders(sampleOrders)).toEqual({
      total: 5,
      enCours: 3,
      pretes: 1,
      livrees: 2,
      aPayerCount: 3,
      resteAPayerXof: 7000,
    });
    expect(summarizeCustomerOrders([])).toEqual({
      total: 0,
      enCours: 0,
      pretes: 0,
      livrees: 0,
      aPayerCount: 0,
      resteAPayerXof: 0,
    });
  });
});
