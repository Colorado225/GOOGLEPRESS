import React, { useEffect, useState } from 'react';
import { Copy, Download, MessageCircle, Printer, Smartphone } from 'lucide-react';
import { canPromptInstall, isRunningStandalone, promptInstall, PWA_INSTALLABLE_EVENT } from '../../lib/pwa';

export interface DevicesSettingsSectionProps {
  shopName: string;
  shopPhone: string;
  enableThermalPrinter: boolean;
  onEnableThermalPrinterChange: (value: boolean) => void;
  enableSms: boolean;
  onEnableSmsChange: (value: boolean) => void;
  onNotify: (message: string) => void;
}

const InstallAppRow: React.FC = () => {
  const [installable, setInstallable] = useState(canPromptInstall());
  const [installed, setInstalled] = useState(isRunningStandalone());

  useEffect(() => {
    const sync = () => {
      setInstallable(canPromptInstall());
      setInstalled(isRunningStandalone());
    };
    window.addEventListener(PWA_INSTALLABLE_EVENT, sync);
    window.addEventListener('appinstalled', sync);
    return () => {
      window.removeEventListener(PWA_INSTALLABLE_EVENT, sync);
      window.removeEventListener('appinstalled', sync);
    };
  }, []);

  if (installed || !installable) return null;

  return (
    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
      <button
        type="button"
        onClick={() => void promptInstall()}
        className="inline-flex min-h-11 sm:min-h-10 items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
      >
        <Download className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        Installer sur l’appareil
      </button>
    </div>
  );
};

export const DevicesSettingsSection: React.FC<DevicesSettingsSectionProps> = ({
  shopName,
  shopPhone,
  enableThermalPrinter,
  onEnableThermalPrinterChange,
  enableSms,
  onEnableSmsChange,
  onNotify,
}) => {
  const labelShop = shopName.trim() || 'Votre pressing';
  const sampleMessage = `Bonjour, votre commande chez ${labelShop} est prête. Merci de passer la récupérer.`;
  const cleanDigits = shopPhone.replace(/[^\d]/g, '');
  const waHref =
    cleanDigits.length >= 8
      ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(sampleMessage)}`
      : null;

  const copySample = async () => {
    try {
      await navigator.clipboard.writeText(sampleMessage);
      onNotify('Modèle WhatsApp copié.');
    } catch {
      onNotify('Copie impossible sur cet appareil.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-[19px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
          Appareils
        </h2>
        <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">
          Ticket, messages clients et installation
        </p>
      </div>

      <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-3 text-[13px]">
        <label className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 border border-zinc-200 dark:border-zinc-700 rounded-xl cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
          <div className="flex items-center gap-3 min-w-0">
            <Printer className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
            <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
              Imprimante tickets
            </span>
          </div>
          <input
            type="checkbox"
            checked={enableThermalPrinter}
            onChange={(e) => onEnableThermalPrinterChange(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5 border border-zinc-200 dark:border-zinc-700 rounded-xl cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
          <div className="flex items-center gap-3 min-w-0">
            <Smartphone className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
            <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
              Messages clients (SMS / WhatsApp)
            </span>
          </div>
          <input
            type="checkbox"
            checked={enableSms}
            onChange={(e) => onEnableSmsChange(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-blue-600 cursor-pointer"
          />
        </label>

        {enableSms && (
          <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/70 p-3.5 space-y-2.5">
            <p className="text-[12px] font-semibold text-zinc-700 dark:text-zinc-200">
              Aperçu du rappel « Commande prête »
            </p>
            <p className="text-[12.5px] leading-relaxed text-zinc-600 dark:text-zinc-300">
              {sampleMessage}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copySample()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copier
              </button>
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Tester sur WhatsApp
                </a>
              )}
            </div>
          </div>
        )}

        <InstallAppRow />
      </div>
    </div>
  );
};
