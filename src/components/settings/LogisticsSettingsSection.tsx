import React, { useMemo, useState } from 'react';
import { Clock3, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import type { CourierSchedule, CourierTimeSlot, DeliveryZone, WeekdayCode } from '../../types';
import { ALL_WEEKDAYS } from '../../lib/shopSettings';
import { SegmentedControl } from '../common/SegmentedControl';
import { PlanLockPanel } from '../subscription/PlanLockPanel';

type LogisticsSubTab = 'fees' | 'zones' | 'hours' | 'proof' | 'map';

const DAY_LABELS: Record<WeekdayCode, string> = {
  lun: 'Lun',
  mar: 'Mar',
  mer: 'Mer',
  jeu: 'Jeu',
  ven: 'Ven',
  sam: 'Sam',
  dim: 'Dim',
};

export interface LogisticsSettingsSectionProps {
  pickupFeeInput: string;
  onPickupFeeChange: (value: string) => void;
  deliveryFeeInput: string;
  onDeliveryFeeChange: (value: string) => void;
  deliveryZones: DeliveryZone[];
  onDeliveryZonesChange: (zones: DeliveryZone[]) => void;
  courierSchedule: CourierSchedule;
  onCourierScheduleChange: (schedule: CourierSchedule) => void;
  canUseDeliveryProof: boolean;
  requireProofPhoto: boolean;
  onRequireProofPhotoChange: (value: boolean) => void;
  requireProofSignature: boolean;
  onRequireProofSignatureChange: (value: boolean) => void;
  requireProofCode: boolean;
  onRequireProofCodeChange: (value: boolean) => void;
  canUseDeliveryTracking: boolean;
  gpsEnabled: boolean;
  onGpsEnabledChange: (value: boolean) => void;
  gpsTrackPositions: boolean;
  onGpsTrackPositionsChange: (value: boolean) => void;
  gpsSpeedInput: string;
  onGpsSpeedChange: (value: string) => void;
  gpsDetourInput: string;
  onGpsDetourChange: (value: string) => void;
  gpsMaxAgeInput: string;
  onGpsMaxAgeChange: (value: string) => void;
  onNotify: (message: string) => void;
}

const formatFeeLabel = (raw: string): string => {
  const n = Number(raw.replace(/\s/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 'Gratuit';
  return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
};

const formatZoneFee = (fee: number): string =>
  fee <= 0 ? 'Gratuit' : `${Math.round(fee).toLocaleString('fr-FR')} FCFA`;

const createLocalId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const LogisticsSettingsSection: React.FC<LogisticsSettingsSectionProps> = ({
  pickupFeeInput,
  onPickupFeeChange,
  deliveryFeeInput,
  onDeliveryFeeChange,
  deliveryZones,
  onDeliveryZonesChange,
  courierSchedule,
  onCourierScheduleChange,
  canUseDeliveryProof,
  requireProofPhoto,
  onRequireProofPhotoChange,
  requireProofSignature,
  onRequireProofSignatureChange,
  requireProofCode,
  onRequireProofCodeChange,
  canUseDeliveryTracking,
  gpsEnabled,
  onGpsEnabledChange,
  gpsTrackPositions,
  onGpsTrackPositionsChange,
  gpsSpeedInput,
  onGpsSpeedChange,
  gpsDetourInput,
  onGpsDetourChange,
  gpsMaxAgeInput,
  onGpsMaxAgeChange,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<LogisticsSubTab>('fees');
  const [zoneQuery, setZoneQuery] = useState('');
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneFee, setNewZoneFee] = useState('1000');
  const [newZoneDelay, setNewZoneDelay] = useState('');

  const [newSlotLabel, setNewSlotLabel] = useState('');
  const [newSlotStart, setNewSlotStart] = useState('18:00');
  const [newSlotEnd, setNewSlotEnd] = useState('20:00');

  const activeProofCount = [requireProofPhoto, requireProofSignature, requireProofCode].filter(Boolean).length;
  const activeZonesCount = deliveryZones.filter((z) => z.isActive).length;
  const activeSlotsCount = courierSchedule.slots.filter((s) => s.isActive).length;

  const filteredZones = useMemo(() => {
    const q = zoneQuery.trim().toLowerCase();
    if (!q) return deliveryZones;
    return deliveryZones.filter((z) => z.name.toLowerCase().includes(q));
  }, [deliveryZones, zoneQuery]);

  const addZone = () => {
    const name = newZoneName.trim();
    if (!name) {
      onNotify('Indiquez le nom du quartier.');
      return;
    }
    const feeNum = Number(newZoneFee.replace(/\s/g, ''));
    if (newZoneFee.trim() === '' || !Number.isFinite(feeNum) || feeNum < 0) {
      onNotify('Tarif invalide (0 = gratuit).');
      return;
    }
    const zone: DeliveryZone = {
      id: createLocalId('zone'),
      name,
      fee: Math.round(feeNum),
      isActive: true,
      delayLabel: newZoneDelay.trim() || undefined,
    };
    onDeliveryZonesChange([...deliveryZones, zone]);
    setNewZoneName('');
    setNewZoneDelay('');
    onNotify(`Zone « ${name} » ajoutée.`);
  };

  const updateZoneFee = (id: string, raw: string) => {
    const parsed = Number(raw.replace(/\s/g, ''));
    const fee = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
    onDeliveryZonesChange(deliveryZones.map((z) => (z.id === id ? { ...z, fee } : z)));
  };

  const toggleZoneActive = (id: string) => {
    onDeliveryZonesChange(
      deliveryZones.map((z) => (z.id === id ? { ...z, isActive: !z.isActive } : z))
    );
  };

  const removeZone = (id: string) => {
    onDeliveryZonesChange(deliveryZones.filter((z) => z.id !== id));
  };

  const toggleDay = (day: WeekdayCode) => {
    const exists = courierSchedule.activeDays.includes(day);
    const next = exists
      ? courierSchedule.activeDays.filter((d) => d !== day)
      : ALL_WEEKDAYS.filter((d) => d === day || courierSchedule.activeDays.includes(d));
    onCourierScheduleChange({ ...courierSchedule, activeDays: next });
  };

  const updateSlot = (id: string, patch: Partial<CourierTimeSlot>) => {
    onCourierScheduleChange({
      ...courierSchedule,
      slots: courierSchedule.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const removeSlot = (id: string) => {
    if (courierSchedule.slots.length <= 1) {
      onNotify('Gardez au moins un créneau.');
      return;
    }
    onCourierScheduleChange({
      ...courierSchedule,
      slots: courierSchedule.slots.filter((s) => s.id !== id),
    });
  };

  const addSlot = () => {
    const label = newSlotLabel.trim();
    if (!label) {
      onNotify('Indiquez un libellé de créneau.');
      return;
    }
    if (newSlotStart >= newSlotEnd) {
      onNotify('L’heure de fin doit suivre le début.');
      return;
    }
    const nextSlot: CourierTimeSlot = {
      id: createLocalId('slot'),
      label,
      startTime: newSlotStart,
      endTime: newSlotEnd,
      isActive: true,
    };
    onCourierScheduleChange({
      ...courierSchedule,
      slots: [...courierSchedule.slots, nextSlot],
    });
    setNewSlotLabel('');
    onNotify(`Créneau « ${label} » ajouté.`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[19px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Livraison
          </h2>
          <p className="truncate text-[12.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {activeZonesCount} zone{activeZonesCount > 1 ? 's' : ''}
            <span aria-hidden="true"> · </span>
            {activeSlotsCount} créneau{activeSlotsCount > 1 ? 'x' : ''}
            <span aria-hidden="true"> · </span>
            Défaut {formatFeeLabel(deliveryFeeInput)}
            {canUseDeliveryProof ? ` · ${activeProofCount} preuve${activeProofCount > 1 ? 's' : ''}` : ''}
          </p>
        </div>

        <div className="-mx-1 overflow-x-auto px-1 pb-0.5">
          <SegmentedControl<LogisticsSubTab>
            ariaLabel="Sections livraison"
            options={[
              { id: 'fees', label: 'Tarifs' },
              { id: 'zones', label: 'Zones' },
              { id: 'hours', label: 'Horaires' },
              { id: 'proof', label: 'Preuves' },
              { id: 'map', label: 'Carte' },
            ]}
            value={subTab}
            onChange={setSubTab}
            tone="blue"
            className="w-max min-w-full sm:w-auto sm:min-w-0"
          />
        </div>
      </div>

      {subTab === 'fees' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="settings-pickup-fee" className="pos-field-label">
                Ramassage par défaut (0 = gratuit)
              </label>
              <div className="relative">
                <input
                  id="settings-pickup-fee"
                  type="number"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  value={pickupFeeInput}
                  onChange={(e) => onPickupFeeChange(e.target.value)}
                  className="pos-field pr-14 tabular-nums"
                />
                <span className="pos-field-affix">FCFA</span>
              </div>
            </div>

            <div>
              <label htmlFor="settings-delivery-fee" className="pos-field-label">
                Livraison par défaut (0 = gratuite)
              </label>
              <div className="relative">
                <input
                  id="settings-delivery-fee"
                  type="number"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  value={deliveryFeeInput}
                  onChange={(e) => onDeliveryFeeChange(e.target.value)}
                  className="pos-field pr-14 tabular-nums"
                />
                <span className="pos-field-affix">FCFA</span>
              </div>
            </div>
          </div>
          <p className="text-[12px] text-zinc-500 dark:text-zinc-400">
            Utilisés lorsqu’aucun quartier n’est sélectionné dans l’onglet Zones.
          </p>
        </div>
      )}

      {subTab === 'zones' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          {/* Ajout rapide d'une zone / quartier */}
          <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/70 p-3.5 space-y-3">
            <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-100">
              <MapPin className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Ajouter un quartier
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-2.5">
              <input
                type="text"
                value={newZoneName}
                onChange={(e) => setNewZoneName(e.target.value)}
                placeholder="Ex. Riviera 3"
                aria-label="Nom du quartier"
                className="pos-field"
              />
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  step={100}
                  inputMode="numeric"
                  value={newZoneFee}
                  onChange={(e) => setNewZoneFee(e.target.value)}
                  aria-label="Frais de livraison en FCFA"
                  className="pos-field pr-12 tabular-nums"
                />
                <span className="pos-field-affix">FCFA</span>
              </div>
              <input
                type="text"
                value={newZoneDelay}
                onChange={(e) => setNewZoneDelay(e.target.value)}
                placeholder="Délai (ex. 24h)"
                aria-label="Délai estimé"
                className="pos-field"
              />
            </div>
            <button
              type="button"
              onClick={addZone}
              className="inline-flex min-h-11 sm:min-h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[12.5px] font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Ajouter
            </button>
          </div>

          {deliveryZones.length > 3 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={zoneQuery}
                onChange={(e) => setZoneQuery(e.target.value)}
                placeholder="Rechercher un quartier…"
                aria-label="Rechercher un quartier"
                className="pos-field pl-9"
              />
            </div>
          )}

          {filteredZones.length === 0 ? (
            <p className="rounded-xl bg-zinc-50 px-4 py-5 text-center text-[12.5px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              {deliveryZones.length === 0
                ? 'Aucune zone configurée. Les tarifs par défaut s’appliquent.'
                : 'Aucun quartier trouvé.'}
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700 overflow-hidden">
              {filteredZones.map((zone) => (
                <li
                  key={zone.id}
                  className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between px-3.5 py-3 bg-white dark:bg-zinc-900"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                      {zone.name}
                    </p>
                    <p className="text-[12px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {formatZoneFee(zone.fee)}
                      {zone.delayLabel ? ` · ${zone.delayLabel}` : ''}
                      {!zone.isActive ? ' · Suspendue' : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="relative w-28">
                      <input
                        type="number"
                        min={0}
                        step={100}
                        inputMode="numeric"
                        aria-label={`Tarif pour ${zone.name}`}
                        value={String(zone.fee)}
                        onChange={(e) => updateZoneFee(zone.id, e.target.value)}
                        className="pos-field h-10 pr-10 text-[12.5px] tabular-nums"
                      />
                      <span className="pos-field-affix text-[10px]">F</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleZoneActive(zone.id)}
                      className={`inline-flex min-h-10 items-center rounded-xl border px-3 text-[12px] font-semibold transition ${
                        zone.isActive
                          ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {zone.isActive ? 'Active' : 'Inactive'}
                    </button>

                    <button
                      type="button"
                      aria-label={`Supprimer ${zone.name}`}
                      onClick={() => removeZone(zone.id)}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {subTab === 'hours' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-4 text-[13px]">
          <div className="space-y-2">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              Jours de tournée
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jours actifs des coursiers">
              {ALL_WEEKDAYS.map((day) => {
                const active = courierSchedule.activeDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDay(day)}
                    className={`min-h-11 min-w-12 rounded-xl border px-3 text-[12.5px] font-semibold transition ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-zinc-950'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                    }`}
                  >
                    {DAY_LABELS[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <p className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
              <Clock3 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Créneaux des coursiers
            </p>

            <ul className="space-y-2">
              {courierSchedule.slots.map((slot) => (
                <li
                  key={slot.id}
                  className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={slot.label}
                      aria-label="Nom du créneau"
                      onChange={(e) => updateSlot(slot.id, { label: e.target.value })}
                      className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 font-semibold text-zinc-900 focus:border-zinc-300 focus:bg-zinc-50 focus:outline-none dark:text-zinc-100 dark:focus:border-zinc-600 dark:focus:bg-zinc-800"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateSlot(slot.id, { isActive: !slot.isActive })}
                        className={`inline-flex min-h-9 items-center rounded-lg border px-2.5 text-[11.5px] font-semibold transition ${
                          slot.isActive
                            ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {slot.isActive ? 'Actif' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Supprimer ${slot.label}`}
                        onClick={() => removeSlot(slot.id)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-zinc-700 dark:text-zinc-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="pos-field-label">Début</label>
                      <input
                        type="time"
                        value={slot.startTime}
                        onChange={(e) => updateSlot(slot.id, { startTime: e.target.value })}
                        className="pos-field h-10 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="pos-field-label">Fin</label>
                      <input
                        type="time"
                        value={slot.endTime}
                        onChange={(e) => updateSlot(slot.id, { endTime: e.target.value })}
                        className="pos-field h-10 tabular-nums"
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/70 p-3 space-y-2.5">
              <p className="text-[12px] font-semibold text-zinc-700 dark:text-zinc-200">
                Nouveau créneau
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.2fr)_1fr_1fr] gap-2">
                <input
                  type="text"
                  value={newSlotLabel}
                  onChange={(e) => setNewSlotLabel(e.target.value)}
                  placeholder="Ex. Soir"
                  aria-label="Libellé du nouveau créneau"
                  className="pos-field h-10"
                />
                <input
                  type="time"
                  value={newSlotStart}
                  onChange={(e) => setNewSlotStart(e.target.value)}
                  aria-label="Heure de début"
                  className="pos-field h-10 tabular-nums"
                />
                <input
                  type="time"
                  value={newSlotEnd}
                  onChange={(e) => setNewSlotEnd(e.target.value)}
                  aria-label="Heure de fin"
                  className="pos-field h-10 tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={addSlot}
                className="inline-flex min-h-10 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-[12.5px] font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Ajouter le créneau
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'proof' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-2.5 text-[13px]">
          {!canUseDeliveryProof ? (
            <PlanLockPanel feature="deliveryProof" compact />
          ) : (
            <>
              <p className="text-[12px] font-medium text-zinc-500 dark:text-zinc-400 pb-1">
                À exiger du livreur avant de clôturer une remise.
              </p>

              <label
                htmlFor="settings-proof-photo"
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span className="font-medium text-zinc-900 dark:text-zinc-100">Photo du linge</span>
                <input
                  id="settings-proof-photo"
                  type="checkbox"
                  checked={requireProofPhoto}
                  onChange={(e) => onRequireProofPhotoChange(e.target.checked)}
                  className="h-5 w-5 accent-blue-600 rounded cursor-pointer"
                />
              </label>

              <label
                htmlFor="settings-proof-signature"
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span className="font-medium text-zinc-900 dark:text-zinc-100">Signature du client</span>
                <input
                  id="settings-proof-signature"
                  type="checkbox"
                  checked={requireProofSignature}
                  onChange={(e) => onRequireProofSignatureChange(e.target.checked)}
                  className="h-5 w-5 accent-blue-600 rounded cursor-pointer"
                />
              </label>

              <label
                htmlFor="settings-proof-code"
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span className="font-medium text-zinc-900 dark:text-zinc-100">Code à 4 chiffres</span>
                <input
                  id="settings-proof-code"
                  type="checkbox"
                  checked={requireProofCode}
                  onChange={(e) => onRequireProofCodeChange(e.target.checked)}
                  className="h-5 w-5 accent-blue-600 rounded cursor-pointer"
                />
              </label>
            </>
          )}
        </div>
      )}

      {subTab === 'map' && (
        <div className="card-3d rounded-2xl p-4 sm:p-5 space-y-3 text-[13px]">
          {!canUseDeliveryTracking ? (
            <PlanLockPanel feature="deliveryTracking" compact />
          ) : (
            <>
              <label
                htmlFor="settings-gps-enabled"
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span className="font-medium text-zinc-900 dark:text-zinc-100">Afficher la carte</span>
                <input
                  id="settings-gps-enabled"
                  type="checkbox"
                  checked={gpsEnabled}
                  onChange={(e) => onGpsEnabledChange(e.target.checked)}
                  className="h-5 w-5 accent-blue-600 rounded cursor-pointer"
                />
              </label>

              <label
                htmlFor="settings-gps-tracking"
                className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <span className="font-medium text-zinc-900 dark:text-zinc-100">Partage de position</span>
                <input
                  id="settings-gps-tracking"
                  type="checkbox"
                  checked={gpsTrackPositions}
                  onChange={(e) => onGpsTrackPositionsChange(e.target.checked)}
                  className="h-5 w-5 accent-blue-600 rounded cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div>
                  <label htmlFor="settings-gps-speed" className="pos-field-label">
                    Vitesse (km/h)
                  </label>
                  <input
                    id="settings-gps-speed"
                    type="number"
                    min={5}
                    max={60}
                    step={1}
                    inputMode="numeric"
                    value={gpsSpeedInput}
                    onChange={(e) => onGpsSpeedChange(e.target.value)}
                    className="pos-field tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="settings-gps-detour" className="pos-field-label">
                    Marge trajet
                  </label>
                  <input
                    id="settings-gps-detour"
                    type="number"
                    min={1}
                    max={2.5}
                    step={0.1}
                    inputMode="decimal"
                    value={gpsDetourInput}
                    onChange={(e) => onGpsDetourChange(e.target.value)}
                    className="pos-field tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="settings-gps-max-age" className="pos-field-label">
                    Délai position (s)
                  </label>
                  <input
                    id="settings-gps-max-age"
                    type="number"
                    min={30}
                    max={3600}
                    step={30}
                    inputMode="numeric"
                    value={gpsMaxAgeInput}
                    onChange={(e) => onGpsMaxAgeChange(e.target.value)}
                    className="pos-field tabular-nums"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
