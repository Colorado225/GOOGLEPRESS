import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  AlertCircle,
  MessageCircle,
  ArrowRight,
  Ban,
  Bell,
  Building2,
  CheckCheck,
  CheckCircle2,
  Clock3,
  History,
  Link2,
  Loader2,
  LogOut,
  PackageCheck,
  Phone,
  Plus,
  RadioTower,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Shirt,
  Truck,
  UserRound,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Badge, type BadgeVariant } from '../common/DataTable';
import { formatFCFA } from '../../data/demoData';
import { formatLongDateTime, formatPromisedLong, parseStoredDateTime } from '../../lib/dates';
import {
  buildCustomerPathWithPressing,
  clearPendingInvitationToken,
  clearPendingPressingSlug,
  CUSTOMER_LOGIN_PATH,
  getMetadataString,
  mapSupabaseAuthError,
  normalizePhoneToE164,
  normalizePressingSlug,
  readPendingInvitationToken,
  readPendingPressingSlug,
  readPressingSlugFromSearch,
  savePendingPressingSlug,
} from '../../lib/customerAuth';
import {
  acceptCustomerLinkInvitation,
  cancelCustomerLinkRequest,
  countUnreadNotifications,
  formatPhoneDisplay,
  LINK_REQUEST_STATUS_LABELS,
  listMyCustomerLinkRequests,
  listMyCustomerNotifications,
  lookupPressingByPublicSlug,
  markAllCustomerNotificationsRead,
  markCustomerNotificationRead,
  NOTIFICATION_STATUS_LABELS,
  submitCustomerLinkRequest,
  subscribeToCustomerLinkRequests,
  type CustomerLinkRequestStatus,
  type CustomerNotificationItem,
  type MyCustomerLinkRequest,
  type PublicPressingInfo,
} from '../../lib/customerLinkVerification';
import {
  formatLogisticsSchedule,
  LOGISTICS_STATUS_LABELS,
} from '../../lib/logistics';
import {
  getOrderEventActorLabel,
  getOrderEventLabel,
  getOrderEventNote,
  getOrderProgressPercent,
  getOrderStatusRank,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_SEQUENCE,
  ORDER_TRACKING_STEP_LABELS,
} from '../../lib/orderTracking';
import { supabase } from '../../lib/supabase';
import {
  getCustomerProfile,
  listCustomerAccountLinks,
  listLinkedCustomers,
  listLinkedOrganizations,
  updateCustomerProfile,
  type CustomerAccountLink,
  type CustomerProfile,
  type LinkedCustomer,
  type LinkedOrganization,
} from '../../lib/supabaseCustomer';
import {
  listAccessibleShops,
  listCurrentMemberships,
  listRemoteOrderEvents,
  loadRemoteOrderTrackingSnapshot,
  subscribeToRemoteOrderTracking,
  type RemoteLogisticsTask,
  type RemoteMembership,
  type RemoteOrder,
  type RemoteOrderEvent,
  type RemoteShop,
  type RemoteTrackingRealtimeStatus,
} from '../../lib/supabaseOrders';
import {
  CUSTOMER_ORDER_FILTERS,
  customerPathForSection,
  filterCustomerOrders,
  getCustomerSection,
  summarizeCustomerOrders,
  type CustomerOrderFilter,
  type CustomerSectionId,
} from '../../lib/customerPortal';
import {
  CustomerMobileHeader,
  CustomerMobileTabs,
  CustomerSidebar,
} from './CustomerSidebar';
import {
  AuthAlert,
  authInputClassName,
  authLabelClassName,
  authSecondaryButtonClassName,
  type AuthNavigate,
} from '../auth/AuthShell';
import type { LogisticsTaskStatus, LogisticsTimeSlot, OrderStatus } from '../../types';
import { CustomerServicesPanel } from './CustomerServicesPanel';
import {
  CustomerMessagesPanel,
  type CustomerOrderFocus,
} from './CustomerMessagesPanel';

const ORDER_BADGE_VARIANTS: Record<OrderStatus, BadgeVariant> = {
  received: 'secondary',
  washing: 'info',
  ironing: 'warning',
  ready: 'purple',
  delivered: 'success',
};

const LOGISTICS_BADGE_VARIANTS: Record<LogisticsTaskStatus, BadgeVariant> = {
  scheduled: 'secondary',
  en_route: 'info',
  completed: 'success',
  failed: 'destructive',
  cancelled: 'outline',
};

const REALTIME_LABELS: Record<RemoteTrackingRealtimeStatus, string> = {
  idle: 'Hors ligne',
  connecting: 'Connexion…',
  subscribed: 'En direct',
  closed: 'Déconnecté',
  error: 'Erreur de suivi',
};

const LINK_REQUEST_BADGE_VARIANTS: Record<CustomerLinkRequestStatus, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  cancelled: 'secondary',
};

const formatRemoteDateTime = (value: string | null | undefined): string => {
  const date = parseStoredDateTime(value);
  return date ? formatLongDateTime(date) : 'Non renseigné';
};

const formatPromisedDate = (value: string): string => {
  const date = parseStoredDateTime(value);
  return date ? formatPromisedLong(date) : 'Non renseigné';
};

const getTicketLabel = (order: RemoteOrder): string =>
  order.ticket_label ?? `#TK-${order.ticket_number}`;

const getRemainingBalance = (order: RemoteOrder): number =>
  order.remaining_balance_xof ?? Math.max(0, order.total_xof - order.deposit_paid_xof);

const getLinesSummary = (order: RemoteOrder): string => {
  const lines: unknown = order.lines;
  if (!Array.isArray(lines)) return 'Articles non détaillés';
  const parts = lines
    .filter(
      (line): line is Record<string, unknown> =>
        Boolean(line && typeof line === 'object' && !Array.isArray(line))
    )
    .map((line) => {
      const name = typeof line.name === 'string' ? line.name : 'Article';
      const quantity = typeof line.quantity === 'number' ? line.quantity : null;
      const color = typeof line.color === 'string' && line.color ? ` (${line.color})` : '';
      return `${quantity && quantity > 1 ? `${quantity} × ` : ''}${name}${color}`;
    });
  return parts.length > 0 ? parts.join(' • ') : 'Articles non détaillés';
};

const isLogisticsTimeSlot = (value: string): value is LogisticsTimeSlot =>
  value === '08:00-10:00' ||
  value === '10:00-12:00' ||
  value === '14:00-16:00' ||
  value === '16:00-18:00' ||
  value === '18:00-20:00';

const formatTaskSchedule = (task: RemoteLogisticsTask): string =>
  isLogisticsTimeSlot(task.time_slot)
    ? formatLogisticsSchedule(task.scheduled_date, task.time_slot)
    : `${task.scheduled_date} • Créneau non renseigné`;

interface CustomerAccountPageProps {
  session: Session;
  onNavigate: AuthNavigate;
  /** Section active, lue dans l'URL par le portail client. */
  section: CustomerSectionId;
}

