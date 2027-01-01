import React, { useMemo, useState } from 'react';
import { RotateCcw, Search, Shirt, X } from 'lucide-react';
import { formatFCFA } from '../../../data/demoData';
import {
  MAX_PRESSING_PRICE_XOF,
  getPressingPricingMode,
  pressingPriceKey,
} from '../../../lib/pressing';
import type { PressingSettings } from '../../../types';
import { SegmentedControl } from '../../common/SegmentedControl';
import {
  type CatalogEntry,
  fieldInputClass,
  fieldLabelClass,
  fieldSelectClass,
  normalizeSearch,
} from './shared';

export type PriceTarget = 'service' | 'finish';

interface PricingTabProps {
  draft: PressingSettings;
  visibleItems: CatalogEntry[];
  patchDraft: (updater: (current: PressingSettings) => PressingSettings) => void;
  target: PriceTarget;
  onTargetChange: (next: PriceTarget) => void;
  targetId: string;
  onTargetIdChange: (next: string) => void;
}

export const PricingTab: React.FC<PricingTabProps> = ({
  draft,
  visibleItems,
  patchDraft,
  target,
  onTargetChange,
  targetId,
  onTargetIdChange,
}) => {
  const unitServices = useMemo(
    () => draft.services.filter((s) => getPressingPricingMode(s) === 'unit'),
    [draft.services]
  );
  const finishesList = draft.finishes ?? [];

  const [search, setSearch] = useState('');
  const [onlyCustom, setOnlyCustom] = useState(false);

  const effectiveTargetId = useMemo(() => {
    if (target === 'service') {
      return unitServices.some((s) => s.id === targetId) ? targetId : (unitServices[0]?.id ?? '');
    }
    return finishesList.some((f) => f.id === targetId) ? targetId : (finishesList[0]?.id ?? '');
  }, [target, targetId, unitServices, finishesList]);

  const currentPriceMap = target === 'service' ? draft.prices : (draft.finishPrices ?? {});

  const handleTargetSwitch = (next: PriceTarget) => {
    onTargetChange(next);
    const nextId = next === 'service' ? (unitServices[0]?.id ?? '') : (finishesList[0]?.id ?? '');
    onTargetIdChange(nextId);
  };

  const setSpecificPrice = (garmentId: string, rawValue: string) => {
    if (!effectiveTargetId) return;
    const key = pressingPriceKey(garmentId, effectiveTargetId);
    patchDraft((current) => {
      const source =
        target === 'service' ? { ...current.prices } : { ...(current.finishPrices ?? {}) };
      if (rawValue.trim() === '') {
        delete source[key];
      } else {
        const numeric = Math.round(Number(rawValue.replace(/[\s\u00a0]/g, '')));
        if (!Number.isFinite(numeric) || numeric < 0) return current;
        source[key] = Math.min(MAX_PRESSING_PRICE_XOF, numeric);
      }
      return target === 'service'
        ? { ...current, prices: source }
        : { ...current, finishPrices: source };
    });
  };

  const configuredCount = useMemo(() => {
    if (!effectiveTargetId) return 0;
    return visibleItems.filter(
      (item) => currentPriceMap[pressingPriceKey(item.id, effectiveTargetId)] !== undefined
    ).length;
  }, [visibleItems, effectiveTargetId, currentPriceMap]);

  const filteredItems = useMemo(() => {
    const query = normalizeSearch(search);
    return visibleItems.filter((item) => {
      if (query && !normalizeSearch(item.name).includes(query)) return false;
      if (onlyCustom && effectiveTargetId) {
        return currentPriceMap[pressingPriceKey(item.id, effectiveTargetId)] !== undefined;
      }
      return true;
    });
  }, [visibleItems, search, onlyCustom, effectiveTargetId, currentPriceMap]);

  return (
    <div className="space-y-4">
      {/* En-tête + sélection compacte */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
            Prix par vêtement
          </h3>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
            Vide = {target === 'service' ? 'prix de base' : 'qualité non proposée'}
          </p>
        </div>

        <SegmentedControl<PriceTarget>
          ariaLabel="Type de tarif à modifier"
          options={[
            { id: 'service', label: 'Services' },
            { id: 'finish', label: 'Qualités' },
          ]}
          value={target}
          onChange={handleTargetSwitch}
          tone="blue"
          className="self-start sm:self-auto"
        />
      </div>

      {/* Filtres */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="price-target-select" className={fieldLabelClass}>
            {target === 'service' ? 'Service à la pièce' : 'Qualité / finition'}
          </label>
          <select
            id="price-target-select"
            value={effectiveTargetId}
            onChange={(e) => onTargetIdChange(e.target.value)}
            className={fieldSelectClass}
          >
            {target === 'service'
              ? unitServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))
              : finishesList.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
          </select>
        </div>

        <div>
          <label htmlFor="price-search" className={fieldLabelClass}>
            Rechercher
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              id="price-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Chemise, costume…"
              className={`${fieldInputClass} pl-9 pr-9`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Effacer la recherche"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {!effectiveTargetId ? (
        <p className="border-t border-zinc-100 dark:border-zinc-800 py-8 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
          {target === 'service'
            ? 'Aucun service à la pièce configuré.'
            : 'Aucune qualité configurée.'}
        </p>
      ) : (
        <div className="space-y-2 border-t border-zinc-100 dark:border-zinc-800 pt-3">
          <div className="flex items-center justify-between gap-3 text-[12px]">
            <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">
              {configuredCount} / {visibleItems.length} défini{configuredCount > 1 ? 's' : ''}
            </span>
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={onlyCustom}
                onChange={(e) => setOnlyCustom(e.target.checked)}
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span>Définis seulement</span>
            </label>
          </div>

          {filteredItems.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-zinc-500 dark:text-zinc-400">
              Aucun vêtement trouvé.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 max-h-[420px] overflow-y-auto -mx-1 px-1">
              {filteredItems.map((item) => {
                const key = pressingPriceKey(item.id, effectiveTargetId);
                const configured = currentPriceMap[key];
                return (
                  <li
                    key={item.id}
                    className="flex min-h-[56px] items-center justify-between gap-3 py-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-800">
                        {item.imageDataUrl ? (
                          <img src={item.imageDataUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <Shirt className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100">
                          {item.name}
                        </p>
                        <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {target === 'service'
                            ? `Base : ${formatFCFA(item.unitPrice)}`
                            : configured !== undefined
                              ? 'Supplément actif'
                              : 'Non proposé'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <div className="relative">
                        <label htmlFor={`inline-price-${key}`} className="sr-only">
                          Tarif {item.name}
                        </label>
                        <input
                          id={`inline-price-${key}`}
                          type="number"
                          min={0}
                          max={MAX_PRESSING_PRICE_XOF}
                          step={50}
                          inputMode="numeric"
                          value={configured ?? ''}
                          placeholder={target === 'service' ? String(item.unitPrice) : '—'}
                          onChange={(e) => setSpecificPrice(item.id, e.target.value)}
                          className={`h-10 w-24 rounded-xl border bg-white dark:bg-zinc-900 px-2.5 text-right text-[13.5px] font-medium tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600/25 ${
                            configured !== undefined
                              ? 'border-blue-300 dark:border-blue-700'
                              : 'border-zinc-200 dark:border-zinc-700'
                          }`}
                        />
                      </div>
                      {configured !== undefined ? (
                        <button
                          type="button"
                          onClick={() => setSpecificPrice(item.id, '')}
                          aria-label={`Réinitialiser ${item.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="inline-block w-9" aria-hidden="true" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
