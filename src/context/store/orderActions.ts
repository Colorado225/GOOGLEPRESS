import type { Dispatch, SetStateAction } from 'react';
import type {
  CashRegisterData,
  Customer,
  FulfillmentMethod,
  LaundryOrder,
  LogisticsTask,
  LogisticsTimeSlot,
  OrderLine,
  OrderStatus,
  PickupOption,
  ServiceCategory,
  ShopSettings,
} from '../../types';
import { fireOrderCelebration } from '../../registry/magicui/confetti';
import { calculateOrderTotals, isOrderLineExpress, resolveOrderPickupOption } from '../../lib/pricing';
import {
  formatPromised,
  isValidISODate,
  nowDateTime,
  nowISODateTime,
  resolvePromisedDate,
  todayISO,
} from '../../lib/dates';
import {
  PAYMENT_METHOD_LABELS,
  isHomeDeliveryOrder,
  normalizeLogisticsFee,
} from '../../lib/logistics';
import {
  isCourierOperatingDate,
  isLogisticsSlotAvailable,
  resolveDeliveryFeeForAddress,
} from '../../lib/logisticsOptions';
import { generateDeliveryCode } from '../../lib/deliveryProof';
import { appendOrderPayment, creditCashRegister } from '../../lib/cashRegister';
import { countOrdersInMonth, guardMonthlyOrderCount } from '../../lib/planAccess';
import type { SubscriptionPlanId } from '../../lib/subscription';
import { createLocalId as genId } from '../../lib/localPersistence';
import {
  createRemoteOrder,
  markRemoteOrderDelivered,
  transitionRemoteOrderStatus,
  type RemoteOrder,
} from '../../lib/supabaseOrders';
import { recordRemoteOrderPayment } from '../../lib/supabasePayments';
import { resolveRemoteCustomerId } from '../../lib/supabaseCustomer';
import { syncRemoteCatalog } from '../../lib/supabaseCatalog';
import {
  buildPosRemoteOrderInput,
  clearPosOrderIntentKey,
  fingerprintPosOrderIntent,
  getOrCreatePosOrderIntentKey,
  mapLocalPaymentToRemote,
  remoteOrderLinesToOrderLines,
} from '../../lib/posRemoteOrder';
import type { NotifyFn } from './types';

export interface OrderActionsDeps {
  orders: LaundryOrder[];
  setOrders: Dispatch<SetStateAction<LaundryOrder[]>>;
  cartLines: OrderLine[];
  selectedCustomer: Customer | null;
  pickupOption: PickupOption;
  promisedDateISO: string | null;
  orderFulfillmentMethod: FulfillmentMethod;
  deliveryAddress: string;
  deliveryAddressDetails: string;
  deliveryDateISO: string;
  deliveryTimeSlot: LogisticsTimeSlot;
  pendingPickupTask: LogisticsTask | null;
  pendingPickupTaskId: string | null;
  nextTicketNumber: number;
  setNextTicketNumber: Dispatch<SetStateAction<number>>;
  setLogisticsTasks: Dispatch<SetStateAction<LogisticsTask[]>>;
  setCashRegister: Dispatch<SetStateAction<CashRegisterData>>;
  setCustomers: Dispatch<SetStateAction<Customer[]>>;
  setPreviewTicket: (order: LaundryOrder | null) => void;
  paymentMethod: 'especes' | 'wave' | 'momo' | 'om';
  depositAmount: number;
  /** Référence fournisseur de l'acompte non-espèces (vérifiée au comptoir). */
  paymentReference: string;
  /**
   * Branchement serveur de l'espace réel : quand il est actif, la commande
   * est créée par `create_order` AVANT l'enregistrement local, et un échec
   * distant bloque la vente (panier conservé) plutôt que de simuler un
   * succès purement local.
   */
  remoteEnabled: boolean;
  remoteShopId: string | null;
  remoteOrganizationId: string | null;
  storageKey: (name: string) => string;
  orderNotes: string;
  selectedServiceCategory: ServiceCategory | null;
  effectivePlanId: SubscriptionPlanId;
  shopSettings: ShopSettings;
  logisticsTasks: LogisticsTask[];
  activeHandoverOrder: LaundryOrder | null;
  setActiveHandoverOrder: (order: LaundryOrder | null) => void;
  clearCart: () => void;
  resetLogisticsDraft: (option?: PickupOption) => void;
  notify: NotifyFn;
}

