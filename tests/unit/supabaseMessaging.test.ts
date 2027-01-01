import { describe, expect, it } from 'vitest';
import {
  markConversationRead,
  openConversation,
  sendMessage,
  summarizeConversations,
  type RemoteConversation,
} from '../../src/lib/supabaseMessaging';

type Row = Record<string, unknown>;

/**
 * Faux client Supabase minimal : tables en mémoire, filtres eq/is/in, tri et
 * limite. Suffisant pour vérifier l'orchestration (ordre des appels, reprise
 * après conflit d'index, idempotence), pas la RLS elle-même.
 */
function fakeClient(tables: Record<string, Row[]>, userId = 'user-1', options: { missFirstConversationLookup?: boolean } = {}) {
  const log: string[] = [];
  let missesLeft = options.missFirstConversationLookup ? 1 : 0;
  const builder = (table: string) => {
    const rows = () => tables[table] ?? (tables[table] = []);
    let filters: Array<(row: Row) => boolean> = [];
    let limitN: number | null = null;
    let pendingInsert: Row[] | null = null;
    let pendingUpsert: { row: Row; onConflict: string[] } | null = null;
    let pendingUpdate: Row | null = null;
    const api: Record<string, unknown> = {};
    const chain = (fn: (...args: unknown[]) => void) => (...args: unknown[]) => {
      fn(...args);
      return api;
    };
    api.select = () => api;
    api.eq = chain((col: unknown, val: unknown) => filters.push((r) => r[col as string] === val));
    api.is = chain((col: unknown) => filters.push((r) => r[col as string] == null));
    api.in = chain((col: unknown, vals: unknown) =>
      filters.push((r) => (vals as unknown[]).includes(r[col as string]))
    );
    api.order = () => api;
    api.limit = chain((n: unknown) => {
      limitN = n as number;
    });
    api.insert = (value: Row | Row[]) => {
      pendingInsert = Array.isArray(value) ? value : [value];
      return api;
    };
    api.upsert = (value: Row, opts: { onConflict: string }) => {
      pendingUpsert = { row: value, onConflict: opts.onConflict.split(',') };
      return api;
    };
    api.update = (value: Row) => {
      pendingUpdate = value;
      return api;
    };
    const run = () => {
      let current = rows().filter((r) => filters.every((f) => f(r)));
      if (table === 'conversations' && !pendingInsert && missesLeft > 0) {
        missesLeft -= 1;
        current = [];
      }
      if (pendingInsert) {
        log.push(`insert:${table}`);
        const inserted = pendingInsert.map((row) => {
          const withId = {
            id: `${table}-${rows().length + 1}`,
            ...(table === 'conversations' ? { status: 'open' } : {}),
            ...row,
          };
          const clash = rows().find((existing) =>
            existing.conversation_type === 'general' &&
            row.conversation_type === 'general' &&
            existing.status === 'open' &&
            existing.shop_id === row.shop_id &&
            existing.customer_id === row.customer_id
          );
          if (table === 'conversations' && clash) {
            return { error: { code: '23505', message: 'duplicate key' } };
          }
          const dup = table === 'messages' && row.client_idempotency_key
            ? rows().find((r) => r.conversation_id === row.conversation_id && r.client_idempotency_key === row.client_idempotency_key)
            : undefined;
          if (dup) return { error: { code: '23505', message: 'duplicate key' } };
          rows().push(withId);
          return { data: withId };
        });
        pendingInsert = null;
        const first = inserted[0];
        return first && 'error' in first ? { data: null, error: first.error } : { data: first.data, error: null };
      }
      if (pendingUpsert) {
        const { row, onConflict } = pendingUpsert;
        const existing = rows().find((r) => onConflict.every((c) => r[c] === row[c]));
        if (existing) Object.assign(existing, row);
        else rows().push({ id: `${table}-${rows().length + 1}`, ...row });
        pendingUpsert = null;
        return { data: null, error: null };
      }
      if (pendingUpdate) {
        current.forEach((r) => Object.assign(r, pendingUpdate));
        pendingUpdate = null;
        return { data: null, error: null };
      }
      return { data: limitN === null ? current : current.slice(0, limitN), error: null };
    };
    api.single = () => {
      const result = run() as { data: unknown; error: unknown };
      return Promise.resolve({ data: Array.isArray(result.data) ? result.data[0] : result.data, error: result.error });
    };
    api.maybeSingle = () => {
      const result = run() as { data: unknown[]; error: unknown };
      return Promise.resolve({ data: result.data?.[0] ?? null, error: result.error });
    };
    api.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(run()).then(resolve, reject);
    return api;
  };
  const client = {
    from: (table: string) => builder(table),
    auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
  };
  return { client: client as unknown as Parameters<typeof openConversation>[2], tables, log };
}

