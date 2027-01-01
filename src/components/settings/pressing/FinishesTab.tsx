import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, Plus, Save, Trash2 } from 'lucide-react';
import type { FinishCategory, FinishOptionDefinition, PressingSettings } from '../../../types';
import {
  FINISH_CATEGORY_OPTIONS,
  NEW_ID,
  fieldInputClass,
  fieldLabelClass,
  fieldSelectClass,
  finishCategoryLabel,
  secondaryBtnClass,
  slugify,
} from './shared';

interface FinishesTabProps {
  draft: PressingSettings;
  patchDraft: (updater: (current: PressingSettings) => PressingSettings) => void;
  setError: (message: string | null) => void;
  onSwitchToPricing: (finishId: string) => void;
}

export const FinishesTab: React.FC<FinishesTabProps> = ({
  draft,
  patchDraft,
  setError,
  onSwitchToPricing,
}) => {
  const finishesList = draft.finishes ?? [];
  const [selectedId, setSelectedId] = useState<string>(() => finishesList[0]?.id ?? NEW_ID);
  const [mobileEditing, setMobileEditing] = useState(false);

  const [label, setLabel] = useState(() => finishesList[0]?.label ?? '');
  const [category, setCategory] = useState<FinishCategory>(() => finishesList[0]?.category ?? 'starch');
  const [description, setDescription] = useState(() => finishesList[0]?.description ?? '');
  const [active, setActive] = useState(() => finishesList[0]?.isActive !== false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadFinish = (id: string, source = finishesList, openOnMobile = true) => {
    setSelectedId(id);
    setFeedback(null);
    setError(null);
    if (id === NEW_ID) {
      setLabel('');
      setCategory('care');
      setDescription('');
      setActive(true);
    } else {
      const found = source.find((item) => item.id === id);
      if (found) {
        setLabel(found.label);
        setCategory(found.category);
        setDescription(found.description ?? '');
        setActive(found.isActive !== false);
      }
    }
    if (openOnMobile) setMobileEditing(true);
  };

  const applyForm = () => {
    const cleanLabel = label.trim().replace(/\s+/g, ' ');
    if (!cleanLabel) {
      setError('Indiquez un nom pour cette qualité.');
      return;
    }
    const duplicate = finishesList.some(
      (item) => item.id !== selectedId && item.label.trim().toLowerCase() === cleanLabel.toLowerCase()
    );
    if (duplicate) {
      setError(`« ${cleanLabel} » existe déjà.`);
      return;
    }

    if (selectedId === NEW_ID) {
      if (finishesList.length >= 40) {
        setError('Maximum 40 qualités atteint.');
        return;
      }
      const used = new Set(finishesList.map((item) => item.id));
      let id = slugify(cleanLabel) || `finish_${finishesList.length + 1}`;
      let suffix = 2;
      while (used.has(id)) {
        id = `${slugify(cleanLabel) || 'finish'}_${suffix}`;
        suffix += 1;
      }
      const nextFinish: FinishOptionDefinition = {
        id,
        label: cleanLabel,
        category,
        billingMode: 'per_garment',
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(active ? {} : { isActive: false }),
        sortOrder: (finishesList.length + 1) * 10,
      };
      const nextFinishes = [...finishesList, nextFinish];
      patchDraft((current) => ({ ...current, finishes: nextFinishes }));
      loadFinish(id, nextFinishes, true);
      setFeedback(`« ${cleanLabel} » ajoutée.`);
    } else {
      const nextFinishes = finishesList.map((item) =>
        item.id === selectedId
          ? {
              ...item,
              label: cleanLabel,
              category,
              description: description.trim() || undefined,
              isActive: active ? undefined : false,
            }
          : item
      );
      patchDraft((current) => ({ ...current, finishes: nextFinishes }));
      setFeedback(`« ${cleanLabel} » mise à jour.`);
    }
  };

  const removeFinish = (finishId: string) => {
    const nextFinishes = finishesList.filter((item) => item.id !== finishId);
    const nextFinishPrices = { ...(draft.finishPrices ?? {}) };
    for (const key of Object.keys(nextFinishPrices)) {
      if (key.endsWith(`:${finishId}`)) delete nextFinishPrices[key];
    }
    patchDraft((current) => ({
      ...current,
      finishes: nextFinishes,
      finishPrices: nextFinishPrices,
    }));
    const nextId = nextFinishes[0]?.id ?? NEW_ID;
    loadFinish(nextId, nextFinishes, false);
    setMobileEditing(false);
    setFeedback('Qualité retirée.');
  };

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,300px)_1fr] lg:divide-x lg:divide-zinc-200 dark:lg:divide-zinc-800">
      {/* Liste des qualités */}
      <div className={`${mobileEditing ? 'hidden lg:block' : 'block'} lg:pr-5 space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
              Qualités & finitions
            </h3>
            <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              {finishesList.length} option{finishesList.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadFinish(NEW_ID)}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-[12.5px] font-semibold text-white hover:bg-blue-700 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Ajouter</span>
          </button>
        </div>

        {finishesList.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-zinc-500 dark:text-zinc-400 border-t border-zinc-100 dark:border-zinc-800">
            Aucune qualité configurée.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 border-t border-zinc-100 dark:border-zinc-800">
            {finishesList.map((finish) => {
              const isSelected = finish.id === selectedId;
              return (
                <li key={finish.id}>
                  <button
                    type="button"
                    onClick={() => loadFinish(finish.id)}
                    className={`flex w-full min-h-[56px] items-center justify-between gap-3 px-2.5 py-2.5 text-left transition-colors rounded-lg ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/30'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                        {finish.label}
                      </p>
                      <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate">
                        {finishCategoryLabel(finish.category)}
                        <span aria-hidden="true"> · </span>
                        {finish.isActive === false ? 'Inactive' : 'Active'}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400 lg:hidden" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Éditeur compact */}
      <div className={`${mobileEditing ? 'block' : 'hidden lg:block'} lg:pl-6 space-y-4`}>
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileEditing(false)}
              aria-label="Retour à la liste des qualités"
              className="lg:hidden inline-flex h-10 w-10 -ml-2 items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <h3 className="truncate text-[14.5px] font-bold text-zinc-950 dark:text-zinc-50">
              {selectedId === NEW_ID ? 'Nouvelle qualité' : label || 'Modifier la qualité'}
            </h3>
          </div>
          {selectedId !== NEW_ID && (
            <button
              type="button"
              onClick={() => onSwitchToPricing(selectedId)}
              className="text-[12.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              Voir les prix
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label htmlFor="fin-label" className={fieldLabelClass}>
              Nom
            </label>
            <input
              id="fin-label"
              type="text"
              maxLength={50}
              value={label}
              placeholder="Ex. Amidonnage moyen"
              onChange={(event) => {
                setLabel(event.target.value);
                setFeedback(null);
              }}
              className={fieldInputClass}
            />
          </div>

          <div>
            <label htmlFor="fin-category" className={fieldLabelClass}>
              Catégorie
            </label>
            <select
              id="fin-category"
              value={category}
              onChange={(event) => setCategory(event.target.value as FinishCategory)}
              className={fieldSelectClass}
            >
              {FINISH_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="fin-description" className={fieldLabelClass}>
              Note (facultatif)
            </label>
            <input
              id="fin-description"
              type="text"
              maxLength={140}
              value={description}
              placeholder="Ex. Tenue plus marquée sur chemises"
              onChange={(event) => setDescription(event.target.value)}
              className={fieldInputClass}
            />
          </div>
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
          <span className="text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
            Proposée au comptoir
          </span>
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
            className="h-4 w-4 rounded accent-blue-600"
          />
        </label>

        {feedback && (
          <p className="text-[12.5px] font-medium text-blue-600 dark:text-blue-400">
            {feedback} — pensez à enregistrer.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {selectedId !== NEW_ID ? (
            <button
              type="button"
              onClick={() => removeFinish(selectedId)}
              className={`${secondaryBtnClass} text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Supprimer</span>
            </button>
          ) : (
            <span />
          )}

          <button type="button" onClick={applyForm} className={secondaryBtnClass}>
            {selectedId === NEW_ID ? (
              <Plus className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{selectedId === NEW_ID ? 'Ajouter' : 'Appliquer'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
