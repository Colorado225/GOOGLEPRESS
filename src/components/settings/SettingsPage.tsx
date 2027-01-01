import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, type SettingsTab } from '../../context/AppContext';
import {
  Archive,
  ArrowLeft,
  Building2,
  Crown,
  LifeBuoy,
  RotateCcw,
  Save,
  Shirt,
  Sliders,
  Truck,
} from 'lucide-react';
import { Tabs } from '../common/Tabs';
import { PrestationsSettingsSection } from './PrestationsSettingsSection';
import { ShopSettingsSection } from './ShopSettingsSection';
import { LogisticsSettingsSection } from './LogisticsSettingsSection';
import { StorageSettingsSection } from './StorageSettingsSection';
import { DevicesSettingsSection } from './DevicesSettingsSection';
import { fileToLogoDataUrl } from '../../lib/imageDownscale';
import { getBrandInitials, resolveShopDisplayName } from '../../lib/shopIdentity';
import { SettingsSyncStatus } from './SettingsSyncStatus';
import { SubscriptionSection } from './SubscriptionSection';
import { TenantSupportSection } from './TenantSupportSection';
import { isFeatureIncluded } from '../../lib/planAccess';
import { DEFAULT_COURIER_SCHEDULE } from '../../lib/shopSettings';
import type { CourierSchedule, DeliveryZone } from '../../types';

