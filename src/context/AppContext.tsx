import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppContextType, ScreenId, SettingsTab, WorkshopTab } from './store/types';
import { useWorkspaceData } from './store/workspace';
import { useToast } from './store/toast';
import { useTheme } from './store/theme';
import { useNavigation } from './store/navigation';
import { useSubscriptionStore } from './store/subscription';
import { useShopSettingsStore } from './store/shopSettings';
import { useEmployeesStore } from './store/employees';
import { useInventoryStore } from './store/inventory';
import { useExpensesStore } from './store/expenses';
import { useCustomersStore } from './store/customers';
import { useOrdersStore } from './store/orders';
import { useLogisticsStore } from './store/logistics';
import { useStorageStore } from './store/storage';
import { useWorkspaceSyncStore } from './store/workspaceSync';
import { usePosDraft } from './store/posDraft';
import { useCartStore } from './store/cart';
import { useModals } from './store/modals';
import { createCartActions } from './store/cartActions';
import { createCustomerActions } from './store/customerActions';
import { createOrderActions } from './store/orderActions';
import { createStorageActions } from './store/storageActions';
import { createLogisticsActions } from './store/logisticsActions';
import { useServerPickupTasks } from './store/logisticsSync';
import { isLiveWorkspace, scopeStorageKey } from '../lib/workspaceScope';
import { isStaffRole, type StaffRole } from '../lib/staffAccess';
import {
  canAccessScreen as screenIsAllowed,
  getWorkspaceStaffRoles,
  resolveRoleAccess,
} from '../lib/roleAccess';
import { loadPersistedString, persistString } from '../lib/localPersistence';
import { createOrderFlowActions } from './store/orderFlow';
import { useKeyboardShortcuts } from './store/keyboardShortcuts';

// Types publics conservés à l'identique : les écrans continuent d'importer
// depuis ce module, qui n'est plus qu'une façade d'assemblage.
export type {
  ScreenId,
  SettingsTab,
  StoragePanelView,
  SubscriptionSource,
  WorkshopTab,
} from './store/types';

const AppContext = createContext<AppContextType | undefined>(undefined);

/** Vue de rôle choisie par un propriétaire, mémorisée par organisation. */
export const OWNER_ROLE_VIEW_STORAGE_KEY = 'pressingpro_owner_role_view';

