import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Loader2,
  LocateFixed,
  PackagePlus,
  ShoppingBag,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { Badge } from '../common/DataTable';
import { formatFCFA } from '../../data/demoData';
import { loadPersistedState, persistState, removePersistedValue } from '../../lib/localPersistence';
import { listMyServiceCatalog, type RemoteCatalogItem } from '../../lib/supabaseCatalog';
import {
  createCustomerOrder,
  listRemoteOrders,
  type RemoteOrder,
  type RemoteShop,
} from '../../lib/supabaseOrders';
import {
  cancelMyPickupRequest,
  createMyPickupWithOrder,
  getPickupTimelineSteps,
  listMyPickupRequests,
  type RemotePickupRequest,
} from '../../lib/supabaseCustomerServices';
import { ExactPositionError, getExactPosition } from '../../lib/exactPosition';
import { ACCURACY_WARNING_M, formatCoordinates } from '../../lib/geo';
import type { LinkedCustomer } from '../../lib/supabaseCustomer';
import type { LogisticsTimeSlot, PickupLocation } from '../../types';
import {
  CustomerPrestationsForm,
  type CustomerPrestationSelection,
} from './CustomerPrestationsForm';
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
  resolveDeliveryFeeForAddress,
} from '../../lib/logisticsOptions';
import { getLogisticsTimeSlotLabel } from '../../lib/logistics';
import type { ShopSettings } from '../../types';

const PICKUP_STATUS_LABELS: Record<RemotePickupRequest['status'], string> = {
  pending: 'En attente de confirmation',
  confirmed: 'Confirmée',
  converted: 'Convertie en commande',
  cancelled: 'Annulée',
  rejected: 'Non retenue',
};

interface CartLine {
  lineKey: string;
  legacyKey: string;
  name: string;
  serviceType: string;
  isExpress: boolean;
  unitPriceXof: number;
  pricingType: 'unit' | 'kilo';
  unitLabel: string | null;
  quantity: number;
  color: string;
}

const getLineSubtotal = (line: CartLine): number =>
  Math.round(line.unitPriceXof * line.quantity * (line.isExpress ? 2 : 1));

export type CustomerServicesView = 'order' | 'pickup';

interface CustomerServicesPanelProps {
  links: Array<{ customer_id: string; organization_id: string }>;
  customers: LinkedCustomer[];
  shops: RemoteShop[];
  onOrderCreated: (order: RemoteOrder) => void;
  onRefresh: () => void;
  /**
   * Activité affichée : la déclaration de linge (catalogue + panier) ou la
   * demande de ramassage (GPS compris). L'autre activité reste montée dans
   * le même composant — panier, adresse et point GPS survivent donc au
   * changement d'onglet de la barre latérale.
   */
  view?: CustomerServicesView;
}

const INTENT_KEY = 'pressingpro_customer_order_intent';

