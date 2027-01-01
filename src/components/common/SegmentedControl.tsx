import React from 'react';
import { cn } from '../../lib/utils';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
}

type SegmentedTone = 'neutral' | 'blue' | 'teal';

const ACTIVE_TONES: Record<SegmentedTone, string> = {
  neutral: 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 shadow-2xs',
  blue: 'bg-blue-600 text-white dark:bg-blue-400 dark:text-zinc-950',
  teal: 'bg-blue-600 text-white dark:bg-blue-400 dark:text-zinc-950',
};

interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  tone?: SegmentedTone;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  tone = 'neutral',
  className,
}: SegmentedControlProps<T>): React.ReactElement {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex flex-wrap gap-1 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950/60 p-1',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.id)}
            className={cn(
              'inline-flex min-h-[36px] sm:min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 active:scale-[0.98]',
              active
                ? ACTIVE_TONES[tone]
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100',
            )}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
