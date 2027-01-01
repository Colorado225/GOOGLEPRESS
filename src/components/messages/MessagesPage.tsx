import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, MessageCircle, MessagesSquare, RotateCcw } from 'lucide-react';
import { takeMessagingFocus } from '../../lib/messagingFocus';
import { listRemoteOrders, type RemoteOrder } from '../../lib/supabaseOrders';
import { useApp } from '../../context/AppContext';
import { AppHeader } from '../layout/AppHeader';
import { isLiveWorkspace } from '../../lib/workspaceScope';
import {
  conversationTitle,
  countUnreadForSide,
  isUnreadForSide,
  STAFF_QUICK_REPLIES,
  buildWhatsAppMessageText,
} from '../../lib/messagingRules';
import { buildWhatsAppHref } from '../../lib/logisticsOptions';
import {
  listConversationContacts,
  listConversations,
  openConversation,
  listMessages,
  markConversationRead,
  sendMessage,
  setConversationStatus,
  summarizeConversations,
  type ConversationContact,
  type ConversationSummary,
  type RemoteMessage,
} from '../../lib/supabaseMessaging';
import { ConversationThread } from '../messaging/ConversationThread';

const POLL_MS = 15000;
type StatusFilter = 'open' | 'resolved';

const newIdempotencyKey = (): string =>
  `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Boîte de réception du pressing : toutes les discussions de la boutique
 * active, avec le même fil que l'espace client et un lien WhatsApp de secours.
 */
export const MessagesPage: React.FC = () => {
  const { workspace, shopSettings } = useApp();
  const live = isLiveWorkspace(workspace);
  const shopId = workspace.shopId ?? null;

  const [summaries, setSummaries] = useState<ConversationSummary[]>([]);
  const [contacts, setContacts] = useState<Map<string, ConversationContact>>(new Map());
  const [filter, setFilter] = useState<StatusFilter>('open');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<RemoteMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  // Commande ouverte depuis l'écran Commandes (lue une seule fois).
  const [focusOrderId, setFocusOrderId] = useState<string | null>(() => takeMessagingFocus());
  const [orders, setOrders] = useState<RemoteOrder[]>([]);
  const [starting, setStarting] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);

  const orderLabels = useMemo(
    () => Object.fromEntries(orders.map((order) => [order.id, order.ticket_label ?? `#TK-${order.ticket_number}`])),
    [orders]
  );
  const ordersById = useMemo(() => new Map(orders.map((order) => [order.id, order])), [orders]);

  // Libellés de tickets : chargés une fois, pas à chaque rafraîchissement.
  useEffect(() => {
    if (!live || !shopId) return;
    let active = true;
    listRemoteOrders({ shopId, limit: 200 })
      .then((rows) => {
        if (active) setOrders(rows);
      })
      .catch(() => {
        /* libellés de repli « Question sur une commande » */
      });
    return () => {
      active = false;
    };
  }, [live, shopId]);

  const refreshList = useCallback(async () => {
    if (!live || !shopId) return;
    try {
      const conversations = await listConversations({ shopId });
      const next = await summarizeConversations(conversations);
      setSummaries(next);
      setListLoaded(true);
      const customerContacts = await listConversationContacts(
        conversations.map((conversation) => conversation.customer_id)
      );
      setContacts(customerContacts);
      setError(null);
    } catch (listError) {
      setError(listError instanceof Error ? listError.message : 'Messagerie indisponible.');
    }
  }, [live, shopId]);

  const visible = useMemo(
    () => summaries.filter((item) => item.conversation.status === filter),
    [summaries, filter]
  );
  const unreadCount = useMemo(
    () =>
      countUnreadForSide(
        'staff',
        summaries
          .filter((item) => item.conversation.status === 'open')
          .map((item) => ({
            lastMessageAt: item.conversation.last_message_at,
            lastMessageSenderType: item.lastMessageSenderType,
            lastReadAt: item.lastReadAt,
          }))
      ),
    [summaries]
  );

  const selected = visible.find((item) => item.conversation.id === selectedId)?.conversation
    ?? summaries.find((item) => item.conversation.id === selectedId)?.conversation
    ?? null;
  const selectedSummary = summaries.find((item) => item.conversation.id === selected?.id) ?? null;
  const selectedContact = selected ? contacts.get(selected.customer_id) ?? null : null;

  const refreshThread = useCallback(async () => {
    if (!selected) {
      setMessages([]);
      return;
    }
    setLoadingThread(true);
    try {
      const rows = await listMessages(selected.id);
      setMessages(rows);
      const last = rows[rows.length - 1];
      if (last && isUnreadForSide('staff', {
        lastMessageAt: last.created_at,
        lastMessageSenderType: last.sender_type as 'customer' | 'staff' | 'system',
        lastReadAt: selectedSummary?.lastReadAt ?? null,
      })) {
        await markConversationRead(selected, last.id);
        await refreshList();
      }
    } catch (threadError) {
      setError(threadError instanceof Error ? threadError.message : 'Lecture impossible.');
    } finally {
      setLoadingThread(false);
    }
    // Seul l'identifiant du fil déclenche la relecture ; la date de lecture est lue à chaque passage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, refreshList]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  // Commande demandée : on ouvre sa discussion si elle existe.
  useEffect(() => {
    if (!focusOrderId || summaries.length === 0) return;
    const match = summaries.find((item) => item.conversation.order_id === focusOrderId);
    if (!match) return;
    setFilter(match.conversation.status === 'resolved' ? 'resolved' : 'open');
    setSelectedId(match.conversation.id);
    setFocusOrderId(null);
  }, [focusOrderId, summaries]);

  useEffect(() => {
    void refreshThread();
  }, [refreshThread]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refreshList();
      void refreshThread();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshList, refreshThread]);

  // Sélection par défaut : la première discussion du filtre courant.
  useEffect(() => {
    if (!visible.some((item) => item.conversation.id === selectedId)) {
      setSelectedId(visible[0]?.conversation.id ?? null);
    }
  }, [visible, selectedId]);

  // Pas encore de discussion pour cette commande : le pressing peut la démarrer.
  const focusedOrder = focusOrderId ? ordersById.get(focusOrderId) ?? null : null;
  const focusHasConversation = focusOrderId
    ? summaries.some((item) => item.conversation.order_id === focusOrderId)
    : true;
  const showOrderStarter = Boolean(focusOrderId) && listLoaded && !focusHasConversation;

  const startOrderConversation = async () => {
    if (!focusedOrder || starting) return;
    setStarting(true);
    setError(null);
    try {
      const conversation = await openConversation(
        {
          organizationId: focusedOrder.organization_id,
          shopId: focusedOrder.shop_id,
          customerId: focusedOrder.customer_id,
        },
        { type: 'order', orderId: focusedOrder.id }
      );
      await refreshList();
      setFilter('open');
      setSelectedId(conversation.id);
      setFocusOrderId(null);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Ouverture impossible.');
    } finally {
      setStarting(false);
    }
  };

  const handleSend = async (body: string) => {
    if (!selected) throw new Error('Sélectionnez une discussion.');
    await sendMessage({
      conversation: selected,
      side: 'staff',
      body,
      idempotencyKey: newIdempotencyKey(),
    });
    setMessages(await listMessages(selected.id));
    await refreshList();
  };

  const toggleStatus = async () => {
    if (!selected || statusBusy) return;
    setStatusBusy(true);
    try {
      await setConversationStatus(selected.id, selected.status === 'open' ? 'resolved' : 'open');
      await refreshList();
      setSelectedId(null);
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Action impossible.');
    } finally {
      setStatusBusy(false);
    }
  };

  if (!live || !shopId) {
    return (
      <div className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
        <AppHeader title="Messagerie" subtitle="Échanges avec vos clients" />
        <p className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center text-[13px] text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
          La messagerie est disponible dans un espace connecté à votre pressing.
        </p>
      </div>
    );
  }

  const selectedWhatsApp =
    selected && selectedContact
      ? buildWhatsAppHref(
          selectedContact.phone_display,
          buildWhatsAppMessageText(selectedContact.full_name, shopSettings.name)
        )
      : null;

  return (
    <div className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-3">
      <AppHeader
        title="Messagerie"
        subtitle={unreadCount > 0 ? `${unreadCount} discussion(s) non lue(s)` : 'Échanges avec vos clients'}
      />

      <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-2">
          <div role="tablist" aria-label="Statut des discussions" className="flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
            {(['open', 'resolved'] as const).map((value) => (
              <button
                key={value}
                role="tab"
                aria-selected={filter === value}
                type="button"
                onClick={() => setFilter(value)}
                className={`flex-1 rounded-lg px-3 py-1.5 text-[12px] font-bold transition ${
                  filter === value ? 'bg-white text-zinc-950 shadow-2xs dark:bg-zinc-900 dark:text-zinc-50' : 'text-zinc-500'
                }`}
              >
                {value === 'open' ? 'Ouvertes' : 'Résolues'}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <p className="rounded-xl border border-dashed border-zinc-300 p-4 text-center text-[12.5px] text-zinc-500 dark:border-zinc-700">
              {filter === 'open' ? 'Aucune discussion ouverte.' : 'Aucune discussion résolue.'}
            </p>
          ) : (
            <ul className="max-h-[60vh] space-y-1 overflow-y-auto" aria-label="Discussions">
              {visible.map((item) => {
                const conversation = item.conversation;
                const contact = contacts.get(conversation.customer_id);
                const unread = isUnreadForSide('staff', {
                  lastMessageAt: conversation.last_message_at,
                  lastMessageSenderType: item.lastMessageSenderType,
                  lastReadAt: item.lastReadAt,
                });
                const active = conversation.id === selected?.id;
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(conversation.id)}
                      aria-current={active ? 'true' : undefined}
                      className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`truncate text-[13px] ${unread ? 'font-black' : 'font-semibold'} text-zinc-950 dark:text-zinc-50`}>
                          {contact?.full_name ?? 'Client'}
                        </span>
                        {unread && <span aria-label="Non lu" className="h-2 w-2 shrink-0 rounded-full bg-rose-500" />}
                      </div>
                      <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                        {conversationTitle(conversation, orderLabels)}
                        {conversation.last_message_preview ? ` · ${conversation.last_message_preview}` : ''}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {error && <p role="alert" className="text-[12px] text-rose-700 dark:text-rose-300">{error}</p>}
        </aside>

        <section className="flex min-w-0 flex-col rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
          {!selected && showOrderStarter ? (
            <div className="m-auto flex max-w-sm flex-col items-center gap-3 py-12 text-center">
              <MessagesSquare className="h-6 w-6 text-zinc-400" aria-hidden="true" />
              <p className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">
                Pas encore de discussion sur {(focusOrderId && orderLabels[focusOrderId]) || 'cette commande'}
              </p>
              <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
                Ouvrez-la pour écrire au client au sujet de cette commande.
              </p>
              <button
                type="button"
                onClick={() => void startOrderConversation()}
                disabled={!focusedOrder || starting}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {starting ? 'Ouverture…' : 'Ouvrir la discussion'}
              </button>
            </div>
          ) : !selected ? (
            <div className="m-auto flex flex-col items-center gap-2 py-16 text-center text-zinc-500">
              <MessageCircle className="h-6 w-6" aria-hidden="true" />
              <p className="text-[13px]">Sélectionnez une discussion.</p>
            </div>
          ) : (
            <>
              <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-zinc-950 dark:text-zinc-50">
                    {selectedContact?.full_name ?? 'Client'}
                  </p>
                  <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                    {conversationTitle(selected, orderLabels)} · {selectedContact?.phone_display ?? ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedWhatsApp && (
                    <a
                      href={selectedWhatsApp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-600/40 px-2.5 text-[11.5px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleStatus()}
                    disabled={statusBusy}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-[11.5px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {selected.status === 'open' ? (
                      <><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Marquer résolue</>
                    ) : (
                      <><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Rouvrir</>
                    )}
                  </button>
                </div>
              </header>
              <ConversationThread
                key={selected.id}
                messages={messages}
                viewerSide="staff"
                quickReplies={STAFF_QUICK_REPLIES}
                onSend={handleSend}
                loading={loadingThread}
                disabled={selected.status !== 'open'}
                disabledReason="Discussion résolue : rouvrez-la pour répondre."
                emptyLabel="Aucun message pour le moment."
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
};
