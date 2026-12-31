import React from 'react';
import { Crown, ChevronRight } from 'lucide-react';
import {
  formatTrialRemaining,
  getSubscriptionPlan,
  getSubscriptionStatusLabel,
  getSubscriptionStatusTone,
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
  const tone = getSubscriptionStatusTone(subscription.status);
  const loading = source === 'chargement';
  const unverified = source === 'indisponible';
  const requestedPlan =
    subscription.requestedPlan && subscription.requestedPlan !== subscription.plan
      ? getSubscriptionPlan(subscription.requestedPlan)
      : null;
  const statusLabel = loading
    ? 'Lecture de la formule dans la base…'
    : unverified
      ? 'Abonnement non vérifié — connexion requise'
      : showTrial
        ? trial.active
          ? `Essai Pro · ${formatTrialRemaining(trial)}`
          : 'Essai terminé — formule Free'
        : getSubscriptionStatusLabel(subscription.status);
  const chipLabel = loading
    ? '…'
    : unverified
      ? '?'
      : showTrial
        ? trial.active
          ? `${trial.daysLeft} j`
          : 'terminé'
        : subscription.status;
  const displayLabel = unverified
    ? 'Abonnement'
    : loading
      ? 'Abonnement'
      : showTrial && trial.active
        ? 'Essai Pro'
        : plan.label;

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onManage}
        title={`${displayLabel} — ${statusLabel}`}
        aria-label={`Plan d’abonnement : ${displayLabel}, ${statusLabel}`}
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-300 transition-colors hover:bg-teal-500/20"
      >
        <Crown className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  return (
    <section
      aria-label="Plan d’abonnement"
      className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-white"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300">
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-zinc-400">
              Plan d’abonnement
            </p>
            <p className="truncate text-[13px] font-semibold leading-tight text-white">
              {displayLabel}
            </p>
          </div>
        </div>
        <span className="mt-0.5 shrink-0 text-[11px] font-medium text-teal-300">
          {chipLabel}
        </span>
      </div>

      <p className="mt-2 text-[11.5px] leading-snug text-zinc-400">
        {unverified
          ? 'Fonctions payantes fermées tant que la base ne répond pas.'
          : loading
            ? 'La formule vient de la base, pas de cet appareil.'
            : showTrial && trial.active
              ? 'Essai de 14 jours : fonctions Pro ouvertes.'
              : plan.tagline}
      </p>

      {requestedPlan && (
        <p className="mt-1 text-[11px] font-medium text-teal-300">
          Demande envoyée : {requestedPlan.label}
        </p>
      )}

      <div className="mt-2 flex items-center gap-1.5 text-[11px] text-zinc-300">
        <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
        <span className="truncate">{statusLabel}</span>
      </div>

      {subscription.renewsOn && (
        <p className="mt-1 text-[11px] text-zinc-500">
          Échéance : {subscription.renewsOn}
        </p>
      )}

      {onManage && (
        <button
          type="button"
          onClick={onManage}
          className="mt-2.5 flex w-full min-h-[38px] items-center justify-between rounded-lg border border-zinc-700/80 bg-zinc-800/60 px-3 py-1.5 text-[12px] font-semibold text-zinc-200 transition-colors hover:border-teal-400/50 hover:text-teal-200"
        >
          Gérer la formule
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </section>
  );
};
