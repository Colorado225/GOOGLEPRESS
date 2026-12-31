import React from 'react';
import { ArrowLeft, Info, RotateCcw } from 'lucide-react';
import { SegmentedControl } from './SegmentedControl';
import type { PeriodPreset } from '../../lib/periods';
import { PERIOD_PRESET_LABELS } from '../../lib/periods';

interface PageHeaderProps {
  title: string;
  subtitle: string;
  onBack: () => void;
  action?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, onBack, action }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
    <div className="flex items-start gap-2.5 min-w-0">
      <button
        type="button"
        onClick={onBack}
        aria-label="Retour au tableau de bord"
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 shrink-0 mt-0.5"
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <div className="min-w-0">
        <h1 className="font-display text-[24px] sm:text-[28px] font-bold tracking-tight leading-tight text-zinc-950 dark:text-zinc-50 truncate">
          {title}
        </h1>
        <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-0.5">{subtitle}</p>
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const LocalDataNotice: React.FC = () => (
  <p className="flex items-start gap-2 text-[12px] text-zinc-600 dark:text-zinc-400 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-900/60 rounded-xl px-3.5 py-2.5 mb-4">
    <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
    <span>
      <strong>Données de démonstration fictives</strong> chargées au premier lancement. Vos
      modifications sont conservées <strong>uniquement dans ce navigateur</strong>.
    </span>
  </p>
);

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, action }) => (
  <div className="p-10 text-center">
    <p className="font-display text-[15px] font-bold text-zinc-900 dark:text-zinc-100">{title}</p>
    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 mt-1 max-w-md mx-auto leading-relaxed">
      {description}
    </p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export const ResetFiltersButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex min-h-[38px] items-center gap-1.5 text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl px-3 py-1.5"
  >
    <RotateCcw className="w-3.5 h-3.5" />
    Réinitialiser
  </button>
);

interface PeriodFilterProps {
  preset: PeriodPreset;
  onPresetChange: (preset: PeriodPreset) => void;
  customStart: string;
  customEnd: string;
  onCustomChange: (start: string, end: string) => void;
  rangeLabel: string;
}

export const PeriodFilter: React.FC<PeriodFilterProps> = ({
  preset,
  onPresetChange,
  customStart,
  customEnd,
  onCustomChange,
  rangeLabel,
}) => {
  const presets = Object.keys(PERIOD_PRESET_LABELS) as PeriodPreset[];
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <SegmentedControl
        ariaLabel="Choisir une période"
        options={presets.map((p) => ({ id: p, label: PERIOD_PRESET_LABELS[p] }))}
        value={preset}
        onChange={onPresetChange}
      />

      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
          <label htmlFor="period-start" className="text-zinc-500 font-medium">Du</label>
          <input
            id="period-start"
            type="date"
            value={customStart}
            onChange={(e) => onCustomChange(e.target.value, customEnd)}
            className="h-9 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 text-[12.5px] bg-white dark:bg-zinc-900 focus:outline-none focus:border-blue-600"
          />
          <label htmlFor="period-end" className="text-zinc-500 font-medium">au</label>
          <input
            id="period-end"
            type="date"
            value={customEnd}
            onChange={(e) => onCustomChange(customStart, e.target.value)}
            className="h-9 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 text-[12.5px] bg-white dark:bg-zinc-900 focus:outline-none focus:border-blue-600"
          />
        </div>
      )}

      <span className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">{rangeLabel}</span>
    </div>
  );
};

interface KpiCardProps {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}

export const KpiCard: React.FC<KpiCardProps> = ({ label, value, hint, tone = 'default' }) => {
  const toneClass =
    tone === 'danger'
      ? 'text-rose-700 dark:text-rose-400'
      : tone === 'warning'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'success'
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-zinc-950 dark:text-zinc-50';
  return (
    <div className="card-3d hover-lift rounded-2xl p-4 sm:p-5">
      <p className="text-[12px] font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className={`font-mono text-[20px] sm:text-[23px] font-semibold tabular-nums tracking-tight mt-1.5 ${toneClass}`}>
        {value}
      </p>
      {hint && <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-1">{hint}</p>}
    </div>
  );
};
