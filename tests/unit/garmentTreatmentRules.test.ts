import { describe, expect, it } from 'vitest';
import { INITIAL_CLOTHING_ITEMS } from '../../src/data/demoData';
import {
  evaluateFinishOption,
  evaluateTreatmentCompatibility,
  getGarmentBlueprint,
  getGarmentProfile,
} from '../../src/lib/garmentTreatmentRules';
import { DEFAULT_FINISH_OPTIONS, getProcessingTreatment } from '../../src/lib/treatmentCatalog';
import type { ClothingItem, PressingServiceType } from '../../src/types';

const garment = (id: string): ClothingItem => {
  const item = INITIAL_CLOTHING_ITEMS.find((candidate) => candidate.id === id);
  if (!item) throw new Error(`Vêtement ${id} introuvable dans le catalogue fourni`);
  return item;
};

const service = (id: string, label: string, extra: Partial<PressingServiceType> = {}): PressingServiceType => ({
  id,
  label,
  ...extra,
});

describe('garmentTreatmentRules — compatibilité textile', () => {
  it('chemise en lavage + repassage : compatible', () => {
    const result = evaluateTreatmentCompatibility(garment('c1'), service('wash_iron', 'Lavage + Repassage'));
    expect(result.status).toBe('compatible');
    expect(result.reasons).toEqual([]);
  });

  it('veste en cuir en lavage machine : incompatible (aucun traitement à l’eau)', () => {
    const result = evaluateTreatmentCompatibility(garment('c19'), service('wash_iron', 'Lavage + Repassage'));
    expect(result.status).toBe('incompatible');
    expect(result.reasons.join(' ')).toMatch(/aucun traitement à l’eau/i);
  });

  it('veste en cuir en nettoyage du cuir : diagnostic requis (blocage strict)', () => {
    const result = evaluateTreatmentCompatibility(garment('c19'), service('leather_cleaning', 'Nettoyage du cuir'));
    expect(result.status).toBe('inspection_required');
  });

  it('robe délicate : lavage standard diagnostiqué, lavage délicat compatible', () => {
    const standard = evaluateTreatmentCompatibility(garment('c3'), service('wash_iron', 'Lavage + Repassage'));
    expect(standard.status).toBe('inspection_required');
    const gentle = evaluateTreatmentCompatibility(garment('c3'), service('gentle_wash', 'Lavage délicat'));
    expect(gentle.status).toBe('compatible');
  });

  it('pull en laine : lavage en machine standard diagnostiqué, lavage à la main compatible', () => {
    const standard = evaluateTreatmentCompatibility(garment('c9'), service('wash_only', 'Lavage seul'));
    expect(standard.status).toBe('inspection_required');
    const hand = evaluateTreatmentCompatibility(garment('c9'), service('hand_wash', 'Lavage à la main'));
    expect(hand.status).toBe('compatible');
  });

  it('prestation désactivée : service_inactive, jamais sélectionnable', () => {
    const result = evaluateTreatmentCompatibility(
      garment('c1'),
      service('wash_iron', 'Lavage + Repassage', { isActive: false }),
    );
    expect(result.status).toBe('service_inactive');
  });

  it('nettoyage de chaussures réservé à la famille chaussures', () => {
    const shoes: ClothingItem = {
      ...garment('c21'),
      family: 'shoes',
      materials: ['textile'],
    };
    expect(
      evaluateTreatmentCompatibility(shoes, service('shoe_cleaning', 'Nettoyage de chaussures')).status,
    ).toBe('compatible');
    const shirt: ClothingItem = { ...garment('c1'), family: 'shirting', materials: ['cotton'] };
    expect(
      evaluateTreatmentCompatibility(shirt, service('shoe_cleaning', 'Nettoyage de chaussures')).status,
    ).toBe('incompatible');
  });

  it('nettoyage du cuir exige la matière cuir', () => {
    const cottonShoes: ClothingItem = { ...garment('c21'), materials: ['textile'] };
    const result = evaluateTreatmentCompatibility(
      cottonShoes,
      service('leather_cleaning', 'Nettoyage du cuir'),
    );
    expect(result.status).toBe('incompatible');
  });

  it('le référentiel conserve les identifiants historiques des prestations par défaut', () => {
    expect(getProcessingTreatment('wash_iron')?.label).toBe('Lavage + repassage');
    expect(getProcessingTreatment('dry_clean')?.serviceKind).toBe('dry_clean');
    expect(getProcessingTreatment('iron_only')).toBeDefined();
    expect(getProcessingTreatment('dye')).toBeDefined();
    // Express n'est jamais un traitement.
    expect(getProcessingTreatment('express_24h')).toBeUndefined();
    expect(getProcessingTreatment('express')).toBeUndefined();
  });

  it('le blueprint prépare le catalogue élargi sans le rendre vendable', () => {
    const robe = getGarmentBlueprint('robe-soiree');
    expect(robe).toMatchObject({ family: 'dresses', requiresInspection: true });
    const profile = getGarmentProfile({ ...garment('c3'), id: 'robe-soiree' });
    expect(profile.delicate).toBe(true);
    expect(profile.requiresInspection).toBe(true);
    // Aucun tarif n'est porté par le blueprint : les prix restent à configurer.
    expect(robe && 'unitPrice' in robe).toBe(false);
  });
});

describe('garmentTreatmentRules — finitions', () => {
  const starchMedium = DEFAULT_FINISH_OPTIONS.find((finish) => finish.id === 'starch_medium');
  const cover = DEFAULT_FINISH_OPTIONS.find((finish) => finish.id === 'cover_presentation');
  if (!starchMedium || !cover) throw new Error('Finitions par défaut manquantes');

  it('amidonnage moyen avec lavage + repassage tarifé : disponible', () => {
    const result = evaluateFinishOption({
      garment: garment('c1'),
      finish: starchMedium,
      treatmentId: 'wash_iron',
      hasConfiguredPrice: true,
    });
    expect(result.status).toBe('available');
  });

  it('amidonnage avec nettoyage à sec : incompatible', () => {
    const result = evaluateFinishOption({
      garment: garment('c1'),
      finish: starchMedium,
      treatmentId: 'dry_clean',
      hasConfiguredPrice: true,
    });
    expect(result.status).toBe('incompatible');
  });

  it('finition sans tarif configuré : price_missing (non sélectionnable)', () => {
    const result = evaluateFinishOption({
      garment: garment('c1'),
      finish: starchMedium,
      treatmentId: 'wash_iron',
      hasConfiguredPrice: false,
    });
    expect(result.status).toBe('price_missing');
    expect(result.reasons.join(' ')).toMatch(/non configuré/i);
  });

  it('présentation sous housse : tous traitements, si tarifée', () => {
    expect(
      evaluateFinishOption({ garment: garment('c4'), finish: cover, treatmentId: 'dry_clean', hasConfiguredPrice: true }).status,
    ).toBe('available');
    expect(
      evaluateFinishOption({ garment: garment('c4'), finish: cover, treatmentId: 'dry_clean', hasConfiguredPrice: false }).status,
    ).toBe('price_missing');
  });

  it('finition désactivée : inactive', () => {
    const result = evaluateFinishOption({
      garment: garment('c1'),
      finish: { ...starchMedium, isActive: false },
      treatmentId: 'wash_iron',
      hasConfiguredPrice: true,
    });
    expect(result.status).toBe('inactive');
  });
});