export const SettingsPage: React.FC<{ initialTab?: SettingsTab }> = ({ initialTab = 'shop' }) => {
  const {
    setActiveScreen,
    showToast,
    shopSettings,
    updateShopSettings,
    workspace,
    orders,
    storageLocations,
    logisticsTasks,
    setStorageLocationActive,
    openStorageLocationsConfig,
    settingsTabRequest,
    clearSettingsTabRequest,
    effectivePlanId,
    subscriptionModules,
  } = useApp();

  const canUseDeliveryTracking = isFeatureIncluded(effectivePlanId, 'deliveryTracking', subscriptionModules);
  const canUseDeliveryProof = isFeatureIncluded(effectivePlanId, 'deliveryProof', subscriptionModules);

  const [shopName, setShopName] = useState(shopSettings.name);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(shopSettings.logoDataUrl);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [shopTagline, setShopTagline] = useState(shopSettings.tagline);
  const [ticketHeader, setTicketHeader] = useState(shopSettings.ticketHeader ?? '');
  const [ticketFooter, setTicketFooter] = useState(shopSettings.ticketFooter ?? '');
  const [shopAddress, setShopAddress] = useState(shopSettings.address);
  const [shopCity, setShopCity] = useState(shopSettings.city ?? '');
  const [shopEmail, setShopEmail] = useState(shopSettings.email ?? '');
  const [openingHours, setOpeningHours] = useState(shopSettings.openingHours ?? '');
  const [shopPhone, setShopPhone] = useState(shopSettings.phone);
  const [currency] = useState(shopSettings.currency);
  const [enableSms, setEnableSms] = useState(shopSettings.enableSms);
  const [enableThermalPrinter, setEnableThermalPrinter] = useState(shopSettings.enableThermalPrinter);
  const [pickupFeeInput, setPickupFeeInput] = useState(String(shopSettings.pickupFee));
  const [deliveryFeeInput, setDeliveryFeeInput] = useState(String(shopSettings.deliveryFee));
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>(shopSettings.deliveryZones ?? []);
  const [courierSchedule, setCourierSchedule] = useState<CourierSchedule>(
    shopSettings.courierSchedule ?? DEFAULT_COURIER_SCHEDULE
  );
  const [requireProofPhoto, setRequireProofPhoto] = useState(shopSettings.deliveryProof.requirePhoto);
  const [requireProofSignature, setRequireProofSignature] = useState(shopSettings.deliveryProof.requireSignature);
  const [requireProofCode, setRequireProofCode] = useState(shopSettings.deliveryProof.requireCode);
  const [gpsEnabled, setGpsEnabled] = useState(shopSettings.deliveryGps.enabled);
  const [gpsTrackPositions, setGpsTrackPositions] = useState(shopSettings.deliveryGps.trackPositions);
  const [gpsSpeedInput, setGpsSpeedInput] = useState(String(shopSettings.deliveryGps.avgSpeedKmh));
  const [gpsDetourInput, setGpsDetourInput] = useState(String(shopSettings.deliveryGps.detourFactor));
  const [gpsMaxAgeInput, setGpsMaxAgeInput] = useState(String(shopSettings.deliveryGps.maxAgeSeconds));
  const [storageAssignmentRequired, setStorageAssignmentRequired] = useState(
    shopSettings.storageAssignmentRequired
  );
  const [storageCapacityMode, setStorageCapacityMode] = useState<'flexible' | 'strict'>(
    shopSettings.storageAllowCapacityOverflow ? 'flexible' : 'strict'
  );
  const [storageSuggestionsEnabled, setStorageSuggestionsEnabled] = useState(
    shopSettings.storageSuggestionsEnabled
  );
  const [storageDefaultCapacityInput, setStorageDefaultCapacityInput] = useState(
    String(shopSettings.storageDefaultCapacityPackages)
  );
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  useEffect(() => {
    if (!settingsTabRequest) return;
    setTab(settingsTabRequest);
    clearSettingsTabRequest();
  }, [clearSettingsTabRequest, settingsTabRequest]);

  const isDirty = useMemo(() => {
    const savedZones = JSON.stringify(shopSettings.deliveryZones ?? []);
    const savedSchedule = JSON.stringify(shopSettings.courierSchedule ?? DEFAULT_COURIER_SCHEDULE);
    return (
      shopName !== shopSettings.name ||
      shopTagline !== shopSettings.tagline ||
      ticketHeader !== (shopSettings.ticketHeader ?? '') ||
      ticketFooter !== (shopSettings.ticketFooter ?? '') ||
      shopAddress !== shopSettings.address ||
      shopCity !== (shopSettings.city ?? '') ||
      shopEmail !== (shopSettings.email ?? '') ||
      openingHours !== (shopSettings.openingHours ?? '') ||
      shopPhone !== shopSettings.phone ||
      enableSms !== shopSettings.enableSms ||
      enableThermalPrinter !== shopSettings.enableThermalPrinter ||
      pickupFeeInput !== String(shopSettings.pickupFee) ||
      deliveryFeeInput !== String(shopSettings.deliveryFee) ||
      JSON.stringify(deliveryZones) !== savedZones ||
      JSON.stringify(courierSchedule) !== savedSchedule ||
      requireProofPhoto !== shopSettings.deliveryProof.requirePhoto ||
      requireProofSignature !== shopSettings.deliveryProof.requireSignature ||
      requireProofCode !== shopSettings.deliveryProof.requireCode ||
      gpsEnabled !== shopSettings.deliveryGps.enabled ||
      gpsTrackPositions !== shopSettings.deliveryGps.trackPositions ||
      gpsSpeedInput !== String(shopSettings.deliveryGps.avgSpeedKmh) ||
      gpsDetourInput !== String(shopSettings.deliveryGps.detourFactor) ||
      gpsMaxAgeInput !== String(shopSettings.deliveryGps.maxAgeSeconds) ||
      storageAssignmentRequired !== shopSettings.storageAssignmentRequired ||
      (storageCapacityMode === 'flexible') !== shopSettings.storageAllowCapacityOverflow ||
      storageSuggestionsEnabled !== shopSettings.storageSuggestionsEnabled ||
      storageDefaultCapacityInput !== String(shopSettings.storageDefaultCapacityPackages)
    );
  }, [
    courierSchedule,
    deliveryFeeInput,
    deliveryZones,
    enableSms,
    enableThermalPrinter,
    gpsDetourInput,
    gpsEnabled,
    gpsMaxAgeInput,
    gpsSpeedInput,
    gpsTrackPositions,
    openingHours,
    pickupFeeInput,
    requireProofCode,
    requireProofPhoto,
    requireProofSignature,
    shopAddress,
    shopCity,
    shopEmail,
    shopName,
    shopPhone,
    shopSettings,
    shopTagline,
    storageAssignmentRequired,
    storageCapacityMode,
    storageDefaultCapacityInput,
    storageSuggestionsEnabled,
    ticketFooter,
    ticketHeader,
  ]);

  const resetDraft = () => {
    setShopName(shopSettings.name);
    setShopTagline(shopSettings.tagline);
    setTicketHeader(shopSettings.ticketHeader ?? '');
    setTicketFooter(shopSettings.ticketFooter ?? '');
    setShopAddress(shopSettings.address);
    setShopCity(shopSettings.city ?? '');
    setShopEmail(shopSettings.email ?? '');
    setOpeningHours(shopSettings.openingHours ?? '');
    setShopPhone(shopSettings.phone);
    setEnableSms(shopSettings.enableSms);
    setEnableThermalPrinter(shopSettings.enableThermalPrinter);
    setPickupFeeInput(String(shopSettings.pickupFee));
    setDeliveryFeeInput(String(shopSettings.deliveryFee));
    setDeliveryZones(shopSettings.deliveryZones ?? []);
    setCourierSchedule(shopSettings.courierSchedule ?? DEFAULT_COURIER_SCHEDULE);
    setRequireProofPhoto(shopSettings.deliveryProof.requirePhoto);
    setRequireProofSignature(shopSettings.deliveryProof.requireSignature);
    setRequireProofCode(shopSettings.deliveryProof.requireCode);
    setGpsEnabled(shopSettings.deliveryGps.enabled);
    setGpsTrackPositions(shopSettings.deliveryGps.trackPositions);
    setGpsSpeedInput(String(shopSettings.deliveryGps.avgSpeedKmh));
    setGpsDetourInput(String(shopSettings.deliveryGps.detourFactor));
    setGpsMaxAgeInput(String(shopSettings.deliveryGps.maxAgeSeconds));
    setStorageAssignmentRequired(shopSettings.storageAssignmentRequired);
    setStorageCapacityMode(shopSettings.storageAllowCapacityOverflow ? 'flexible' : 'strict');
    setStorageSuggestionsEnabled(shopSettings.storageSuggestionsEnabled);
    setStorageDefaultCapacityInput(String(shopSettings.storageDefaultCapacityPackages));
    showToast('Modifications annulées.');
  };

  const saveSettings = (openStorageManager = false): boolean => {
    if (!shopName.trim()) {
      showToast('Indiquez le nom du pressing.');
      setTab('shop');
      return false;
    }

    const pickupFee = Number(pickupFeeInput.replace(/\s/g, ''));
    const deliveryFee = Number(deliveryFeeInput.replace(/\s/g, ''));
    if (
      pickupFeeInput.trim() === '' ||
      deliveryFeeInput.trim() === '' ||
      !Number.isFinite(pickupFee) ||
      !Number.isFinite(deliveryFee) ||
      pickupFee < 0 ||
      deliveryFee < 0
    ) {
      showToast('Frais invalides (0 = gratuit).');
      setTab('logistics');
      return false;
    }

    const gpsSpeed = Number(gpsSpeedInput.replace(',', '.'));
    const gpsDetour = Number(gpsDetourInput.replace(',', '.'));
    const gpsMaxAge = Number(gpsMaxAgeInput);
    if (
      gpsSpeedInput.trim() === '' ||
      gpsDetourInput.trim() === '' ||
      gpsMaxAgeInput.trim() === '' ||
      !Number.isFinite(gpsSpeed) ||
      gpsSpeed < 5 ||
      gpsSpeed > 60 ||
      !Number.isFinite(gpsDetour) ||
      gpsDetour < 1 ||
      gpsDetour > 2.5 ||
      !Number.isInteger(gpsMaxAge) ||
      gpsMaxAge < 30 ||
      gpsMaxAge > 3600
    ) {
      showToast('Réglages carte invalides.');
      setTab('logistics');
      return false;
    }

    const storageDefaultCapacityPackages = Number(storageDefaultCapacityInput);
    if (
      storageDefaultCapacityInput.trim() === '' ||
      !Number.isInteger(storageDefaultCapacityPackages) ||
      storageDefaultCapacityPackages < 1 ||
      storageDefaultCapacityPackages > 999
    ) {
      showToast('Capacité entre 1 et 999 paquets.');
      setTab('storage');
      return false;
    }

    updateShopSettings({
      name: shopName.trim(),
      logoDataUrl,
      tagline: shopTagline.trim(),
      ticketHeader: ticketHeader.trim(),
      ticketFooter: ticketFooter.trim(),
      address: shopAddress.trim(),
      city: shopCity.trim(),
      email: shopEmail.trim(),
      openingHours: openingHours.trim(),
      phone: shopPhone.trim(),
      currency,
      enableSms,
      enableThermalPrinter,
      pickupFee,
      deliveryFee,
      deliveryZones,
      courierSchedule,
      deliveryProof: {
        requirePhoto: requireProofPhoto,
        requireSignature: requireProofSignature,
        requireCode: requireProofCode,
      },
      deliveryGps: {
        enabled: gpsEnabled,
        trackPositions: gpsTrackPositions,
        avgSpeedKmh: gpsSpeed,
        detourFactor: gpsDetour,
        maxAgeSeconds: gpsMaxAge,
      },
      storageAssignmentRequired,
      storageAllowCapacityOverflow: storageCapacityMode === 'flexible',
      storageSuggestionsEnabled,
      storageDefaultCapacityPackages,
      blanchisserie: shopSettings.blanchisserie,
      pressing: shopSettings.pressing,
      customGarments: shopSettings.customGarments,
      catalogOverrides: shopSettings.catalogOverrides,
    });
    setPickupFeeInput(String(Math.round(pickupFee)));
    setDeliveryFeeInput(String(Math.round(deliveryFee)));
    setGpsSpeedInput(String(gpsSpeed));
    setGpsDetourInput(String(gpsDetour));
    setGpsMaxAgeInput(String(gpsMaxAge));
    setStorageDefaultCapacityInput(String(storageDefaultCapacityPackages));

    if (openStorageManager) {
      openStorageLocationsConfig();
    } else {
      showToast('✓ Enregistré');
    }
    return true;
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveSettings(false);
  };

  const handleLogoSelected = async (file: File | null) => {
    if (!file) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      const dataUrl = await fileToLogoDataUrl(file);
      setLogoDataUrl(dataUrl);
      updateShopSettings({ ...shopSettings, logoDataUrl: dataUrl });
      showToast('✓ Logo mis à jour');
    } catch (error) {
      setLogoError(error instanceof Error ? error.message : 'Logo refusé.');
    } finally {
      setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const removeLogo = () => {
    setLogoError(null);
    setLogoDataUrl(null);
    updateShopSettings({ ...shopSettings, logoDataUrl: null });
    showToast('Logo retiré.');
  };

  const tabSubtitle: Record<SettingsTab, string> = {
    shop: 'Établissement, logo, ticket et coordonnées',
    services: 'Services, qualités, prix et catalogue',
    logistics: 'Tarifs, zones, horaires, preuves et carte',
    storage: 'Règles et casiers',
    devices: 'Imprimante et messages clients',
    subscription: 'Formule et modules actifs',
    support: 'Assistance du pressing',
  };

  const showSaveBar = tab !== 'services' && tab !== 'subscription' && tab !== 'support';

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 py-4 sm:py-6">
      <div className="flex items-start gap-2.5 mb-4 sm:mb-5">
        <button
          type="button"
          onClick={() => setActiveScreen('dashboard')}
          className="flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5 transition-colors"
          aria-label="Retour"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="font-display text-[22px] sm:text-[26px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
            Réglages
          </h1>
          <p className="text-[12.5px] sm:text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
            {tabSubtitle[tab]}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className={`space-y-4 ${tab === 'services' ? 'max-w-5xl' : 'max-w-2xl'} ${
          showSaveBar ? 'pb-24 sm:pb-0' : ''
        }`}
      >
        <Tabs
          ariaLabel="Catégories de réglages"
          activeId={tab}
          onChange={setTab}
          tabs={[
            { id: 'shop', label: 'Boutique', icon: <Building2 className="w-4 h-4" aria-hidden="true" /> },
            { id: 'services', label: 'Prestations', icon: <Shirt className="w-4 h-4" aria-hidden="true" /> },
            { id: 'logistics', label: 'Livraison', icon: <Truck className="w-4 h-4" aria-hidden="true" /> },
            { id: 'storage', label: 'Rangement', icon: <Archive className="w-4 h-4" aria-hidden="true" /> },
            { id: 'devices', label: 'Appareils', icon: <Sliders className="w-4 h-4" aria-hidden="true" /> },
            { id: 'subscription', label: 'Formule', icon: <Crown className="w-4 h-4" aria-hidden="true" /> },
            { id: 'support', label: 'Aide', icon: <LifeBuoy className="w-4 h-4" aria-hidden="true" /> },
          ]}
        />

        {tab === 'shop' && (
          <ShopSettingsSection
            shopName={shopName}
            onShopNameChange={setShopName}
            currency={currency}
            shopTagline={shopTagline}
            onShopTaglineChange={setShopTagline}
            ticketHeader={ticketHeader}
            onTicketHeaderChange={setTicketHeader}
            ticketFooter={ticketFooter}
            onTicketFooterChange={setTicketFooter}
            shopPhone={shopPhone}
            onShopPhoneChange={setShopPhone}
            shopEmail={shopEmail}
            onShopEmailChange={setShopEmail}
            shopCity={shopCity}
            onShopCityChange={setShopCity}
            shopAddress={shopAddress}
            onShopAddressChange={setShopAddress}
            openingHours={openingHours}
            onOpeningHoursChange={setOpeningHours}
            logoDataUrl={logoDataUrl}
            logoBusy={logoBusy}
            logoError={logoError}
            logoInputRef={logoInputRef}
            initials={getBrandInitials(resolveShopDisplayName(shopSettings, workspace))}
            onLogoSelected={(file) => void handleLogoSelected(file)}
            onRemoveLogo={removeLogo}
            onNotify={showToast}
          />
        )}

        {tab === 'services' && <PrestationsSettingsSection />}

        {tab === 'logistics' && (
          <LogisticsSettingsSection
            pickupFeeInput={pickupFeeInput}
            onPickupFeeChange={setPickupFeeInput}
            deliveryFeeInput={deliveryFeeInput}
            onDeliveryFeeChange={setDeliveryFeeInput}
            deliveryZones={deliveryZones}
            onDeliveryZonesChange={setDeliveryZones}
            courierSchedule={courierSchedule}
            onCourierScheduleChange={setCourierSchedule}
            canUseDeliveryProof={canUseDeliveryProof}
            requireProofPhoto={requireProofPhoto}
            onRequireProofPhotoChange={setRequireProofPhoto}
            requireProofSignature={requireProofSignature}
            onRequireProofSignatureChange={setRequireProofSignature}
            requireProofCode={requireProofCode}
            onRequireProofCodeChange={setRequireProofCode}
            canUseDeliveryTracking={canUseDeliveryTracking}
            gpsEnabled={gpsEnabled}
            onGpsEnabledChange={setGpsEnabled}
            gpsTrackPositions={gpsTrackPositions}
            onGpsTrackPositionsChange={setGpsTrackPositions}
            gpsSpeedInput={gpsSpeedInput}
            onGpsSpeedChange={setGpsSpeedInput}
            gpsDetourInput={gpsDetourInput}
            onGpsDetourChange={setGpsDetourInput}
            gpsMaxAgeInput={gpsMaxAgeInput}
            onGpsMaxAgeChange={setGpsMaxAgeInput}
            onNotify={showToast}
          />
        )}

        {tab === 'storage' && (
          <StorageSettingsSection
            storageLocations={storageLocations}
            orders={orders}
            logisticsTasks={logisticsTasks}
            storageAssignmentRequired={storageAssignmentRequired}
            onStorageAssignmentRequiredChange={setStorageAssignmentRequired}
            storageSuggestionsEnabled={storageSuggestionsEnabled}
            onStorageSuggestionsEnabledChange={setStorageSuggestionsEnabled}
            storageCapacityMode={storageCapacityMode}
            onStorageCapacityModeChange={setStorageCapacityMode}
            storageDefaultCapacityInput={storageDefaultCapacityInput}
            onStorageDefaultCapacityChange={setStorageDefaultCapacityInput}
            onToggleLocationActive={setStorageLocationActive}
            onOpenStorageManager={() => saveSettings(true)}
          />
        )}

        {tab === 'devices' && (
          <DevicesSettingsSection
            shopName={shopName}
            shopPhone={shopPhone}
            enableThermalPrinter={enableThermalPrinter}
            onEnableThermalPrinterChange={setEnableThermalPrinter}
            enableSms={enableSms}
            onEnableSmsChange={setEnableSms}
            onNotify={showToast}
          />
        )}

        {tab === 'subscription' && <SubscriptionSection />}

        {tab === 'support' && <TenantSupportSection workspace={workspace} />}

        {showSaveBar && (
          <>
            {/* Bureau / tablette */}
            <div className="hidden sm:block space-y-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors inline-flex items-center gap-2"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  Enregistrer
                </button>
                {isDirty && (
                  <button
                    type="button"
                    onClick={resetDraft}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Annuler
                  </button>
                )}
              </div>
              <SettingsSyncStatus />
            </div>

            {/* Statut de sync visible au-dessus de la barre mobile */}
            <div className="sm:hidden">
              <SettingsSyncStatus />
            </div>

            {/* Barre fixe compacte mobile */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-3.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 sm:hidden">
              <div className="flex items-center justify-between gap-2.5">
                <p className="min-w-0 truncate text-[12px] font-semibold text-zinc-600 dark:text-zinc-300">
                  {isDirty ? 'Modifications non enregistrées' : 'Tout est à jour'}
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  {isDirty && (
                    <button
                      type="button"
                      onClick={resetDraft}
                      aria-label="Annuler les modifications"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="submit"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-bold text-white transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-400 dark:text-zinc-950"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    Enregistrer
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </form>
    </div>
  );
};
