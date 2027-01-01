import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LocateFixed,
  Minus,
  Plus,
  Shirt,
  Truck,
  XCircle,
} from 'lucide-react';
import { Badge } from '../common/DataTable';
import { loadPersistedState } from '../../lib/localPersistence';
import { listMyServiceCatalog, type RemoteCatalogItem } from '../../lib/supabaseCatalog';
import type { RemoteShop } from '../../lib/supabaseOrders';
import {
  cancelMyPickupRequest,
  createMyPickupDeclaration,
  listMyPickupRequests,
  readPickupDeclaredItems,
  type RemotePickupRequest,
} from '../../lib/supabaseCustomerServices';
import { ExactPositionError, getExactPosition } from '../../lib/exactPosition';
import { ACCURACY_WARNING_M, formatCoordinates } from '../../lib/geo';
import type { LinkedCustomer } from '../../lib/supabaseCustomer';
import type { LogisticsTimeSlot, PickupLocation, ShopSettings } from '../../types';
import {
  DEFAULT_SHOP_SETTINGS,
  SHOP_SETTINGS_STORAGE_KEY,
  mergeShopSettings,
} from '../../lib/shopSettings';
import {
  applyDeliveryZoneToAddress,
  getActiveDeliveryZones,
  getAvailableLogisticsSlots,
  getWeekdayLabelForDate,
  isCourierOperatingDate,
  matchDeliveryZoneByAddress,
} from '../../lib/logisticsOptions';

/**
 * Ramassage à domicile côté client — SANS prix.
 *
 * 1. Type de prestation (chips) puis vêtements par photo (grille du comptoir).
 * 2. Adresse (+ position GPS optionnelle). 3. Date et créneau.
 * 4. Récapitulatif puis envoi. Le pressing vérifie la demande et renvoie le
 * reçu par la messagerie interne : le client ne saisit et ne voit aucun montant.
 */

const PICKUP_STATUS_LABELS: Record<RemotePickupRequest['status'], string> = {
  pending: 'En attente de vérification',
  confirmed: 'Confirmée par le pressing',
  converted: 'Reçue au pressing',
  cancelled: 'Annulée',
  rejected: 'Non retenue',
};

const STEP_LABELS = ['Vos vêtements', 'Adresse', 'Date & créneau', 'Récapitulatif'];

interface PickupCartLine {
  catalogItemId: string;
  quantity: number;
}

const isoInDays = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
};

/** Libellé court du vêtement : le catalogue ajoute « — prestation » au nom. */
const garmentName = (item: RemoteCatalogItem): string => {
  const suffix = item.description ? ` — ${item.description}` : '';
  return suffix && item.name.endsWith(suffix) ? item.name.slice(0, -suffix.length) : item.name;
};

interface CustomerPickupPanelProps {
  links: Array<{ customer_id: string; organization_id: string }>;
  customers: LinkedCustomer[];
  shops: RemoteShop[];
  onRefresh: () => void;
}