export const CustomerServicesPanel: React.FC<CustomerServicesPanelProps> = ({
  links,
  customers,
  shops,
  onOrderCreated,
  onRefresh,
  view = 'order',
}) => {
  const [shopId, setShopId] = useState<string>('');
  const [catalog, setCatalog] = useState<RemoteCatalogItem[]>([]);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [promisedDate, setPromisedDate] = useState<string>('');
  const [orderNote, setOrderNote] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdLabel, setCreatedLabel] = useState<string | null>(null);

  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupDetails, setPickupDetails] = useState('');
  const [pickupDate, setPickupDate] = useState('');
  const [pickupSlot, setPickupSlot] = useState<LogisticsTimeSlot>('08:00-10:00');
  const [pickupBags, setPickupBags] = useState(1);
  const [pickupNotes, setPickupNotes] = useState('');
  const [pickupBusy, setPickupBusy] = useState(false);
  const [pickupError, setPickupError] = useState<string | null>(null);
  const [locatingExact, setLocatingExact] = useState(false);
  const [pickupLocation, setPickupLocation] = useState<PickupLocation | null>(null);
  const [exactPositionError, setExactPositionError] = useState<string | null>(null);
  const [requests, setRequests] = useState<RemotePickupRequest[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const pickupKeyRef = useRef<string>('');
  const cartSectionRef = useRef<HTMLDivElement>(null);
  // Parcours guidé de ramassage : 1 vêtements → 2 adresse & lieu → 3 date &
  // créneau (avec retour souhaité) → 4 récapitulatif & montant. La date de
  // retour réutilise `promisedDate` (même état que la vue « Déclarer un
  // linge »), le créneau de retour a son propre état.
  const [pickupStep, setPickupStep] = useState(1);
  const [pickupReturnSlot, setPickupReturnSlot] = useState<LogisticsTimeSlot>('14:00-16:00');
  const [pickupSuccess, setPickupSuccess] = useState<RemotePickupRequest | null>(null);
  const [remoteOrdersById, setRemoteOrdersById] = useState<Map<string, RemoteOrder>>(new Map());

  const linkedCustomerIds = useMemo(
    () => new Set(links.map((link) => link.customer_id)),
    [links]
  );
  const customerById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers]
  );
  const linkedCustomers = useMemo(
    () => customers.filter((customer) => linkedCustomerIds.has(customer.id)),
    [customers, linkedCustomerIds]
  );
  const shopOptions = useMemo(() => {
    const orgIds = new Set(links.map((link) => link.organization_id));
    return shops.filter((shop) => orgIds.has(shop.organization_id));
  }, [links, shops]);

  useEffect(() => {
    if (!shopId && shopOptions.length > 0) setShopId(shopOptions[0].id);
    if (shopId && !shopOptions.some((shop) => shop.id === shopId)) setShopId('');
  }, [shopId, shopOptions]);

  useEffect(() => {
    const today = new Date();
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
        date.getDate()
      ).padStart(2, '0')}`;
    if (!promisedDate) {
      const plusTwo = new Date(today);
      plusTwo.setDate(plusTwo.getDate() + 2);
      setPromisedDate(iso(plusTwo));
    }
    if (!pickupDate) setPickupDate(iso(today));
  }, [promisedDate, pickupDate]);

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
    // Commandes distantes du client (RLS) : elles alimentent la frise de
    // suivi des demandes liées. Un échec ici ne masque pas les demandes.
    try {
      const orders = await listRemoteOrders({ limit: 100 });
      setRemoteOrdersById(new Map(orders.map((order) => [order.id, order])));
    } catch {
      setRemoteOrdersById(new Map());
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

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
  /** Tarif de livraison appliqué automatiquement selon le quartier reconnu. */
  const autoDeliveryFee = useMemo(
    () => resolveDeliveryFeeForAddress(localShopSettings, pickupAddress),
    [localShopSettings, pickupAddress]
  );
  const isPickupOperatingDay = useMemo(
    () => isCourierOperatingDate(pickupDate, localShopSettings),
    [localShopSettings, pickupDate]
  );
  const pickupDayName = useMemo(() => getWeekdayLabelForDate(pickupDate), [pickupDate]);

  const applyZoneSelection = (zoneId: string) => {
    if (!zoneId) return;
    const zone = activeDeliveryZones.find((item) => item.id === zoneId);
    if (!zone) return;
    setPickupAddress(applyDeliveryZoneToAddress(localShopSettings, pickupAddress, zone));
  };

  // Les créneaux sont déduits des horaires coursiers actifs : si les
  // paramètres changent, on rebascule sur un créneau réellement proposable.
  useEffect(() => {
    if (availableSlots.length === 0) return;
    if (!availableSlots.some((slot) => slot.id === pickupSlot)) {
      setPickupSlot(availableSlots[0].id);
    }
    if (!availableSlots.some((slot) => slot.id === pickupReturnSlot)) {
      setPickupReturnSlot(availableSlots[0].id);
    }
  }, [availableSlots, pickupSlot, pickupReturnSlot]);

  const handleAddPrestation = (selection: CustomerPrestationSelection) => {
    const legacyKey = selection.item.legacyKey;
    if (!legacyKey) return;
    const lineKey = `${legacyKey}::${selection.isExpress ? 'express' : 'standard'}`;
    setCreateError(null);
    setCreatedLabel(null);
    setPickupError(null);
    setCart((current) => {
      const existing = current.find((line) => line.lineKey === lineKey);
      if (existing) {
        const nextQty =
          existing.pricingType === 'kilo'
            ? Math.round((existing.quantity + selection.quantity) * 100) / 100
            : existing.quantity + selection.quantity;
        return current.map((line) =>
          line.lineKey === lineKey
            ? {
                ...line,
                quantity: nextQty,
                color: selection.color || line.color,
              }
            : line
        );
      }
      return [
        ...current,
        {
          lineKey,
          legacyKey,
          name: selection.item.name,
          serviceType: selection.serviceTypeLabel,
          isExpress: selection.isExpress,
          unitPriceXof: selection.item.unitPriceXof,
          pricingType: selection.item.pricingType,
          unitLabel: selection.item.unitLabel ?? null,
          quantity: selection.quantity,
          color: selection.color,
        },
      ];
    });
  };

  const updateQuantity = (lineKey: string, quantity: number) => {
    setCart((current) => {
      if (quantity <= 0) return current.filter((line) => line.lineKey !== lineKey);
      return current.map((line) => {
        if (line.lineKey !== lineKey) return line;
        const normalized =
          line.pricingType === 'kilo' ? Math.round(quantity * 100) / 100 : Math.round(quantity);
        return { ...line, quantity: normalized };
      });
    });
  };

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, line) => sum + getLineSubtotal(line), 0),
    [cart]
  );
  /** Sous-total prestations + tarif de livraison automatique du quartier. */
  const cartTotal = cartSubtotal + autoDeliveryFee;

  const hasExpressLine = useMemo(
    () => cart.some((line) => line.isExpress),
    [cart]
  );

  const cartQuantityByLegacyKey = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const line of cart) {
      const prev = quantities.get(line.legacyKey) ?? 0;
      const next =
        line.pricingType === 'kilo'
          ? Math.round((prev + line.quantity) * 100) / 100
          : prev + line.quantity;
      quantities.set(line.legacyKey, next);
    }
    return quantities;
  }, [cart]);

  const cartItemCount = useMemo(
    () => cart.reduce((sum, line) => sum + (line.pricingType === 'kilo' ? 1 : line.quantity), 0),
    [cart]
  );

  /** Raccourcis de date de retrait : aujourd'hui, demain, +2 j, +3 j. */
  const isoInDays = (days: number): string => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`;
  };

  const linkedCustomerForShop = useMemo(() => {
    if (!shopId) return null;
    const shop = shops.find((candidate) => candidate.id === shopId);
    if (!shop) return null;
    const link = links.find((candidate) => candidate.organization_id === shop.organization_id);
    if (!link) return null;
    return customerById.get(link.customer_id) ?? null;
  }, [customerById, links, shopId, shops]);

  const handleCreateOrder = async () => {
    if (creating) return;
    setCreateError(null);
    setCreatedLabel(null);
    if (!shopId || !linkedCustomerForShop) {
      setCreateError('Votre fiche n’est pas encore rattachée à cette agence.');
      return;
    }
    if (cart.length === 0) {
      setCreateError('Ajoutez au moins une prestation avant de déclarer votre commande.');
      return;
    }
    if (!promisedDate) {
      setCreateError('Choisissez une date souhaitée.');
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (promisedDate < todayIso) {
      setCreateError('La date souhaitée doit être aujourd’hui ou plus tard.');
      return;
    }

    const fingerprint = JSON.stringify({
      shopId,
      customerId: linkedCustomerForShop.id,
      promisedDate,
      lines: cart.map((line) => ({
        legacyKey: line.legacyKey,
        quantity: line.quantity,
        color: line.color.trim() || null,
        serviceType: line.serviceType || null,
        isExpress: line.isExpress,
      })),
    });
    const saved = loadPersistedState<{ key: string; fingerprint: string } | null>(INTENT_KEY, null);
    const idempotencyKey =
      saved && saved.fingerprint === fingerprint
        ? saved.key
        : `customer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (!saved || saved.fingerprint !== fingerprint) {
      persistState(INTENT_KEY, { key: idempotencyKey, fingerprint });
    }

    setCreating(true);
    try {
      const order = await createCustomerOrder({
        lines: cart.map((line) => ({
          legacyKey: line.legacyKey,
          quantity: line.quantity,
          color: line.color.trim() || null,
          serviceType: line.serviceType || null,
          isExpress: line.isExpress,
        })),
        shopId,
        customerId: linkedCustomerForShop.id,
        promisedAt: `${promisedDate}T12:00:00`,
        idempotencyKey,
        serviceCategory: 'pressing',
        pickupOption: 'standard',
        notes: orderNote.trim() || null,
        origin: 'customer_portal',
        fulfillmentMethod: 'home_delivery',
        collectionAddress: pickupAddress.trim() || null,
        collectionAddressDetails: pickupDetails.trim() || null,
        collectionDate: pickupDate || null,
        collectionTimeSlot: pickupSlot,
        deliveryAddress: pickupAddress.trim() || null,
        deliveryAddressDetails: pickupDetails.trim() || null,
        deliveryDate: pickupDate || null,
        deliveryTimeSlot: pickupSlot,
      });
      removePersistedValue(INTENT_KEY);
      setCreatedLabel(order.ticket_label ?? `#TK-${order.ticket_number}`);
      setCart([]);
      setOrderNote('');
      onOrderCreated(order);
      onRefresh();
    } catch (createErr: unknown) {
      setCreateError(
        createErr instanceof Error
          ? createErr.message
          : 'La déclaration a échoué. Réessayez sans modifier vos lignes.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleUseExactPosition = async () => {
    if (locatingExact) return;
    setLocatingExact(true);
    setExactPositionError(null);
    try {
      const position = await getExactPosition();
      // Point GPS structuré, séparé du texte d'adresse : corriger ensuite
      // la rue ou le quartier ne supprime pas la position détectée. Un
      // nouvel appui sur le bouton remplace le point par un relevé frais.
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
          : 'Impossible d’obtenir votre position exacte. Réessayez ou saisissez votre adresse à la main.',
      );
    } finally {
      setLocatingExact(false);
    }
  };

  /**
   * Validation d'une étape du parcours guidé. Retourne false et affiche le
   * motif si l'étape est incomplète ; le client reste sur l'étape courante.
   */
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
      const todayIso = new Date().toISOString().slice(0, 10);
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
      if (!promisedDate || promisedDate < pickupDate) {
        setPickupError('La date de retour souhaitée doit être le jour du ramassage ou plus tard.');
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
    if (cart.length === 0) {
      setPickupError('Sélectionnez au moins un vêtement à confier au coursier.');
      setPickupStep(1);
      return;
    }
    if (pickupAddress.trim().length < 5) {
      setPickupError('Indiquez l’adresse de ramassage.');
      setPickupStep(2);
      return;
    }
    const todayIso = new Date().toISOString().slice(0, 10);
    if (!pickupDate || pickupDate < todayIso) {
      setPickupError('Choisissez une date de ramassage valide, aujourd’hui ou plus tard.');
      setPickupStep(3);
      return;
    }
    if (!isPickupOperatingDay) {
      setPickupError(`Pas de tournée le ${pickupDayName}. Choisissez un jour de ramassage actif.`);
      setPickupStep(3);
      return;
    }
    if (!availableSlots.some((slot) => slot.id === pickupSlot)) {
      setPickupError('Choisissez un créneau de ramassage selon les horaires des coursiers.');
      setPickupStep(3);
      return;
    }
    if (!promisedDate || promisedDate < pickupDate) {
      setPickupError('La date de retour souhaitée doit être le jour du ramassage ou plus tard.');
      setPickupStep(3);
      return;
    }
    if (!pickupKeyRef.current) {
      pickupKeyRef.current = `pickup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
    setPickupBusy(true);
    try {
      // Commande + demande liées côté serveur, en une transaction : le
      // total renvoyé est le montant exact figé (catalogue + frais
      // d'agence − remise fidélité). En cas d'échec, rien n'est créé et
      // la sélection reste en place pour réessayer.
      const created = await createMyPickupWithOrder({
        shopId,
        customerId: linkedCustomerForShop.id,
        lines: cart.map((line) => ({
          legacyKey: line.legacyKey,
          quantity: line.quantity,
          color: line.color.trim() || null,
          serviceType: line.serviceType || null,
          isExpress: line.isExpress,
        })),
        promisedAt: `${promisedDate}T12:00:00`,
        deliveryDate: promisedDate,
        deliveryTimeSlot: pickupReturnSlot,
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
      // La commande liée alimente la section Commandes du compte.
      if (created.declared_order_id) {
        try {
          const orders = await listRemoteOrders({ limit: 100 });
          const linkedOrder = orders.find((order) => order.id === created.declared_order_id);
          if (linkedOrder) onOrderCreated(linkedOrder);
        } catch {
          // La section Commandes se rechargera au prochain rafraîchissement.
        }
      }
    } catch (pickupErr: unknown) {
      setPickupError(
        pickupErr instanceof Error
          ? pickupErr.message
          : 'La demande de ramassage a échoué.'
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
      setPickupError(
        cancelErr instanceof Error ? cancelErr.message : 'Annulation impossible.'
      );
    } finally {
      setCancellingId(null);
    }
  };

  if (linkedCustomers.length === 0) return null;

  const fieldClassName =
    'h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-[13px] text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500';
  const labelClassName =
    'mb-1.5 block text-[12px] font-semibold text-zinc-700 dark:text-zinc-300';

  const pickupErrorBox = pickupError ? (
    <p className="mt-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-[12.5px] font-medium text-red-800 dark:bg-red-950/40 dark:text-red-200">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {pickupError}
    </p>
  ) : null;

  // Formulaire partagé de sélection des prestations : vue « Déclarer un linge »
  // et étape 1 du parcours de ramassage partagent le même panier.
  const prestationsFormBlock = (
    <CustomerPrestationsForm
      shopId={shopId}
      catalog={catalog}
      loading={catalogBusy}
      error={catalogError}
      onRefresh={() => void loadCatalog()}
      onAdd={handleAddPrestation}
      cartCountByKey={cartQuantityByLegacyKey}
    />
  );

  const renderCartRows = () => (
    <ul className="mt-3 divide-y divide-zinc-100 border-t border-zinc-200 dark:divide-zinc-800/80 dark:border-zinc-800">
      {cart.map((line) => {
        const step = line.pricingType === 'kilo' ? 0.5 : 1;
        return (
          <li
            key={line.lineKey}
            className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                {line.name}
              </p>
              <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-zinc-400">
                <span>{line.serviceType}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span
                  className={
                    line.isExpress
                      ? 'font-medium text-blue-700 dark:text-blue-400'
                      : ''
                  }
                >
                  {line.isExpress ? 'Express 24h (×2)' : 'Standard'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-lg border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => updateQuantity(line.lineKey, line.quantity - step)}
                  className="h-8 w-8 text-[14px] font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  aria-label={`Diminuer ${line.name}`}
                >
                  −
                </button>
                <span className="min-w-[3rem] px-1 text-center text-[12.5px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {line.pricingType === 'kilo' ? `${line.quantity} kg` : line.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(line.lineKey, line.quantity + step)}
                  className="h-8 w-8 text-[14px] font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  aria-label={`Augmenter ${line.name}`}
                >
                  +
                </button>
              </div>

              <input
                type="text"
                value={line.color}
                onChange={(event) =>
                  setCart((current) =>
                    current.map((candidate) =>
                      candidate.lineKey === line.lineKey
                        ? { ...candidate, color: event.target.value.slice(0, 80) }
                        : candidate
                    )
                  )
                }
                placeholder="Couleur"
                className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 text-[12px] text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                aria-label={`Couleur de ${line.name}`}
              />

              <span className="min-w-[4.75rem] text-right text-[13px] font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatFCFA(getLineSubtotal(line))}
              </span>

              <button
                type="button"
                onClick={() => updateQuantity(line.lineKey, 0)}
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                aria-label={`Retirer ${line.name}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );

  const showMobileSummary =
    cart.length > 0 && !pickupSuccess && (view === 'order' || pickupStep === 1);

  return (
    <section
      className={`rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6 dark:border-zinc-800 dark:bg-zinc-900 ${
        showMobileSummary ? 'pb-24 lg:pb-6' : ''
      }`}
    >
      <h2 className="flex items-center gap-2 text-[15.5px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
        {view === 'pickup' ? (
          <>
            <Truck className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            Demander un ramassage
          </>
        ) : (
          <>
            <ShoppingBag className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            Déclarer un linge
          </>
        )}
      </h2>
      <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
        {view === 'pickup'
          ? 'Choisissez vos articles, l’adresse et le créneau. L’agence confirme avant l’envoi du coursier.'
          : 'Ajoutez vos articles : aucun paiement en ligne n’est demandé ici.'}
      </p>

      <div className="mt-4">
        <label htmlFor="customer-services-shop" className={labelClassName}>
          Agence
        </label>
        <select
          id="customer-services-shop"
          value={shopId}
          onChange={(event) => {
            setShopId(event.target.value);
            setCart([]);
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

      {view === 'order' && (
        <>
      {prestationsFormBlock}
      {cart.length > 0 && (
        <div ref={cartSectionRef} className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800 scroll-mt-24">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-[14px] font-bold text-zinc-950 dark:text-zinc-50">
              <span>Votre sélection</span>
              <span className="text-[12px] font-normal text-zinc-500 dark:text-zinc-400">
                {cartItemCount} article{cartItemCount > 1 ? 's' : ''}
              </span>
            </h4>
            <button
              type="button"
              onClick={() => {
                setCart([]);
                setCreateError(null);
              }}
              className="text-[12px] font-medium text-zinc-500 transition-colors hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
            >
              Vider la sélection
            </button>
          </div>
          {renderCartRows()}

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {activeDeliveryZones.length > 0 && (
              <div className="sm:col-span-2">
                <label htmlFor="customer-order-zone" className={labelClassName}>
                  Quartier / zone (tarif appliqué automatiquement)
                </label>
                <select
                  id="customer-order-zone"
                  value={matchedZone?.id ?? ''}
                  onChange={(event) => applyZoneSelection(event.target.value)}
                  className={fieldClassName}
                >
                  <option value="">
                    Choisir un quartier (optionnel)
                  </option>
                  {activeDeliveryZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name} — {zone.fee > 0 ? formatFCFA(zone.fee) : 'Gratuit'}
                      {zone.delayLabel ? ` (${zone.delayLabel})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="sm:col-span-2">
              <label htmlFor="customer-order-address" className={labelClassName}>
                Adresse de ramassage / livraison (option)
              </label>
              <input
                id="customer-order-address"
                type="text"
                value={pickupAddress}
                onChange={(event) => setPickupAddress(event.target.value)}
                placeholder="Rue, quartier, repère… (vide = retrait au comptoir selon l’agence)"
                className={fieldClassName}
              />
              <p className="mt-1 text-[12px] font-semibold text-blue-700 dark:text-blue-300">
                {matchedZone
                  ? `Zone ${matchedZone.name} · Livraison ${autoDeliveryFee > 0 ? formatFCFA(autoDeliveryFee) : 'gratuite'} (tarif auto)`
                  : `Tarif de livraison par défaut : ${autoDeliveryFee > 0 ? formatFCFA(autoDeliveryFee) : 'gratuit'} (tarif auto)`}
                {matchedZone?.delayLabel ? ` · ${matchedZone.delayLabel}` : ''}
              </p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="customer-order-address-details" className={labelClassName}>
                Complément (bâtiment, étage…) (option)
              </label>
              <input
                id="customer-order-address-details"
                type="text"
                value={pickupDetails}
                onChange={(event) => setPickupDetails(event.target.value)}
                placeholder="Appeler à l’arrivée, code porte…"
                className={fieldClassName}
              />
            </div>
            <div>
              <label htmlFor="customer-promised-date" className={labelClassName}>
                Date souhaitée pour le retrait
              </label>
              <input
                id="customer-promised-date"
                type="date"
                value={promisedDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(event) => setPromisedDate(event.target.value)}
                className={fieldClassName}
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Date de retrait rapide">
                {[
                  { days: 0, label: "Aujourd'hui" },
                  { days: 1, label: 'Demain' },
                  { days: 2, label: '+2 jours' },
                  { days: 3, label: '+3 jours' },
                ].map((chip) => {
                  const chipIso = isoInDays(chip.days);
                  const isSelected = promisedDate === chipIso;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setPromisedDate(chipIso)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        isSelected
                          ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                          : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label htmlFor="customer-order-note" className={labelClassName}>
                Note pour le pressing (option)
              </label>
              <input
                id="customer-order-note"
                type="text"
                value={orderNote}
                onChange={(event) => setOrderNote(event.target.value.slice(0, 500))}
                placeholder="Ex. attention à la chemise bleue…"
                className={fieldClassName}
              />
            </div>
          </div>

          <div className="mt-4 space-y-1 border-t border-zinc-100 pt-3 text-[12.5px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
            <div className="flex items-center justify-between gap-2">
              <span>Prestations {hasExpressLine ? '(Express 24h ×2 inclus)' : ''}</span>
              <span className="tabular-nums">{formatFCFA(cartSubtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Livraison · {matchedZone ? matchedZone.name : 'tarif agence'} (auto)</span>
              <span className="font-semibold tabular-nums">{formatFCFA(autoDeliveryFee)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-1.5 text-[13.5px] font-bold text-zinc-950 dark:border-zinc-800 dark:text-zinc-50">
              <span>Total estimé</span>
              <span className="tabular-nums">{formatFCFA(cartTotal)}</span>
            </div>
            <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
              Le solde exact et la remise fidélité éventuelle sont confirmés par l’agence à la réception.
            </p>
          </div>

          {createError && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-[12.5px] font-semibold text-red-800 dark:bg-red-950/40 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {createError}
            </p>
          )}
          {createdLabel && (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-[12.5px] font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              Commande {createdLabel} déclarée. Suivez-la ci-dessous dès son enregistrement.
            </p>
          )}

          <button
            type="button"
            onClick={() => void handleCreateOrder()}
            disabled={creating || cart.length === 0}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
            )}
            Déclarer ma commande
          </button>
        </div>
      )}

        </>
      )}

      {view === 'pickup' && (
      <div className="mt-2">
        {pickupSuccess ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 dark:border-emerald-800 dark:bg-emerald-950/40">
            <p className="flex items-center gap-2 text-[14px] font-black text-emerald-900 dark:text-emerald-100">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              Demande de ramassage envoyée !
            </p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-emerald-900 dark:text-emerald-100">
              Ticket{' '}
              <span className="font-black">{pickupSuccess.declared_ticket_label}</span>
              {pickupSuccess.declared_total_xof !== null && (
                <>
                  {' '}· Montant exact :{' '}
                  <span className="font-black tabular-nums">
                    {formatFCFA(pickupSuccess.declared_total_xof)}
                  </span>
                </>
              )}
            </p>
            <p className="mt-1 text-[12.5px] text-emerald-800 dark:text-emerald-200">
              Ramassage le {pickupSuccess.requested_date} · {pickupSuccess.requested_time_slot} —{' '}
              {pickupSuccess.address}
              {pickupSuccess.address_details ? ` (${pickupSuccess.address_details})` : ''}
            </p>
            <p className="mt-1 text-[12px] text-emerald-700 dark:text-emerald-300">
              Le pressing confirme chaque demande avant d’envoyer un coursier. Suivez
              l’avancement de votre demande ci-dessous.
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
          <>
            <ol className="flex flex-wrap items-center gap-1.5" aria-label="Étapes de la demande de ramassage">
              {['Vos vêtements', 'Adresse & lieu', 'Date & créneau', 'Récapitulatif & montant'].map((label, index) => {
                const stepNumber = index + 1;
                const isCurrent = pickupStep === stepNumber;
                const isDone = pickupStep > stepNumber;
                return (
                  <li key={label} className="flex items-center">
                    <button
                      type="button"
                      disabled={stepNumber >= pickupStep}
                      aria-current={isCurrent ? 'step' : undefined}
                      onClick={() => goToPickupStep(stepNumber)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        isCurrent
                          ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                          : isDone
                            ? 'bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-900'
                            : 'border border-zinc-300 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'
                      }`}
                    >
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black/15 text-[9.5px] font-black">
                        {isDone ? '✓' : stepNumber}
                      </span>
                      {label}
                    </button>
                  </li>
                );
              })}
            </ol>

            {pickupStep === 1 && (
              <div className="mt-2">
                {prestationsFormBlock}
                {cart.length > 0 ? (
                  <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-[14px] font-bold text-zinc-950 dark:text-zinc-50">
                        <span>Vos vêtements sélectionnés</span>
                        <span className="text-[12px] font-normal text-zinc-500 dark:text-zinc-400">
                          {cartItemCount} article{cartItemCount > 1 ? 's' : ''}
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCart([]);
                          setPickupError(null);
                        }}
                        className="text-[12px] font-medium text-zinc-500 transition-colors hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                      >
                        Tout retirer
                      </button>
                    </div>
                    {renderCartRows()}
                    <div className="mt-3 space-y-1 border-t border-zinc-100 pt-3 text-[12.5px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
                      <div className="flex items-center justify-between gap-2">
                        <span>Prestations {hasExpressLine ? '(Express 24h ×2 inclus)' : ''}</span>
                        <span className="tabular-nums">{formatFCFA(cartSubtotal)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span>Livraison · {matchedZone ? matchedZone.name : 'tarif agence'} (auto)</span>
                        <span className="font-semibold tabular-nums">{formatFCFA(autoDeliveryFee)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-bold text-zinc-950 dark:text-zinc-50">
                        <span>Total estimé</span>
                        <span className="tabular-nums">{formatFCFA(cartTotal)}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-[12.5px] text-zinc-500 dark:text-zinc-400">
                    Ajoutez au moins une prestation ci-dessus pour continuer vers l’adresse de ramassage.
                  </p>
                )}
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
                {requests.length > 0 && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 dark:border-zinc-700 dark:bg-zinc-800">
                    <p className="text-[12px] font-semibold text-zinc-600 dark:text-zinc-300">
                      Dernière adresse utilisée :{' '}
                      <span className="font-bold text-zinc-900 dark:text-zinc-100">
                        {requests[0].address}
                        {requests[0].address_details ? ` — ${requests[0].address_details}` : ''}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setPickupAddress(requests[0].address);
                        setPickupDetails(requests[0].address_details ?? '');
                        setPickupError(null);
                      }}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      Réutiliser cette adresse
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {activeDeliveryZones.length > 0 && (
                    <div className="sm:col-span-2">
                      <label htmlFor="customer-pickup-zone" className={labelClassName}>
                        Quartier / zone
                      </label>
                      <select
                        id="customer-pickup-zone"
                        value={matchedZone?.id ?? ''}
                        onChange={(event) => applyZoneSelection(event.target.value)}
                        className={fieldClassName}
                      >
                        <option value="">Choisir un quartier (optionnel)</option>
                        {activeDeliveryZones.map((zone) => (
                          <option key={zone.id} value={zone.id}>
                            {zone.name} — {zone.fee > 0 ? formatFCFA(zone.fee) : 'Gratuit'}
                            {zone.delayLabel ? ` (${zone.delayLabel})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label htmlFor="customer-pickup-address" className={labelClassName}>
                      Adresse de ramassage
                    </label>
                    {/* Pas de `flex-1` sur l'input lui-même (écrasé à 0 px en
                        flex-col/flex-row, cf. correctif formulaire de rattachement
                        — PR #15) : le flex-1 est sur le wrapper, en `sm:` seulement. */}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <div className="min-w-0 sm:flex-1">
                        <input
                          id="customer-pickup-address"
                          type="text"
                          value={pickupAddress}
                          onChange={(event) => {
                            // Corriger le texte ne retire pas le point GPS : seul le
                            // bouton « Retirer la position GPS » le supprime.
                            setPickupAddress(event.target.value);
                            setExactPositionError(null);
                          }}
                          placeholder="Rue, quartier, repère…"
                          className={fieldClassName}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUseExactPosition()}
                        disabled={locatingExact || pickupBusy}
                        aria-busy={locatingExact}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12.5px] font-bold whitespace-nowrap text-blue-800 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200 dark:hover:bg-blue-950"
                      >
                        {locatingExact ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <LocateFixed className="h-4 w-4" aria-hidden="true" />
                        )}
                        {locatingExact ? 'Localisation exacte en cours…' : 'Utiliser ma position exacte'}
                      </button>
                    </div>
                    {exactPositionError && (
                      <p
                        role="alert"
                        className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-rose-700 dark:text-rose-300"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {exactPositionError}
                      </p>
                    )}
                    {pickupLocation && !exactPositionError && (
                      <>
                        <p
                          role="status"
                          className={`mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold ${
                            pickupLocation.accuracyM !== null &&
                            pickupLocation.accuracyM > ACCURACY_WARNING_M
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {pickupLocation.accuracyM !== null &&
                          pickupLocation.accuracyM > ACCURACY_WARNING_M
                            ? `Position approximative (± ${pickupLocation.accuracyM} m) : précisez votre rue ou repère.`
                            : `Position GPS enregistrée${pickupLocation.accuracyM !== null ? ` (± ${pickupLocation.accuracyM} m)` : ''} · ${formatCoordinates(pickupLocation.latitude, pickupLocation.longitude)}`}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setPickupLocation(null);
                            setExactPositionError(null);
                          }}
                          className="mt-1 text-[11.5px] font-semibold text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                        >
                          Retirer la position GPS
                        </button>
                      </>
                    )}
                    {!pickupLocation && !exactPositionError && (
                      <p className="mt-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                        Ajoutez votre position GPS pour aider le coursier, ou saisissez l’adresse à la main.
                      </p>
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
                        className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-zinc-300 bg-white text-[16px] font-black text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        aria-label="Retirer un sac estimé"
                      >
                        −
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
                        className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-zinc-300 bg-white text-[16px] font-black text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        aria-label="Ajouter un sac estimé"
                      >
                        +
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
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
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
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => setPickupDate(event.target.value)}
                      className={fieldClassName}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Date de ramassage rapide">
                      {[
                        { days: 0, label: "Aujourd'hui" },
                        { days: 1, label: 'Demain' },
                        { days: 2, label: '+2 jours' },
                        { days: 3, label: '+3 jours' },
                      ].map((chip) => {
                        const chipIso = isoInDays(chip.days);
                        const isSelected = pickupDate === chipIso;
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setPickupDate(chipIso)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                              isSelected
                                ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                                : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <span id="customer-pickup-slot-label" className={labelClassName}>
                      Créneau de ramassage
                    </span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="customer-pickup-slot-label">
                      {availableSlots.map((slot) => {
                        const isSelected = pickupSlot === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setPickupSlot(slot.id)}
                            className={`min-h-[42px] rounded-xl px-3 py-2 text-[12.5px] font-bold transition ${
                              isSelected
                                ? 'bg-blue-600 text-white dark:bg-blue-400 dark:text-zinc-950'
                                : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {slot.label}{slot.courierLabel ? ` · ${slot.courierLabel}` : ''}
                          </button>
                        );
                      })}
                      {availableSlots.length === 0 && (
                        <p className="text-[12px] text-amber-700 dark:text-amber-300">
                          Aucun créneau coursier actif pour le moment.
                        </p>
                      )}
                    </div>
                    {!isPickupOperatingDay && (
                      <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                        Pas de tournée le {pickupDayName}. Choisissez un autre jour.
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="customer-pickup-return-date" className={labelClassName}>
                      Date de retour souhaitée
                    </label>
                    <input
                      id="customer-pickup-return-date"
                      type="date"
                      value={promisedDate}
                      min={pickupDate || new Date().toISOString().slice(0, 10)}
                      onChange={(event) => setPromisedDate(event.target.value)}
                      className={fieldClassName}
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Date de retour rapide">
                      {[
                        { days: 1, label: 'Demain' },
                        { days: 2, label: '+2 jours' },
                        { days: 3, label: '+3 jours' },
                        { days: 5, label: '+5 jours' },
                      ].map((chip) => {
                        const chipIso = isoInDays(chip.days);
                        const isSelected = promisedDate === chipIso;
                        return (
                          <button
                            key={chip.label}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setPromisedDate(chipIso)}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                              isSelected
                                ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                                : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                      Le jour du ramassage ou plus tard. L’agence confirme la date exacte.
                    </p>
                  </div>
                  <div>
                    <span id="customer-pickup-return-slot-label" className={labelClassName}>
                      Créneau de retour souhaité
                    </span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="customer-pickup-return-slot-label">
                      {availableSlots.map((slot) => {
                        const isSelected = pickupReturnSlot === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setPickupReturnSlot(slot.id)}
                            className={`min-h-[40px] rounded-xl px-3 py-2 text-[12.5px] font-bold transition ${
                              isSelected
                                ? 'bg-zinc-950 text-white dark:bg-zinc-50 dark:text-zinc-950'
                                : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {slot.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  Le pressing confirme chaque demande avant d’envoyer un coursier : aucune course n’est
                  créée tant que la demande n’est pas confirmée par l’agence.
                </p>
                {pickupErrorBox}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => goToPickupStep(2)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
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
                  <h4 className="text-[13px] font-black text-zinc-900 dark:text-zinc-100">
                    Récapitulatif de votre demande
                  </h4>
                  <ul className="mt-2.5 space-y-1.5 text-[12.5px]">
                    {cart.map((line) => (
                      <li key={line.lineKey} className="flex items-start justify-between gap-2">
                        <span className="text-zinc-800 dark:text-zinc-200">
                          <span className="font-semibold">
                            {line.name} × {line.quantity}
                            {line.pricingType === 'kilo' ? ' kg' : ''}
                          </span>
                          <span className="block text-[11.5px] text-zinc-500 dark:text-zinc-400">
                            {line.serviceType}
                            {line.isExpress ? ' · Express 24h (×2)' : ' · Standard'}
                            {line.color.trim() ? ` · ${line.color.trim()}` : ''}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-zinc-700 dark:text-zinc-200">
                          {formatFCFA(getLineSubtotal(line))}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2.5 space-y-1 border-t border-zinc-200 pt-2.5 text-[12.5px] text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">
                    <div className="flex items-center justify-between gap-2">
                      <span>Prestations {hasExpressLine ? '(Express 24h ×2 inclus)' : ''}</span>
                      <span className="font-semibold tabular-nums">{formatFCFA(cartSubtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>Livraison · {matchedZone ? matchedZone.name : 'tarif agence'} (auto)</span>
                      <span className="font-semibold tabular-nums">{formatFCFA(autoDeliveryFee)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-zinc-200 pt-1.5 font-black text-zinc-950 dark:border-zinc-700 dark:text-zinc-50">
                      <span>Total estimé</span>
                      <span className="tabular-nums">{formatFCFA(cartTotal)}</span>
                    </div>
                  </div>
                  <dl className="mt-2.5 space-y-1.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-bold text-zinc-800 dark:text-zinc-100">Ramassage :</dt>
                      <dd>
                        le {pickupDate} · {getLogisticsTimeSlotLabel(pickupSlot)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-bold text-zinc-800 dark:text-zinc-100">Adresse :</dt>
                      <dd>
                        {pickupAddress.trim() || '—'}
                        {pickupDetails.trim() ? ` (${pickupDetails.trim()})` : ''}
                        {pickupLocation
                          ? ` · GPS : ${formatCoordinates(pickupLocation.latitude, pickupLocation.longitude)}`
                          : ''}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-bold text-zinc-800 dark:text-zinc-100">Retour souhaité :</dt>
                      <dd>
                        le {promisedDate} · {getLogisticsTimeSlotLabel(pickupReturnSlot)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-bold text-zinc-800 dark:text-zinc-100">Sacs estimés :</dt>
                      <dd>{pickupBags}</dd>
                    </div>
                    {pickupNotes.trim() && (
                      <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-zinc-800 dark:text-zinc-100">Instructions :</dt>
                        <dd>« {pickupNotes.trim()} »</dd>
                      </div>
                    )}
                  </dl>
                  <p className="mt-3 rounded-xl bg-blue-50 px-3 py-2.5 text-[12px] text-blue-900 dark:bg-blue-950/50 dark:text-blue-100">
                    Le total exact (prestations + frais − remise fidélité) s’affiche dès l’envoi.
                  </p>
                </div>
                {pickupErrorBox}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => goToPickupStep(3)}
                    disabled={pickupBusy}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 px-5 py-3 text-[13.5px] font-bold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Retour
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreatePickup()}
                    disabled={pickupBusy || !shopId}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200"
                  >
                    {pickupBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Truck className="h-4 w-4" aria-hidden="true" />
                    )}
                    {pickupBusy ? 'Envoi en cours…' : 'Envoyer ma demande de ramassage'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {requests.length > 0 && (
          <ul className="mt-4 space-y-2">
            {requests.map((request) => (
              <li
                key={request.id}
                className="rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-[12.5px] dark:border-zinc-700 dark:bg-zinc-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                    Ramassage · {request.requested_date} · {request.requested_time_slot}
                    <span className="block text-[11.5px] font-normal text-zinc-500 dark:text-zinc-400">
                      {request.address}
                      {request.location_latitude !== null ? ' · position GPS jointe' : ''}
                      {request.staff_notes ? ` — ${request.staff_notes}` : ''}
                    </span>
                    {request.declared_order_id && (
                      <span className="mt-0.5 block text-[11.5px] font-semibold text-zinc-600 dark:text-zinc-300">
                        {request.declared_ticket_label ? (
                          <>
                            Ticket <span className="font-bold">{request.declared_ticket_label}</span>
                            {' · '}
                          </>
                        ) : null}
                        {request.declared_total_xof !== null ? (
                          <>
                            Total exact :{' '}
                            <span className="font-bold tabular-nums">
                              {formatFCFA(request.declared_total_xof)}
                            </span>
                            {' · '}
                          </>
                        ) : null}
                        {request.declared_lines_count !== null
                          ? `${request.declared_lines_count} prestation(s) déclarée(s)`
                          : null}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge
                      variant={
                        request.status === 'confirmed'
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
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-950/40"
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
                <span className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1" aria-label="Suivi de la demande">
                  {getPickupTimelineSteps(
                    request,
                    request.declared_order_id
                      ? remoteOrdersById.get(request.declared_order_id)?.status ?? null
                      : null,
                  ).map((step, stepIndex) => (
                    <span key={step.id} className="inline-flex items-center gap-1.5">
                      {stepIndex > 0 && (
                        <span className="h-px w-3 bg-zinc-300 dark:bg-zinc-600" aria-hidden="true" />
                      )}
                      <span
                        className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black ${
                          step.state === 'done'
                            ? 'bg-emerald-500 text-white'
                            : step.state === 'current'
                              ? 'bg-blue-600 text-white dark:bg-blue-500 dark:text-white'
                              : 'bg-zinc-200 text-zinc-500 dark:bg-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {step.state === 'done' ? '✓' : stepIndex + 1}
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold ${
                          step.state === 'upcoming'
                            ? 'text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-700 dark:text-zinc-200'
                        }`}
                      >
                        {step.label}
                      </span>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      {/* Récapitulatif compact fixe en bas sur mobile quand la sélection contient des articles */}
      {showMobileSummary && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-4 py-2.5 shadow-[0_-6px_24px_-16px_rgba(15,23,42,0.3)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/95 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
                {cartItemCount} article{cartItemCount > 1 ? 's' : ''}
                {hasExpressLine ? ' · Express' : ''}
              </p>
              <p className="text-[15px] font-bold leading-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
                {formatFCFA(cartTotal)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (view === 'pickup') {
                  goToPickupStep(2);
                } else {
                  cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white whitespace-nowrap transition hover:bg-blue-700 active:scale-[0.98]"
            >
              <span>{view === 'pickup' ? 'Continuer' : 'Voir le panier'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
