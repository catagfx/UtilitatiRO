import { Check, Droplets, Flame, MapPin, X, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WaterResponse } from '../types/api';
import { cn } from '../utils/cn';
import { getCountyLabel, ROMANIA_COUNTIES } from '../utils/counties';
import { fmtNum } from '../utils/format';
import {
  ELECTRICITY_PROVIDERS,
  GAS_PROVIDERS,
  resolveWaterOperator,
  type UserUtilityProfile,
} from '../utils/profile';

interface OnboardingProfileModalProps {
  open: boolean;
  initialProfile: UserUtilityProfile;
  water: WaterResponse | null;
  onSave: (profile: UserUtilityProfile) => void;
  onSkip: () => void;
}

export function OnboardingProfileModal({
  open,
  initialProfile,
  water,
  onSave,
  onSkip,
}: OnboardingProfileModalProps) {
  const [county, setCounty] = useState(initialProfile.county);
  const [electricityProviderId, setElectricityProviderId] = useState(initialProfile.electricityProviderId);
  const [gasProviderId, setGasProviderId] = useState(initialProfile.gasProviderId);
  const [waterOperatorId, setWaterOperatorId] = useState(initialProfile.waterOperatorId);
  const [showCustomWater, setShowCustomWater] = useState(
    initialProfile.waterOperatorId !== 'auto' && initialProfile.waterOperatorId !== 'none',
  );

  useEffect(() => {
    if (!open) return;
    setCounty(initialProfile.county);
    setElectricityProviderId(initialProfile.electricityProviderId);
    setGasProviderId(initialProfile.gasProviderId);
    setWaterOperatorId(initialProfile.waterOperatorId);
    setShowCustomWater(
      initialProfile.waterOperatorId !== 'auto' && initialProfile.waterOperatorId !== 'none',
    );
  }, [open, initialProfile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onSkip]);

  if (!open) return null;

  const countyLabel = getCountyLabel(county);
  const autoWaterOp = water?.by_county[county] ?? null;
  const activeWaterOp = resolveWaterOperator(water, county, waterOperatorId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      county,
      electricityProviderId,
      gasProviderId,
      waterOperatorId,
      completed: true,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-3 sm:p-5 overscroll-contain"
      role="presentation"
      onClick={onSkip}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-desc"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col bg-surface border border-border rounded-xl shadow-lg overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-border flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-primary">
              Configurare rapidă · 15 secunde
            </div>
            <h2 id="onboarding-title" className="text-xl sm:text-2xl font-bold text-ink leading-tight">
              Alege furnizorii tăi de utilități
            </h2>
            <p id="onboarding-desc" className="text-sm text-ink-muted">
              Îți arătăm automat cât plătești acum și cât poți economisi în {countyLabel}. Poți modifica oricând din
              meniul de sus.
            </p>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Închide configurarea"
            className="size-9 inline-flex items-center justify-center rounded-lg border border-border text-ink-muted hover:text-ink hover:bg-canvas transition-colors duration-150 cursor-pointer shrink-0"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form id="onboarding-profile-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {/* 1. Județ */}
          <div className="space-y-2">
            <label
              htmlFor="onboarding-county"
              className="flex items-center gap-2 text-sm font-bold text-ink"
            >
              <MapPin className="size-4 text-primary shrink-0" aria-hidden="true" />
              <span>1. În ce județ locuiești?</span>
            </label>
            <select
              id="onboarding-county"
              name="onboarding_county"
              value={county}
              onChange={(e) => {
                setCounty(e.target.value);
                if (!showCustomWater && waterOperatorId !== 'none') {
                  setWaterOperatorId('auto');
                }
              }}
              className="w-full sm:max-w-xs min-h-11 px-3.5 rounded-lg bg-canvas border border-border-strong text-sm font-semibold text-ink cursor-pointer"
            >
              {ROMANIA_COUNTIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Furnizor curent electric */}
          <fieldset className="space-y-2.5">
            <legend className="flex items-center gap-2 text-sm font-bold text-ink">
              <Zap className="size-4 text-primary shrink-0" aria-hidden="true" />
              <span>2. La ce furnizor ai curentul electric?</span>
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ELECTRICITY_PROVIDERS.map((p) => {
                const active = electricityProviderId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setElectricityProviderId(p.id)}
                    aria-pressed={active}
                    className={cn(
                      'min-h-11 px-3 py-2 rounded-lg border text-left text-sm transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2',
                      active
                        ? 'bg-primary-soft border-primary text-primary font-semibold'
                        : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                    )}
                  >
                    <span className="leading-tight">
                      {p.label}
                      {p.hint && <span className="block text-[11px] font-normal text-ink-subtle">{p.hint}</span>}
                    </span>
                    {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 3. Furnizor gaze naturale */}
          <fieldset className="space-y-2.5">
            <legend className="flex items-center gap-2 text-sm font-bold text-ink">
              <Flame className="size-4 text-gas shrink-0" aria-hidden="true" />
              <span>3. La ce furnizor ai gazele naturale?</span>
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {GAS_PROVIDERS.map((p) => {
                const active = gasProviderId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setGasProviderId(p.id)}
                    aria-pressed={active}
                    className={cn(
                      'min-h-11 px-3 py-2 rounded-lg border text-left text-sm transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2',
                      active
                        ? 'bg-primary-soft border-primary text-primary font-semibold'
                        : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                    )}
                  >
                    <span className="leading-tight">{p.label}</span>
                    {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 4. Operator apă și canal */}
          <fieldset className="space-y-2.5">
            <legend className="flex items-center gap-2 text-sm font-bold text-ink">
              <Droplets className="size-4 text-water shrink-0" aria-hidden="true" />
              <span>4. Compania ta de apă și canal</span>
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setWaterOperatorId('auto');
                  setShowCustomWater(false);
                }}
                aria-pressed={waterOperatorId === 'auto'}
                className={cn(
                  'sm:col-span-2 min-h-12 px-3.5 py-2.5 rounded-lg border text-left transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2',
                  waterOperatorId === 'auto'
                    ? 'bg-primary-soft border-primary text-ink'
                    : 'bg-canvas border-border text-ink hover:bg-surface-subtle',
                )}
              >
                <div className="min-w-0">
                  <div className={cn('text-sm truncate', waterOperatorId === 'auto' ? 'font-semibold text-primary' : 'font-medium')}>
                    {autoWaterOp ? autoWaterOp.name : `Operatorul din ${countyLabel}`}
                  </div>
                  <div className="text-xs text-ink-muted tabular-nums">
                    {autoWaterOp
                      ? `Detectat automat pentru ${countyLabel} · ${fmtNum(autoWaterOp.total_with_vat, 2)} lei/m³`
                      : `Operator regional ${countyLabel}`}
                  </div>
                </div>
                {waterOperatorId === 'auto' && <Check className="size-4 text-primary shrink-0" aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setWaterOperatorId('none');
                  setShowCustomWater(false);
                }}
                aria-pressed={waterOperatorId === 'none'}
                className={cn(
                  'min-h-12 px-3.5 py-2.5 rounded-lg border text-left text-sm transition-colors duration-150 cursor-pointer flex items-center justify-between gap-2',
                  waterOperatorId === 'none'
                    ? 'bg-primary-soft border-primary text-primary font-semibold'
                    : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                )}
              >
                <span>Puț propriu / fără factură</span>
                {waterOperatorId === 'none' && <Check className="size-4 shrink-0" aria-hidden="true" />}
              </button>
            </div>

            {water && water.operators.length > 0 && (
              <div className="pt-0.5">
                {!showCustomWater ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCustomWater(true);
                      if (waterOperatorId === 'auto' || waterOperatorId === 'none') {
                        setWaterOperatorId(autoWaterOp?.id || water.operators[0].id);
                      }
                    }}
                    className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Ai alt operator regional de apă? Alege din listă (39 operatori)
                  </button>
                ) : (
                  <div className="space-y-1.5">
                    <label htmlFor="onboarding-water-select" className="block text-xs font-medium text-ink-muted">
                      Alege operatorul tău regional de apă și canal:
                    </label>
                    <select
                      id="onboarding-water-select"
                      name="onboarding_water_operator"
                      value={activeWaterOp?.id || ''}
                      onChange={(e) => setWaterOperatorId(e.target.value)}
                      className="w-full min-h-10 px-3 rounded-lg bg-canvas border border-border-strong text-sm text-ink cursor-pointer"
                    >
                      {water.operators.map((op) => (
                        <option key={op.id} value={op.id}>
                          {op.name} ({op.counties.map(getCountyLabel).join(', ')}) — {fmtNum(op.total_with_vat, 2)} lei/m³
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        </form>

        {/* Sticky Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-border bg-canvas flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onSkip}
            className="min-h-10 px-3.5 py-2 rounded-lg text-sm font-semibold text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer"
          >
            Sari peste acum
          </button>
          <button
            type="submit"
            form="onboarding-profile-form"
            className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors duration-150 cursor-pointer"
          >
            <Check className="size-4 shrink-0" aria-hidden="true" />
            <span>Salvează și arată prețurile mele</span>
          </button>
        </div>
      </div>
    </div>
  );
}