export const CustomerPickupPanel: React.FC<CustomerPickupPanelProps> = ({
  links,
  customers,
  shops,
  onRefresh,
}) => {
  const [shopId, setShopId] = useState<string>('');
  const [catalog, setCatalog] = useState<RemoteCatalogItem[]>([]);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [serviceType, setServiceType] = useState<string>('');
  const [cart, setCart] = useState<PickupCartLine[]>([]);

  const [pickupStep, setPickupStep] = useState(1);
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupDetails, setPickupDetails] = useState('');
  const [pickupDate, setPickupDate] = useState(() => isoInDays(0));
  const [pickupSlot, setPickupSlot] = useState<LogisticsTimeSlot>('08:00-10:00');
  const [pickupBags, setPickupBags] = useState(1);
  const [pickupNotes, setPickupNotes] = useState('');
  const [pickupLocation, setPickupLocation] = useState<PickupLocation | null>(null);
  const [locatingExact, setLocatingExact] = useState(false);
  const [exactPositionError, setExactPositionError] = useState<string | null>(null);
  const [pickupBusy, setPickupBusy] = useState(false);
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [pickupSuccess, setPickupSuccess] = useState<RemotePickupRequest | null>(null);
  const pickupKeyRef = useRef<string>('');

  const [requests, setRequests] = useState<RemotePickupRequest[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const linkedCustomerIds = useMemo(() => new Set(links.map((link) => link.customer_id)), [links]);
  const linkedCustomers = useMemo(
    () => customers.filter((customer) => linkedCustomerIds.has(customer.id)),
    [customers, linkedCustomerIds]
  );
  const shopOptions = useMemo(() => {
    const orgIds = new Set(links.map((link) => link.organization_id));
    return shops.filter((shop) => orgIds.has(shop.organization_id));
  }, [links, shops]);

  const linkedCustomerForShop = useMemo(() => {
    if (!shopId) return null;
    const shop = shops.find((candidate) => candidate.id === shopId);
    if (!shop) return null;
    const link = links.find((candidate) => candidate.organization_id === shop.organization_id);
    if (!link) return null;
    return customers.find((customer) => customer.id === link.customer_id) ?? null;
  }, [customers, links, shopId, shops]);

  useEffect(() => {
    if (!shopId && shopOptions.length > 0) setShopId(shopOptions[0].id);
    if (shopId && !shopOptions.some((shop) => shop.id === shopId)) setShopId('');
  }, [shopId, shopOptions]);

  const loadCatalog = useCallback(async () => {
    if (!shopId) return;
    setCatalogBusy(true);
    setCatalogError(null);
    try {
      setCatalog(await listMyServiceCatalog(shopId));
    } catch (catalogErr: unknown) {
      setCatalog([]);
      setCatalogError(
        catalogErr instanceof Error
          ? catalogErr.message
          : 'Impossible de charger le catalogue de cette agence.'
      );
    } finally {
      setCatalogBusy(false);
    }
  }, [shopId]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const loadRequests = useCallback(async () => {
    try {
      setRequests(await listMyPickupRequests());
    } catch {
      setRequests([]);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  // Types de prestation disponibles = libellés de service du catalogue actif.
  const serviceTypes = useMemo(() => {
    const labels = new Set<string>();
    for (const item of catalog) labels.add(item.description ?? 'Prestation');
    return Array.from(labels);
  }, [catalog]);

  useEffect(() => {
    if (serviceTypes.length === 0) {
      if (serviceType) setServiceType('');
      return;
    }
    if (!serviceType || !serviceTypes.includes(serviceType)) setServiceType(serviceTypes[0]);
  }, [serviceType, serviceTypes]);

  const garmentsOfType = useMemo(
    () => catalog.filter((item) => (item.description ?? 'Prestation') === serviceType),
    [catalog, serviceType]
  );

  const catalogById = useMemo(() => new Map(catalog.map((item) => [item.id, item])), [catalog]);

  const cartItemCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart]
  );

  const localShopSettings = useMemo(() => {
    const saved = loadPersistedState<Partial<ShopSettings> | null>(
      SHOP_SETTINGS_STORAGE_KEY,
      null
    );
    return mergeShopSettings(DEFAULT_SHOP_SETTINGS, saved);
  }, []);
  const activeDeliveryZones = useMemo(
    () => getActiveDeliveryZones(localShopSettings),
    [localShopSettings]
  );
  const availableSlots = useMemo(
    () => getAvailableLogisticsSlots(localShopSettings),
    [localShopSettings]
  );
  const matchedZone = useMemo(
    () => matchDeliveryZoneByAddress(localShopSettings, pickupAddress),
    [localShopSettings, pickupAddress]
  );
  const isPickupOperatingDay = useMemo(
    () => isCourierOperatingDate(pickupDate, localShopSettings),
    [localShopSettings, pickupDate]
  );
  const pickupDayName = useMemo(() => getWeekdayLabelForDate(pickupDate), [pickupDate]);

  useEffect(() => {
    if (availableSlots.length === 0) return;
    if (!availableSlots.some((slot) => slot.id === pickupSlot)) {
      setPickupSlot(availableSlots[0].id);
    }
  }, [availableSlots, pickupSlot]);

  const setQuantity = (catalogItemId: string, quantity: number) => {
    setPickupError(null);
    setCart((current) => {
      if (quantity <= 0) return current.filter((line) => line.catalogItemId !== catalogItemId);
      const normalized = Math.min(99, Math.round(quantity));
      const exists = current.some((line) => line.catalogItemId === catalogItemId);
      if (!exists) return [...current, { catalogItemId, quantity: normalized }];
      return current.map((line) =>
        line.catalogItemId === catalogItemId ? { ...line, quantity: normalized } : line
      );
    });
  };

  const quantityOf = (catalogItemId: string): number =>
    cart.find((line) => line.catalogItemId === catalogItemId)?.quantity ?? 0;

  const handleUseExactPosition = async () => {
    if (locatingExact) return;
    setLocatingExact(true);
    setExactPositionError(null);
    try {
      const position = await getExactPosition();
      setPickupLocation({
        latitude: position.lat,
        longitude: position.lng,
        accuracyM: position.accuracyM ?? null,
        source: 'device',
        capturedAt: new Date().toISOString(),
      });
    } catch (locateError: unknown) {
      setExactPositionError(
        locateError instanceof ExactPositionError
          ? locateError.message
          : 'Impossible d’obtenir votre position exacte. Réessayez ou saisissez votre adresse à la main.'
      );
    } finally {
      setLocatingExact(false);
    }
  };

  /** Validation d'une étape : false et message si l'étape est incomplète. */
  const validatePickupStep = (step: number): boolean => {
    setPickupError(null);
    if (step === 1 && cart.length === 0) {
      setPickupError('Sélectionnez au moins un vêtement à confier au coursier.');
      return false;
    }
    if (step === 2 && pickupAddress.trim().length < 5) {
      setPickupError('Indiquez l’adresse de ramassage (rue, quartier, repère…).');
      return false;
    }
    if (step === 3) {
      const todayIso = isoInDays(0);
      if (!pickupDate || pickupDate < todayIso) {
        setPickupError('Choisissez une date de ramassage valide, aujourd’hui ou plus tard.');
        return false;
      }
      if (!isPickupOperatingDay) {
        setPickupError(`Pas de tournée le ${pickupDayName}. Choisissez un jour de ramassage actif.`);
        return false;
      }
      if (!availableSlots.some((slot) => slot.id === pickupSlot)) {
        setPickupError('Choisissez un créneau de ramassage selon les horaires des coursiers.');
        return false;
      }
    }
    return true;
  };

  const goToPickupStep = (step: number) => {
    if (step > pickupStep && !validatePickupStep(pickupStep)) return;
    setPickupError(null);
    setPickupStep(Math.min(4, Math.max(1, step)));
  };

  const handleCreatePickup = async () => {
    if (pickupBusy) return;
    setPickupError(null);
    if (!shopId || !linkedCustomerForShop) {
      setPickupError('Votre fiche n’est pas encore rattachée à cette agence.');
      return;
    }
    for (const step of [1, 2, 3]) {
      if (!validatePickupStep(step)) {
        setPickupStep(step);
        return;
      }
    }
    if (!pickupKeyRef.current) {
      pickupKeyRef.current = `pickup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    setPickupBusy(true);
    try {
      const created = await createMyPickupDeclaration({
        shopId,
        customerId: linkedCustomerForShop.id,
        items: cart.map((line) => ({ catalogItemId: line.catalogItemId, quantity: line.quantity })),
        address: pickupAddress.trim(),
        addressDetails: pickupDetails.trim() || null,
        requestedDate: pickupDate,
        requestedTimeSlot: pickupSlot,
        estimatedBags: pickupBags,
        instructions: pickupNotes.trim() || null,
        location: pickupLocation,
        idempotencyKey: pickupKeyRef.current,
      });
      pickupKeyRef.current = '';
      setPickupSuccess(created);
      setPickupStep(1);
      setCart([]);
      setPickupLocation(null);
      setExactPositionError(null);
      setPickupDetails('');
      setPickupNotes('');
      await loadRequests();
      onRefresh();
    } catch (pickupErr: unknown) {
      setPickupError(
        pickupErr instanceof Error ? pickupErr.message : 'La demande de ramassage a échoué.'
      );
    } finally {
      setPickupBusy(false);
    }
  };

  const handleCancelPickup = async (requestId: string) => {
    if (cancellingId) return;
    setCancellingId(requestId);
    setPickupError(null);
    try {
      await cancelMyPickupRequest(requestId);
      await loadRequests();
      onRefresh();
    } catch (cancelErr: unknown) {
      setPickupError(cancelErr instanceof Error ? cancelErr.message : 'Annulation impossible.');
    } finally {
      setCancellingId(null);
    }
  };

  if (linkedCustomers.length === 0) return null;

  const fieldClassName =
    'h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/25 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500';
  const labelClassName = 'mb-1.5 block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300';
  const chipClassName = (selected: boolean) =>
    `min-h-[36px] rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
      selected
        ? 'bg-blue-600 text-white dark:bg-blue-500'
        : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300'
    }`;

  const pickupErrorBox = pickupError ? (
    <p
      role="alert"
      className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-[12.5px] font-medium text-red-800 dark:bg-red-950/40 dark:text-red-200"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {pickupError}
    </p>
  ) : null;

  const renderGarmentGrid = () => {
    if (catalogBusy) {
      return (
        <p className="mt-3 flex items-center gap-2 text-[12.5px] text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Chargement du catalogue…
        </p>
      );
    }
    if (catalogError) {
      return (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          {catalogError}
        </p>
      );
    }
    if (garmentsOfType.length === 0) {
      return (
        <p className="mt-3 text-[12.5px] text-zinc-500 dark:text-zinc-400">
          Aucun vêtement disponible pour cette agence.
        </p>
      );
    }
    return (
      <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5" aria-label="Vêtements par photo">
        {garmentsOfType.map((item) => {
          const qty = quantityOf(item.id);
          return (
            <li
              key={item.id}
              className={`flex flex-col overflow-hidden rounded-xl border bg-white dark:bg-zinc-900 ${
                qty > 0 ? 'border-blue-500 ring-1 ring-blue-500' : 'border-zinc-200 dark:border-zinc-700'
              }`}
            >
              <button
                type="button"
                onClick={() => setQuantity(item.id, qty + 1)}
                aria-label={`Ajouter ${garmentName(item)}`}
                className="flex aspect-square w-full items-center justify-center bg-zinc-100 dark:bg-zinc-800"
              >
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <Shirt className="h-7 w-7 text-zinc-400" aria-hidden="true" />
                )}
              </button>
              <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                <span className="min-w-0 truncate text-[11px] font-semibold text-zinc-800 dark:text-zinc-100">
                  {garmentName(item)}
                </span>
                {qty > 0 && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, qty - 1)}
                      aria-label={`Retirer ${garmentName(item)}`}
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-300 text-zinc-700 dark:border-zinc-600 dark:text-zinc-200"
                    >
                      <Minus className="h-3 w-3" aria-hidden="true" />
                    </button>
                    <span className="w-5 text-center text-[12px] font-black tabular-nums">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQuantity(item.id, qty + 1)}
                      aria-label={`Ajouter une pièce ${garmentName(item)}`}
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-zinc-300 text-zinc-700 dark:border-zinc-600 dark:text-zinc-200"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="flex items-center gap-2 text-[15.5px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
        <Truck className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        Demander un ramassage
      </h2>
      <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
        Indiquez vos vêtements en photo et le type de prestation. Aucun montant n’est demandé : le
        pressing vérifie la demande et vous envoie le reçu dans la messagerie.
      </p>

      <div className="mt-4">
        <label htmlFor="customer-pickup-shop" className={labelClassName}>
          Agence
        </label>
        <select
          id="customer-pickup-shop"
          value={shopId}
          onChange={(event) => {
            setShopId(event.target.value);
            setCart([]);
            setServiceType('');
            setCatalogError(null);
          }}
          className={fieldClassName}
          disabled={shopOptions.length <= 1}
        >
          {shopOptions.map((shop) => (
            <option key={shop.id} value={shop.id}>
              {shop.name}
            </option>
          ))}
        </select>
      </div>

      {pickupSuccess ? (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 dark:border-emerald-800 dark:bg-emerald-950/40">
          <p className="flex items-center gap-2 text-[14px] font-black text-emerald-900 dark:text-emerald-100">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            Demande envoyée au pressing
          </p>
          <p className="mt-2 text-[12.5px] leading-relaxed text-emerald-900 dark:text-emerald-100">
            Ramassage le {pickupSuccess.requested_date} · {pickupSuccess.requested_time_slot}. Le
            pressing vérifie vos vêtements et vous envoie le reçu dans la messagerie.
          </p>
          <button
            type="button"
            onClick={() => {
              setPickupSuccess(null);
              setPickupStep(1);
              setPickupError(null);
            }}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-bold text-white transition hover:bg-emerald-700 dark:bg-emerald-500 dark:text-zinc-950"
          >
            Faire une nouvelle demande
          </button>
        </div>
      ) : (
        <div className="mt-4">
          <ol className="flex flex-wrap items-center gap-1.5" aria-label="Étapes de la demande de ramassage">
            {STEP_LABELS.map((label, index) => {
              const stepNumber = index + 1;
              const isCurrent = pickupStep === stepNumber;
              const isDone = pickupStep > stepNumber;
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => goToPickupStep(stepNumber)}
                    aria-current={isCurrent ? 'step' : undefined}
                    className={`rounded-full px-2.5 py-1 text-[11.5px] font-bold transition ${
                      isCurrent
                        ? 'bg-blue-600 text-white dark:bg-blue-500'
                        : isDone
                          ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200'
                          : 'bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {stepNumber}. {label}
                  </button>
                </li>
              );
            })}
          </ol>

          {pickupStep === 1 && (
            <div className="mt-4">
              {serviceTypes.length > 0 && (
                <>
                  <span className={labelClassName}>Type de prestation</span>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type de prestation">
                    {serviceTypes.map((type) => (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={serviceType === type}
                        onClick={() => setServiceType(type)}
                        className={chipClassName(serviceType === type)}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {renderGarmentGrid()}
              <p className="mt-3 text-[12px] text-zinc-600 dark:text-zinc-400">
                {cartItemCount > 0
                  ? `${cartItemCount} pièce${cartItemCount > 1 ? 's' : ''} déclarée${cartItemCount > 1 ? 's' : ''}`
                  : 'Touchez une photo pour déclarer un vêtement.'}
              </p>
              {pickupErrorBox}
              <button
                type="button"
                onClick={() => goToPickupStep(2)}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                Continuer
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {pickupStep === 2 && (
            <div className="mt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activeDeliveryZones.length > 0 && (
                  <div className="sm:col-span-2">
                    <label htmlFor="customer-pickup-zone" className={labelClassName}>
                      Quartier / zone
                    </label>
                    <select
                      id="customer-pickup-zone"
                      value={matchedZone?.id ?? ''}
                      onChange={(event) => {
                        const zone = activeDeliveryZones.find((item) => item.id === event.target.value);
                        if (zone) {
                          setPickupAddress(applyDeliveryZoneToAddress(localShopSettings, pickupAddress, zone));
                        }
                      }}
                      className={fieldClassName}
                    >
                      <option value="">Choisir un quartier (optionnel)</option>
                      {activeDeliveryZones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <label htmlFor="customer-pickup-address" className={labelClassName}>
                    Adresse de ramassage
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="customer-pickup-address"
                      type="text"
                      value={pickupAddress}
                      onChange={(event) => {
                        setPickupAddress(event.target.value);
                        setExactPositionError(null);
                      }}
                      placeholder="Rue, quartier, repère…"
                      className={`${fieldClassName} sm:flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleUseExactPosition()}
                      disabled={locatingExact || pickupBusy}
                      aria-busy={locatingExact}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12.5px] font-bold whitespace-nowrap text-blue-800 transition hover:bg-blue-100 disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                    >
                      {locatingExact ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <LocateFixed className="h-4 w-4" aria-hidden="true" />
                      )}
                      {locatingExact ? 'Localisation…' : 'Ma position exacte'}
                    </button>
                  </div>
                  {exactPositionError && (
                    <p role="alert" className="mt-1.5 text-[12px] font-semibold text-rose-700 dark:text-rose-300">
                      {exactPositionError}
                    </p>
                  )}
                  {pickupLocation && !exactPositionError && (
                    <>
                      <p
                        role="status"
                        className={`mt-1.5 text-[12px] font-semibold ${
                          pickupLocation.accuracyM !== null && pickupLocation.accuracyM > ACCURACY_WARNING_M
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {pickupLocation.accuracyM !== null && pickupLocation.accuracyM > ACCURACY_WARNING_M
                          ? `Position approximative (± ${pickupLocation.accuracyM} m) : précisez votre rue.`
                          : `Position GPS enregistrée · ${formatCoordinates(pickupLocation.latitude, pickupLocation.longitude)}`}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPickupLocation(null)}
                        className="mt-1 text-[11.5px] font-semibold text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:text-zinc-400"
                      >
                        Retirer la position GPS
                      </button>
                    </>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="customer-pickup-details" className={labelClassName}>
                    Complément (bâtiment, étage…)
                  </label>
                  <input
                    id="customer-pickup-details"
                    type="text"
                    value={pickupDetails}
                    onChange={(event) => setPickupDetails(event.target.value)}
                    className={fieldClassName}
                  />
                </div>
                <div>
                  <label htmlFor="customer-pickup-bags" className={labelClassName}>
                    Nombre de sacs estimés
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPickupBags((current) => Math.max(1, current - 1))}
                      disabled={pickupBags <= 1}
                      aria-label="Retirer un sac estimé"
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 disabled:opacity-40 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <input
                      id="customer-pickup-bags"
                      type="number"
                      min={1}
                      max={999}
                      value={pickupBags}
                      onChange={(event) =>
                        setPickupBags(Math.max(1, Math.min(999, Number(event.target.value) || 1)))
                      }
                      className={`${fieldClassName} text-center`}
                    />
                    <button
                      type="button"
                      onClick={() => setPickupBags((current) => Math.min(999, current + 1))}
                      aria-label="Ajouter un sac estimé"
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="customer-pickup-notes" className={labelClassName}>
                    Instructions pour le coursier (option)
                  </label>
                  <input
                    id="customer-pickup-notes"
                    type="text"
                    value={pickupNotes}
                    onChange={(event) => setPickupNotes(event.target.value.slice(0, 500))}
                    placeholder="Appeler à l’arrivée, code porte…"
                    className={fieldClassName}
                  />
                </div>
              </div>
              {pickupErrorBox}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => goToPickupStep(1)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Retour
                </button>
                <button
                  type="button"
                  onClick={() => goToPickupStep(3)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  Continuer
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {pickupStep === 3 && (
            <div className="mt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="customer-pickup-date" className={labelClassName}>
                    Date de ramassage souhaitée
                  </label>
                  <input
                    id="customer-pickup-date"
                    type="date"
                    value={pickupDate}
                    min={isoInDays(0)}
                    onChange={(event) => setPickupDate(event.target.value)}
                    className={fieldClassName}
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Date de ramassage rapide">
                    {[
                      { days: 0, label: "Aujourd'hui" },
                      { days: 1, label: 'Demain' },
                      { days: 2, label: '+2 jours' },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        aria-pressed={pickupDate === isoInDays(chip.days)}
                        onClick={() => setPickupDate(isoInDays(chip.days))}
                        className={chipClassName(pickupDate === isoInDays(chip.days))}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span id="customer-pickup-slot-label" className={labelClassName}>
                    Créneau de ramassage
                  </span>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="customer-pickup-slot-label">
                    {availableSlots.map((slot) => (
                      <button
                        key={slot.id}
                        type="button"
                        aria-pressed={pickupSlot === slot.id}
                        onClick={() => setPickupSlot(slot.id)}
                        className={chipClassName(pickupSlot === slot.id)}
                      >
                        {slot.label}
                        {slot.courierLabel ? ` · ${slot.courierLabel}` : ''}
                      </button>
                    ))}
                    {availableSlots.length === 0 && (
                      <p className="text-[12px] text-amber-700 dark:text-amber-300">
                        Aucun créneau coursier actif pour le moment.
                      </p>
                    )}
                  </div>
                  {!isPickupOperatingDay && (
                    <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      Pas de tournée le {pickupDayName}. Choisissez un autre jour.
                    </p>
                  )}
                </div>
              </div>
              {pickupErrorBox}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => goToPickupStep(2)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Retour
                </button>
                <button
                  type="button"
                  onClick={() => goToPickupStep(4)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  Voir le récapitulatif
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {pickupStep === 4 && (
            <div className="mt-4">
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-800">
                <h3 className="text-[13px] font-black text-zinc-900 dark:text-zinc-100">Votre déclaration</h3>
                <ul className="mt-2.5 space-y-1 text-[12.5px]">
                  {cart.map((line) => {
                    const item = catalogById.get(line.catalogItemId);
                    return (
                      <li key={line.catalogItemId} className="flex items-center justify-between gap-2">
                        <span className="text-zinc-800 dark:text-zinc-200">
                          {item ? garmentName(item) : 'Vêtement'}
                          {item?.description ? (
                            <span className="text-zinc-500 dark:text-zinc-400"> · {item.description}</span>
                          ) : null}
                        </span>
                        <span className="font-bold tabular-nums">× {line.quantity}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-3 text-[12px] text-zinc-600 dark:text-zinc-400">
                  {pickupAddress} · {pickupDate} · {pickupSlot}
                </p>
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                Le pressing vérifie vos vêtements puis vous envoie le reçu et le montant dans la
                messagerie. Aucun paiement n’est demandé ici.
              </p>
              {pickupErrorBox}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => goToPickupStep(3)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Retour
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreatePickup()}
                  disabled={pickupBusy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  {pickupBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Envoyer au pressing
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {requests.length > 0 && (
        <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800">
          <h3 className="text-[13.5px] font-bold text-zinc-950 dark:text-zinc-50">Mes demandes</h3>
          <ul className="mt-3 space-y-2">
            {requests.map((request) => {
              const declared = readPickupDeclaredItems(request);
              return (
                <li
                  key={request.id}
                  className="rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-[12.5px] dark:border-zinc-700 dark:bg-zinc-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                      Ramassage · {request.requested_date} · {request.requested_time_slot}
                      <span className="block text-[11.5px] font-normal text-zinc-500 dark:text-zinc-400">
                        {request.address}
                      </span>
                      {declared.length > 0 && (
                        <span className="mt-0.5 block text-[11.5px] text-zinc-600 dark:text-zinc-300">
                          {declared.reduce((sum, line) => sum + line.quantity, 0)} pièce(s) · {declared
                            .map((line) => line.name)
                            .slice(0, 3)
                            .join(', ')}
                          {declared.length > 3 ? '…' : ''}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge
                        variant={
                          request.status === 'confirmed' || request.status === 'converted'
                            ? 'success'
                            : request.status === 'pending'
                              ? 'warning'
                              : request.status === 'rejected'
                                ? 'destructive'
                                : 'secondary'
                        }
                        size="sm"
                      >
                        {PICKUP_STATUS_LABELS[request.status]}
                      </Badge>
                      {request.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleCancelPickup(request.id)}
                          disabled={cancellingId === request.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:bg-zinc-900 dark:text-red-300"
                        >
                          {cancellingId === request.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Annuler
                        </button>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};
