import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import type { RemoteMessage } from '../../lib/supabaseMessaging';
import { MESSAGE_MAX_LENGTH, validateMessageBody, type MessageSide } from '../../lib/messagingRules';

interface ConversationThreadProps {
  messages: RemoteMessage[];
  viewerSide: MessageSide;
  quickReplies: readonly string[];
  onSend: (body: string) => Promise<void>;
  loading?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  emptyLabel: string;
}

const timeLabel = (iso: string): string =>
  new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/**
 * Fil de discussion compact, partagé par l'espace client et l'écran pressing.
 * Le brouillon reste en place tant que l'envoi n'a pas réussi.
 */
export const ConversationThread: React.FC<ConversationThreadProps> = ({
  messages,
  viewerSide,
  quickReplies,
  onSend,
  loading = false,
  disabled = false,
  disabledReason,
  emptyLabel,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  const submit = async (rawBody: string) => {
    if (sending || disabled) return;
    const validation = validateMessageBody(rawBody);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setSending(true);
    setError(null);
    try {
      await onSend(validation.body);
      setDraft('');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Envoi impossible.');
    } finally {
      setSending(false);
    }
  };

  const remaining = MESSAGE_MAX_LENGTH - draft.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ol
        ref={listRef}
        aria-live="polite"
        className="flex min-h-[220px] max-h-[52vh] flex-1 flex-col gap-2 overflow-y-auto rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950/60"
      >
        {loading && messages.length === 0 ? (
          <li className="m-auto flex items-center gap-2 text-[12px] text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Chargement…
          </li>
        ) : messages.length === 0 ? (
          <li className="m-auto max-w-xs text-center text-[12.5px] text-zinc-500 dark:text-zinc-400">
            {emptyLabel}
          </li>
        ) : (
          messages.map((message) => {
            if (message.sender_type === 'system') {
              return (
                <li key={message.id} className="self-center rounded-full bg-zinc-200/70 px-3 py-1 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {message.body}
                </li>
              );
            }
            const mine = message.sender_type === viewerSide;
            return (
              <li
                key={message.id}
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13px] leading-snug shadow-2xs ${
                  mine
                    ? 'self-end rounded-br-md bg-blue-600 text-white'
                    : 'self-start rounded-bl-md bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <p className={`mt-0.5 text-right font-mono text-[10px] tabular-nums ${mine ? 'text-blue-100' : 'text-zinc-400'}`}>
                  {timeLabel(message.created_at)}
                </p>
              </li>
            );
          })
        )}
      </ol>

      {disabled ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {disabledReason ?? 'Messagerie indisponible pour cet espace.'}
        </p>
      ) : (
        <form
          className="mt-2 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(draft);
          }}
        >
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar" role="group" aria-label="Réponses rapides">
            {quickReplies.map((reply) => (
              <button
                key={reply}
                type="button"
                onClick={() => void submit(reply)}
                disabled={sending}
                className="shrink-0 rounded-full border border-zinc-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {reply}
              </button>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor="conversation-draft">Votre message</label>
            <textarea
              id="conversation-draft"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value.slice(0, MESSAGE_MAX_LENGTH + 200));
                if (error) setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void submit(draft);
                }
              }}
              rows={1}
              placeholder="Écrire un message…"
              aria-invalid={Boolean(error)}
              className="min-h-[42px] max-h-32 flex-1 resize-none rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-[13.5px] text-zinc-950 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
            />
            <button
              type="submit"
              disabled={sending || draft.trim().length === 0}
              aria-label="Envoyer le message"
              className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:opacity-40"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            {error ? (
              <p role="alert" className="font-semibold text-rose-700 dark:text-rose-300">{error}</p>
            ) : (
              <span className="text-zinc-400">Entrée pour envoyer · Maj+Entrée pour aller à la ligne</span>
            )}
            {remaining < 200 && (
              <span className={`font-mono tabular-nums ${remaining < 0 ? 'text-rose-600' : 'text-zinc-500'}`}>{remaining}</span>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
