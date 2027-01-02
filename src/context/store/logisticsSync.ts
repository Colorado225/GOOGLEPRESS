import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { supabase } from '../../lib/supabase';
import { mergeServerPickupTasks } from '../../lib/logisticsServerSync';
import { listRemoteLogisticsTasks } from '../../lib/supabaseLogisticsActions';
import type { LogisticsTask } from '../../types';

interface Options {
  shopId: string | null;
  enabled: boolean;
  setLogisticsTasks: Dispatch<SetStateAction<LogisticsTask[]>>;
  onError?: (message: string) => void;
}

/**
 * Charge les missions serveur de la boutique (ramassages et livraisons, ou
 * celles assignées au coursier) et se met à jour en temps réel. Ne fait rien
 * hors espace de travail en ligne.
 */
export function useServerPickupTasks({ shopId, enabled, setLogisticsTasks, onError }: Options): void {
  useEffect(() => {
    if (!enabled || !shopId || !supabase) return undefined;
    const client = supabase;
    let cancelled = false;

    const reload = () => {
      listRemoteLogisticsTasks(shopId, client)
        .then((remote) => {
          if (!cancelled) setLogisticsTasks((prev) => mergeServerPickupTasks(prev, remote));
        })
        .catch((error: unknown) => {
          if (!cancelled) onError?.(error instanceof Error ? error.message : 'Lecture des tournées impossible.');
        });
    };

    reload();
    const channel = client
      .channel(`pickup-tasks-${shopId}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'logistics_tasks', filter: `shop_id=eq.${shopId}` },
        () => reload()
      )
      .subscribe();

    return () => {
      cancelled = true;
      void client.removeChannel(channel);
    };
  }, [enabled, shopId, setLogisticsTasks, onError]);
}