export const CustomerAccountPage: React.FC<CustomerAccountPageProps> = ({
  session,
  onNavigate,
  section,
}) => {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [links, setLinks] = useState<CustomerAccountLink[]>([]);
  const [customers, setCustomers] = useState<LinkedCustomer[]>([]);
  const [organizations, setOrganizations] = useState<LinkedOrganization[]>([]);
  const [memberships, setMemberships] = useState<RemoteMembership[]>([]);
  const [shops, setShops] = useState<RemoteShop[]>([]);
  const [orders, setOrders] = useState<RemoteOrder[]>([]);
  const [messagesUnread, setMessagesUnread] = useState(0);
  const [messageFocus, setMessageFocus] = useState<CustomerOrderFocus | null>(null);
  const [tasks, setTasks] = useState<RemoteLogisticsTask[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [events, setEvents] = useState<RemoteOrderEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsRefreshKey, setEventsRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] =
    useState<RemoteTrackingRealtimeStatus>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orderQuery, setOrderQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<CustomerOrderFilter>('toutes');
  const [notifFilter, setNotifFilter] = useState<'toutes' | 'non-lues'>('toutes');
  const [linkRequests, setLinkRequests] = useState<MyCustomerLinkRequest[]>([]);
  const [pressingInput, setPressingInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return readPressingSlugFromSearch(window.location.search) ?? readPendingPressingSlug() ?? '';
  });
  const [previewPressing, setPreviewPressing] = useState<PublicPressingInfo | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [submittingLinkRequest, setSubmittingLinkRequest] = useState(false);
  const [cancellingRequestId, setCancellingRequestId] = useState<string | null>(null);
  const [showNewRequestForm, setShowNewRequestForm] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotificationItem[]>([]);
  const [markingNotificationId, setMarkingNotificationId] = useState<string | null>(null);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const loadSequenceRef = useRef(0);
  const profileFormInitializedRef = useRef(false);
  const initialLookupDoneRef = useRef(false);
  const invitationAttemptRef = useRef(false);
  const orderDetailRef = useRef<HTMLElement>(null);

  const metadataName = getMetadataString(session.user.user_metadata, ['full_name', 'name']);
  const metadataPhone = getMetadataString(session.user.user_metadata, ['phone_e164', 'phone']);

  const loadAccount = useCallback(
    async (showSpinner = true, syncProfileForm = false): Promise<void> => {
      if (!supabase) return;
      const sequence = ++loadSequenceRef.current;
      if (showSpinner) setLoading(true);

      try {
        const [profileRow, linkRows, membershipRows, myRequestRows, notificationRows] =
          await Promise.all([
            getCustomerProfile(session.user.id),
            listCustomerAccountLinks(session.user.id),
            listCurrentMemberships(session.user.id),
            listMyCustomerLinkRequests(),
            listMyCustomerNotifications(30),
          ]);
        if (sequence !== loadSequenceRef.current) return;

        const customerIds = [...new Set(linkRows.map((link) => link.customer_id))];
        const organizationIds = [...new Set(linkRows.map((link) => link.organization_id))];
        const [customerRows, organizationRows, snapshot, shopRows] = await Promise.all([
          listLinkedCustomers(customerIds),
          listLinkedOrganizations(organizationIds),
          customerIds.length > 0
            ? loadRemoteOrderTrackingSnapshot(null)
            : Promise.resolve({ orders: [] as RemoteOrder[], logisticsTasks: [] as RemoteLogisticsTask[] }),
          customerIds.length > 0 ? listAccessibleShops() : Promise.resolve([] as RemoteShop[]),
        ]);
        if (sequence !== loadSequenceRef.current) return;

        const customerIdSet = new Set(customerIds);
        const visibleOrders = snapshot.orders.filter((order) =>
          customerIdSet.has(order.customer_id)
        );
        const visibleOrderIds = new Set(visibleOrders.map((order) => order.id));
        const visibleTasks = snapshot.logisticsTasks.filter(
          (task) => task.order_id && visibleOrderIds.has(task.order_id)
        );

        setProfile(profileRow);
        setLinks(linkRows);
        setLinkRequests(myRequestRows);
        setNotifications(notificationRows);
        setCustomers(customerRows);
        setOrganizations(organizationRows);
        setMemberships(membershipRows);
        setShops(shopRows);
        setOrders(visibleOrders);
        setTasks(visibleTasks);
        setSelectedOrderId((current) =>
          current && visibleOrderIds.has(current)
            ? current
            : visibleOrders[0]?.id ?? null
        );
        setLastSyncAt(new Date());
        setError(null);

        if (syncProfileForm || !profileFormInitializedRef.current) {
          setProfileName(profileRow?.display_name ?? metadataName ?? '');
          setProfilePhone(profileRow?.phone_e164 ?? metadataPhone ?? session.user.phone ?? '');
          profileFormInitializedRef.current = true;
        }
      } catch (loadError: unknown) {
        if (sequence !== loadSequenceRef.current) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'Votre espace client n’a pas pu être chargé.'
        );
      } finally {
        if (showSpinner && sequence === loadSequenceRef.current) setLoading(false);
      }
    },
    [metadataName, metadataPhone, session.user.id, session.user.phone]
  );

  useEffect(() => {
    void loadAccount(true, true);
  }, [loadAccount]);

  // Lien de rattachement unique reçu du pressing : activé une seule fois dès
  // l'ouverture de l'espace (session requise), puis le jeton est effacé du
  // stockage local quoi qu'il arrive — un échec s'explique à l'écran.
  useEffect(() => {
    if (invitationAttemptRef.current) return;
    invitationAttemptRef.current = true;
    const pendingToken = readPendingInvitationToken();
    if (!pendingToken) return;
    clearPendingInvitationToken();
    void (async () => {
      try {
        const result = await acceptCustomerLinkInvitation(pendingToken);
        setMessage(
          result.alreadyLinked
            ? `✓ Votre compte est déjà rattaché à ${result.organizationName ?? 'ce pressing'}.`
            : `✓ Bienvenue ! Votre compte est maintenant rattaché à ${result.organizationName ?? 'votre pressing'} : retrouvez vos commandes ci-dessous.`
        );
        await loadAccount(false, false);
      } catch (acceptError: unknown) {
        setError(
          acceptError instanceof Error
            ? acceptError.message
            : 'Ce lien de rattachement est invalide ou expiré.'
        );
      }
    })();
  }, [loadAccount]);

  useEffect(() => {
    if (!supabase) return;
    return subscribeToRemoteOrderTracking({
      onChange: () => {
        void loadAccount(false, false).then(() => {
          setEventsRefreshKey((key) => key + 1);
        });
      },
      onStatus: setRealtimeStatus,
    });
  }, [loadAccount]);

  useEffect(() => {
    if (!supabase) return;
    return subscribeToCustomerLinkRequests({
      filter: `user_id=eq.${session.user.id}`,
      onChange: () => {
        void loadAccount(false, false);
      },
    });
  }, [loadAccount, session.user.id]);

  const handleLookupPressing = useCallback(async (slugToLookup: string) => {
    const normalized = normalizePressingSlug(slugToLookup);
    if (!normalized) {
      setPreviewPressing(null);
      setLookupError('Saisissez un identifiant de pressing valide (ex. alpha-cocody-fictif).');
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    try {
      const found = await lookupPressingByPublicSlug(normalized);
      if (!found) {
        setPreviewPressing(null);
        setLookupError('Aucun pressing actif ne correspond à cet identifiant.');
        return;
      }
      setPreviewPressing(found);
      savePendingPressingSlug(found.publicSlug);
    } catch (lookupErr: unknown) {
      setPreviewPressing(null);
      setLookupError(
        lookupErr instanceof Error
          ? lookupErr.message
          : 'Impossible de vérifier cet identifiant de pressing.'
      );
    } finally {
      setLookupBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialLookupDoneRef.current) return;
    initialLookupDoneRef.current = true;
    const urlSlug =
      typeof window !== 'undefined' ? readPressingSlugFromSearch(window.location.search) : null;
    if (urlSlug) {
      savePendingPressingSlug(urlSlug);
      setPressingInput(urlSlug);
      setShowNewRequestForm(true);
      void handleLookupPressing(urlSlug);
      // La demande de rattachement vit désormais dans la section
      // « Mes pressings » : on y amène le client dès l'ouverture du lien,
      // en conservant le slug dans l'URL.
      onNavigate(
        buildCustomerPathWithPressing(customerPathForSection('pressings'), urlSlug),
        { replace: true }
      );
      return;
    }
    const storedSlug = readPendingPressingSlug();
    if (storedSlug) {
      // Même traitement que le slug d'URL : le formulaire de demande doit
      // être rouvert après retour de session, même si un autre pressing est
      // déjà rattaché (le slug stocké n'est effacé qu'après envoi explicite).
      setPressingInput(storedSlug);
      setShowNewRequestForm(true);
      void handleLookupPressing(storedSlug);
      onNavigate(customerPathForSection('pressings'), { replace: true });
    }
  }, [handleLookupPressing, onNavigate]);

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  useEffect(() => {
    if (!supabase || !selectedOrderId) {
      setEvents([]);
      setEventsLoading(false);
      return;
    }

    let cancelled = false;
    setEventsLoading(true);
    listRemoteOrderEvents(selectedOrderId)
      .then((nextEvents) => {
        if (!cancelled) {
          // Double protection côté interface : le portail client ne montre
          // jamais un événement interne, même avec un compte mixte équipe.
          setEvents(nextEvents.filter((event) => event.visibility === 'customer'));
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'L’historique de cette commande n’a pas pu être chargé.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setEventsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [eventsRefreshKey, selectedOrder?.updated_at, selectedOrderId]);

  const customersById = useMemo(
    () => new Map(customers.map((customer) => [customer.id, customer])),
    [customers]
  );
  const organizationsById = useMemo(
    () => new Map(organizations.map((organization) => [organization.id, organization])),
    [organizations]
  );
  const shopsById = useMemo(() => new Map(shops.map((shop) => [shop.id, shop])), [shops]);
  // Fiche client liée par pressing (organisation), pour la messagerie.
  const customerByOrganization = useMemo(() => {
    const customerById = new Map(customers.map((customer) => [customer.id, customer]));
    const map = new Map<string, LinkedCustomer>();
    for (const link of links) {
      const customer = customerById.get(link.customer_id);
      if (customer) map.set(link.organization_id, customer);
    }
    return map;
  }, [customers, links]);
  const orderLabels = useMemo(
    () => Object.fromEntries(orders.map((order) => [order.id, getTicketLabel(order)])),
    [orders]
  );
  const handleMessageFocusHandled = useCallback(() => setMessageFocus(null), []);
  const tasksByOrderId = useMemo(() => {
    const map = new Map<string, RemoteLogisticsTask[]>();
    for (const task of tasks) {
      if (!task.order_id) continue;
      const current = map.get(task.order_id) ?? [];
      current.push(task);
      map.set(task.order_id, current);
    }
    return map;
  }, [tasks]);

  const hasStaffMembership = memberships.some((membership) => membership.status === 'active');
  const accountDisplayName = profile?.display_name ?? metadataName ?? session.user.email ?? 'Mon compte';
  const selectedTasks = selectedOrder ? tasksByOrderId.get(selectedOrder.id) ?? [] : [];
  const pendingRequests = useMemo(
    () => linkRequests.filter((request) => request.status === 'pending'),
    [linkRequests]
  );
  const pastRequests = useMemo(
    () => linkRequests.filter((request) => request.status !== 'pending'),
    [linkRequests]
  );
  const hasProfilePhone = Boolean(profile?.phone_e164);
  const unreadNotificationsCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications]
  );

  const activeSection = getCustomerSection(section);
  const realtimeVariant: 'success' | 'destructive' | 'warning' =
    realtimeStatus === 'subscribed'
      ? 'success'
      : realtimeStatus === 'error'
        ? 'destructive'
        : 'warning';

  // Commandes enrichies pour la recherche et les filtres de la section
  // « Mes commandes » : solde restant et texte recherchable réels.
  const enrichedOrders = useMemo(
    () =>
      orders.map((order) => ({
        order,
        status: order.status,
        remainingXof: getRemainingBalance(order),
        searchText: `${getTicketLabel(order)} ${getLinesSummary(order)} ${
          shopsById.get(order.shop_id)?.name ?? ''
        } ${ORDER_STATUS_LABELS[order.status]}`,
      })),
    [orders, shopsById]
  );

  const ordersSummary = useMemo(
    () => summarizeCustomerOrders(enrichedOrders),
    [enrichedOrders]
  );

  const filteredOrders = useMemo(
    () => filterCustomerOrders(enrichedOrders, orderFilter, orderQuery).map((entry) => entry.order),
    [enrichedOrders, orderFilter, orderQuery]
  );

  const orderFilterCounts = useMemo(() => {
    const counts = {} as Record<CustomerOrderFilter, number>;
    for (const filter of CUSTOMER_ORDER_FILTERS) {
      counts[filter.id] = filterCustomerOrders(enrichedOrders, filter.id, '').length;
    }
    return counts;
  }, [enrichedOrders]);

  const visibleNotifications = useMemo(
    () =>
      notifFilter === 'non-lues'
        ? notifications.filter((item) => item.status !== 'read')
        : notifications,
    [notifications, notifFilter]
  );

  const goToSection = useCallback(
    (nextSection: CustomerSectionId) => {
      setMobileMenuOpen(false);
      if (nextSection !== section) onNavigate(customerPathForSection(nextSection));
    },
    [onNavigate, section]
  );

  const goToOrder = useCallback(
    (orderId: string) => {
      setSelectedOrderId(orderId);
      goToSection('commandes');
    },
    [goToSection]
  );

  const handleMarkNotificationRead = async (deliveryId: string) => {
    if (!supabase || markingNotificationId) return;
    setMarkingNotificationId(deliveryId);
    setError(null);
    try {
      await markCustomerNotificationRead(deliveryId);
      setNotifications((current) =>
        current.map((item) =>
          item.deliveryId === deliveryId
            ? { ...item, status: 'read', readAt: item.readAt ?? new Date().toISOString() }
            : item
        )
      );
    } catch (markError: unknown) {
      setError(
        markError instanceof Error
          ? markError.message
          : 'Impossible de marquer cette notification comme lue.'
      );
    } finally {
      setMarkingNotificationId(null);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!supabase || markingAllRead || unreadNotificationsCount === 0) return;
    setMarkingAllRead(true);
    setError(null);
    try {
      await markAllCustomerNotificationsRead();
      const nowIso = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) =>
          item.status === 'read' ? item : { ...item, status: 'read', readAt: item.readAt ?? nowIso }
        )
      );
    } catch (markError: unknown) {
      setError(
        markError instanceof Error
          ? markError.message
          : 'Impossible de marquer vos notifications comme lues.'
      );
    } finally {
      setMarkingAllRead(false);
    }
  };

  const saveProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || savingProfile) return;

    const phoneE164 = normalizePhoneToE164(profilePhone);
    if (profileName.trim().length < 2) {
      setError('Saisissez votre nom complet.');
      setMessage(null);
      return;
    }
    if (!phoneE164) {
      setError('Saisissez un numéro valide, par exemple 07 00 00 00 00.');
      setMessage(null);
      return;
    }

    setSavingProfile(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await updateCustomerProfile({
        userId: session.user.id,
        displayName: profileName,
        phoneE164,
      });
      setProfile(updated);
      setProfileName(updated.display_name ?? profileName);
      setProfilePhone(updated.phone_e164 ?? phoneE164);
      setMessage(
        'Coordonnées enregistrées. Le pressing devra toujours vérifier ce numéro avant de relier ou modifier la liaison de vos commandes.'
      );
    } catch (saveError: unknown) {
      setError(mapSupabaseAuthError(saveError));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitLinkRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || submittingLinkRequest) return;

    const normalized = normalizePressingSlug(pressingInput);
    if (!normalized) {
      setLookupError('Saisissez un identifiant de pressing valide (lettres minuscules, chiffres et tirets).');
      return;
    }
    if (!profile?.phone_e164) {
      setError('Enregistrez d’abord votre numéro de téléphone dans « Mon compte » avant d’envoyer une demande.');
      return;
    }

    setSubmittingLinkRequest(true);
    setError(null);
    setMessage(null);
    setLookupError(null);
    try {
      const result = await submitCustomerLinkRequest(normalized);
      clearPendingPressingSlug();
      setPreviewPressing(null);
      setPressingInput('');
      setShowNewRequestForm(false);
      await loadAccount(false, false);
      setMessage(
        result.alreadyPending
          ? `Une demande est déjà en cours de vérification chez ${result.shopName}.`
          : `Demande envoyée à ${result.shopName}. Votre rattachement sera actif après vérification humaine de votre numéro.`
      );
    } catch (submitError: unknown) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : 'Impossible d’envoyer votre demande de rattachement.'
      );
    } finally {
      setSubmittingLinkRequest(false);
    }
  };

  const handleCancelLinkRequest = async (requestId: string) => {
    if (!supabase || cancellingRequestId) return;
    setCancellingRequestId(requestId);
    setError(null);
    setMessage(null);
    try {
      await cancelCustomerLinkRequest(requestId);
      await loadAccount(false, false);
      setMessage('Votre demande de rattachement a été annulée.');
    } catch (cancelError: unknown) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : 'Impossible d’annuler cette demande.'
      );
    } finally {
      setCancellingRequestId(null);
    }
  };

  const signOut = async () => {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    const { error: signOutError } = await supabase.auth.signOut();
    setSigningOut(false);
    if (signOutError) {
      setError(mapSupabaseAuthError(signOutError));
      return;
    }
    onNavigate(CUSTOMER_LOGIN_PATH, { replace: true });
  };

  return (
    <main className="min-h-screen bg-[#f4f4f5] text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <div className="flex min-h-screen w-full items-stretch">
        <CustomerSidebar
          displayName={accountDisplayName}
          email={session.user.email ?? null}
          section={section}
          badges={{
            messagesUnread,
            notificationsUnread: unreadNotificationsCount,
            pendingLinkRequests: pendingRequests.length,
            readyOrders: ordersSummary.pretes,
          }}
          realtimeLabel={REALTIME_LABELS[realtimeStatus]}
          onSelectSection={goToSection}
          onRefresh={() => {
            void loadAccount(true, true);
            setEventsRefreshKey((key) => key + 1);
          }}
          refreshing={loading}
          onSignOut={() => void signOut()}
          signingOut={signingOut}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-5xl space-y-4 px-4 pb-10 sm:px-6">
            <CustomerMobileHeader
              displayName={accountDisplayName}
              realtimeLabel={REALTIME_LABELS[realtimeStatus]}
              realtimeVariant={realtimeVariant}
              onOpenMenu={() => setMobileMenuOpen(true)}
            />
            <CustomerMobileTabs
              section={section}
              badges={{
                messagesUnread,
                notificationsUnread: unreadNotificationsCount,
                pendingLinkRequests: pendingRequests.length,
                readyOrders: ordersSummary.pretes,
              }}
              onSelectSection={goToSection}
            />

            <div className="flex flex-wrap items-start justify-between gap-3 pt-4 lg:pt-6">
              <div className="min-w-0">
                <h1 className="text-[22px] font-black tracking-tight sm:text-[26px]">
                  {activeSection.label}
                </h1>
                <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {activeSection.description}
                </p>
              </div>
              <div className="hidden flex-wrap items-center gap-2 lg:flex">
                <Badge variant={realtimeVariant}>
                  <RadioTower className="h-3.5 w-3.5" aria-hidden="true" />
                  {REALTIME_LABELS[realtimeStatus]}
                </Badge>
                <button
                  type="button"
                  onClick={() => {
                    void loadAccount(true, true);
                    setEventsRefreshKey((key) => key + 1);
                  }}
                  disabled={loading}
                  className={authSecondaryButtonClassName}
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  )}
                  Actualiser
                </button>
              </div>
            </div>

        {section === 'accueil' && (
        <section className="rounded-3xl bg-[#09090b] p-6 text-white shadow-xl shadow-zinc-950/10">
          <p className="text-[12px] font-black uppercase tracking-[0.18em] text-blue-300">
            Bienvenue
          </p>
          <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
            {accountDisplayName}
          </h1>
          <p className="mt-2 text-[13.5px] text-zinc-300">
            {session.user.email ?? 'Compte connecté'}
            {lastSyncAt
              ? ` · Dernière lecture à ${new Intl.DateTimeFormat('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                }).format(lastSyncAt)}`
              : ''}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Badge variant="info">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              {links.length} fiche(s) client liée(s)
            </Badge>
            <Badge variant="purple">
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {orders.length} commande(s) visible(s)
            </Badge>
            {hasStaffMembership && (
              <Badge variant="warning">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Ce compte possède aussi un rôle équipe
              </Badge>
            )}
          </div>
        </section>
        )}

        {error ? <AuthAlert tone="error">{error}</AuthAlert> : null}
        {message ? <AuthAlert tone="success">{message}</AuthAlert> : null}

        {loading && !profile && links.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-5 text-[13.5px] font-semibold text-zinc-600 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
            Chargement de votre espace client…
          </p>
        ) : (
          <>
            {section === 'accueil' && (
              <div className="space-y-4">
                {/* Indicateurs : calculés uniquement sur les commandes
                    visibles des fiches liées (aucun chiffre d'exemple). */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => {
                      setOrderFilter('en-cours');
                      goToSection('commandes');
                    }}
                    className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-400/60"
                  >
                    <PackageCheck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    <p className="mt-2 text-[22px] font-black tabular-nums leading-none">{ordersSummary.enCours}</p>
                    <p className="mt-1 text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">Commande(s) en cours</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderFilter('pretes');
                      goToSection('commandes');
                    }}
                    className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-400/60"
                  >
                    <CheckCircle2 className="h-5 w-5 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                    <p className="mt-2 text-[22px] font-black tabular-nums leading-none">{ordersSummary.pretes}</p>
                    <p className="mt-1 text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">Prête(s) à retirer</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderFilter('a-payer');
                      goToSection('commandes');
                    }}
                    className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-400/60"
                  >
                    <Wallet className="h-5 w-5 text-amber-600 dark:text-amber-300" aria-hidden="true" />
                    <p className="mt-2 text-[16px] font-black tabular-nums leading-tight">{formatFCFA(ordersSummary.resteAPayerXof)}</p>
                    <p className="mt-1 text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">
                      Reste à payer{ordersSummary.aPayerCount > 0 ? ` · ${ordersSummary.aPayerCount} commande(s)` : ''}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToSection('notifications')}
                    className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-400/60"
                  >
                    <Bell className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    <p className="mt-2 text-[22px] font-black tabular-nums leading-none">{unreadNotificationsCount}</p>
                    <p className="mt-1 text-[12px] font-semibold text-zinc-500 dark:text-zinc-400">Notification(s) non lue(s)</p>
                  </button>
                </div>

                {/* À faire maintenant : déduit des données réelles du compte. */}
                <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                  <h2 className="flex items-center gap-2 text-[15px] font-black">
                    <Clock3 className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    À faire maintenant
                  </h2>
                  <ul className="mt-3 space-y-2">
                    {!profile?.phone_e164 && (
                      <li>
                        <button type="button" onClick={() => goToSection('compte')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-left text-[13px] transition hover:bg-amber-100/70 dark:border-amber-800 dark:bg-amber-950/40 dark:hover:bg-amber-950/60">
                          <Phone className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                          <span className="flex-1 font-semibold text-amber-950 dark:text-amber-100">Enregistrez votre numéro de téléphone pour vous rattacher à un pressing.</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                        </button>
                      </li>
                    )}
                    {links.length === 0 && (
                      <li>
                        <button type="button" onClick={() => goToSection('pressings')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-left text-[13px] transition hover:bg-amber-100/70 dark:border-amber-800 dark:bg-amber-950/40 dark:hover:bg-amber-950/60">
                          <Building2 className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                          <span className="flex-1 font-semibold text-amber-950 dark:text-amber-100">Rattachez votre pressing pour retrouver vos commandes.</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                        </button>
                      </li>
                    )}
                    {pendingRequests.length > 0 && (
                      <li>
                        <button type="button" onClick={() => goToSection('pressings')} className="flex w-full items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-left text-[13px] transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700/60">
                          <Clock3 className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-300" aria-hidden="true" />
                          <span className="flex-1 font-semibold text-zinc-800 dark:text-zinc-100">{pendingRequests.length} demande(s) de rattachement en cours de vérification.</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                        </button>
                      </li>
                    )}
                    {ordersSummary.pretes > 0 && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setOrderFilter('pretes');
                            goToSection('commandes');
                          }}
                          className="flex w-full items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-3.5 py-3 text-left text-[13px] transition hover:bg-blue-100/70 dark:border-blue-800 dark:bg-blue-950/30 dark:hover:bg-blue-950/50"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                          <span className="flex-1 font-semibold text-blue-950 dark:text-blue-100">{ordersSummary.pretes} commande(s) prête(s) à retirer chez le pressing.</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                        </button>
                      </li>
                    )}
                    {ordersSummary.aPayerCount > 0 && (
                      <li>
                        <button
                          type="button"
                          onClick={() => {
                            setOrderFilter('a-payer');
                            goToSection('commandes');
                          }}
                          className="flex w-full items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-left text-[13px] transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-700/60"
                        >
                          <Wallet className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-300" aria-hidden="true" />
                          <span className="flex-1 font-semibold text-zinc-800 dark:text-zinc-100">Solde restant : {formatFCFA(ordersSummary.resteAPayerXof)} sur {ordersSummary.aPayerCount} commande(s).</span>
                          <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                        </button>
                      </li>
                    )}
                    {profile?.phone_e164 && links.length > 0 && pendingRequests.length === 0 && ordersSummary.pretes === 0 && ordersSummary.aPayerCount === 0 && (
                      <li className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-[13px] dark:border-zinc-700 dark:bg-zinc-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                        <span className="font-semibold text-zinc-700 dark:text-zinc-200">Tout est à jour : aucune action requise pour le moment.</span>
                      </li>
                    )}
                  </ul>
                </section>

                {/* Actions rapides vers les autres sections d'activité. */}
                <section aria-label="Actions rapides" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <button type="button" onClick={() => goToSection('nouvelle-commande')} className="rounded-3xl bg-[#0b111a] p-4 text-left text-white shadow-md transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200">
                    <Shirt className="h-5 w-5" aria-hidden="true" />
                    <p className="mt-2 text-[13.5px] font-black leading-tight">Déclarer un linge</p>
                    <p className="mt-0.5 text-[11.5px] opacity-70">Nouvelle commande</p>
                  </button>
                  <button type="button" onClick={() => goToSection('ramassage')} className="rounded-3xl bg-[#0b111a] p-4 text-left text-white shadow-md transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200">
                    <Truck className="h-5 w-5" aria-hidden="true" />
                    <p className="mt-2 text-[13.5px] font-black leading-tight">Demander un ramassage</p>
                    <p className="mt-0.5 text-[11.5px] opacity-70">À domicile, avec GPS</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderFilter('toutes');
                      goToSection('commandes');
                    }}
                    className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-blue-400/60"
                  >
                    <PackageCheck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    <p className="mt-2 text-[13.5px] font-black leading-tight">Suivre mes commandes</p>
                    <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">Production &amp; remise</p>
                  </button>
                  <button type="button" onClick={() => goToSection('pressings')} className="rounded-3xl border border-zinc-200 bg-white p-4 text-left shadow-2xs transition hover:border-blue-300 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-blue-400/60">
                    <Building2 className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    <p className="mt-2 text-[13.5px] font-black leading-tight">Mes pressings</p>
                    <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">{links.length} fiche(s) liée(s)</p>
                  </button>
                </section>

                {orders.length > 0 && (
                  <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-[15px] font-black">
                        <PackageCheck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                        Dernières commandes
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setOrderFilter('toutes');
                          goToSection('commandes');
                        }}
                        className="inline-flex items-center gap-1 text-[12.5px] font-bold text-blue-700 hover:underline dark:text-blue-300"
                      >
                        Tout voir
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <ul className="mt-4 space-y-2.5">
                      {orders.slice(0, 3).map((order) => {
                        const shop = shopsById.get(order.shop_id);
                        const remaining = getRemainingBalance(order);
                        return (
                          <li key={order.id}>
                            <button
                              type="button"
                              onClick={() => goToOrder(order.id)}
                              className="w-full rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-left transition hover:border-blue-300 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:border-blue-400/60"
                            >
                              <span className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[13px] font-black text-zinc-950 dark:text-zinc-50">
                                  {getTicketLabel(order)}
                                  {shop ? ` · ${shop.name}` : ''}
                                </span>
                                <Badge variant={ORDER_BADGE_VARIANTS[order.status]} size="sm">
                                  {ORDER_STATUS_LABELS[order.status]}
                                </Badge>
                              </span>
                              <span className="mt-0.5 block truncate text-[12px] text-zinc-500 dark:text-zinc-400">
                                {getLinesSummary(order)}
                              </span>
                              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700" aria-hidden="true">
                                <span
                                  className="block h-full rounded-full bg-blue-600 dark:bg-blue-400"
                                  style={{ width: `${getOrderProgressPercent(order.status)}%` }}
                                />
                              </span>
                              <span className="mt-1.5 flex flex-wrap gap-x-3 text-[11.5px] font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                                <span>Promis : {formatPromisedDate(order.promised_at)}</span>
                                <span>{remaining > 0 ? `Reste ${formatFCFA(remaining)}` : 'Soldée'}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {tasks.some((task) => task.status === 'scheduled' || task.status === 'en_route') && (
                  <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                    <h2 className="flex items-center gap-2 text-[15px] font-black">
                      <Truck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                      Prochains passages
                    </h2>
                    <ul className="mt-3 space-y-2">
                      {tasks
                        .filter((task) => task.status === 'scheduled' || task.status === 'en_route')
                        .slice(0, 3)
                        .map((task) => {
                          const linkedOrder = task.order_id ? orders.find((o) => o.id === task.order_id) : undefined;
                          return (
                            <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-zinc-50 px-3.5 py-3 text-[12.5px] dark:bg-zinc-800">
                              <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                                {task.kind === 'pickup' ? 'Ramassage' : 'Livraison'}
                                {linkedOrder ? ` · ${getTicketLabel(linkedOrder)}` : ''} · {formatTaskSchedule(task)}
                              </span>
                              <Badge variant={LOGISTICS_BADGE_VARIANTS[task.status]} size="sm">
                                {LOGISTICS_STATUS_LABELS[task.status]}
                              </Badge>
                            </li>
                          );
                        })}
                    </ul>
                  </section>
                )}
              </div>
            )}

            <div className="space-y-4">
            {section === 'compte' && (
              <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="flex items-center gap-2 text-[15px] font-black">
                  <UserRound className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                  Mes coordonnées
                </h2>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Le numéro doit être exactement celui communiqué au pressing.
                  Il est déclaré ici, puis vérifié par l’équipe avant liaison.
                </p>
                <form onSubmit={(event) => void saveProfile(event)} className="mt-4 space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="customer-profile-name"
                      className="mb-1.5 block text-[12px] font-black uppercase tracking-wide text-zinc-600 dark:text-zinc-300"
                    >
                      Nom complet
                    </label>
                    <input
                      id="customer-profile-name"
                      type="text"
                      value={profileName}
                      onChange={(event) => setProfileName(event.target.value)}
                      autoComplete="name"
                      disabled={savingProfile}
                      className={authInputClassName}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="customer-profile-phone"
                      className="mb-1.5 block text-[12px] font-black uppercase tracking-wide text-zinc-600 dark:text-zinc-300"
                    >
                      Téléphone des dépôts
                    </label>
                    <input
                      id="customer-profile-phone"
                      type="tel"
                      value={profilePhone}
                      onChange={(event) => setProfilePhone(event.target.value)}
                      autoComplete="tel"
                      inputMode="tel"
                      disabled={savingProfile}
                      className={authInputClassName}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className={`${authSecondaryButtonClassName} w-full`}
                  >
                    {savingProfile ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4" aria-hidden="true" />
                    )}
                    Enregistrer mes coordonnées
                  </button>
                </form>

                <dl className="mt-5 space-y-2 border-t border-zinc-100 pt-4 text-[12.5px] dark:border-zinc-800">
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="font-semibold text-zinc-500 dark:text-zinc-400">Adresse e-mail de session</dt>
                    <dd className="font-bold text-zinc-900 dark:text-zinc-100">{session.user.email ?? 'Non renseignée'}</dd>
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="font-semibold text-zinc-500 dark:text-zinc-400">Fiches client liées</dt>
                    <dd className="font-bold tabular-nums text-zinc-900 dark:text-zinc-100">{links.length}</dd>
                  </div>
                  {lastSyncAt && (
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="font-semibold text-zinc-500 dark:text-zinc-400">Dernière lecture</dt>
                      <dd className="font-semibold text-zinc-700 dark:text-zinc-200">
                        {new Intl.DateTimeFormat('fr-FR', {
                          dateStyle: 'full',
                          timeStyle: 'short',
                        }).format(lastSyncAt)}
                      </dd>
                    </div>
                  )}
                </dl>
                {hasStaffMembership && (
                  <p className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12.5px] leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Ce compte possède aussi un rôle équipe : utilisez l’application métier
                    (tableau de bord du pressing) pour le travail quotidien, et cet espace
                    uniquement pour vos commandes personnelles liées.
                  </p>
                )}
              </section>
            )}

            {section === 'pressings' && (
              <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-[15px] font-black">
                    <Link2 className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    Mes rattachements aux pressings
                  </h2>
                  {links.length > 0 && !showNewRequestForm && (
                    <button
                      type="button"
                      onClick={() => setShowNewRequestForm(true)}
                      className={authSecondaryButtonClassName}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Rattacher un autre pressing
                    </button>
                  )}
                </div>

                {/* Cas 1 : aucun rattachement actif et aucune demande en attente */}
                {links.length === 0 && pendingRequests.length === 0 && (
                  <div className="mt-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4 text-[13px] leading-relaxed text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <p className="font-black">Votre compte est créé</p>
                    <p className="mt-1.5">
                      Votre compte est créé. Pour retrouver vos commandes, vous devez le rattacher à votre pressing.
                    </p>
                    <p className="mt-2 flex items-center gap-2 font-semibold">
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      {profile?.phone_e164
                        ? formatPhoneDisplay(profile.phone_e164)
                        : metadataPhone
                          ? `${metadataPhone} (à enregistrer ci-contre)`
                          : 'Numéro non renseigné'}
                    </p>
                    {hasStaffMembership && (
                      <p className="mt-3 border-t border-amber-200 pt-3 dark:border-amber-800">
                        Ce compte possède un rôle équipe : utilisez l’application métier pour le travail du pressing, et cet espace uniquement pour vos commandes personnelles liées.
                      </p>
                    )}
                  </div>
                )}

                {/* Cas 4 & 5 : liaisons actives (multi-pressings indépendants) */}
                {links.length > 0 && (
                  <div className="mt-4 space-y-2.5">
                    <p className="text-[12px] font-black uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      Pressings liés ({links.length})
                    </p>
                    <ul className="space-y-3">
                      {links.map((link) => {
                        const customer = customersById.get(link.customer_id);
                        const organization = organizationsById.get(link.organization_id);
                        return (
                          <li
                            key={link.id}
                            className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-800"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="font-black text-zinc-950 dark:text-zinc-50">
                                  {organization?.name ?? 'Pressing lié'}
                                </p>
                                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400">
                                  Fiche : {customer?.full_name ?? 'Nom non renseigné'} ·{' '}
                                  {customer?.phone_display ?? formatPhoneDisplay(link.verified_phone_e164)}
                                </p>
                              </div>
                              <Badge variant="success" size="sm">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                Numéro vérifié
                              </Badge>
                            </div>
                            {customer && (
                              <p className="mt-2 text-[12.5px] font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
                                {customer.deposits_count} dépôt(s) · Solde de la fiche :{' '}
                                {formatFCFA(customer.balance_xof)}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {/* Cas 2 : demandes en attente */}
                {pendingRequests.length > 0 && (
                  <div className="mt-4 space-y-2.5">
                    <p className="text-[12px] font-black uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      Demandes en cours ({pendingRequests.length})
                    </p>
                    <ul className="space-y-3">
                      {pendingRequests.map((request) => (
                        <li
                          key={request.id}
                          className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-800/80 dark:bg-amber-950/30"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-black text-zinc-950 dark:text-zinc-50">
                                {request.shopName}
                                {request.shopCity ? ` · ${request.shopCity}` : ''}
                              </p>
                              <p className="mt-0.5 text-[12.5px] text-amber-900 dark:text-amber-100">
                                Votre demande de rattachement est en cours de vérification par le pressing.
                              </p>
                              <p className="mt-1.5 text-[12px] text-zinc-600 dark:text-zinc-300">
                                Numéro déclaré : <span className="font-mono font-semibold">{formatPhoneDisplay(request.submittedPhoneE164)}</span> · Envoyée le {formatRemoteDateTime(request.createdAt)}
                              </p>
                            </div>
                            <Badge variant={LINK_REQUEST_BADGE_VARIANTS[request.status]} size="sm">
                              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                              {LINK_REQUEST_STATUS_LABELS[request.status]}
                            </Badge>
                          </div>
                          <div className="mt-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void handleCancelLinkRequest(request.id)}
                              disabled={cancellingRequestId === request.id}
                              className={authSecondaryButtonClassName}
                            >
                              {cancellingRequestId === request.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Ban className="h-4 w-4" aria-hidden="true" />
                              )}
                              Annuler la demande
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Formulaire explicite de demande de rattachement */}
                {(links.length === 0 || showNewRequestForm) && (
                  <form
                    onSubmit={(event) => void handleSubmitLinkRequest(event)}
                    className="mt-4 space-y-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-800/70"
                    noValidate
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-black text-zinc-950 dark:text-zinc-50">
                          Envoyer une demande à un pressing
                        </p>
                        <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-zinc-400">
                          Saisissez l’identifiant public communiqué par votre pressing (ou ouvrez le lien / QR code reçu au comptoir).
                        </p>
                      </div>
                      {links.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowNewRequestForm(false);
                            setLookupError(null);
                          }}
                          className="text-[12px] font-semibold text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                        >
                          Fermer
                        </button>
                      )}
                    </div>

                    {!hasProfilePhone && (
                      <AuthAlert tone="warning">
                        Enregistrez d’abord votre numéro de téléphone dans « Mes coordonnées » avant d’envoyer votre demande.
                      </AuthAlert>
                    )}

                    {/* L'input ne doit pas porter `flex-1` lui-même : dans un
                        conteneur `flex-col sm:flex-row`, flex-1 (basis 0 %)
                        l'écrasait à 0 px de haut en mobile et 0 px de large
                        en bureau — il était invisible. Le conteneur flex-1
                        est donc un wrapper, uniquement en `sm:`. */}
                    <div>
                      <label htmlFor="customer-pressing-slug" className={authLabelClassName}>
                        Identifiant public du pressing
                      </label>
                      <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                        <div className="min-w-0 sm:flex-1">
                          <input
                            id="customer-pressing-slug"
                            type="text"
                            value={pressingInput}
                            onChange={(event) => {
                              setPressingInput(event.target.value);
                              setLookupError(null);
                              setPreviewPressing(null);
                            }}
                            placeholder="Ex. alpha-cocody-fictif"
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                            disabled={submittingLinkRequest || lookupBusy}
                            className={authInputClassName}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleLookupPressing(pressingInput)}
                          disabled={lookupBusy || submittingLinkRequest || !pressingInput.trim()}
                          className={`${authSecondaryButtonClassName} shrink-0 sm:w-auto`}
                        >
                          {lookupBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Search className="h-4 w-4" aria-hidden="true" />
                          )}
                          Vérifier
                        </button>
                      </div>
                    </div>

                    {lookupError && (
                      <p className="flex items-start gap-1.5 text-[12px] font-semibold text-rose-700 dark:text-rose-300">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {lookupError}
                      </p>
                    )}

                    {previewPressing && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-[12.5px] text-blue-950 dark:border-blue-800 dark:bg-blue-950/35 dark:text-blue-100">
                        <p className="font-black">
                          {previewPressing.shopName}
                          {previewPressing.city ? ` · ${previewPressing.city}` : ''}
                        </p>
                        <p className="mt-0.5 text-[12px] opacity-85">
                          Organisation : {previewPressing.organizationName} ({previewPressing.publicSlug})
                        </p>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={
                        submittingLinkRequest ||
                        !pressingInput.trim() ||
                        !hasProfilePhone
                      }
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submittingLinkRequest ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      Envoyer la demande de rattachement
                    </button>
                  </form>
                )}

                {/* Cas 3 : historique des demandes refusées / annulées / approuvées */}
                {pastRequests.length > 0 && (
                  <div className="mt-4 space-y-2.5 border-t border-zinc-100 pt-4 dark:border-zinc-800">
                    <p className="text-[12px] font-black uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      Historique des demandes ({pastRequests.length})
                    </p>
                    <ul className="space-y-2.5">
                      {pastRequests.map((request) => (
                        <li
                          key={request.id}
                          className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-[12.5px] dark:border-zinc-700 dark:bg-zinc-800/50"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-zinc-950 dark:text-zinc-50">
                                {request.shopName}
                                {request.shopCity ? ` · ${request.shopCity}` : ''}
                              </p>
                              <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                                {formatRemoteDateTime(request.createdAt)}
                                {request.reviewedAt
                                  ? ` · Traitée le ${formatRemoteDateTime(request.reviewedAt)}`
                                  : ''}
                              </p>
                            </div>
                            <Badge variant={LINK_REQUEST_BADGE_VARIANTS[request.status]} size="sm">
                              {request.status === 'rejected' ? (
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : request.status === 'approved' ? (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {LINK_REQUEST_STATUS_LABELS[request.status]}
                            </Badge>
                          </div>

                          {request.status === 'rejected' && (
                            <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50/80 p-2.5 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-100">
                              <p className="font-semibold">
                                Motif : {request.rejectionReasonLabel ?? 'Demande refusée'}
                              </p>
                              {request.rejectionMessage && (
                                <p className="mt-1 text-[12px]">{request.rejectionMessage}</p>
                              )}
                              {request.shopPublicSlug && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPressingInput(request.shopPublicSlug ?? '');
                                    setShowNewRequestForm(true);
                                    void handleLookupPressing(request.shopPublicSlug ?? '');
                                  }}
                                  className="mt-2 text-[12px] font-bold text-rose-800 underline underline-offset-2 hover:text-rose-950 dark:text-rose-200"
                                >
                                  Soumettre une nouvelle demande à ce pressing
                                </button>
                              )}
                            </div>
                          )}

                          {request.notificationStatus === 'delivered' ||
                          request.notificationStatus === 'read' ? (
                            <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              Notification dans l’application :{' '}
                              {NOTIFICATION_STATUS_LABELS[request.notificationStatus]}.
                            </p>
                          ) : request.notificationStatus === 'pending' ? (
                            <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                              Notification enregistrée dans votre espace client.
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
            </div>

            {section === 'notifications' && notifications.length === 0 && (
              <section className="rounded-3xl border border-dashed border-zinc-300 bg-white p-6 text-center shadow-2xs dark:border-zinc-700 dark:bg-zinc-900">
                <Bell className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-600" aria-hidden="true" />
                <h2 className="mt-3 text-[15px] font-black">Aucune notification</h2>
                <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Vous recevrez ici les réponses de vos pressings : rattachement approuvé
                  ou refusé, et mises à jour importantes de vos demandes.
                </p>
              </section>
            )}

            {section === 'notifications' && notifications.length > 0 && (
              <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-[15px] font-black">
                    <Bell className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    Mes notifications
                    {unreadNotificationsCount > 0 && (
                      <Badge variant="info" size="sm">
                        {unreadNotificationsCount} non lue{unreadNotificationsCount > 1 ? 's' : ''}
                      </Badge>
                    )}
                  </h2>
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllNotificationsRead()}
                      disabled={markingAllRead}
                      className={authSecondaryButtonClassName}
                    >
                      {markingAllRead ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCheck className="h-4 w-4" aria-hidden="true" />
                      )}
                      Tout marquer comme lu
                    </button>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer les notifications">
                  {(
                    [
                      { id: 'toutes', label: 'Toutes' },
                      { id: 'non-lues', label: `Non lues (${unreadNotificationsCount})` },
                    ] as const
                  ).map((chip) => {
                    const isSelected = notifFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setNotifFilter(chip.id)}
                        className={`rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                          isSelected
                            ? 'bg-zinc-950 text-white dark:bg-zinc-50 dark:text-zinc-950'
                            : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                {visibleNotifications.length === 0 ? (
                  <p className="mt-4 rounded-2xl bg-zinc-50 px-4 py-5 text-center text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                    Aucune notification non lue. Tout est à jour.
                  </p>
                ) : (
                <ul className="mt-4 space-y-2.5">
                  {visibleNotifications.map((item) => {
                    const isUnread = item.status !== 'read';
                    return (
                      <li
                        key={item.deliveryId}
                        className={`rounded-2xl border p-4 text-[13px] transition ${
                          isUnread
                            ? 'border-blue-200 bg-blue-50/70 dark:border-blue-800 dark:bg-blue-950/30'
                            : 'border-zinc-200 bg-zinc-50/70 dark:border-zinc-700 dark:bg-zinc-800/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-black text-zinc-950 dark:text-zinc-50">
                                {item.title}
                              </p>
                              <Badge
                                variant={
                                  item.eventType === 'customer_link_request.approved'
                                    ? 'success'
                                    : item.eventType === 'customer_link_request.rejected'
                                      ? 'destructive'
                                      : 'secondary'
                                }
                                size="sm"
                              >
                                {isUnread ? 'Non lue' : 'Lue'}
                              </Badge>
                            </div>
                            {item.body && (
                              <p className="leading-relaxed text-zinc-700 dark:text-zinc-200">
                                {item.body}
                              </p>
                            )}
                            <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400">
                              {formatRemoteDateTime(item.deliveredAt ?? item.createdAt)}
                              {item.shopName ? ` · ${item.shopName}` : ''}
                              {item.externalPushPending
                                ? ' · Notification Web Push en attente d’un service externe configuré.'
                                : ''}
                            </p>
                          </div>
                          {isUnread && (
                            <button
                              type="button"
                              onClick={() => void handleMarkNotificationRead(item.deliveryId)}
                              disabled={markingNotificationId === item.deliveryId}
                              className={authSecondaryButtonClassName}
                            >
                              {markingNotificationId === item.deliveryId ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                              )}
                              Marquer comme lue
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                )}
              </section>
            )}

            {/* Une seule instance, toujours montée : panier et point GPS
                survivent au changement d'onglet ; seule la vue affichée
                suit la section (masquée hors nouvelle-commande/ramassage). */}
            {links.length > 0 && (
              <div className={section === 'nouvelle-commande' || section === 'ramassage' ? '' : 'hidden'}>
                <CustomerServicesPanel
                  links={links}
                  customers={customers}
                  shops={shops}
                  view={section === 'ramassage' ? 'pickup' : 'order'}
                  onOrderCreated={(order) => {
                    setSelectedOrderId(order.id);
                    goToSection('commandes');
                  }}
                  onRefresh={() => void loadAccount(false, false)}
                />
              </div>
            )}

            {links.length === 0 && (section === 'nouvelle-commande' || section === 'ramassage') && (
              <section className="rounded-3xl border border-dashed border-amber-300 bg-amber-50 p-6 text-center shadow-2xs dark:border-amber-800 dark:bg-amber-950/40">
                <Truck className="mx-auto h-8 w-8 text-amber-400 dark:text-amber-300" aria-hidden="true" />
                <h2 className="mt-3 text-[15px] font-black text-amber-950 dark:text-amber-100">
                  Rattachez d’abord votre pressing
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-amber-900 dark:text-amber-100">
                  Pour déclarer un linge ou demander un ramassage, votre compte doit
                  être relié à la fiche client de votre pressing.
                </p>
                <button
                  type="button"
                  onClick={() => goToSection('pressings')}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  Aller à Mes pressings
                </button>
              </section>
            )}

            <div className={section === 'messages' ? '' : 'hidden'}>
              <CustomerMessagesPanel
                shops={shops}
                customerByOrganization={customerByOrganization}
                orderLabels={orderLabels}
                focusOrder={messageFocus}
                onFocusHandled={handleMessageFocusHandled}
                onUnreadChange={setMessagesUnread}
              />
            </div>

            {section === 'commandes' && links.length === 0 && (
              <section className="rounded-3xl border border-dashed border-amber-300 bg-amber-50 p-6 text-center shadow-2xs dark:border-amber-800 dark:bg-amber-950/40">
                <PackageCheck className="mx-auto h-8 w-8 text-amber-400 dark:text-amber-300" aria-hidden="true" />
                <h2 className="mt-3 text-[15px] font-black text-amber-950 dark:text-amber-100">Aucune commande à suivre pour le moment</h2>
                <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-amber-900 dark:text-amber-100">
                  Rattachez votre pressing pour retrouver vos commandes et leur suivi en temps réel.
                </p>
                <button
                  type="button"
                  onClick={() => goToSection('pressings')}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-zinc-950 px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-950 dark:hover:bg-zinc-200"
                >
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  Aller à Mes pressings
                </button>
              </section>
            )}

            {section === 'commandes' && links.length > 0 && (() => {
              const activeCount = orders.filter((order) => order.status !== 'delivered').length;
              const readyCount = orders.filter((order) => order.status === 'ready').length;
              const totalRemaining = orders.reduce((sum, order) => sum + getRemainingBalance(order), 0);
              const selectedRemaining = selectedOrder ? getRemainingBalance(selectedOrder) : 0;
              const scrollToOrderDetail = () => {
                orderDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              };

              return (
              <>
              <div className={`grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] ${selectedOrder ? 'pb-24 xl:pb-0' : ''}`}>
                <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-[15px] font-black">
                      <PackageCheck className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                      Mes commandes
                    </h2>
                    {orders.length > 0 && (
                      <p className="text-[12px] font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
                        {activeCount} en cours
                        {readyCount > 0 ? ` · ${readyCount} prête${readyCount > 1 ? 's' : ''}` : ''}
                        {totalRemaining > 0 ? ` · ${formatFCFA(totalRemaining)} dus` : ' · Tout soldé'}
                      </p>
                    )}
                  </div>

                  {orders.length === 0 ? (
                    <p className="mt-4 rounded-2xl bg-zinc-50 px-4 py-5 text-center text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      Aucune commande pour le moment.
                    </p>
                  ) : (
                    <>
                    <div className="relative mt-4">
                      <Search
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={orderQuery}
                        onChange={(event) => setOrderQuery(event.target.value)}
                        placeholder="Rechercher un ticket, un article, un pressing…"
                        aria-label="Rechercher dans mes commandes"
                        className={`${authInputClassName} pl-10`}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer mes commandes">
                      {CUSTOMER_ORDER_FILTERS.map((filter) => {
                        const isSelected = orderFilter === filter.id;
                        return (
                          <button
                            key={filter.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setOrderFilter(filter.id)}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold transition ${
                              isSelected
                                ? 'bg-zinc-950 text-white dark:bg-zinc-50 dark:text-zinc-950'
                                : 'border border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {filter.label}
                            <span className={`tabular-nums ${isSelected ? 'opacity-80' : 'text-zinc-400 dark:text-zinc-500'}`}>
                              {orderFilterCounts[filter.id]}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {filteredOrders.length === 0 ? (
                      <p className="mt-4 rounded-2xl bg-zinc-50 px-4 py-5 text-center text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        Aucune commande ne correspond à ce filtre
                        {orderQuery.trim() ? ` et à « ${orderQuery.trim()} »` : ''}.{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setOrderFilter('toutes');
                            setOrderQuery('');
                          }}
                          className="font-bold text-blue-700 underline underline-offset-2 dark:text-blue-300"
                        >
                          Réinitialiser
                        </button>
                      </p>
                    ) : (
                    <ul className="mt-4 space-y-3">
                      {filteredOrders.map((order) => {
                        const shop = shopsById.get(order.shop_id);
                        const orderTasks = tasksByOrderId.get(order.id) ?? [];
                        const latestTask = orderTasks[0];
                        const remaining = getRemainingBalance(order);
                        const selected = selectedOrderId === order.id;
                        return (
                          <li
                            key={order.id}
                            className={`rounded-2xl border p-4 transition ${
                              selected
                                ? 'border-blue-300 bg-blue-50/70 dark:border-blue-700 dark:bg-blue-950/30'
                                : 'border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="font-black text-zinc-950 dark:text-zinc-50">
                                  {getTicketLabel(order)}
                                  {shop ? ` · ${shop.name}` : ''}
                                </p>
                                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400">
                                  {getLinesSummary(order)}
                                </p>
                              </div>
                              <Badge variant={ORDER_BADGE_VARIANTS[order.status]}>
                                {ORDER_STATUS_LABELS[order.status]}
                              </Badge>
                            </div>

                            <div className="mt-4" aria-label={`Progression : ${ORDER_STATUS_LABELS[order.status]}`}>
                              <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
                                {ORDER_STATUS_SEQUENCE.map((status) => (
                                  <div key={status} className="min-w-0 text-center">
                                    <div
                                      className={`h-2 rounded-full ${
                                        getOrderStatusRank(status) <= getOrderStatusRank(order.status)
                                          ? 'bg-blue-600 dark:bg-blue-400'
                                          : 'bg-zinc-200 dark:bg-zinc-700'
                                      }`}
                                    />
                                    <p className="mt-1 truncate text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                                      {ORDER_TRACKING_STEP_LABELS[status]}
                                    </p>
                                  </div>
                                ))}
                              </div>
                              <p className="mt-1.5 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                                Production : {getOrderProgressPercent(order.status)} %
                              </p>
                            </div>

                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                              <span className="inline-flex items-center gap-1.5">
                                <Clock3 className="h-4 w-4" aria-hidden="true" />
                                Promis : {formatPromisedDate(order.promised_at)}
                              </span>
                              <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                                <Wallet className="h-4 w-4" aria-hidden="true" />
                                {remaining > 0 ? `Reste ${formatFCFA(remaining)}` : 'Soldée'}
                              </span>
                              {latestTask ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <Truck className="h-4 w-4" aria-hidden="true" />
                                  {latestTask.kind === 'pickup' ? 'Ramassage' : 'Livraison'} :{' '}
                                  {LOGISTICS_STATUS_LABELS[latestTask.status]} ·{' '}
                                  {formatTaskSchedule(latestTask)}
                                </span>
                              ) : (
                                <span>
                                  {order.fulfillment_method === 'home_delivery'
                                    ? 'Livraison à domicile prévue'
                                    : 'Retrait au comptoir'}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedOrderId(order.id);
                                if (typeof window !== 'undefined' && window.innerWidth < 1280) {
                                  requestAnimationFrame(scrollToOrderDetail);
                                }
                              }}
                              aria-pressed={selected}
                              className={`${authSecondaryButtonClassName} mt-4 min-h-11`}
                            >
                              <History className="h-4 w-4" aria-hidden="true" />
                              Voir l’historique
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    )}
                    </>
                  )}
                </section>

                <section
                  ref={orderDetailRef}
                  className="scroll-mt-24 rounded-3xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <h2 className="flex items-center gap-2 text-[15px] font-black">
                    <History className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                    Historique de suivi
                  </h2>

                  {!selectedOrder ? (
                    <p className="mt-4 text-[13px] text-zinc-500 dark:text-zinc-400">
                      Sélectionnez une commande pour voir ses étapes.
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 text-[12.5px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {getTicketLabel(selectedOrder)} · Dernière mise à jour :{' '}
                        {formatRemoteDateTime(selectedOrder.updated_at)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setMessageFocus({ orderId: selectedOrder.id, shopId: selectedOrder.shop_id });
                          goToSection('messages');
                        }}
                        className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12.5px] font-bold text-blue-800 transition hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200 dark:hover:bg-blue-950"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        Poser une question sur cette commande
                      </button>

                      {selectedTasks.length > 0 && (
                        <div className="mt-4 rounded-2xl bg-zinc-50 p-3.5 dark:bg-zinc-800">
                          <p className="flex items-center gap-2 text-[12.5px] font-black text-zinc-800 dark:text-zinc-100">
                            <Truck className="h-4 w-4" aria-hidden="true" />
                            Ramassage & livraison
                          </p>
                          <ul className="mt-2 space-y-2">
                            {selectedTasks.map((task) => (
                              <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                                <span>
                                  {task.kind === 'pickup' ? 'Ramassage' : 'Livraison'} ·{' '}
                                  {formatTaskSchedule(task)}
                                </span>
                                <Badge variant={LOGISTICS_BADGE_VARIANTS[task.status]} size="sm">
                                  {LOGISTICS_STATUS_LABELS[task.status]}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {eventsLoading ? (
                        <p className="mt-5 flex items-center gap-2 text-[13px] font-semibold text-zinc-500 dark:text-zinc-400">
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Chargement de l’historique…
                        </p>
                      ) : events.length === 0 ? (
                        <p className="mt-5 rounded-2xl bg-zinc-50 px-4 py-4 text-[13px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                          Aucun événement visible pour cette commande.
                        </p>
                      ) : (
                        <ol className="mt-5 space-y-4">
                          {events.map((event, index) => {
                            const note = getOrderEventNote(event.payload);
                            return (
                              <li key={event.id} className="relative flex gap-3">
                                {index < events.length - 1 && (
                                  <span
                                    className="absolute left-[5px] top-4 h-[calc(100%-8px)] w-px bg-zinc-200 dark:bg-zinc-700"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-white bg-blue-600 shadow-sm dark:border-zinc-900" />
                                <div className="min-w-0">
                                  <p className="text-[13px] font-black text-zinc-950 dark:text-zinc-50">
                                    {getOrderEventLabel(event)}
                                  </p>
                                  <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-zinc-400">
                                    {formatRemoteDateTime(event.created_at)} ·{' '}
                                    {getOrderEventActorLabel(event.actor_type)}
                                  </p>
                                  {note && (
                                    <p className="mt-1.5 rounded-lg bg-zinc-50 px-2.5 py-2 text-[12.5px] leading-relaxed text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                                      {note}
                                    </p>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </>
                  )}
                </section>
              </div>

              {selectedOrder && (
                <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95 xl:hidden">
                  <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-black text-zinc-950 dark:text-zinc-50">
                        {getTicketLabel(selectedOrder)} · {ORDER_STATUS_LABELS[selectedOrder.status]}
                      </p>
                      <p className="truncate text-[12px] font-semibold text-zinc-500 tabular-nums dark:text-zinc-400">
                        {selectedRemaining > 0 ? `Reste ${formatFCFA(selectedRemaining)}` : 'Soldée'}
                        {' · '}
                        {getOrderProgressPercent(selectedOrder.status)} %
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={scrollToOrderDetail}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-bold text-white transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-400 dark:text-zinc-950 dark:hover:bg-blue-300"
                    >
                      <History className="h-4 w-4" aria-hidden="true" />
                      Voir le suivi
                    </button>
                  </div>
                </div>
              )}
              </>
              );
            })()}
          </>
        )}
          </div>
        </div>
      </div>
    </main>
  );
};