const scope = { organizationId: 'org-1', shopId: 'shop-1', customerId: 'cust-1' };

describe('supabaseMessaging — orchestration', () => {
  it('réutilise la discussion générale ouverte au lieu d’en créer une seconde', async () => {
    const { client, tables } = fakeClient({ conversations: [] });
    const first = await openConversation(scope, { type: 'general' }, client);
    const second = await openConversation(scope, { type: 'general' }, client);
    expect(second.id).toBe(first.id);
    expect(tables.conversations).toHaveLength(1);
  });

  it('ouvre une discussion distincte par commande', async () => {
    const { client, tables } = fakeClient({ conversations: [] });
    const general = await openConversation(scope, { type: 'general' }, client);
    const order = await openConversation(scope, { type: 'order', orderId: 'o-1' }, client);
    expect(order.id).not.toBe(general.id);
    expect(order.order_id).toBe('o-1');
    expect(tables.conversations).toHaveLength(2);
  });

  it('reprend la discussion créée par un autre onglet en cas de conflit d’index', async () => {
    const existing = {
      id: 'conv-existing',
      organization_id: 'org-1',
      shop_id: 'shop-1',
      customer_id: 'cust-1',
      conversation_type: 'general',
      order_id: null,
      status: 'open',
    };
    // Le premier lookup ne voit rien (l'autre onglet vient de créer la discussion),
    // l'insertion échoue sur l'index unique, le second lookup la retrouve.
    const { client } = fakeClient({ conversations: [existing] }, 'user-1', {
      missFirstConversationLookup: true,
    });
    const conversation = await openConversation(scope, { type: 'general' }, client);
    expect(conversation.id).toBe('conv-existing');
  });

  it('envoie avec l’expéditeur courant et une clé d’idempotence, sans doublon au second envoi', async () => {
    const conv = {
      id: 'conv-1',
      organization_id: 'org-1',
      shop_id: 'shop-1',
      customer_id: 'cust-1',
    } as unknown as RemoteConversation;
    const { client, tables } = fakeClient({ messages: [] }, 'user-42');
    const first = await sendMessage({ conversation: conv, side: 'customer', body: 'Bonjour', idempotencyKey: 'k-1' }, client);
    const retry = await sendMessage({ conversation: conv, side: 'customer', body: 'Bonjour', idempotencyKey: 'k-1' }, client);
    expect(retry.id).toBe(first.id);
    expect(tables.messages).toHaveLength(1);
    expect(tables.messages[0]).toMatchObject({ sender_type: 'customer', sender_user_id: 'user-42', message_kind: 'text' });
  });

  it('calcule les non-lus à partir du dernier message et des lectures', async () => {
    const conversations = [
      { id: 'c1', last_message_id: 'm1', last_message_at: '2027-01-02T10:00:00Z' },
      { id: 'c2', last_message_id: 'm2', last_message_at: '2027-01-02T11:00:00Z' },
    ] as unknown as RemoteConversation[];
    const { client, tables } = fakeClient({
      messages: [
        { id: 'm1', sender_type: 'staff' },
        { id: 'm2', sender_type: 'customer' },
      ],
      conversation_reads: [],
    });
    const summaries = await summarizeConversations(conversations, client);
    expect(summaries.map((s) => s.lastMessageSenderType)).toEqual(['staff', 'customer']);

    await markConversationRead(conversations[0], 'm1', client);
    expect(tables.conversation_reads).toHaveLength(1);
    const after = await summarizeConversations(conversations, client);
    expect(after[0].lastReadAt).not.toBeNull();
  });
});
