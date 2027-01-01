import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Ban,
  Check,
  Copy,
  Link2,
  Loader2,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import { ModalShell } from '../common/ModalShell';
import type { Customer } from '../../types';
import { formatLongDateTime, parseStoredDateTime } from '../../lib/dates';
import {
  buildCustomerLinkInvitationUrl,
  createCustomerLinkInvitation,
  listCustomerLinkInvitations,
  listManagedShopInvitations,
  revokeCustomerLinkInvitation,
  type CustomerLinkInvitationInfo,
} from '../../lib/customerLinkVerification';
import { resolveRemoteCustomerId } from '../../lib/supabaseCustomer';

interface CustomerLinkInvitationModalProps {
  customer: Customer;
  organizationId: string | null;
  shopId: string | null;
  onClose: () => void;
  onNotify: (message: string) => void;
}

interface CreatedLink {
  token: string;
  url: string;
  expiresAt: string;
}

const formatWhen = (value: string | null): string => {
  if (!value) return '—';
  const parsed = parseStoredDateTime(value);
  return parsed ? formatLongDateTime(parsed) : '—';
};

const invitationStatusLabel = (invitation: CustomerLinkInvitationInfo): string => {
  switch (invitation.status) {
    case 'accepted':
      return `Utilisé le ${formatWhen(invitation.acceptedAt)}`;
    case 'revoked':
      return 'Révoqué';
    case 'expired':
      return `Expiré le ${formatWhen(invitation.expiresAt)}`;
    default:
      return `En attente — valide jusqu’au ${formatWhen(invitation.expiresAt)}`;
  }
};

/**
 * Émission d'un lien de rattachement unique pour un client précis.
 *
 * Le lien est nominatif : il ne doit être transmis qu'à ce client (WhatsApp
 * au numéro de sa fiche, e-mail ou remise en main propre). Toute personne
 * qui l'ouvre dans les 72 heures peut activer le rattachement à la fiche —
 * c'est le pressing qui, en générant le lien, a préparé et validé la liaison.
 */
export const CustomerLinkInvitationModal: React.FC<
  CustomerLinkInvitationModalProps
