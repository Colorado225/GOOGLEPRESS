import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MessageCircle, MessagesSquare } from 'lucide-react';
import type { LinkedCustomer } from '../../lib/supabaseCustomer';
import type { RemoteShop } from '../../lib/supabaseOrders';
import {
  listConversations,
  listMessages,
  markConversationRead,
  openConversation,
  sendMessage,
  summarizeConversations,
  type ConversationSummary,
  type RemoteMessage,
} from '../../lib/supabaseMessaging';
import {
  CUSTOMER_QUICK_REPLIES,
  buildWhatsAppMessageText,
  conversationTitle,
  countUnreadForSide,
  isUnreadForSide,
} from '../../lib/messagingRules';
import { buildWhatsAppHref } from '../../lib/logisticsOptions';
import { ConversationThread } from '../messaging/ConversationThread';
import type { MessageSenderType } from '../../lib/messagingRules';

const POLL_MS = 15000;
const GENERAL_KEY = 'general';

const newIdempotencyKey = (): string =>
  `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const keyOf = (conversation: { conversation_type: string; order_id: string | null }): string =>
  conversation.conversation_type === 'order' && conversation.order_id
    ? `order:${conversation.order_id}`
    : GENERAL_KEY;

export interface CustomerOrderFocus {
  orderId: string;
  shopId: string;
}

interface CustomerMessagesPanelProps {
  shops: RemoteShop[];
  /** Fiche client liée, indexée par organisation (une par pressing). */
  customerByOrganization: ReadonlyMap<string, LinkedCustomer>;
  /** Libellés de tickets pour nommer les conversations liées à une commande. */
  orderLabels: Readonly<Record<string, string>>;
  focusOrder: CustomerOrderFocus | null;
  onFocusHandled: () => void;
  onUnreadChange?: (count: number) => void;
}

/**
 * Messagerie client ↔ pressing. Une discussion générale par pressing, et une
 * discussion par commande ouverte depuis la commande. Les conversations ne
 * sont créées qu'au premier message, pour ne pas laisser de fils vides côté
 * pressing.
 */
export const CustomerMessagesPanel: React.FC<CustomerMessagesPanelProps> = ({
  shops,
  customerByOrganization,
  orderLabels,
  focusOrder,
  onFocusHandled,
  onUnreadChange,
}) => {
  const eligibleShops = useMemo(
    () => shops.filter((shop) => customerByOrganization.has(shop.organization_id)),
    [shops, customerByOrganization]
  );

  const [shopId, setShopId] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string>(GENERAL_KEY);
  const [summaries, setSummaries] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<RemoteMessage[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  const selectedShop = eligibleShops.find((shop) => shop.id === shopId) ?? eligibleShops[0] ?? null;
  const selectedCustomer = selectedShop
    ? customerByOrganization.get(selectedShop.organization_id) ?? null
    : null;

  // Ouverture ciblée depuis une commande : pressing + fil de la commande.
  useEffect(() => {
    if (!focusOrder) return;
    setShopId(focusOrder.shopId);
    setActiveKey(`order:${focusOrder.orderId}`);
    setMobileThreadOpen(true);
    onFocusHandled();
  }, [focusOrder, onFocusHandled]);

  const refreshSummaries = useCallback(async () => {
    try {
      const conversations = await listConversations();
      const next = await summarizeConversations(conversations);
      setSummaries(next);
      onUnreadChange?.(
        countUnreadForSide(
          'customer',
          next.map((item) => ({
            lastMessageAt: item.conversation.last_message_at,
            lastMessageSenderType: item.lastMessageSenderType,
            lastReadAt: item.lastReadAt,
          }))
        )
      );
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Messagerie indisponible.');
    }
  }, [onUnreadChange]);

  const shopSummaries = useMemo(
    () => summaries.filter((item) => item.conversation.shop_id === selectedShop?.id),
    [summaries, selectedShop?.id]
  );

  const activeSummary = shopSummaries.find((item) => keyOf(item.conversation) === activeKey) ?? null;
  const activeConversation = activeSummary?.conversation ?? null;

  const refreshThread = useCallback(async () => {
    if (!activeConversation) {
      setMessages([]);
      return;
    }
    setLoadingThread(true);
    try {
      const rows = await listMessages(activeConversation.id);
      setMessages(rows);
      const last = rows[rows.length - 1];
      if (last && isUnreadForSide('customer', {
        lastMessageAt: last.created_at,
        lastMessageSenderType: last.sender_type as MessageSenderType,
        lastReadAt: activeSummary?.lastReadAt ?? null,
      })) {
        await markConversationRead(activeConversation, last.id);
        await refreshSummaries();
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Lecture impossible.');
    } finally {
      setLoadingThread(false);
    }
    // lastReadAt est relu à chaque passage ; on ne dépend que de l'id de fil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversation?.id, refreshSummaries]);

  useEffect(() => {
    void refreshSummaries();
  }, [refreshSummaries]);

  useEffect(() => {
    void refreshThread();
  }, [refreshThread]);

  // Rafraîchissement discret : la messagerie n'a pas de canal temps réel ici.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refreshSummaries();
      void refreshThread();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshSummaries, refreshThread]);

  const orderThreads = shopSummaries.filter((item) => item.conversation.conversation_type === 'order');
  const focusedOrderKeyMissing =
    activeKey.startsWith('order:') && !activeConversation;
  const focusedOrderId = activeKey.startsWith('order:') ? activeKey.slice('order:'.length) : null;

  const handleSend = async (body: string) => {
    if (!selectedShop || !selectedCustomer) throw new Error('Pressing non rattaché.');
    const target =
      activeKey === GENERAL_KEY || !focusedOrderId
        ? ({ type: 'general' } as const)
        : ({ type: 'order', orderId: focusedOrderId } as const);
    const conversation =
      activeConversation ??
      (await openConversation(
        {
          organizationId: selectedCustomer.organization_id,
          shopId: selectedShop.id,
          customerId: selectedCustomer.id,
        },
        target
      ));
    await sendMessage({
      conversation,
      side: 'customer',
      body,
      idempotencyKey: newIdempotencyKey(),
    });
    await refreshSummaries();
    const rows = await listMessages(conversation.id);
    setMessages(rows);
  };

  if (eligibleShops.length === 0) {
    return (
      <section className="rounded-3xl border border-dashed border-zinc-300 bg-white p-6 text-center dark:border-zinc-700 dark:bg-zinc-900">
        <MessagesSquare className="mx-auto h-6 w-6 text-zinc-400" aria-hidden="true" />
        <p className="mt-2 text-[14px] font-bold text-zinc-900 dark:text-zinc-100">Messagerie</p>
        <p className="mt-1 text-[12.5px] text-zinc-500 dark:text-zinc-400">
          Écrivez à votre pressing dès que votre fiche client y est rattachée.
        </p>
      </section>
    );
  }

  const whatsappHref =
    selectedShop && selectedCustomer && selectedShop.phone_display
      ? buildWhatsAppHref(
          selectedShop.phone_display,
          buildWhatsAppMessageText(
            selectedCustomer.full_name ?? '',
            selectedShop.name,
            focusedOrderId ? orderLabels[focusedOrderId] : undefined
          )
        )
      : null;

  return (
    <section className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className={`${mobileThreadOpen ? 'hidden lg:block' : ''} space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="customer-messages-shop" className="sr-only">Pressing</label>
          <select
            id="customer-messages-shop"
            value={selectedShop?.id ?? ''}
            onChange={(event) => {
              setShopId(event.target.value);
              setActiveKey(GENERAL_KEY);
            }}
            className="h-9 min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-2.5 text-[13px] font-semibold text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            {eligibleShops.map((shop) => (
              <option key={shop.id} value={shop.id}>{shop.name}</option>
            ))}
          </select>
        </div>

        <ul className="space-y-1" aria-label="Discussions">
          {[
            { key: GENERAL_KEY, title: 'Discussion générale', unread: shopSummaries.some((s) => keyOf(s.conversation) === GENERAL_KEY && isUnreadForSide('customer', { lastMessageAt: s.conversation.last_message_at, lastMessageSenderType: s.lastMessageSenderType, lastReadAt: s.lastReadAt })) },
            ...orderThreads.map((item) => ({
              key: keyOf(item.conversation),
              title: conversationTitle(item.conversation, orderLabels),
              unread: isUnreadForSide('customer', { lastMessageAt: item.conversation.last_message_at, lastMessageSenderType: item.lastMessageSenderType, lastReadAt: item.lastReadAt }),
            })),
            ...(focusedOrderKeyMissing && focusedOrderId
              ? [{ key: activeKey, title: conversationTitle({ conversation_type: 'order', order_id: focusedOrderId }, orderLabels), unread: false }]
              : []),
          ].map((entry) => (
            <li key={entry.key}>
              <button
                type="button"
                onClick={() => {
                  setActiveKey(entry.key);
                  setMobileThreadOpen(true);
                }}
                aria-current={activeKey === entry.key ? 'true' : undefined}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition ${
                  activeKey === entry.key
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-zinc-800 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800'
                } border border-zinc-200 dark:border-zinc-800`}
              >
                <span className="truncate">{entry.title}</span>
                {entry.unread && (
                  <span aria-label="Non lu" className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                )}
              </button>
            </li>
          ))}
        </ul>
        {loadError && <p role="alert" className="text-[12px] text-rose-700 dark:text-rose-300">{loadError}</p>}
      </aside>

      <div className={`${mobileThreadOpen ? '' : 'hidden lg:block'} flex min-w-0 flex-col rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900`}>
        <header className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileThreadOpen(false)}
              aria-label="Retour aux discussions"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 lg:hidden dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold text-zinc-950 dark:text-zinc-50">
                {selectedShop?.name}
              </p>
              <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                {conversationTitle(
                  { conversation_type: focusedOrderId ? 'order' : 'general', order_id: focusedOrderId },
                  orderLabels
                )}
              </p>
            </div>
          </div>
          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-600/40 px-2.5 text-[11.5px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
            >
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              WhatsApp
            </a>
          )}
        </header>

        <ConversationThread
          messages={messages}
          viewerSide="customer"
          quickReplies={CUSTOMER_QUICK_REPLIES}
          onSend={handleSend}
          loading={loadingThread}
          emptyLabel={
            focusedOrderId
              ? 'Posez votre question sur cette commande : le pressing vous répond ici.'
              : 'Écrivez à votre pressing : horaires, commande, retrait ou livraison.'
          }
        />
      </div>
    </section>
  );
};
