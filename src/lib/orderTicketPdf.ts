import type {
  FulfillmentMethod,
  LaundryOrder,
  OrderLine,
  OrderOrigin,
  OrderStatus,
  PaymentMethod,
  ServiceCategory,
} from '../types';
import type { Tables } from './database.types';
import type { RemoteOrder } from './supabaseOrders';
import { downloadPDF, generateTicketPDF, type TicketPdfShop } from './pdfGenerator';

type TicketOrderRow = RemoteOrder | Tables<'orders'>;
const ORDER_STATUSES: readonly OrderStatus[] = ['received', 'washing', 'ironing', 'ready', 'delivered'];
const SERVICE_CATEGORIES: readonly ServiceCategory[] = ['pressing', 'blanchisserie'];
const ORIGINS: readonly OrderOrigin[] = ['counter', 'home_pickup'];
const FULFILLMENT_METHODS: readonly FulfillmentMethod[] = ['counter_pickup', 'home_delivery'];

const PAYMENT_METHODS: readonly PaymentMethod[] = ['especes', 'wave', 'momo', 'om'];

/**
 * Adapte une commande serveur (`orders`) au modèle `LaundryOrder` utilisé par
 * `ReceiptTicket` et `generateTicketPDF`. Aucun second modèle de reçu n'est
 * créé : le ticket officiel des ramassages est exactement celui de l'application.
 */
export function remoteOrderToTicketOrder(order: TicketOrderRow): LaundryOrder {
  const lines: OrderLine[] = (Array.isArray(order.lines) ? order.lines : []).map((raw, index) => {
    const line = (raw ?? {}) as Record<string, unknown>;
    const quantity = Number(line.quantity ?? 0);
    const unitPrice = Number(line.unitPrice ?? 0);
    const pricingType = line.pricingType === 'kilo' ? 'kilo' : 'unit';
    return {
      id: `${order.id}-${index}`,
      clothingItemId: String(line.catalogItemId ?? line.legacyKey ?? index),
      name: String(line.name ?? 'Article'),
      quantity,
      unitPrice,
      pricingType,
      weightKg: pricingType === 'kilo' ? quantity : undefined,
      subtotal: Number(line.subtotal ?? unitPrice * quantity),
      serviceType: String(line.serviceType ?? ''),
      color: typeof line.color === 'string' ? line.color : undefined,
      isExpress: line.isExpress === true,
    };
  });

  const depositPaid = Number(order.deposit_paid_xof);
  const total = Number(order.total_xof);
  const method = order.payment_method;

  return {
    id: order.id,
    remoteOrderId: order.id,
    ticketNumber: order.ticket_label ?? `#TK-${order.ticket_number}`,
    serviceCategory: SERVICE_CATEGORIES.includes(order.service_category as ServiceCategory)
      ? (order.service_category as ServiceCategory)
      : undefined,
    customerId: order.customer_id,
    customerName: order.customer_name_snapshot,
    customerPhone: order.customer_phone_snapshot,
    customerAddress: order.customer_address_snapshot ?? undefined,
    lines,
    subtotal: Number(order.subtotal_xof),
    serviceFees: Number(order.service_fees_xof),
    discount: Number(order.discount_xof),
    total,
    depositPaid,
    remainingBalance: Math.max(0, total - depositPaid),
    paymentMethod: PAYMENT_METHODS.includes(method as PaymentMethod)
      ? (method as PaymentMethod)
      : 'especes',
    status: ORDER_STATUSES.includes(order.status as OrderStatus)
      ? (order.status as OrderStatus)
      : 'received',
    receivedAt: order.received_at,
    promisedAt: order.promised_at,
    readyAt: order.ready_at ?? undefined,
    deliveredAt: order.delivered_at ?? undefined,
    notes: order.notes ?? undefined,
    isUrgent: order.is_urgent,
    origin: ORIGINS.includes(order.origin as OrderOrigin)
      ? (order.origin as OrderOrigin)
      : undefined,
    fulfillmentMethod: FULFILLMENT_METHODS.includes(order.fulfillment_method as FulfillmentMethod)
      ? (order.fulfillment_method as FulfillmentMethod)
      : undefined,
    collectionFee: Number(order.collection_fee_xof),
    deliveryFee: Number(order.delivery_fee_xof),
    collectionAddress: order.collection_address_snapshot ?? undefined,
    collectionDate: order.collection_date ?? undefined,
    deliveryAddress: order.delivery_address_snapshot ?? undefined,
    deliveryDate: order.delivery_date ?? undefined,
  };
}

/** Télécharge le PDF du ticket officiel d'une commande serveur. */
export async function downloadRemoteOrderTicketPDF(
  order: TicketOrderRow,
  shop: TicketPdfShop
): Promise<void> {
  const blob = await generateTicketPDF(remoteOrderToTicketOrder(order), 'client', null, shop);
  const label = (order.ticket_label ?? `#TK-${order.ticket_number}`).replace(/[^a-zA-Z0-9_-]/g, '');
  downloadPDF(blob, `ticket_${label}.pdf`);
}
