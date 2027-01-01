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
  Plus,
  RefreshCw,
  Search,
  Shirt,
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

const TIME_SLOTS: Array<{ id: LogisticsTimeSlot; label: string }> = [
  { id: '08:00-10:00', label: '8 h – 10 h' },
  { id: '10:00-12:00', label: '10 h – 12 h' },
  { id: '14:00-16:00', label: '14 h – 16 h' },
  { id: '16:00-18:00', label: '16 h – 18 h' },
  { id: '18:00-20:00', label: '18 h – 20 h' },
];

const PICKUP_STATUS_LABELS: Record<RemotePickupRequest['status'], string> = {
  pending: 'En attente de confirmation',
  confirmed: 'Confirmée',
  converted: 'Convertie en commande',
  cancelled: 'Annulée',
  rejected: 'Non retenue',
};

interface CartLine {
  legacyKey: string;
  name: string;
  unitPriceXof: number;
  pricingType: 'unit' | 'kilo';
  quantity: number;
  color: string;
}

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
  const [catalogQuery, setCatalogQuery] = useState('');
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

  const addToCart = (item: RemoteCatalogItem) => {
    const legacyKey = item.legacyKey;
    if (!legacyKey) return;
    setCreateError(null);
    setCreatedLabel(null);
    setCart((current) => {
      const existing = current.find((line) => line.legacyKey === item.legacyKey);
      if (existing) {
        return current.map((line) =>
          line.legacyKey === item.legacyKey
            ? { ...line, quantity: line.quantity + 1 }
            : line
        );
      }
      return [
        ...current,
        {
          legacyKey,
          name: item.name,
          unitPriceXof: item.unitPriceXof,
          pricingType: item.pricingType,
          quantity: 1,
          color: '',
        },
      ];
    });
  };

  const updateQuantity = (legacyKey: string, quantity: number) => {
    setCart((current) =>
      quantity <= 0
        ? current.filter((line) => line.legacyKey !== legacyKey)
        : current.map((line) =>
            line.legacyKey === legacyKey ? { ...line, quantity } : line
          )
    );
  };

  const cartTotal = useMemo(
    () =>
      cart.reduce(
        (sum, line) => sum + Math.round(line.unitPriceXof * line.quantity),
        0
      ),
    [cart]
  );

  const normalizeCatalogSearch = (value: string): string =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const filteredCatalog = useMemo(() => {
    const needle = normalizeCatalogSearch(catalogQuery);
    if (!needle) return catalog;
    return catalog.filter((item) =>
      normalizeCatalogSearch(
        `${item.name} ${item.description ?? ''} ${item.unitLabel ?? ''}`
      ).includes(needle)
    );
  }, [catalog, catalogQuery]);

  const cartQuantityByLegacyKey = useMemo(() => {
    const quantities = new Map<string, number>();
    for (const line of cart) quantities.set(line.legacyKey, line.quantity);
    return quantities;
  }, [cart]);

  const cartItemCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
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
          serviceType: null,
          isExpress: null,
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
          serviceType: null,
          isExpress: null,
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
    'w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-[13.5px] text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';
  const labelClassName =
    'mb-1 block text-[11.5px] font-bold text-zinc-600 dark:text-zinc-300';

  const pickupErrorBox = pickupError ? (
    <p className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-[12.5px] font-semibold text-red-800 dark:bg-red-950/40 dark:text-red-200">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {pickupError}
    </p>
  ) : null;

  // Bloc catalogue partagé : vue « Déclarer un linge » et étape 1 du parcours
  // de ramassage utilisent la même sélection (même panier).
  const catalogBlock = (
    <>
      <h3 className="mt-5 flex items-center gap-2 text-[13.5px] font-black text-zinc-900 dark:text-zinc-100">
        <Shirt className="h-4 w-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
        Prestations de l’agence
        <button
          type="button"
          onClick={() => void loadCatalog()}
          disabled={catalogBusy || !shopId}
          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          {catalogBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Actualiser
        </button>
      </h3>

      <div className="relative mt-3">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
          aria-hidden="true"
        />
        <input
          type="search"
          value={catalogQuery}
          onChange={(event) => setCatalogQuery(event.target.value)}
          placeholder="Rechercher une prestation (chemise, repassage…)"
          aria-label="Rechercher dans les prestations"
          className={`${fieldClassName} pl-10`}
        />
      </div>

      {catalogBusy ? (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-zinc-500 dark:text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Chargement des prestations…
        </p>
      ) : catalogError ? (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Les services en ligne ne sont pas disponibles pour cette agence pour le moment
            ({catalogError}). Contactez le pressing ou déposez votre linge au comptoir.
          </span>
        </div>
      ) : catalog.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-zinc-50 px-4 py-4 text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          Aucune prestation n’est encore publiée par cette agence.
        </p>
      ) : filteredCatalog.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-zinc-50 px-4 py-4 text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          Aucune prestation ne correspond à « {catalogQuery.trim()} ». Essayez un autre mot, ou{' '}
          <button
            type="button"
            onClick={() => setCatalogQuery('')}
            className="font-bold text-blue-700 underline underline-offset-2 dark:text-teal-300"
          >
            effacez la recherche
          </button>
          .
        </p>
      ) : (
        <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {filteredCatalog.map((item) => {
            const inCartQuantity = item.legacyKey
              ? cartQuantityByLegacyKey.get(item.legacyKey) ?? 0
              : 0;
            return (
            <li
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 dark:border-zinc-700 dark:bg-zinc-800"
            >
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-zinc-900 dark:text-zinc-100">
                  {item.name}
                </p>
                <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
                  {formatFCFA(item.unitPriceXof)}
                  {item.pricingType === 'kilo' ? ' / kg' : item.unitLabel ? ` / ${item.unitLabel}` : ''}
                  {item.description ? ` · ${item.description}` : ''}
                </p>
                {inCartQuantity > 0 && (
                  <p className="mt-1 inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[10.5px] font-black text-blue-800 dark:bg-blue-950 dark:text-teal-300">
                    × {inCartQuantity} dans votre déclaration
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => addToCart(item)}
                disabled={!item.legacyKey}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-2 text-[11.5px] font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={`Ajouter ${item.name}`}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Ajouter
              </button>
            </li>
            );
          })}
        </ul>
      )}

    </>
  );

  return (
    <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="flex items-center gap-2 text-[15px] font-black text-zinc-950 dark:text-zinc-50">
        {view === 'pickup' ? (
          <>
            <Truck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            Demander un ramassage à domicile
          </>
        ) : (
          <>
            <ShoppingBag className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            Déclarer un linge
          </>
        )}
      </h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
        {view === 'pickup'
          ? 'Sélectionnez vos vêtements, indiquez le lieu et la date : le montant exact est calculé par l’agence à l’envoi et s’affiche dès la confirmation. Le pressing confirme chaque demande avant d’envoyer un coursier ; votre position GPS, si vous l’ajoutez, est transmise uniquement à l’agence choisie.'
          : 'Ajoutez vos prestations au panier : l’agence recalculera le solde exact à la réception. Aucun paiement en ligne n’est demandé ici.'}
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
      {catalogBlock}
      {cart.length > 0 && (
        <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-800 dark:bg-blue-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-[13px] font-black text-zinc-900 dark:text-zinc-100">
              <PackagePlus className="h-4 w-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
              Votre déclaration
              <span className="text-[11.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                {cartItemCount} article(s)
              </span>
            </h4>
            <button
              type="button"
              onClick={() => {
                setCart([]);
                setCreateError(null);
              }}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Vider le panier
            </button>
          </div>
          <ul className="mt-3 space-y-2.5">
            {cart.map((line) => (
              <li key={line.legacyKey} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="min-w-[120px] flex-1 font-semibold text-zinc-800 dark:text-zinc-200">
                  {line.name}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(line.legacyKey, line.quantity - 1)}
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[12px] font-bold dark:border-zinc-600 dark:bg-zinc-900"
                  aria-label={`Retirer un ${line.name}`}
                >
                  −
                </button>
                <span className="w-8 text-center font-bold tabular-nums">{line.quantity}</span>
                <button
                  type="button"
                  onClick={() => updateQuantity(line.legacyKey, line.quantity + 1)}
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[12px] font-bold dark:border-zinc-600 dark:bg-zinc-900"
                  aria-label={`Ajouter un ${line.name}`}
                >
                  +
                </button>
                <input
                  type="text"
                  value={line.color}
                  onChange={(event) =>
                    setCart((current) =>
                      current.map((candidate) =>
                        candidate.legacyKey === line.legacyKey
                          ? { ...candidate, color: event.target.value.slice(0, 80) }
                          : candidate
                      )
                    )
                  }
                  placeholder="Couleur (option)"
                  className="w-32 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[12px] dark:border-zinc-600 dark:bg-zinc-900"
                  aria-label={`Couleur de ${line.name}`}
                />
                <span className="font-bold tabular-nums text-zinc-700 dark:text-zinc-200">
                  {formatFCFA(Math.round(line.unitPriceXof * line.quantity))}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(line.legacyKey, 0)}
                  className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950/40"
                  aria-label={`Retirer ${line.name}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                          ? 'bg-blue-600 text-white dark:bg-teal-400 dark:text-zinc-950'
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

          <p className="mt-3 text-[12.5px] text-zinc-600 dark:text-zinc-300">
            Total estimé <span className="font-black tabular-nums">{formatFCFA(cartTotal)}</span>
            {' '}— le solde éventuel et les frais sont recalculés par l’agence lors de la
            réception. Aucun paiement en ligne n’est demandé ici.
          </p>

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
                          ? 'bg-blue-600 text-white dark:bg-teal-400 dark:text-zinc-950'
                          : isDone
                            ? 'bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-950 dark:text-teal-300 dark:hover:bg-blue-900'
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
              <div className="mt-4">
                {catalogBlock}
                {cart.length > 0 ? (
                  <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-800 dark:bg-blue-950/30">
                    <p className="flex items-center gap-2 text-[13px] font-black text-zinc-900 dark:text-zinc-100">
                      <PackagePlus className="h-4 w-4 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                      Vos vêtements
                      <span className="text-[11.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {cartItemCount} article(s)
                      </span>
                    </p>
                    <ul className="mt-3 space-y-2.5">
                      {cart.map((line) => (
                        <li key={line.legacyKey} className="flex flex-wrap items-center gap-2 text-[13px]">
                          <span className="min-w-[120px] flex-1 font-semibold text-zinc-800 dark:text-zinc-200">
                            {line.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(line.legacyKey, line.quantity - 1)}
                            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[12px] font-bold dark:border-zinc-600 dark:bg-zinc-900"
                            aria-label={`Retirer un ${line.name}`}
                          >
                            −
                          </button>
                          <span className="w-8 text-center font-bold tabular-nums">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(line.legacyKey, line.quantity + 1)}
                            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[12px] font-bold dark:border-zinc-600 dark:bg-zinc-900"
                            aria-label={`Ajouter un ${line.name}`}
                          >
                            +
                          </button>
                          <input
                            type="text"
                            value={line.color}
                            onChange={(event) =>
                              setCart((current) =>
                                current.map((candidate) =>
                                  candidate.legacyKey === line.legacyKey
                                    ? { ...candidate, color: event.target.value.slice(0, 80) }
                                    : candidate
                                )
                              )
                            }
                            placeholder="Couleur (option)"
                            className="w-32 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-[12px] dark:border-zinc-600 dark:bg-zinc-900"
                            aria-label={`Couleur de ${line.name}`}
                          />
                          <span className="font-bold tabular-nums text-zinc-700 dark:text-zinc-200">
                            {formatFCFA(Math.round(line.unitPriceXof * line.quantity))}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(line.legacyKey, 0)}
                            className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50 dark:hover:bg-red-950/40"
                            aria-label={`Retirer ${line.name}`}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                      Sous-total des prestations (prix du catalogue) :{' '}
                      <span className="font-black tabular-nums">{formatFCFA(cartTotal)}</span>
                      {' '}— frais de ramassage/livraison et remise fidélité sont calculés par
                      l’agence à l’envoi ; le montant exact s’affichera dès l’envoi réussi.
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 rounded-2xl bg-zinc-50 px-4 py-4 text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                    Ajoutez les vêtements que le coursier récupérera : touchez « Ajouter » sur
                    chaque prestation souhaitée.
                  </p>
                )}
                {pickupErrorBox}
                <button
                  type="button"
                  onClick={() => goToPickupStep(2)}
                  className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-teal-400 dark:text-zinc-950 dark:hover:bg-teal-300"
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
                              : 'text-teal-700 dark:text-teal-300'
                          }`}
                        >
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {pickupLocation.accuracyM !== null &&
                          pickupLocation.accuracyM > ACCURACY_WARNING_M
                            ? `Position détectée (± ${pickupLocation.accuracyM} m) : ${formatCoordinates(pickupLocation.latitude, pickupLocation.longitude)}. Votre position semble approximative. Essayez à l'extérieur ou précisez votre adresse.`
                            : `Position exacte détectée${pickupLocation.accuracyM !== null ? ` (± ${pickupLocation.accuracyM} m)` : ''} : ${formatCoordinates(pickupLocation.latitude, pickupLocation.longitude)}. Précisez votre rue et votre repère ci-dessus : le coursier utilisera ce point GPS pour l'itinéraire.`}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPickupLocation(null);
                              setExactPositionError(null);
                            }}
                            className="text-[11.5px] font-semibold text-zinc-500 underline underline-offset-2 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                          >
                            Retirer la position GPS
                          </button>
                          <span className="text-[11.5px] text-zinc-400 dark:text-zinc-500">
                            Réappuyez sur « Utiliser ma position exacte » pour actualiser le point.
                          </span>
                        </p>
                      </>
                    )}
                    {!pickupLocation && !exactPositionError && (
                      <p className="mt-1.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                        Touchez « Utiliser ma position exacte » pour joindre la localisation GPS de
                        votre téléphone à votre demande, ou saisissez votre adresse à la main.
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
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-teal-400 dark:text-zinc-950 dark:hover:bg-teal-300"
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
                                ? 'bg-blue-600 text-white dark:bg-teal-400 dark:text-zinc-950'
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
                      {TIME_SLOTS.map((slot) => {
                        const isSelected = pickupSlot === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setPickupSlot(slot.id)}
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
                                ? 'bg-blue-600 text-white dark:bg-teal-400 dark:text-zinc-950'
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
                      {TIME_SLOTS.map((slot) => {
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
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-[13.5px] font-bold text-white transition hover:bg-blue-700 dark:bg-teal-400 dark:text-zinc-950 dark:hover:bg-teal-300"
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
                      <li key={line.legacyKey} className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                          {line.name} × {line.quantity}
                          {line.color.trim() ? ` (${line.color.trim()})` : ''}
                        </span>
                        <span className="font-bold tabular-nums text-zinc-700 dark:text-zinc-200">
                          {formatFCFA(Math.round(line.unitPriceXof * line.quantity))}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2.5 border-t border-zinc-200 pt-2.5 text-[12.5px] text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">
                    Sous-total des prestations (prix du catalogue) :{' '}
                    <span className="font-black tabular-nums">{formatFCFA(cartTotal)}</span>
                  </p>
                  <dl className="mt-2.5 space-y-1.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="font-bold text-zinc-800 dark:text-zinc-100">Ramassage :</dt>
                      <dd>
                        le {pickupDate} ·{' '}
                        {TIME_SLOTS.find((slot) => slot.id === pickupSlot)?.label ?? pickupSlot}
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
                        le {promisedDate} ·{' '}
                        {TIME_SLOTS.find((slot) => slot.id === pickupReturnSlot)?.label ??
                          pickupReturnSlot}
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
                  <p className="mt-3 rounded-xl bg-blue-50 px-3 py-2.5 text-[12px] leading-relaxed text-blue-900 dark:bg-blue-950/50 dark:text-blue-100">
                    Montant exact : l’agence calcule à l’envoi le total (prix du catalogue +
                    frais de ramassage et de livraison − votre remise fidélité). Ce montant,
                    figé par le serveur, s’affichera immédiatement après l’envoi et restera
                    visible dans le suivi ci-dessous.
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
                              ? 'bg-blue-600 text-white dark:bg-teal-400 dark:text-zinc-950'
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
    </section>
  );
};
