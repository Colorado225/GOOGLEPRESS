import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, PackageCheck, Search } from 'lucide-react';
import type { LaundryOrder, LogisticsTask, StorageLocation } from '../../types';
import {
  calculateStorageOccupancy,
  formatStorageLocation,
  getOrdersOutForDeliveryIds,
  hasStructuredStorage,
  isStorageLocationSaturated,
} from '../../lib/storage';
import { SegmentedControl } from '../common/SegmentedControl';

type StorageSubTab = 'rules' | 'locations';
type LocationFilter = 'all' | 'active' | 'full' | 'inactive';

export interface StorageSettingsSectionProps {
  storageLocations: StorageLocation[];
  orders: LaundryOrder[];
  logisticsTasks: LogisticsTask[];
  storageAssignmentRequired: boolean;
  onStorageAssignmentRequiredChange: (value: boolean) => void;
  storageSuggestionsEnabled: boolean;
  onStorageSuggestionsEnabledChange: (value: boolean) => void;
  storageCapacityMode: 'flexible' | 'strict';
  onStorageCapacityModeChange: (value: 'flexible' | 'strict') => void;
  storageDefaultCapacityInput: string;
  onStorageDefaultCapacityChange: (value: string) => void;
  onToggleLocationActive: (id: string, isActive: boolean) => void;
  onOpenStorageManager: () => void;
}

