import React from 'react';
import { Crown, ChevronRight } from 'lucide-react';
import {
  formatTrialRemaining,
  getSubscriptionPlan,
  getSubscriptionStatusLabel,
  getTrialInfo,
  type SubscriptionState,
} from '../../lib/subscription';

interface SubscriptionPlanCardProps {
  subscription: SubscriptionState;
  source?: 'local' | 'chargement' | 'serveur' | 'indisponible';
  collapsed?: boolean;
  onManage?: () => void;
}

export const SubscriptionPlanCard: React.FC<SubscriptionPlanCardProps> = ({
  subscription,
  source = 'local',
  collapsed = false,
  onManage,
}) => {
  const plan = getSubscriptionPlan(subscription.plan);
  const trial = getTrialInfo(subscription);
  const showTrial = Boolean(subscription.trialStartedAt);
  const loading = source === 'chargement';
  const unverified = source === 'indisponible';
  const statusLabel = loading
    ? 'Vérification…'
    : unverified
      ? 'Hors ligne'
      : showTrial
        ? trial.active
          ? `Essai · ${formatTrialRemaining(trial)}`
          : 'Essai terminé'
        : getSubscriptionStatusLabel(subscription.status);
  const displayLabel = unverified
    ? 'Formule'
    : loading
      ? 'Formule'
      : showTrial && trial.active
        ? 'Essai Pro'
        : plan.label;

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onManage}
        title={`${displayLabel} — ${statusLabel}`}
        aria-label={`Formule : ${displayLabel}`}
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/15 text-blue-300 transition-colors hover:bg-blue-500/25"
      >
        <Crown className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onManage}
      className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2.5 text-left text-white transition-colors hover:border-blue-400/50 hover:bg-zinc-800"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Crown className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-tight text-white">
            {displayLabel}
          </p>
          <p className="truncate text-[11px] text-zinc-400">{statusLabel}</p>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
    </button>
  );
};