> = ({ customer, organizationId, shopId, onClose, onNotify }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
  const [remoteCustomerId, setRemoteCustomerId] = useState<string | null>(null);
  const [effectiveShopId, setEffectiveShopId] = useState<string | null>(shopId);
  const [invitations, setInvitations] = useState<CustomerLinkInvitationInfo[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const refreshInvitations = useCallback(
    async (remoteId: string): Promise<void> => {
      const rows = await listCustomerLinkInvitations(remoteId);
      setInvitations(rows);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      setUnavailableReason(null);
      try {
        if (!organizationId) {
          if (!cancelled) {
            setUnavailableReason(
              'Organisation introuvable pour cette fiche : le lien unique ne peut pas être généré depuis cet espace.'
            );
          }
          return;
        }
        const remoteId = await resolveRemoteCustomerId({
          organizationId,
          legacyCustomerId: customer.id,
        });
        if (cancelled) return;
        if (!remoteId) {
          setUnavailableReason(
            'Cette fiche n’est pas encore présente dans la base partagée du pressing. Enregistrez le client depuis un espace connecté (sa fiche sera synchronisée), puis rouvrez cette fenêtre.'
          );
          return;
        }
        setRemoteCustomerId(remoteId);

        let resolvedShopId = shopId;
        if (!resolvedShopId) {
          const managedShops = await listManagedShopInvitations({
            organizationId,
            shopId: null,
          });
          resolvedShopId = managedShops[0]?.id ?? null;
          if (cancelled) return;
          setEffectiveShopId(resolvedShopId);
        }
        await refreshInvitations(remoteId);
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Impossible de préparer le lien de rattachement unique.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customer.id, organizationId, refreshInvitations, shopId]);

  useEffect(() => {
    if (!created) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(created.url, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#09090b', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [created]);

  const handleGenerate = async (): Promise<void> => {
    if (!remoteCustomerId || !effectiveShopId) return;
    setGenerating(true);
    setGenerateError(null);
    setCopied(false);
    try {
      const generated = await createCustomerLinkInvitation({
        shopId: effectiveShopId,
        customerId: remoteCustomerId,
      });
      const url = buildCustomerLinkInvitationUrl(
        window.location.origin,
        generated.token
      );
      if (!url) throw new Error('Impossible de construire le lien de rattachement.');
      setCreated({ token: generated.token, url, expiresAt: generated.expiresAt });
      await refreshInvitations(remoteCustomerId);
      onNotify('✓ Lien de rattachement unique généré.');
    } catch (err: unknown) {
      setGenerateError(
        err instanceof Error
          ? err.message
          : 'Impossible de générer le lien de rattachement unique.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (): Promise<void> => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify('Copie automatique indisponible : sélectionnez le lien manuellement.');
    }
  };

  const handleRevoke = async (invitation: CustomerLinkInvitationInfo): Promise<void> => {
    setRevokingId(invitation.id);
    try {
      await revokeCustomerLinkInvitation(invitation.id);
      onNotify('✓ Lien de rattachement révoqué.');
      if (remoteCustomerId) await refreshInvitations(remoteCustomerId);
    } catch (err: unknown) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de révoquer ce lien.'
      );
    } finally {
      setRevokingId(null);
    }
  };

  const whatsappDigits = customer.phone.replace(/\D/g, '');
  const whatsappHref =
    created && whatsappDigits
      ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
          `Bonjour ${customer.name}, voici votre lien personnel pour relier votre espace client à votre pressing : ${created.url} — valable 72 heures, à usage unique. Ouvrez-le dans votre navigateur, créez votre compte si besoin, et votre espace sera automatiquement rattaché à votre fiche.`
        )}`
      : null;

  return (
    <ModalShell
      title={`Lien unique — ${customer.name}`}
      subtitle="Rattachement automatique du compte client"
      icon={<Link2 className="w-5 h-5" />}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <div className="p-5 space-y-4">
        <div className="flex gap-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 p-3">
          <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[12px] leading-relaxed text-blue-900 dark:text-blue-200">
            Ce lien est <strong>nominatif</strong> : transmettez-le uniquement à ce
            client (WhatsApp au numéro de sa fiche, e-mail ou remise en main
            propre). Valable <strong>72 heures</strong>, à usage unique — dès
            qu’il l’ouvre avec son compte, la liaison avec sa fiche est activée.
            Ne l’affichez jamais publiquement.
          </p>
        </div>

        {loading ? (
          <p className="flex items-center gap-2 text-[12.5px] text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            Préparation de la fiche…
          </p>
        ) : loadError ? (
          <p className="text-[12.5px] font-medium text-rose-700 dark:text-rose-300">
            {loadError}
          </p>
        ) : unavailableReason ? (
          <p className="text-[12.5px] text-amber-700 dark:text-amber-300">
            {unavailableReason}
          </p>
        ) : !effectiveShopId ? (
          <p className="text-[12.5px] text-amber-700 dark:text-amber-300">
            Aucune agence n’est accessible pour cette organisation : impossible
            d’émettre un lien depuis votre rôle.
          </p>
        ) : (
          <>
            {created ? (
              <div className="space-y-3">
                <div className="mx-auto flex h-56 w-56 items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR code de rattachement pour ${customer.name}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Loader2 className="w-5 h-5 animate-spin text-zinc-400" aria-hidden="true" />
                  )}
                </div>
                <p className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300 break-all rounded-lg bg-zinc-50 dark:bg-zinc-800 p-2.5">
                  {created.url}
                </p>
                <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 text-center">
                  Valide jusqu’au {formatWhen(created.expiresAt)} · usage unique
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 font-semibold text-[12.5px] text-zinc-800 dark:text-zinc-100"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                    {copied ? 'Copié' : 'Copier le lien'}
                  </button>
                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 font-semibold text-[12.5px] text-white"
                    >
                      <MessageCircle className="w-4 h-4" aria-hidden="true" />
                      Envoyer sur WhatsApp
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={generating}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 font-semibold text-[13px] text-white"
              >
                {generating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="w-4 h-4" aria-hidden="true" />
                )}
                Générer le lien unique
              </button>
            )}

            {generateError && (
              <p className="text-[12px] font-medium text-rose-700 dark:text-rose-300">
                {generateError}
              </p>
            )}

            {invitations.length > 0 && (
              <div className="border-t border-zinc-100 dark:border-zinc-800 pt-3">
                <h3 className="text-[12px] font-bold text-zinc-800 dark:text-zinc-100 mb-2">
                  Liens déjà émis pour ce client
                </h3>
                <ul className="space-y-1.5">
                  {invitations.map((invitation) => (
                    <li
                      key={invitation.id}
                      className="flex items-center justify-between gap-2 text-[12px] text-zinc-600 dark:text-zinc-300"
                    >
                      <span>{invitationStatusLabel(invitation)}</span>
                      {invitation.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(invitation)}
                          disabled={revokingId === invitation.id}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 disabled:opacity-50"
                        >
                          {revokingId === invitation.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Ban className="w-3 h-3" aria-hidden="true" />
                          )}
                          Révoquer
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
};
