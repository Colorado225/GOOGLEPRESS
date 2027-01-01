import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  Check,
  Copy,
  Download,
  Edit3,
  Loader2,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ModalShell } from '../common/ModalShell';
import { normalizePressingSlug } from '../../lib/customerAuth';
import {
  buildCustomerInvitationUrl,
  listManagedShopInvitations,
  suggestPublicSlug,
  updateShopPublicSlug,
  type ShopInvitationInfo,
} from '../../lib/customerLinkVerification';

interface PressingInvitationCardProps {
  organizationId: string | null;
  scopedShopId: string | null;
  onNotify: (message: string) => void;
}

const buildQrDataUrl = async (url: string): Promise<string> =>
  QRCode.toDataURL(url, {
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#09090b',
      light: '#ffffff',
    },
  });

const buildCounterPosterBlob = async (
  shop: ShopInvitationInfo,
  url: string,
  qrDataUrl: string
): Promise<Blob | null> => {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e4e4e7';
  ctx.lineWidth = 4;
  ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

  ctx.fillStyle = '#2563eb';
  ctx.fillRect(48, 48, canvas.width - 96, 18);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#2563eb';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('ESPACE CLIENT', canvas.width / 2, 148);

  ctx.fillStyle = '#09090b';
  ctx.font = '800 50px system-ui, -apple-system, sans-serif';
  ctx.fillText(shop.name.slice(0, 32), canvas.width / 2, 224);

  if (shop.city) {
    ctx.fillStyle = '#52525b';
    ctx.font = '500 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(shop.city.slice(0, 40), canvas.width / 2, 272);
  }

  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossible de charger le QR code.'));
    img.src = qrDataUrl;
  });

  const qrSize = 540;
  const qrX = (canvas.width - qrSize) / 2;
  const qrY = 330;
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  ctx.fillStyle = '#09090b';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.fillText('Scannez pour suivre vos commandes', canvas.width / 2, 954);

  ctx.fillStyle = '#3f3f46';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    'Créez votre compte puis demandez le rattachement',
    canvas.width / 2,
    1006
  );
  ctx.fillText(
    'avec le téléphone utilisé lors de vos dépôts.',
    canvas.width / 2,
    1042
  );

  if (shop.publicSlug) {
    ctx.fillStyle = '#1d4ed8';
    ctx.font = '700 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Identifiant : ${shop.publicSlug}`, canvas.width / 2, 1110);
  }

  ctx.fillStyle = '#71717a';
  ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  const compactUrl = url.length > 64 ? `${url.slice(0, 61)}…` : url;
  ctx.fillText(compactUrl, canvas.width / 2, 1158);

  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
};

