import { describe, expect, it } from 'vitest';
import { buildRemoteCatalogImages, MAX_CATALOG_IMAGE_CHARS } from '../../src/lib/supabaseCatalog';
import { getGarmentCatalog } from '../../src/lib/garmentCatalog';
import { DEFAULT_SHOP_SETTINGS, mergeShopSettings } from '../../src/lib/shopSettings';
import type { ShopSettings } from '../../src/types';

const PHOTO = 'data:image/webp;base64,AAAA';

const settingsWith = (patch: Partial<ShopSettings>): ShopSettings =>
  mergeShopSettings(DEFAULT_SHOP_SETTINGS, patch as Partial<ShopSettings>);

describe('buildRemoteCatalogImages', () => {
  it('envoie la photo d’un vêtement standard ajoutée par surcharge', () => {
    const base = getGarmentCatalog(DEFAULT_SHOP_SETTINGS).find((item) => item.serviceCategory === 'pressing');
    expect(base).toBeDefined();
    const service = DEFAULT_SHOP_SETTINGS.pressing.services[0];
    const settings = settingsWith({
      catalogOverrides: { [base!.id]: { imageDataUrl: PHOTO } } as ShopSettings['catalogOverrides'],
    });

    const { images } = buildRemoteCatalogImages(settings);
    expect(images).toContainEqual({
      legacy_key: `pressing:${service.id}:${base!.id}`,
      image_url: PHOTO,
    });
  });

  it('ignore et compte les photos au-delà de la limite', () => {
    const base = getGarmentCatalog(DEFAULT_SHOP_SETTINGS).find((item) => item.serviceCategory === 'pressing');
    const huge = `data:image/webp;base64,${'A'.repeat(MAX_CATALOG_IMAGE_CHARS)}`;
    const settings = settingsWith({
      catalogOverrides: { [base!.id]: { imageDataUrl: huge } } as ShopSettings['catalogOverrides'],
    });
    const result = buildRemoteCatalogImages(settings);
    expect(result.images.some((image) => image.legacy_key.endsWith(`:${base!.id}`))).toBe(false);
    expect(result.skipped).toBeGreaterThan(0);
  });
});

describe('buildRemoteCatalogImages — format accepté par la base', () => {
  it('n’envoie jamais une URL de fichier embarqué (refusée par la contrainte image_chk)', () => {
    const { images } = buildRemoteCatalogImages(DEFAULT_SHOP_SETTINGS);
    expect(images.every((image) => image.image_url.startsWith('data:image/'))).toBe(true);
  });

  it('accepte une photo webp saisie au comptoir', () => {
    const base = getGarmentCatalog(DEFAULT_SHOP_SETTINGS).find((item) => item.serviceCategory === 'pressing');
    const settings = settingsWith({
      catalogOverrides: { [base!.id]: { imageDataUrl: PHOTO } } as ShopSettings['catalogOverrides'],
    });
    expect(buildRemoteCatalogImages(settings).images.length).toBeGreaterThan(0);
  });
});