export interface OrderActions {
  submitNewOrder: () => Promise<LaundryOrder | null>;
  moveOrderStatus: (orderId: string, newStatus: OrderStatus) => void;
  settleAndDeliverOrder: (
    orderId: string,
    method: 'especes' | 'wave' | 'momo' | 'om',
    externalReference?: string
  ) => void;
}

/**
 * Cycle de vie des commandes : enregistrement au POS (avec quota mensuel,
 * conversion de ramassage, livraison à domicile, acompte et aperçu du
 * ticket), transitions de production du Kanban et remise comptoir avec
 * encaissement du solde.
 */
export const createOrderActions = (deps: OrderActionsDeps): OrderActions => {
  const {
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
    remoteEnabled,
    remoteShopId,
    remoteOrganizationId,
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
  } = deps;

  const submitNewOrder = async (): Promise<LaundryOrder | null> => {
    const monthlyGuard = guardMonthlyOrderCount(
      countOrdersInMonth(orders),
      effectivePlanId
    );
    if (!monthlyGuard.allowed) {
      notify(monthlyGuard.message);
      return null;
    }
    if (cartLines.length === 0) {
      notify('Le panier est vide. Veuillez ajouter au moins un vêtement ou linge.');
      return null;
    }

    // Sur un espace réel vide, aucun client fictif n'est pré-sélectionné :
    // la commande ne peut pas être enregistrée sans dossier client.
    const customer = selectedCustomer;
    if (!customer) {
      notify('Sélectionnez ou créez un client avant d’enregistrer la commande.');
      return null;
    }

    // Conversion d'un ramassage : la course doit être collectée, non encore
    // convertie, et appartenir au client actuellement sélectionné.
    const sourcePickupTask = pendingPickupTask;
    if (pendingPickupTaskId) {
      if (
        !sourcePickupTask ||
        sourcePickupTask.kind !== 'pickup' ||
        sourcePickupTask.status !== 'completed' ||
        sourcePickupTask.orderId ||
        sourcePickupTask.customerId !== customer.id
      ) {
        notify('Ce ramassage ne peut pas être converti pour le client sélectionné.');
        return null;
      }
    }

    const effectivePickupOption = resolveOrderPickupOption(cartLines, pickupOption);

    // Une ancienne date libre ne peut ni repousser ni bloquer une priorité Express.
    if (effectivePickupOption !== 'express' && promisedDateISO !== null && (!isValidISODate(promisedDateISO) || promisedDateISO < todayISO())) {
      notify('Choisissez une date de retrait libre valide, aujourd’hui ou plus tard.');
      return null;
    }

    const wantsHomeDelivery = orderFulfillmentMethod === 'home_delivery';
    const cleanDeliveryAddress = deliveryAddress.trim();
    const cleanDeliveryDetails = deliveryAddressDetails.trim();
    if (wantsHomeDelivery) {
      if (!cleanDeliveryAddress) {
        notify('Renseignez l’adresse de livraison avant d’enregistrer la commande.');
        return null;
      }
      if (!isValidISODate(deliveryDateISO) || deliveryDateISO < todayISO()) {
        notify('Choisissez une date de livraison valide, aujourd’hui ou plus tard.');
        return null;
      }
      if (!isCourierOperatingDate(deliveryDateISO, shopSettings)) {
        notify(`Aucune tournée n’est prévue ce jour-là selon les horaires coursiers.`);
        return null;
      }
      if (!isLogisticsSlotAvailable(deliveryTimeSlot, shopSettings)) {
        notify('Choisissez un créneau couvert par les horaires des coursiers.');
        return null;
      }
    }

    const collectionFee = sourcePickupTask ? normalizeLogisticsFee(sourcePickupTask.fee) : 0;
    const deliveryFee = wantsHomeDelivery
      ? resolveDeliveryFeeForAddress(shopSettings, cleanDeliveryAddress)
      : 0;

    const localTotals = calculateOrderTotals(cartLines, {
        pickupOption,
        loyaltyDiscountPercent: customer.loyaltyDiscountPercent,
        depositAmount,
        collectionFee,
        deliveryFee,
      });
    const deposit = localTotals.deposit;
    const cleanPaymentReference = paymentReference.trim();

    // En espace réel, un acompte mobile money sans référence vérifiée ne
    // sera jamais enregistré côté serveur : on bloque avant toute création
    // pour ne pas produire une commande distante orpheline de son encaissement.
    if (remoteEnabled && deposit > 0 && paymentMethod !== 'especes' && !cleanPaymentReference) {
      notify(
        'Saisissez la référence du paiement mobile money (vérifiée sur votre terminal) avant de valider : elle est obligatoire pour enregistrer l’acompte sur le serveur.'
      );
      return null;
    }

    const promisedDate = resolvePromisedDate(effectivePickupOption, promisedDateISO);
    const promised = formatPromised(promisedDate);
    const orderId = genId('ord');
    const nowIso = nowISODateTime();

    let remoteOrder: RemoteOrder | null = null;
    let remoteDepositPaymentId: string | undefined;
    let recordedDeposit = deposit;
    let remoteWarning = '';

    if (remoteEnabled) {
      if (!remoteShopId || !remoteOrganizationId) {
        notify('Agence non résolue pour cet espace : reconnectez-vous puis réessayez. Votre panier est conservé.');
        return null;
      }
      try {
        // Le catalogue des Paramètres est poussé avant la vente. Un caissier
        // ne peut pas le modifier : `create_order` reste alors l'autorité
        // sur le catalogue déjà synchronisé par un gérant.
        try {
          await syncRemoteCatalog(remoteShopId, shopSettings);
        } catch {
          /* catalogue déjà en base ou rôle sans droit d'écriture */
        }

        const remoteCustomerId =
          customer.remoteCustomerId ??
          (await resolveRemoteCustomerId({
            organizationId: remoteOrganizationId,
            legacyCustomerId: customer.id,
          }));
        if (!remoteCustomerId) {
          throw new Error(
            'la fiche cliente n’est pas encore synchronisée dans le CRM. Enregistrez-la depuis l’écran Clients (elle alimente le CRM), puis réessayez : aucun doublon ne sera créé.'
          );
        }
        if (!customer.remoteCustomerId) {
          setCustomers((prev) =>
            prev.map((c) => (c.id === customer.id ? { ...c, remoteCustomerId } : c))
          );
        }

        const fingerprint = fingerprintPosOrderIntent({
          shopId: remoteShopId,
          localCustomerId: customer.id,
          lines: cartLines,
          total: localTotals.total,
          deposit,
          paymentMethod,
        });
        const idempotencyKey = getOrCreatePosOrderIntentKey({
          storageKey,
          shopId: remoteShopId,
          fingerprint,
        });
        const serviceCategory = selectedServiceCategory || 'pressing';

        remoteOrder = await createRemoteOrder(
          buildPosRemoteOrderInput({
            remoteCustomerId,
            cartLines,
            shopSettings,
            shopId: remoteShopId,
            promisedAt: promisedDate.toISOString(),
            idempotencyKey,
            serviceCategory,
            pickupOption: effectivePickupOption,
            discountPercent: null,
            collectionFeeXof: sourcePickupTask ? collectionFee : null,
            deliveryFeeXof: wantsHomeDelivery ? deliveryFee : null,
            notes: orderNotes.trim() ? orderNotes : null,
            origin: sourcePickupTask ? 'home_pickup' : 'counter',
            fulfillmentMethod: orderFulfillmentMethod,
            collectionAddress: sourcePickupTask?.address ?? null,
            collectionAddressDetails: sourcePickupTask?.addressDetails ?? null,
            collectionDate: sourcePickupTask?.scheduledDate ?? null,
            collectionTimeSlot: sourcePickupTask?.timeSlot ?? null,
            deliveryAddress: wantsHomeDelivery ? cleanDeliveryAddress : null,
            deliveryAddressDetails: wantsHomeDelivery ? cleanDeliveryDetails || null : null,
            deliveryDate: wantsHomeDelivery ? deliveryDateISO : null,
            deliveryTimeSlot: wantsHomeDelivery ? deliveryTimeSlot : null,
          })
        );

        if (deposit > 0) {
          if (deposit <= remoteOrder.total_xof) {
            const mapped = mapLocalPaymentToRemote(paymentMethod);
            const payment = await recordRemoteOrderPayment({
              orderId: remoteOrder.id,
              amountXof: deposit,
              method: mapped.method,
              provider: mapped.provider,
              idempotencyKey: `pospay-${fingerprint}`.slice(0, 120),
              externalReference: paymentMethod === 'especes' ? null : cleanPaymentReference,
              metadata: { note: 'Acompte comptoir' },
            });
            remoteDepositPaymentId = payment.id;
          } else {
            recordedDeposit = 0;
            remoteWarning =
              ' Attention : l’acompte saisi dépasse le total calculé par le serveur ; aucun encaissement distant n’a été enregistré, à régulariser au comptoir.';
          }
        }

        clearPosOrderIntentKey({ storageKey, shopId: remoteShopId });
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'erreur réseau inconnue';
        notify(
          remoteOrder
            ? `Commande ${remoteOrder.ticket_label} créée sur le serveur, mais son acompte n’a pas pu être enregistré (${detail}). Réessayez sans changer le panier : la même commande sera reprise, sans doublon.`
            : `Commande non enregistrée sur le serveur : ${detail} Votre panier est conservé.`
        );
        return null;
      }
    }

    const ticketLabel = remoteOrder?.ticket_label ?? `#TK-${nextTicketNumber}`;
    const subtotal = remoteOrder?.subtotal_xof ?? localTotals.subtotal;
    const expressFee = remoteOrder?.service_fees_xof ?? localTotals.expressFee;
    const discount = remoteOrder?.discount_xof ?? localTotals.discountAmount;
    const total = remoteOrder?.total_xof ?? localTotals.total;
    const finalDeposit = remoteOrder ? recordedDeposit : deposit;
    const remaining = Math.max(0, total - finalDeposit);
    const remoteLines = remoteOrder ? remoteOrderLinesToOrderLines(remoteOrder) : null;

    const deliveryTask: LogisticsTask | null = wantsHomeDelivery
      ? {
          id: genId('log'),
          kind: 'delivery',
          status: 'scheduled',
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          address: cleanDeliveryAddress,
          addressDetails: cleanDeliveryDetails || undefined,
          scheduledDate: deliveryDateISO,
          timeSlot: deliveryTimeSlot,
          orderId,
          orderTicketNumber: ticketLabel,
          // Code communiqué au client, saisi par le coursier à la remise.
          deliveryCode: generateDeliveryCode(),
          fee: deliveryFee,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      : null;

    const newOrder: LaundryOrder = {
      id: orderId,
      remoteOrderId: remoteOrder?.id,
      ticketNumber: ticketLabel,
      serviceCategory: selectedServiceCategory || 'pressing',
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      customerAddress: customer.address,
      lines: remoteLines ?? [...cartLines],
      subtotal,
      serviceFees: expressFee,
      discount,
      total,
      depositPaid: finalDeposit,
      remainingBalance: remaining,
      paymentMethod,
      payments:
        finalDeposit > 0
          ? [
              {
                id: genId('pay'),
                amount: finalDeposit,
                method: paymentMethod,
                kind: finalDeposit >= total ? 'settlement' : 'deposit',
                recordedAt: nowIso,
                externalReference:
                  paymentMethod !== 'especes' && cleanPaymentReference
                    ? cleanPaymentReference
                    : undefined,
                remotePaymentId: remoteDepositPaymentId,
              },
            ]
          : [],
      status: 'received',
      // Une commande mixte reste unique, mais l'atelier doit la repérer dès
      // qu'au moins une ligne exige le circuit Express 24h.
      isUrgent:
        remoteOrder?.is_urgent ??
        cartLines.some((line) => isOrderLineExpress(line, pickupOption)),
      receivedAt: nowDateTime(),
      promisedAt: promised,
      promisedAtISO: promisedDate.toISOString(),
      notes: orderNotes,
      smsSent: false,
      origin: sourcePickupTask ? 'home_pickup' : 'counter',
      fulfillmentMethod: orderFulfillmentMethod,
      collectionTaskId: sourcePickupTask?.id,
      collectionFee,
      collectionAddress: sourcePickupTask?.address,
      collectionAddressDetails: sourcePickupTask?.addressDetails,
      collectionDate: sourcePickupTask?.scheduledDate,
      collectionTimeSlot: sourcePickupTask?.timeSlot,
      deliveryTaskId: deliveryTask?.id,
      deliveryFee,
      deliveryAddress: wantsHomeDelivery ? cleanDeliveryAddress : undefined,
      deliveryAddressDetails: wantsHomeDelivery
        ? cleanDeliveryDetails || undefined
        : undefined,
      deliveryDate: wantsHomeDelivery ? deliveryDateISO : undefined,
      deliveryTimeSlot: wantsHomeDelivery ? deliveryTimeSlot : undefined,
    };

    setOrders((prev) => [newOrder, ...prev]);
    setLogisticsTasks((prev) => {
      const linked = sourcePickupTask
        ? prev.map((task) =>
            task.id === sourcePickupTask.id
              ? {
                  ...task,
                  orderId,
                  orderTicketNumber: ticketLabel,
                  updatedAt: nowISODateTime(),
                }
              : task
          )
        : prev;
      return deliveryTask ? [deliveryTask, ...linked] : linked;
    });
    setNextTicketNumber((n) => n + 1);

    // Update cash register if deposit received (avec bascule automatique de journée)
    if (finalDeposit > 0) {
      setCashRegister((prev) => creditCashRegister(prev, finalDeposit, paymentMethod, todayISO()));
    }

    // Update customer deposits
    setCustomers((prev) =>
      prev.map((c) =>
        c.id === customer.id
          ? { ...c, depositsCount: c.depositsCount + 1, balance: c.balance + remaining }
          : c
      )
    );

    // Trigger festive celebratory confetti
    try {
      fireOrderCelebration(newOrder.serviceCategory);
    } catch (e) {
      console.warn('Confetti trigger error', e);
    }

    // Open ticket preview
    setPreviewTicket(newOrder);
    clearCart();
    resetLogisticsDraft();
    notify(
      `${
        wantsHomeDelivery
          ? `✓ Commande ${newOrder.ticketNumber} enregistrée — livraison à programmer dans Tournées.`
          : `✓ Commande ${newOrder.ticketNumber} enregistrée avec succès! 🎉`
      }${remoteOrder ? ' (synchronisée sur le serveur)' : ''}${remoteWarning}`
    );
    return newOrder;
  };

  const moveOrderStatus = (orderId: string, newStatus: OrderStatus) => {
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;

    // La remise finale passe toujours par un encaissement contrôlé : comptoir
    // pour un retrait, confirmation de tournée pour une livraison à domicile.
    if (newStatus === 'delivered') {
      notify(
        isHomeDeliveryOrder(order)
          ? 'Confirmez la livraison depuis l’onglet Tournées pour encaisser le solde une seule fois.'
          : 'Utilisez l’onglet Remises pour encaisser puis remettre la commande au comptoir.'
      );
      return;
    }
    if (order.status === 'delivered') {
      notify('Cette commande est déjà remise : son statut de production ne peut plus changer.');
      return;
    }
    const activeDelivery = logisticsTasks.find(
      (task) => task.kind === 'delivery' && task.orderId === order.id && task.status === 'en_route'
    );
    if (activeDelivery) {
      notify('Cette commande est déjà en route : terminez ou signalez la livraison dans Tournées avant tout retour en production.');
      return;
    }
    if (
      newStatus === 'ready' &&
      order.status !== 'ready' &&
      shopSettings.storageAssignmentRequired
    ) {
      notify('Règle du propriétaire : choisissez un casier pour marquer cette commande prête.');
      return;
    }

    const now = nowDateTime();
    const leavingReady = order.status === 'ready' && newStatus !== 'ready';
    const applyLocalTransition = () => {
    const clearedStorageFields = {
      rackLocation: undefined,
      storageLocationId: undefined,
      storageLocationCode: undefined,
      storageLocationLabel: undefined,
      storagePackageCount: undefined,
      storageNotes: undefined,
      storedAt: undefined,
    };
    setOrders((prev) =>
      prev.map((ord) => {
        if (ord.id === orderId) {
          return {
            ...ord,
            status: newStatus,
            readyAt: newStatus === 'ready' ? now : leavingReady ? undefined : ord.readyAt,
            // Entrée en « Prêt » : la commande n'est pas encore marquée comme
            // notifiée localement (le champ historique ne prouve aucun SMS).
            smsSent: newStatus === 'ready' && ord.status !== 'ready' ? false : ord.smsSent,
            deliveredAt: ord.deliveredAt,
            // Une commande qui repart en production n'occupe plus le rayon des
            // prêts ; une nouvelle arrivée en « Prêt » repart non rangée.
            ...(leavingReady || (newStatus === 'ready' && ord.status !== 'ready')
              ? clearedStorageFields
              : {}),
          };
        }
        return ord;
      })
    );
    notify(
      leavingReady
        ? `${order.ticketNumber} retourne en production — son emplacement est libéré.`
        : newStatus === 'ready'
          ? `✓ ${order.ticketNumber} est prête — pensez à la ranger dans l’onglet Rangement.`
          : 'Statut mis à jour'
    );
    };

    // Commande créée sur le serveur : la transition RPC fait foi (étapes
    // adjacentes, casier requis, livraison en cours). Un refus serveur ne
    // change donc pas l'état local.
    if (remoteEnabled && order.remoteOrderId) {
      const remoteOrderId = order.remoteOrderId;
      void (async () => {
        try {
          await transitionRemoteOrderStatus({
            orderId: remoteOrderId,
            targetStatus: newStatus,
            expectedStatus: order.status,
            note: leavingReady ? 'Retour en production' : undefined,
          });
          applyLocalTransition();
        } catch (error) {
          notify(
            `Statut refusé par le serveur : ${error instanceof Error ? error.message : 'erreur inconnue'}`
          );
        }
      })();
      return;
    }

    applyLocalTransition();
  };

  const settleAndDeliverOrder = (
    orderId: string,
    method: 'especes' | 'wave' | 'momo' | 'om',
    externalReference?: string
  ) => {
    // Lecture de la commande AVANT toute mise à jour d'état : les updaters
    // React doivent rester des fonctions pures. L'ancienne version appelait
    // setCashRegister à l'intérieur de l'updater de setOrders, ce qui pouvait
    // créditer la caisse deux fois (ex. double invocation en mode Strict).
    const order = orders.find((o) => o.id === orderId);
    if (!order) return;
    if (isHomeDeliveryOrder(order)) {
      notify('Cette commande est en livraison à domicile : terminez-la depuis l’onglet Tournées.');
      return;
    }
    if (order.status !== 'ready') {
      notify('Seule une commande prête peut être remise au comptoir.');
      return;
    }
    const balance = order.remainingBalance;
    const deliveredAt = nowDateTime();
    const paidAtISO = nowISODateTime();
    const cleanReference = externalReference?.trim() ?? '';

    const applyLocalSettlement = (remotePaymentId?: string) => {
    setOrders((prev) =>
      prev.map((ord) =>
        ord.id === orderId
          ? {
              ...ord,
              depositPaid: ord.total,
              remainingBalance: 0,
              status: 'delivered',
              deliveredAt,
              paymentMethod: balance > 0 && ord.depositPaid === 0 ? method : ord.paymentMethod,
              payments:
                balance > 0
                  ? appendOrderPayment(ord, {
                      amount: balance,
                      method,
                      kind: 'balance',
                      recordedAt: paidAtISO,
                      note: 'Remise comptoir',
                      externalReference:
                        method !== 'especes' && cleanReference ? cleanReference : undefined,
                      remotePaymentId,
                    })
                  : ord.payments ?? [],
            }
          : ord
      )
    );

    if (balance > 0) {
      setCashRegister((reg) => creditCashRegister(reg, balance, method, todayISO()));
      // Le reste à payer avait été ajouté au solde dû du client à la création
      // de la commande : on le déduit maintenant qu'il est encaissé.
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === order.customerId ? { ...c, balance: Math.max(0, c.balance - balance) } : c
        )
      );
    }

    if (activeHandoverOrder?.id === orderId) setActiveHandoverOrder(null);
    notify(
      balance > 0
        ? `✓ Commande remise au client et solde encaissé via ${PAYMENT_METHOD_LABELS[method]} !`
        : '✓ Commande remise au client (déjà soldée).'
    );
    };

    // Commande distante : l'encaissement du solde puis la remise sont des
    // RPC idempotentes. La référence mobile money est exigée avant tout
    // appel ; un échec ne remet le linge qu'après régularisation serveur.
    if (remoteEnabled && order.remoteOrderId) {
      const remoteOrderId = order.remoteOrderId;
      if (balance > 0 && method !== 'especes' && !cleanReference) {
        notify(
          'Saisissez la référence du paiement mobile money dans l’écran de remise avant de confirmer : elle est obligatoire pour solder la commande sur le serveur.'
        );
        return;
      }
      void (async () => {
        let paymentRecorded = false;
        try {
          let remotePaymentId: string | undefined;
          if (balance > 0) {
            const mapped = mapLocalPaymentToRemote(method);
            const payment = await recordRemoteOrderPayment({
              orderId: remoteOrderId,
              amountXof: balance,
              method: mapped.method,
              provider: mapped.provider,
              idempotencyKey: `settle-${remoteOrderId.slice(0, 13)}-${balance}-${method}`.slice(0, 120),
              externalReference: method === 'especes' ? null : cleanReference,
              metadata: { note: 'Remise comptoir' },
            });
            remotePaymentId = payment.id;
            paymentRecorded = true;
          }
          await markRemoteOrderDelivered(remoteOrderId);
          applyLocalSettlement(remotePaymentId);
        } catch (error) {
          notify(
            paymentRecorded
              ? `Solde enregistré sur le serveur, mais la remise a échoué (${error instanceof Error ? error.message : 'erreur inconnue'}). Reconfirmez la remise : le paiement ne sera pas doublé.`
              : `Remise non enregistrée sur le serveur : ${error instanceof Error ? error.message : 'erreur inconnue'}`
          );
        }
      })();
      return;
    }

    applyLocalSettlement();
  };

  return { submitNewOrder, moveOrderStatus, settleAndDeliverOrder };
};
