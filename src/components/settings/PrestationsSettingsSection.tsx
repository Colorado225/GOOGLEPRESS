import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { getGarmentCatalog } from '../../lib/garmentCatalog';
import { SegmentedControl } from '../common/SegmentedControl';
import { PressingSettingsSection } from './PressingSettingsSection';
import { BlanchisserieSettingsSection } from './BlanchisserieSettingsSection';

type PrestationsPan = 'pressing' | 'blanchisserie';

/**
 * Onglet « Prestations » des Réglages.
 * En-tête compact et bascule Pressing / Blanchisserie pensée mobile-first.
 */
export const PrestationsSettingsSection: React.FC = () => {
  const { shopSettings } = useApp();
  const [pan, setPan] = useState<PrestationsPan>('pressing');

  const pressingCount = shopSettings.pressing.services.filter((s) => s.isActive !== false).length;
  const finishCount = (shopSettings.pressing.finishes ?? []).filter((f) => f.isActive !== false).length;
  const catalogCount = getGarmentCatalog(shopSettings).length;
  const tierCount = shopSettings.blanchisserie.tiers.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-[19px] font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Prestations
          </h2>
          <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {pan === 'pressing' ? (
              <>
                {pressingCount} service{pressingCount > 1 ? 's' : ''}
                <span aria-hidden="true"> · </span>
                {finishCount} qualité{finishCount > 1 ? 's' : ''}
                <span aria-hidden="true"> · </span>
                {catalogCount} vêt.
              </>
            ) : (
              <>
                3 formules
                <span aria-hidden="true"> · </span>
                {tierCount} forfait{tierCount > 1 ? 's' : ''}
              </>
            )}
          </p>
        </div>

        <SegmentedControl<PrestationsPan>
          ariaLabel="Famille de prestations"
          options={[
            { id: 'pressing', label: 'Pressing' },
            { id: 'blanchisserie', label: 'Blanchisserie' },
          ]}
          value={pan}
          onChange={setPan}
          tone="blue"
          className="w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none justify-center"
        />
      </div>

      {pan === 'pressing' ? <PressingSettingsSection /> : <BlanchisserieSettingsSection />}
    </div>
  );
};
