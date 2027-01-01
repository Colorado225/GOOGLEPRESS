import { expect, test } from '@playwright/test';

test.describe('Rattachement client — parcours QR et garde-fous locaux', () => {
  test('conserve le paramètre ?pressing= entre inscription, connexion et redirection', async ({
    page,
  }) => {
    await page.goto('/client/inscription?pressing=Alpha-Cocody');

    await expect(page).toHaveURL(/\/client\/inscription\?pressing=Alpha-Cocody$/);
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('pressingpro_pending_pressing_slug'))
      )
      .toBe('alpha-cocody');

    await expect(page.getByRole('link', { name: 'Connexion', exact: true })).toHaveAttribute(
      'href',
      '/client/connexion?pressing=alpha-cocody'
    );

    await page.getByRole('link', { name: 'Connexion', exact: true }).click();
    await expect(page).toHaveURL(/\/client\/connexion\?pressing=alpha-cocody$/);

    // En l'absence de session, /client redirige vers la connexion en préservant le pressing.
    await page.goto('/client');
    await expect(page).toHaveURL(/\/client\/connexion\?pressing=alpha-cocody$/);
  });

  test('ignore silencieusement un identifiant ?pressing= invalide', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.removeItem('pressingpro_pending_pressing_slug'));
    await page.goto('/client/inscription?pressing=INVALID!SLUG');

    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('pressingpro_pending_pressing_slug'))
      )
      .toBeNull();
    await expect(page.getByRole('link', { name: 'Connexion', exact: true })).toHaveAttribute(
      'href',
      '/client/connexion'
    );
  });

  test('l’onglet Demandes de liaison reste honnête en démonstration locale (mobile et bureau)', async ({
    page,
  }) => {
    await page.goto('/clients');
    await page.getByRole('tab', { name: /Demandes de liaison/ }).click();

    await expect(
      page.getByText('Mode démonstration locale actif', { exact: true })
    ).toBeVisible();
    await expect(
      page.getByText(/Aucune demande fictive n’est affichée\./)
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Examiner', exact: true })
    ).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
