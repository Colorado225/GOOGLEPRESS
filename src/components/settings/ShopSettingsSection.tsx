import React, { useState } from 'react';
import { Copy, ImagePlus, MessageCircle, Trash2 } from 'lucide-react';
import { SegmentedControl } from '../common/SegmentedControl';
import { MAX_LOGO_FILE_BYTES } from '../../lib/shopIdentity';

type ShopSubTab = 'identity' | 'ticket' | 'contact';

export interface ShopSettingsSectionProps {
  shopName: string;
  onShopNameChange: (value: string) => void;
  currency: string;
  shopTagline: string;
  onShopTaglineChange: (value: string) => void;
  ticketHeader: string;
  onTicketHeaderChange: (value: string) => void;
  ticketFooter: string;
  onTicketFooterChange: (value: string) => void;
  shopPhone: string;
  onShopPhoneChange: (value: string) => void;
  shopEmail: string;
  onShopEmailChange: (value: string) => void;
  shopCity: string;
  onShopCityChange: (value: string) => void;
  shopAddress: string;
  onShopAddressChange: (value: string) => void;
  openingHours: string;
  onOpeningHoursChange: (value: string) => void;
  logoDataUrl: string | null;
  logoBusy: boolean;
  logoError: string | null;
  logoInputRef: React.RefObject<HTMLInputElement | null>;
  initials: string;
  onLogoSelected: (file: File | null) => void;
  onRemoveLogo: () => void;
  onNotify: (message: string) => void;
}

function buildWhatsAppLink(phone: string, shopName: string): string | null {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length < 8) return null;
  const text = encodeURIComponent(
    `Bonjour${shopName.trim() ? ` ${shopName.trim()}` : ''}, ceci est un test de lien WhatsApp.`
  );
  return `https://wa.me/${digits}?text=${text}`;
}