export const PressingInvitationCard: React.FC<PressingInvitationCardProps> = ({
  organizationId,
  scopedShopId,
  onNotify,
}) => {
  const [shops, setShops] = useState<ShopInvitationInfo[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [draftSlug, setDraftSlug] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [downloadingPoster, setDownloadingPoster] = useState(false);

  const fetchShops = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await listManagedShopInvitations({
        organizationId,
        shopId: scopedShopId,
      });
      setShops(rows);
      setSelectedShopId((prev) =>
        prev && rows.some((s) => s.id === prev) ? prev : (rows[0]?.id ?? '')
      );
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les liens d’invitation du pressing.'
      );
    } finally {
      setLoading(false);
    }
  }, [organizationId, scopedShopId]);

  useEffect(() => {
    void fetchShops();
  }, [fetchShops]);

  const activeShop = useMemo(
    () => shops.find((s) => s.id === selectedShopId) ?? shops[0] ?? null,
    [selectedShopId, shops]
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const invitationUrl = useMemo(
    () => buildCustomerInvitationUrl(origin, activeShop?.publicSlug),
    [activeShop?.publicSlug, origin]
  );

  useEffect(() => {
    if (!qrModalOpen || !invitationUrl) {
      setQrDataUrl(null);
      setQrError(null);
      return;
    }
    let cancelled = false;
    setQrError(null);
    void buildQrDataUrl(invitationUrl)
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrError('Impossible de générer le QR code localement.');
      });
    return () => {
      cancelled = true;
    };
  }, [invitationUrl, qrModalOpen]);

  const startEditing = () => {
    if (!activeShop) return;
    setDraftSlug(activeShop.publicSlug ?? suggestPublicSlug(activeShop.name));
    setSaveError(null);
    setEditing(true);
  };

  const handleSaveSlug = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeShop) return;
    const normalized = normalizePressingSlug(draftSlug);
    if (!normalized) {
      setSaveError(
        'Utilisez uniquement des lettres minuscules, chiffres et tirets (ex. harmo-cocody).'
      );
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await updateShopPublicSlug(activeShop.id, normalized);
      setShops((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setEditing(false);
      onNotify(`✓ Identifiant public enregistré : ${updated.publicSlug}`);
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer l’identifiant public.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = async () => {
    if (!invitationUrl) return;
    try {
      await navigator.clipboard.writeText(invitationUrl);
      setCopied(true);
      onNotify('✓ Lien d’invitation client copié.');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify('Copie automatique indisponible : sélectionnez le lien manuellement.');
    }
  };

  const handleDownloadPoster = async () => {
    if (!activeShop || !invitationUrl || !qrDataUrl) return;
    setDownloadingPoster(true);
    try {
      const blob = await buildCounterPosterBlob(activeShop, invitationUrl, qrDataUrl);
      if (!blob) throw new Error('Génération PNG indisponible sur ce navigateur.');
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `qr-${activeShop.publicSlug ?? 'pressing'}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      onNotify('✓ Affiche QR téléchargée (PNG).');
    } catch (err: unknown) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Impossible de télécharger l’affiche QR.'
      );
    } finally {
      setDownloadingPoster(false);
    }
  };

  if (loading) {
    return (
      <div className="mb-3 rounded-xl border border-zinc-200/90 dark:border-zinc-700/90 bg-white dark:bg-zinc-900 p-4 flex items-center gap-2 text-[12.5px] text-zinc-500 dark:text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        Chargement du lien d’invitation et du QR code…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mb-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-[12.5px] text-rose-800 dark:text-rose-200">
        {loadError}
      </div>
    );
  }

  if (!activeShop) return null;

  return (
    <>
      <section
        aria-label="Lien d’invitation et QR code client"
        className="mb-3 rounded-xl border border-zinc-200/90 dark:border-zinc-700/90 bg-white dark:bg-zinc-900 p-4 shadow-2xs"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
              <h2 className="text-[13.5px] font-bold text-zinc-950 dark:text-zinc-50">
                Lien d’invitation &amp; QR code comptoir
              </h2>
              {shops.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-[12px] text-zinc-600 dark:text-zinc-300">
                  <Building2 className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                  <select
                    aria-label="Choisir l’agence"
                    value={activeShop.id}
                    onChange={(event) => {
                      setSelectedShopId(event.target.value);
                      setEditing(false);
                      setSaveError(null);
                    }}
                    className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-2 py-1 text-[12px] font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {shops.map((shop) => (
                      <option key={shop.id} value={shop.id}>
                        {shop.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {!editing && activeShop.publicSlug && invitationUrl ? (
              <>
                <p className="text-[12px] text-zinc-600 dark:text-zinc-400">
                  Identifiant public :{' '}
                  <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                    {activeShop.publicSlug}
                  </span>
                </p>
                <p className="font-mono text-[11.5px] text-blue-700 dark:text-blue-300 break-all">
                  {invitationUrl}
                </p>
              </>
            ) : !editing ? (
              <p className="text-[12.5px] text-amber-700 dark:text-amber-300">
                Aucun identifiant public n’est encore configuré pour {activeShop.name}. Définissez-le pour activer le lien et le QR code client.
              </p>
            ) : null}
          </div>

          {!editing && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {invitationUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 text-[12px] font-semibold text-zinc-800 dark:text-zinc-100 transition-colors"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {copied ? 'Copié' : 'Copier le lien'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrModalOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 text-[12px] font-semibold text-white transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    Afficher le QR code
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={startEditing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 px-3 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                {activeShop.publicSlug ? 'Modifier' : 'Configurer'}
              </button>
            </div>
          )}
        </div>

        {editing && (
          <form onSubmit={(event) => void handleSaveSlug(event)} className="mt-3 pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
            <label className="block text-[12px] font-semibold text-zinc-700 dark:text-zinc-200">
              Identifiant public de l’agence ({activeShop.name})
              <input
                type="text"
                value={draftSlug}
                onChange={(event) => setDraftSlug(event.target.value.toLowerCase())}
                placeholder="ex. pressing-cocody"
                maxLength={100}
                autoFocus
                className="mt-1 w-full sm:max-w-sm rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-950 px-3 py-2 font-mono text-[13px] text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>
            <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
              Lettres minuscules, chiffres et tirets uniquement. Changer cet identifiant invalide les anciens QR codes imprimés.
            </p>
            {saveError && (
              <p className="text-[12px] font-medium text-rose-700 dark:text-rose-300">
                {saveError}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 text-[12px] font-semibold text-white"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Enregistrer
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setSaveError(null);
                }}
                disabled={saving}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-[12px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Annuler
              </button>
            </div>
          </form>
        )}

        <p className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          Scanner ce QR code pré-remplit le pressing mais ne rattache jamais un compte automatiquement : le client doit soumettre une demande puis être vérifié manuellement.
        </p>
      </section>

      {qrModalOpen && invitationUrl && (
        <ModalShell
          title={`QR code — ${activeShop.name}`}
          subtitle={activeShop.city ?? 'À afficher au comptoir'}
          icon={<QrCode className="w-5 h-5" />}
          onClose={() => setQrModalOpen(false)}
          maxWidthClass="max-w-sm"
        >
          <div className="p-5 space-y-4 text-center">
            <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-2xl border border-zinc-200 bg-white p-3">
              {qrError ? (
                <p className="text-[12.5px] text-rose-700">{qrError}</p>
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code d’invitation client pour ${activeShop.name}`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <Loader2 className="h-6 w-6 animate-spin text-zinc-400" aria-hidden="true" />
              )}
            </div>

            <div className="space-y-1">
              <p className="text-[12px] font-semibold text-zinc-700 dark:text-zinc-200">
                Identifiant public :{' '}
                <span className="font-mono">{activeShop.publicSlug}</span>
              </p>
              <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 break-all">
                {invitationUrl}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copié' : 'Copier'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPoster()}
                disabled={!qrDataUrl || downloadingPoster}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3 text-[12.5px] font-semibold text-white"
              >
                {downloadingPoster ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                Affiche PNG
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </>
  );
};