export const StorageSettingsSection: React.FC<StorageSettingsSectionProps> = ({
  storageLocations,
  orders,
  logisticsTasks,
  storageAssignmentRequired,
  onStorageAssignmentRequiredChange,
  storageSuggestionsEnabled,
  onStorageSuggestionsEnabledChange,
  storageCapacityMode,
  onStorageCapacityModeChange,
  storageDefaultCapacityInput,
  onStorageDefaultCapacityChange,
  onToggleLocationActive,
  onOpenStorageManager,
}) => {
  const [subTab, setSubTab] = useState<StorageSubTab>('rules');
  const [filter, setFilter] = useState<LocationFilter>('all');
  const [query, setQuery] = useState('');

  const { occupancyByLocation, summary, counts, filteredLocations } = useMemo(() => {
    const occ = calculateStorageOccupancy(orders, logisticsTasks);
    const outForDeliveryIds = getOrdersOutForDeliveryIds(logisticsTasks);

    const active = storageLocations.filter((l) => l.isActive);
    const inactive = storageLocations.filter((l) => !l.isActive);
    const saturated = storageLocations.filter((l) =>
      isStorageLocationSaturated(
        l,
        occ.get(l.id) ?? { orderCount: 0, packageCount: 0, unknownPackageOrders: 0 }
      )
    );
    const readyWithoutStorage = orders.filter(
      (order) =>
        order.status === 'ready' &&
        !outForDeliveryIds.has(order.id) &&
        !hasStructuredStorage(order)
    );

    const normalizedQuery = query.trim().toLowerCase();
    const list = storageLocations.filter((loc) => {
      const isFull = isStorageLocationSaturated(
        loc,
        occ.get(loc.id) ?? { orderCount: 0, packageCount: 0, unknownPackageOrders: 0 }
      );
      if (filter === 'active' && !loc.isActive) return false;
      if (filter === 'inactive' && loc.isActive) return false;
      if (filter === 'full' && !isFull) return false;
      if (!normalizedQuery) return true;
      return (
        loc.code.toLowerCase().includes(normalizedQuery) ||
        loc.label.toLowerCase().includes(normalizedQuery)
      );
    });

    return {
      occupancyByLocation: occ,
      summary: {
        totalLocations: storageLocations.length,
        activeLocations: active.length,
        saturatedLocations: saturated.length,
        readyWithoutStorage: readyWithoutStorage.length,
      },
      counts: {
        all: storageLocations.length,
        active: active.length,
        full: saturated.length,
        inactive: inactive.length,
      },
      filteredLocations: list,
    };
  }, [filter, logisticsTasks, orders, query, storageLocations]);

  const filterChips: Array<{ id: LocationFilter; label: string }> = [
    { id: 'all', label: 'Tous' },
    { id: 'active', label: 'Actifs' },
    { id: 'full', label: 'Pleins' },
    { id: 'inactive', label: 'Inactifs' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-[19px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Rangement
          </h2>
          <p className="truncate text-[12.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {summary.activeLocations} actif{summary.activeLocations > 1 ? 's' : ''}
            <span aria-hidden="true"> · </span>
            {summary.readyWithoutStorage} à ranger
            <span aria-hidden="true"> · </span>
            {summary.saturatedLocations} plein{summary.saturatedLocations > 1 ? 's' : ''}
          </p>
        </div>

        <SegmentedControl<StorageSubTab>
          ariaLabel="Sections rangement"
          options={[
            { id: 'rules', label: 'Règles' },
            { id: 'locations', label: `Casiers (${summary.totalLocations})` },
          ]}
          value={subTab}
          onChange={setSubTab}
          tone="blue"
          className="w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none justify-center"
        />
      </div>

      {subTab === 'rules' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-3 text-[13px]">
          <label
            htmlFor="settings-storage-assignment-required"
            className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
          >
            <span className="flex items-center gap-2.5 font-medium text-zinc-900 dark:text-zinc-100">
              <PackageCheck className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
              Casier obligatoire avant « Prêt »
            </span>
            <input
              id="settings-storage-assignment-required"
              type="checkbox"
              checked={storageAssignmentRequired}
              onChange={(e) => onStorageAssignmentRequiredChange(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-blue-600 cursor-pointer"
            />
          </label>

          <label
            htmlFor="settings-storage-suggestions"
            className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
          >
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              Proposer un casier automatiquement
            </span>
            <input
              id="settings-storage-suggestions"
              type="checkbox"
              checked={storageSuggestionsEnabled}
              onChange={(e) => onStorageSuggestionsEnabledChange(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-blue-600 cursor-pointer"
            />
          </label>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-3.5 space-y-2">
            <p className="font-medium text-zinc-900 dark:text-zinc-100">Si un casier est plein</p>
            <SegmentedControl
              ariaLabel="Comportement si un casier est plein"
              options={[
                { id: 'flexible', label: 'Alerter' },
                { id: 'strict', label: 'Bloquer' },
              ]}
              value={storageCapacityMode}
              onChange={onStorageCapacityModeChange}
              tone="blue"
            />
          </div>

          <div className="max-w-xs pt-1">
            <label htmlFor="settings-storage-default-capacity" className="pos-field-label">
              Capacité par défaut (paquets)
            </label>
            <input
              id="settings-storage-default-capacity"
              type="number"
              min={1}
              max={999}
              step={1}
              inputMode="numeric"
              value={storageDefaultCapacityInput}
              onChange={(e) => onStorageDefaultCapacityChange(e.target.value)}
              className="pos-field tabular-nums"
            />
          </div>

          {summary.totalLocations === 0 && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/60 px-3 py-2.5 text-[12px] text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Créez vos casiers avant d’activer l’obligation.
            </p>
          )}

          <button
            type="button"
            onClick={onOpenStorageManager}
            className="inline-flex min-h-11 sm:min-h-10 items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            Gérer les casiers
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {subTab === 'locations' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-3 text-[13px]">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un casier (ex. A-01)…"
              aria-label="Rechercher un casier"
              className="pos-field pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer les casiers">
            {filterChips.map((chip) => {
              const selected = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFilter(chip.id)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold transition ${
                    selected
                      ? 'bg-blue-600 text-white dark:bg-blue-400 dark:text-zinc-950'
                      : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  {chip.label}
                  <span className={`tabular-nums ${selected ? 'opacity-85' : 'text-zinc-400 dark:text-zinc-500'}`}>
                    {counts[chip.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredLocations.length === 0 ? (
            <p className="rounded-xl bg-zinc-50 px-4 py-5 text-center text-[12.5px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              {storageLocations.length === 0
                ? 'Aucun casier créé pour le moment.'
                : 'Aucun casier ne correspond à ce filtre.'}
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden">
              {filteredLocations.map((location) => {
                const occ = occupancyByLocation.get(location.id) ?? {
                  orderCount: 0,
                  packageCount: 0,
                  unknownPackageOrders: 0,
                };
                const isFull = isStorageLocationSaturated(location, occ);
                return (
                  <li
                    key={location.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-zinc-900"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatStorageLocation(location)}
                      </p>
                      <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {occ.packageCount}/{location.capacityPackages} paq.
                        {isFull ? ' · Plein' : ''}
                        {!location.isActive ? ' · Désactivé' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleLocationActive(location.id, !location.isActive)}
                      className={`inline-flex min-h-10 shrink-0 items-center rounded-xl border px-3 text-[12px] font-semibold transition ${
                        location.isActive
                          ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {location.isActive ? 'Actif' : 'Inactif'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <button
            type="button"
            onClick={onOpenStorageManager}
            className="inline-flex min-h-11 sm:min-h-10 items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            Ouvrir l’atelier rangement
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
