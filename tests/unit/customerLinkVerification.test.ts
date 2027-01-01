import { describe, expect, it } from 'vitest';
import {
  buildCustomerInvitationUrl,
  buildCustomerLinkInvitationUrl,
  generateCustomerLinkInvitationToken,
  hashCustomerLinkInvitationToken,
  canManageCustomerLinkRequests,
  countUnreadNotifications,
  formatPhoneDisplay,
  formatRelativeRequestAge,
  isExactPhoneMatch,
  LINK_REQUEST_STATUS_LABELS,
  NOTIFICATION_STATUS_LABELS,
  REJECTION_REASON_OPTIONS,
  suggestPublicSlug,
  VERIFICATION_METHOD_OPTIONS,
} from '../../src/lib/customerLinkVerification';

describe('customerLinkVerification exact phone matching', () => {
  it('accepte uniquement les numéros E.164 strictement identiques', () => {
    expect(isExactPhoneMatch('+2250700000301', '+2250700000301')).toBe(true);
    expect(isExactPhoneMatch('07 00 00 03 01', '+2250700000301')).toBe(true);
    expect(isExactPhoneMatch('00225 07-00-00-03-01', '2250700000301')).toBe(true);
  });

  it('refuse les chiffres réordonnés, les différences mineures et les numéros manquants', () => {
    expect(isExactPhoneMatch('+2250712345678', '+2250787654321')).toBe(false);
    expect(isExactPhoneMatch('+2250700000301', '+2250700000302')).toBe(false);
    expect(isExactPhoneMatch('+2250700000301', null)).toBe(false);
    expect(isExactPhoneMatch(null, '+2250700000301')).toBe(false);
    expect(isExactPhoneMatch('', '')).toBe(false);
    expect(isExactPhoneMatch('0700', '0700')).toBe(false);
  });
});

describe('customerLinkVerification rôles et libellés', () => {
  it('autorise uniquement organization_owner et shop_manager', () => {
    expect(canManageCustomerLinkRequests('organization_owner')).toBe(true);
    expect(canManageCustomerLinkRequests('shop_manager')).toBe(true);
    expect(canManageCustomerLinkRequests('cashier')).toBe(false);
    expect(canManageCustomerLinkRequests('workshop')).toBe(false);
    expect(canManageCustomerLinkRequests('courier')).toBe(false);
    expect(canManageCustomerLinkRequests(null)).toBe(false);
    expect(canManageCustomerLinkRequests(undefined)).toBe(false);
  });

  it('ne propose pas de méthode OTP non configurée et couvre les motifs de refus', () => {
    expect(VERIFICATION_METHOD_OPTIONS.map((o) => o.value)).toEqual([
      'in_person',
      'phone_call',
    ]);
    expect(REJECTION_REASON_OPTIONS.map((o) => o.value)).toEqual([
      'no_matching_customer',
      'phone_mismatch',
      'identity_not_confirmed',
      'duplicate_request',
      'other',
    ]);
    expect(LINK_REQUEST_STATUS_LABELS.pending).toBe('En attente');
    expect(LINK_REQUEST_STATUS_LABELS.approved).toBe('Approuvée');
    expect(LINK_REQUEST_STATUS_LABELS.rejected).toBe('Refusée');
    expect(LINK_REQUEST_STATUS_LABELS.cancelled).toBe('Annulée');
  });
});

describe('customerLinkVerification formatage', () => {
  it('formate les numéros ivoiriens E.164 pour la lecture humaine', () => {
    expect(formatPhoneDisplay('+2250700000301')).toBe('07 00 00 03 01');
    expect(formatPhoneDisplay('+33612345678')).toBe('+33612345678');
    expect(formatPhoneDisplay(null)).toBe('—');
  });

  it('calcule l’ancienneté relative d’une demande', () => {
    const now = new Date('2026-12-31T12:00:00Z');
    expect(formatRelativeRequestAge('2026-12-31T11:59:40Z', now)).toBe('À l’instant');
    expect(formatRelativeRequestAge('2026-12-31T11:45:00Z', now)).toBe('Il y a 15 min');
    expect(formatRelativeRequestAge('2026-12-31T09:00:00Z', now)).toBe('Il y a 3 h');
    expect(formatRelativeRequestAge('2026-12-30T10:00:00Z', now)).toBe('Hier');
    expect(formatRelativeRequestAge('2026-12-27T10:00:00Z', now)).toBe('Il y a 4 j');
  });
});

describe('customerLinkVerification notifications in-app', () => {
  it('compte uniquement les notifications non lues et expose les libellés honnêtes', () => {
    expect(
      countUnreadNotifications([
        { status: 'delivered' },
        { status: 'read' },
        { status: 'pending' },
      ])
    ).toBe(2);
    expect(NOTIFICATION_STATUS_LABELS.delivered).toBe('Reçue dans l’application');
    expect(NOTIFICATION_STATUS_LABELS.read).toBe('Lue');
    expect(NOTIFICATION_STATUS_LABELS.pending).toBe('En attente de distribution');
  });
});

describe('customerLinkVerification lien d’invitation pressing', () => {
  it('génère un identifiant public conforme sans accents ni ponctuation', () => {
    expect(suggestPublicSlug('Pressing Émeraude — Cocody Riviera')).toBe(
      'pressing-emeraude-cocody-riviera'
    );
    expect(suggestPublicSlug('  ***  ')).toBe('');
    expect(suggestPublicSlug('A'.repeat(120)).length).toBeLessThanOrEqual(80);
  });

  it('construit une URL d’inscription client avec ?pressing= valide uniquement', () => {
    expect(
      buildCustomerInvitationUrl('https://pressing.example/', 'Alpha-Cocody')
    ).toBe('https://pressing.example/client/inscription?pressing=alpha-cocody');
    expect(
      buildCustomerInvitationUrl('https://pressing.example', 'INVALID!')
    ).toBeNull();
    expect(buildCustomerInvitationUrl('', 'alpha-cocody')).toBeNull();
  });
});


describe('customerLinkVerification liens uniques', () => {
  it('génère des jetons opaques uniques de 43 caractères', () => {
    const first = generateCustomerLinkInvitationToken();
    const second = generateCustomerLinkInvitationToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('hache les jetons en SHA-256 hexadécimal déterministe', async () => {
    const digest = await hashCustomerLinkInvitationToken('abc');
    expect(digest).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('construit le lien de rattachement pointant vers l’inscription', () => {
    const token = generateCustomerLinkInvitationToken();
    expect(
      buildCustomerLinkInvitationUrl('https://pressing.example/', token)
    ).toBe(
      `https://pressing.example/client/inscription?invitation=${token}`
    );
    expect(
      buildCustomerLinkInvitationUrl('https://pressing.example', 'trop-court')
    ).toBeNull();
    expect(buildCustomerLinkInvitationUrl('', token)).toBeNull();
  });
});