/**
 * Magasin applicatif de l'ERP.
 *
 * Ce composant ne contient plus aucune logique métier : il appelle les
 * modules de `src/context/store/` dans l'ordre de leurs dépendances, puis
 * assemble leurs retours en un contrat `AppContextType` unique, vérifié par
 * TypeScript (annotation explicite de `value`).
 *
 * Ordre d'assemblage :
 * 1. fondations (portée, notification, thème, navigation) ;
 * 2. modules synchronisés ou plafonnés (abonnement, paramètres boutique) ;
 * 3. modules autonomes (personnel, stocks, dépenses) ;
 * 4. états du cœur couplé (clients, commandes, logistique, rangement,
 *    brouillon POS, panier, fenêtres) ;
 * 5. fabriques d'actions du cœur, qui reçoivent leurs dépendances
 *    inter-domaines en paramètres explicites ;
 * 6. raccourcis clavier globaux.
 */
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // --- 1. Fondations ------------------------------------------------------
  const { workspace, liveWorkspace, storageKey, seedList } = useWorkspaceData();
  const { notificationToast, showToast } = useToast();
  const notify = showToast;
  const { theme, setTheme, toggleTheme } = useTheme();
  const {
    activeScreen,
    setActiveScreen: setActiveScreenRaw,
    isSidebarCollapsed,
    toggleSidebar,
    isMobileMenuOpen,
    setMobileMenuOpen,
    toggleMobileMenu,
    workshopTabRequest,
    requestWorkshopTab: requestWorkshopTabRaw,
    clearWorkshopTabRequest,
    activeWorkshopTab,
    setActiveWorkshopTab,
    settingsTabRequest,
    requestSettingsTab: requestSettingsTabRaw,
    clearSettingsTabRequest,
  } = useNavigation({ notify });

  // --- Accès par rôle -------------------------------------------------------
  // Écrans proposés et écran d'arrivée selon les rôles actifs du compte
  // (voir `lib/roleAccess.ts`). Le propriétaire garde tous les écrans et
  // peut jouer un rôle absent depuis le sélecteur de la barre latérale ;
  // cette vue est mémorisée par organisation sur cet appareil. Pour les
  // autres comptes, la demande de vue est ignorée : seul le serveur (RLS,
  // RPC) décide des droits réels, l'interface ne fait que ne pas proposer
  // les écrans d'un autre métier.
  const staffRoles = useMemo(() => getWorkspaceStaffRoles(workspace), [workspace]);
  const isOrganizationOwner = staffRoles.includes('organization_owner');
  // Le sélecteur de vue est réservé au propriétaire en espace réel ; en
  // démonstration locale, il sert de bac à sable sans aucun droit serveur.
  const canPlayOtherRoles = isOrganizationOwner || !liveWorkspace;
  const ownerRoleViewStorageKey = scopeStorageKey(workspace, OWNER_ROLE_VIEW_STORAGE_KEY);
  const [ownerRoleView, setOwnerRoleViewState] = useState<StaffRole>(() => {
    const saved = loadPersistedString(ownerRoleViewStorageKey);
    return saved && isStaffRole(saved) ? saved : 'organization_owner';
  });
  useEffect(() => {
    if (canPlayOtherRoles) persistString(ownerRoleViewStorageKey, ownerRoleView);
  }, [canPlayOtherRoles, ownerRoleView, ownerRoleViewStorageKey]);

  const roleAccess = useMemo(
    () => resolveRoleAccess(staffRoles, canPlayOtherRoles ? ownerRoleView : null),
    [canPlayOtherRoles, ownerRoleView, staffRoles]
  );
  const { allowedScreens, homeScreen, roleView } = roleAccess;
  const canAccessScreen = useCallback(
    (screen: ScreenId) => screenIsAllowed(allowedScreens, screen),
    [allowedScreens]
  );
  const setActiveScreen = useCallback(
    (screen: ScreenId) => {
      if (allowedScreens.includes(screen)) {
        setActiveScreenRaw(screen);
        return;
      }
      setActiveScreenRaw(homeScreen);
      notify('Cet écran appartient à un autre rôle. Vous restez sur votre accueil.');
    },
    [allowedScreens, homeScreen, notify, setActiveScreenRaw]
  );
  const setOwnerRoleView = useCallback(
    (role: StaffRole) => {
      if (!canPlayOtherRoles) return;
      setOwnerRoleViewState(role);
      setActiveScreenRaw(resolveRoleAccess(staffRoles, role).homeScreen);
    },
    [canPlayOtherRoles, setActiveScreenRaw, staffRoles]
  );
  const requestWorkshopTab = useCallback(
    (tab: WorkshopTab) => {
      if (allowedScreens.includes('workshop')) {
        requestWorkshopTabRaw(tab);
        return;
      }
      setActiveScreenRaw(homeScreen);
      notify('L’atelier est réservé aux rôles production, caisse, gérant et propriétaire.');
    },
    [allowedScreens, homeScreen, notify, requestWorkshopTabRaw, setActiveScreenRaw]
  );
  const requestSettingsTab = useCallback(
    (tab: SettingsTab) => {
      if (allowedScreens.includes('settings')) {
        requestSettingsTabRaw(tab);
        return;
      }
      setActiveScreenRaw(homeScreen);
      notify('Les réglages sont réservés au gérant et au propriétaire.');
    },
    [allowedScreens, homeScreen, notify, requestSettingsTabRaw, setActiveScreenRaw]
  );

  // --- 2. Abonnement et paramètres boutique --------------------------------
  const {
    subscription,
    subscriptionSource,
    effectivePlanId,
    subscriptionModules,
    refreshSubscription,
    chooseSubscriptionPlan,
  } = useSubscriptionStore(workspace);
  const { shopSettings, updateShopSettings, settingsSync, retryShopSettingsSync } =
    useShopSettingsStore({ workspace, liveWorkspace, storageKey });

  // --- 3. Modules autonomes -------------------------------------------------
  const {
    employees,
    setEmployees,
    attendanceRecords,
    setAttendanceRecords,
    addEmployee,
    updateEmployee,
    setEmployeeStatus,
    markEmployeeRemote,
    upsertAttendance,
    removeAttendance,
  } = useEmployeesStore({ storageKey, seedList, effectivePlanId, notify });
  const {
    products,
    setProducts,
    stockMovements,
    setStockMovements,
    createProduct,
    updateProduct,
    setProductActive,
    recordStockMovement,
  } = useInventoryStore({ storageKey, seedList, notify });
  const {
    expenses,
    setExpenses,
    expenseCategories,
    setExpenseCategories,
    addExpense,
    updateExpense,
    cancelExpense,
    addExpenseCategory,
    renameExpenseCategory,
    setExpenseCategoryActive,
  } = useExpensesStore({ storageKey, seedList, notify });

  // --- 4. États du cœur couplé ----------------------------------------------
  const { customers, setCustomers } = useCustomersStore({ storageKey, seedList });
  const {
    orders,
    setOrders,
    nextTicketNumber,
    setNextTicketNumber,
    cashRegister,
    setCashRegister,
    closedZReports,
    closeCashRegisterZ,
  } = useOrdersStore({ storageKey, seedList, liveWorkspace });
  const { logisticsTasks, setLogisticsTasks, courierPositions, setCourierPositions } =
    useLogisticsStore({ storageKey, liveWorkspace });
  // Ramassages serveur (lecture filtrée par la RLS, temps réel) : personnel et coursier.
  useServerPickupTasks({
    shopId: liveWorkspace && isLiveWorkspace(workspace) ? workspace.shopId ?? null : null,
    enabled: liveWorkspace,
    setLogisticsTasks,
    onError: (message) => notify(`Tournées non synchronisées : ${message}`),
  });
  const {
    storageLocations,
    setStorageLocations,
    storageSync,
    retryStorageSync,
    focusedStorageOrderId,
    setFocusedStorageOrderId,
    storagePanelViewRequest,
    setStoragePanelViewRequest,
  } = useStorageStore({ workspace, liveWorkspace, storageKey });
  const { cartLines, setCartLines, selectedGarmentColor, setSelectedGarmentColor } =
    useCartStore({ storageKey, liveWorkspace });
  const {
    selectedCustomer,
    setSelectedCustomer,
    pickupOption,
    setPickupOption,
    promisedDateISO,
    setPromisedDateISO,
    orderFulfillmentMethod,
    setOrderFulfillmentMethod,
    deliveryAddress,
    setDeliveryAddress,
    deliveryAddressDetails,
    setDeliveryAddressDetails,
    deliveryDateISO,
    setDeliveryDateISO,
    deliveryTimeSlot,
    setDeliveryTimeSlot,
    pendingPickupTask,
    pendingPickupTaskId,
    setPendingPickupTaskId,
    focusedLogisticsTaskId,
    setFocusedLogisticsTaskId,
    orderNotes,
    setOrderNotes,
    depositAmount,
    setDepositAmount,
    paymentMethod,
    setPaymentMethod,
    paymentReference,
    setPaymentReference,
    selectedServiceFilter,
    setSelectedServiceFilter,
    selectedServiceCategory,
    setSelectedServiceCategory,
    orderStep,
    setOrderStep,
    resetLogisticsDraft,
    setDeliveryScheduleManual,
    setDeliveryDateISOState,
    setDeliveryTimeSlotState,
  } = usePosDraft({ customers, logisticsTasks, cartLines, storageKey, liveWorkspace });
  const {
    previewTicket,
    setPreviewTicket,
    closingZModalOpen,
    setClosingZModalOpen,
    newCustomerModalOpen,
    setNewCustomerModalOpen,
    smsModalData,
    setSmsModalData,
    activeHandoverOrder,
    setActiveHandoverOrder,
    shortcutHelpOpen,
    setShortcutHelpOpen,
  } = useModals({ orders });

  // --- 4 bis. Persistance durable des données métier ------------------------
  const {
    workspaceSync,
    retryWorkspaceSync,
    flushWorkspaceSync,
    clearWorkspaceSyncLog,
  } = useWorkspaceSyncStore({
    enabled: liveWorkspace && Boolean(workspace.shopId),
    shopId: workspace.shopId,
    role: workspace.userRole ?? null,
    storageKey,
    data: {
      customers,
      orders,
      cashRegister,
      nextTicketNumber,
      logisticsTasks,
      employees,
      attendanceRecords,
      products,
      stockMovements,
      expenses,
      expenseCategories,
    },
    setters: {
      customers: setCustomers,
      orders: setOrders,
      cashRegister: setCashRegister,
      nextTicketNumber: setNextTicketNumber,
      logisticsTasks: setLogisticsTasks,
      employees: setEmployees,
      attendanceRecords: setAttendanceRecords,
      products: setProducts,
      stockMovements: setStockMovements,
      expenses: setExpenses,
      expenseCategories: setExpenseCategories,
    },
  });

  // --- 5. Fabriques d'actions du cœur ---------------------------------------
  const {
    addCartItem,
    removeCartItem,
    updateCartItemQty,
    setCartLineExpress,
    updateCartLineColor,
    clearCart,
  } = createCartActions({
      selectedServiceFilter,
      pickupOption,
      selectedGarmentColor,
      setCartLines,
      setDepositAmount,
      notify,
    });
  const { addNewCustomer, markReadyOrdersAsNotifiedLocally } = createCustomerActions({
    customers,
    orders,
    setOrders,
    setCustomers,
    setSelectedCustomer,
    setNewCustomerModalOpen,
    notify,
  });
  const { submitNewOrder, moveOrderStatus, settleAndDeliverOrder } = createOrderActions({
    orders,
    setOrders,
    cartLines,
    selectedCustomer,
    pickupOption,
    promisedDateISO,
    orderFulfillmentMethod,
    deliveryAddress,
    deliveryAddressDetails,
    deliveryDateISO,
    deliveryTimeSlot,
    pendingPickupTask,
    pendingPickupTaskId,
    nextTicketNumber,
    setNextTicketNumber,
    setLogisticsTasks,
    setCashRegister,
    setCustomers,
    setPreviewTicket,
    paymentMethod,
    depositAmount,
    paymentReference,
    remoteEnabled: liveWorkspace && Boolean(workspace.shopId),
    remoteShopId: workspace.shopId ?? null,
    remoteOrganizationId: workspace.organizationId ?? null,
    storageKey,
    orderNotes,
    selectedServiceCategory,
    effectivePlanId,
    shopSettings,
    logisticsTasks,
    activeHandoverOrder,
    setActiveHandoverOrder,
    clearCart,
    resetLogisticsDraft,
    notify,
  });
  const {
    createStorageLocation,
    createStorageLocationSeries,
    updateStorageLocation,
    deleteStorageLocation,
    setStorageLocationActive,
    markOrderReadyAndStore,
    assignOrderStorage,
    clearOrderStorage,
    focusStorageOrder,
    clearStoragePanelViewRequest,
    openStorageLocationsConfig,
  } = createStorageActions({
    storageLocations,
    setStorageLocations,
    orders,
    setOrders,
    logisticsTasks,
    shopSettings,
    effectivePlanId,
    setFocusedStorageOrderId,
    setStoragePanelViewRequest,
    requestWorkshopTab,
    notify,
  });
  const {
    createPickupTask,
    updateLogisticsTask,
    assignLogisticsTask,
    startLogisticsTask,
    completePickupTask,
    completeDeliveryTask,
    markLogisticsTaskArrived,
    setLogisticsTaskDestination,
    recordCourierPosition,
    failLogisticsTask,
    cancelLogisticsTask,
    startOrderFromPickupTask,
    cancelPendingPickupConversion,
    focusLogisticsTask,
  } = createLogisticsActions({
    logisticsTasks,
    setLogisticsTasks,
    orders,
    setOrders,
    customers,
    setCustomers,
    employees,
    setCourierPositions,
    setCashRegister,
    shopSettings,
    activeHandoverOrder,
    setActiveHandoverOrder,
    selectedCustomer,
    pickupOption,
    promisedDateISO,
    pendingPickupTaskId,
    setCartLines,
    setDepositAmount,
    setSelectedCustomer,
    setOrderNotes,
    setOrderFulfillmentMethod,
    setDeliveryAddress,
    setDeliveryAddressDetails,
    setDeliveryScheduleManual,
    setDeliveryDateISOState,
    setDeliveryTimeSlotState,
    setPendingPickupTaskId,
    setSelectedServiceCategory,
    setOrderStep,
    setActiveScreen,
    setFocusedLogisticsTaskId,
    notify,
  });
  const { resetNewOrderFlow } = createOrderFlowActions({
    setSelectedServiceCategory,
    setOrderStep,
    resetLogisticsDraft,
    clearCart,
  });

  // --- 6. Raccourcis clavier globaux -----------------------------------------
  useKeyboardShortcuts({
    setActiveScreen,
    canAccessScreen,
    toggleSidebar,
    toggleTheme,
    previewTicket,
    setPreviewTicket,
    closingZModalOpen,
    setClosingZModalOpen,
    newCustomerModalOpen,
    setNewCustomerModalOpen,
    shortcutHelpOpen,
    setShortcutHelpOpen,
    notify,
  });

  // Annotation explicite : toute section du contrat oubliée ou mal typée
  // est refusée à la compilation.
  const value: AppContextType = {
    workspace,
    activeScreen,
    setActiveScreen,
    staffRoles,
    isOrganizationOwner,
    roleView,
    ownerRoleView,
    setOwnerRoleView,
    allowedScreens,
    homeScreen,
    canAccessScreen,
    orders,
    customers,
    cashRegister,
    closedZReports,
    closeCashRegisterZ,
    activeHandoverOrder,
    setActiveHandoverOrder,
    selectedCustomer,
    setSelectedCustomer,
    cartLines,
    addCartItem,
    removeCartItem,
    updateCartItemQty,
    setCartLineExpress,
    selectedGarmentColor,
    setSelectedGarmentColor,
    updateCartLineColor,
    clearCart,
    pickupOption,
    setPickupOption,
    promisedDateISO,
    setPromisedDateISO,
    orderFulfillmentMethod,
    setOrderFulfillmentMethod,
    deliveryAddress,
    setDeliveryAddress,
    deliveryAddressDetails,
    setDeliveryAddressDetails,
    deliveryDateISO,
    setDeliveryDateISO,
    deliveryTimeSlot,
    setDeliveryTimeSlot,
    pendingPickupTask,
    pendingPickupTaskId,
    nextTicketNumber,
    orderNotes,
    setOrderNotes,
    depositAmount,
    setDepositAmount,
    paymentMethod,
    setPaymentMethod,
    paymentReference,
    setPaymentReference,
    selectedServiceFilter,
    setSelectedServiceFilter,
    previewTicket,
    setPreviewTicket,
    closingZModalOpen,
    setClosingZModalOpen,
    newCustomerModalOpen,
    setNewCustomerModalOpen,
    smsModalData,
    setSmsModalData,
    submitNewOrder,
    moveOrderStatus,
    settleAndDeliverOrder,
    storageLocations,
    createStorageLocation,
    createStorageLocationSeries,
    updateStorageLocation,
    deleteStorageLocation,
    setStorageLocationActive,
    markOrderReadyAndStore,
    assignOrderStorage,
    clearOrderStorage,
    focusedStorageOrderId,
    setFocusedStorageOrderId,
    focusStorageOrder,
    storagePanelViewRequest,
    clearStoragePanelViewRequest,
    openStorageLocationsConfig,
    logisticsTasks,
    createPickupTask,
    updateLogisticsTask,
    assignLogisticsTask,
    startLogisticsTask,
    completePickupTask,
    completeDeliveryTask,
    markLogisticsTaskArrived,
    setLogisticsTaskDestination,
    courierPositions,
    recordCourierPosition,
    failLogisticsTask,
    cancelLogisticsTask,
    startOrderFromPickupTask,
    cancelPendingPickupConversion,
    focusedLogisticsTaskId,
    setFocusedLogisticsTaskId,
    focusLogisticsTask,
    workshopTabRequest,
    requestWorkshopTab,
    activeWorkshopTab,
    setActiveWorkshopTab,
    clearWorkshopTabRequest,
    settingsTabRequest,
    requestSettingsTab,
    clearSettingsTabRequest,
    addNewCustomer,
    markReadyOrdersAsNotifiedLocally,
    selectedServiceCategory,
    setSelectedServiceCategory,
    orderStep,
    setOrderStep,
    resetNewOrderFlow,
    isSidebarCollapsed,
    toggleSidebar,
    isMobileMenuOpen,
    setMobileMenuOpen,
    toggleMobileMenu,
    theme,
    setTheme,
    toggleTheme,
    shopSettings,
    updateShopSettings,
    settingsSync,
    retryShopSettingsSync,
    storageSync,
    retryStorageSync,
    workspaceSync,
    retryWorkspaceSync,
    flushWorkspaceSync,
    clearWorkspaceSyncLog,
    subscription,
    subscriptionSource,
    effectivePlanId,
    subscriptionModules,
    chooseSubscriptionPlan,
    refreshSubscription,
    shortcutHelpOpen,
    setShortcutHelpOpen,
    notificationToast,
    showToast,
    employees,
    attendanceRecords,
    addEmployee,
    updateEmployee,
    setEmployeeStatus,
    markEmployeeRemote,
    upsertAttendance,
    removeAttendance,
    products,
    stockMovements,
    createProduct,
    updateProduct,
    setProductActive,
    recordStockMovement,
    expenses,
    expenseCategories,
    addExpense,
    updateExpense,
    cancelExpense,
    addExpenseCategory,
    renameExpenseCategory,
    setExpenseCategoryActive,
  };

  if (liveWorkspace && !workspaceSync.initialized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 dark:bg-zinc-950">
        <div
          role="status"
          className="rounded-2xl border border-zinc-200 bg-white px-6 py-5 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
          <p className="text-sm font-bold text-zinc-900 dark:text-zinc-50">Restauration de vos données…</p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Lecture sécurisée de la dernière sauvegarde de l’agence.</p>
        </div>
      </main>
    );
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
