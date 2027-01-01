import { useEffect, useState } from 'react';
import { countUnreadForSide } from '../../lib/messagingRules';
import { listConversations, summarizeConversations } from '../../lib/supabaseMessaging';

const POLL_MS = 30000;

/**
 * Nombre de discussions ouvertes non lues côté pressing, pour la pastille de
 * menu. Interrogation discrète (30 s, onglet visible seulement) : la messagerie
 * n'ouvre pas de canal temps réel dédié.
 */
export function useStaffUnreadCount(shopId: string | null): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!shopId) {
      setCount(0);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const conversations = await listConversations({ shopId });
        const summaries = await summarizeConversations(
          conversations.filter((conversation) => conversation.status === 'open')
        );
        if (!active) return;
        setCount(
          countUnreadForSide(
            'staff',
            summaries.map((item) => ({
              lastMessageAt: item.conversation.last_message_at,
              lastMessageSenderType: item.lastMessageSenderType,
              lastReadAt: item.lastReadAt,
            }))
          )
        );
      } catch {
        if (active) setCount(0);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [shopId]);

  return count;
}