export const ShopSettingsSection: React.FC<ShopSettingsSectionProps> = ({
  shopName,
  onShopNameChange,
  currency,
  shopTagline,
  onShopTaglineChange,
  ticketHeader,
  onTicketHeaderChange,
  ticketFooter,
  onTicketFooterChange,
  shopPhone,
  onShopPhoneChange,
  shopEmail,
  onShopEmailChange,
  shopCity,
  onShopCityChange,
  shopAddress,
  onShopAddressChange,
  openingHours,
  onOpeningHoursChange,
  logoDataUrl,
  logoBusy,
  logoError,
  logoInputRef,
  initials,
  onLogoSelected,
  onRemoveLogo,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<ShopSubTab>('identity');
  const waLink = buildWhatsAppLink(shopPhone, shopName);
  const fullAddress = [shopAddress.trim(), shopCity.trim()].filter(Boolean).join(', ');

  const copyPhone = async () => {
    if (!shopPhone.trim()) return;
    try {
      await navigator.clipboard.writeText(shopPhone.trim());
      onNotify('Numéro copié.');
    } catch {
      onNotify('Copie impossible sur cet appareil.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-[19px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Boutique
          </h2>
          <p className="truncate text-[12.5px] text-zinc-500 dark:text-zinc-400">
            {shopName.trim() || 'Nom à définir'}
            {shopCity.trim() ? ` · ${shopCity.trim()}` : ''}
            {shopPhone.trim() ? ` · ${shopPhone.trim()}` : ''}
          </p>
        </div>

        <SegmentedControl<ShopSubTab>
          ariaLabel="Sections boutique"
          options={[
            { id: 'identity', label: 'Identité' },
            { id: 'ticket', label: 'Ticket' },
            { id: 'contact', label: 'Contact' },
          ]}
          value={subTab}
          onChange={setSubTab}
          tone="blue"
          className="w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none justify-center"
        />
      </div>

      {subTab === 'identity' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt={`Logo ${shopName.trim() || 'pressing'}`}
                  className="h-full w-full object-contain p-1"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center rounded-xl bg-blue-600 text-[18px] font-bold text-white">
                  {initials}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">Logo</p>
              <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-zinc-400">
                PNG, JPEG ou WebP · {Math.round(MAX_LOGO_FILE_BYTES / (1024 * 1024))} Mo max
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  id="shop-logo-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(event) => onLogoSelected(event.target.files?.[0] ?? null)}
                />
                <label
                  htmlFor="shop-logo-input"
                  aria-disabled={logoBusy}
                  className={`inline-flex min-h-11 sm:min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-blue-700 ${
                    logoBusy ? 'pointer-events-none opacity-60' : ''
                  }`}
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  {logoBusy ? 'Envoi…' : logoDataUrl ? 'Changer' : 'Ajouter un logo'}
                </label>

                {logoDataUrl && !logoBusy && (
                  <button
                    type="button"
                    onClick={onRemoveLogo}
                    className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 text-[12.5px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Retirer
                  </button>
                )}
              </div>

              {logoError && (
                <p role="alert" className="mt-1.5 text-[12px] font-medium text-red-600 dark:text-red-400">
                  {logoError}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="settings-shop-name" className="pos-field-label">
                Nom de l’établissement
              </label>
              <input
                id="settings-shop-name"
                type="text"
                value={shopName}
                onChange={(e) => onShopNameChange(e.target.value)}
                className="pos-field"
                placeholder="Ex. Pressing Azur"
              />
            </div>
            <div>
              <label htmlFor="settings-shop-currency" className="pos-field-label">
                Monnaie
              </label>
              <input
                id="settings-shop-currency"
                type="text"
                disabled
                value={currency}
                className="pos-field font-semibold"
              />
            </div>
          </div>

          <div>
            <label htmlFor="settings-opening-hours" className="pos-field-label">
              Horaires d’ouverture
            </label>
            <input
              id="settings-opening-hours"
              type="text"
              value={openingHours}
              onChange={(e) => onOpeningHoursChange(e.target.value)}
              className="pos-field"
              placeholder="Ex. Lun–Sam · 08:00–19:00"
            />
          </div>
        </div>
      )}

      {subTab === 'ticket' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          <div className="grid grid-cols-1 gap-3.5">
            <div>
              <label htmlFor="settings-shop-tagline" className="pos-field-label">
                Slogan / sous-titre
              </label>
              <input
                id="settings-shop-tagline"
                type="text"
                value={shopTagline}
                onChange={(e) => onShopTaglineChange(e.target.value)}
                className="pos-field"
                placeholder="Ex. Pressing & Blanchisserie — Haute qualité"
              />
            </div>

            <div>
              <label htmlFor="settings-ticket-header" className="pos-field-label">
                En-tête légal ou mention (optionnel)
              </label>
              <textarea
                id="settings-ticket-header"
                rows={2}
                value={ticketHeader}
                onChange={(e) => onTicketHeaderChange(e.target.value)}
                className="pos-field resize-none py-2.5"
                placeholder="Ex. RCCM CI-ABJ-2025-A-1234 · CC 1234567 A"
              />
            </div>

            <div>
              <label htmlFor="settings-ticket-footer" className="pos-field-label">
                Note en bas du ticket (optionnel)
              </label>
              <textarea
                id="settings-ticket-footer"
                rows={2}
                value={ticketFooter}
                onChange={(e) => onTicketFooterChange(e.target.value)}
                className="pos-field resize-none py-2.5"
                placeholder="Ex. Les vêtements non retirés sous 30 jours ne sont plus garantis."
              />
            </div>
          </div>

          <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-4 text-center font-mono text-[11px] leading-snug text-zinc-700 dark:text-zinc-300">
            <p className="text-[10px] font-sans font-bold uppercase tracking-wider text-zinc-400 mb-2">
              Aperçu de l’en-tête
            </p>
            {logoDataUrl ? (
              <img
                src={logoDataUrl}
                alt=""
                className="mx-auto mb-1.5 h-8 w-8 rounded object-contain"
              />
            ) : (
              <div className="mx-auto mb-1.5 flex h-7 w-7 items-center justify-center rounded bg-zinc-900 text-[11px] font-sans font-black text-white dark:bg-zinc-100 dark:text-zinc-900">
                {initials}
              </div>
            )}
            <p className="font-sans text-[14px] font-black text-zinc-950 dark:text-zinc-50">
              {(shopName.trim() || 'MON PRESSING').toUpperCase()}
            </p>
            {shopTagline.trim() && <p className="mt-0.5">{shopTagline.trim()}</p>}
            {ticketHeader.trim() && (
              <p className="mt-0.5 whitespace-pre-line text-[10px] text-zinc-500 dark:text-zinc-400">
                {ticketHeader.trim()}
              </p>
            )}
            {fullAddress && <p className="mt-1">{fullAddress}</p>}
            {shopPhone.trim() && <p>Tél : {shopPhone.trim()}</p>}
            {openingHours.trim() && <p className="text-[10px] text-zinc-500 dark:text-zinc-400">{openingHours.trim()}</p>}
            {ticketFooter.trim() && (
              <p className="mt-2 pt-2 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-[10px] text-zinc-500 dark:text-zinc-400 whitespace-pre-line">
                {ticketFooter.trim()}
              </p>
            )}
          </div>
        </div>
      )}

      {subTab === 'contact' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="settings-shop-phone" className="pos-field-label">
                Téléphone / WhatsApp
              </label>
              <input
                id="settings-shop-phone"
                type="tel"
                inputMode="tel"
                value={shopPhone}
                onChange={(e) => onShopPhoneChange(e.target.value)}
                className="pos-field tabular-nums"
                placeholder="+225 07 00 00 00 00"
              />
            </div>
            <div>
              <label htmlFor="settings-shop-email" className="pos-field-label">
                E-mail (optionnel)
              </label>
              <input
                id="settings-shop-email"
                type="email"
                inputMode="email"
                value={shopEmail}
                onChange={(e) => onShopEmailChange(e.target.value)}
                className="pos-field"
                placeholder="contact@monpressing.ci"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="settings-shop-city" className="pos-field-label">
                Ville / Commune
              </label>
              <input
                id="settings-shop-city"
                type="text"
                value={shopCity}
                onChange={(e) => onShopCityChange(e.target.value)}
                className="pos-field"
                placeholder="Ex. Abidjan"
              />
            </div>
            <div>
              <label htmlFor="settings-shop-address" className="pos-field-label">
                Adresse complète
              </label>
              <input
                id="settings-shop-address"
                type="text"
                value={shopAddress}
                onChange={(e) => onShopAddressChange(e.target.value)}
                className="pos-field"
                placeholder="Quartier, rue, repère"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            {waLink ? (
              <a
                href={waLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-blue-700"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Tester WhatsApp
              </a>
            ) : (
              <span className="text-[12px] text-zinc-500 dark:text-zinc-400">
                Ajoutez un numéro complet pour tester WhatsApp.
              </span>
            )}

            {shopPhone.trim() && (
              <button
                type="button"
                onClick={() => void copyPhone()}
                className="inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 text-[12.5px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                Copier le numéro
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
