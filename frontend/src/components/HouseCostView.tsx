import {
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Droplets,
  Flame,
  Home,
  Snowflake,
  Sun,
  Users,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Currency, OffersResponse, TabId, WaterResponse } from '../types/api';
import { cn } from '../utils/cn';
import { apiUrl } from '../utils/api';
import { getCountyLabel, getZoneForCounty } from '../utils/counties';
import { convertCurrency, fmtInt, fmtNum } from '../utils/format';
import { getPublicShareLink } from '../utils/share';
import {
  getElecProviderLabel,
  getGasProviderLabel,
  resolveWaterOperator,
  type UserUtilityProfile,
} from '../utils/profile';
import { WhatsAppButton } from './WhatsAppButton';

interface HouseCostViewProps {
  selectedCounty: string;
  water: WaterResponse | null;
  userProfile: UserUtilityProfile;
  expertMode: boolean;
  currency: Currency;
  fxEurRon: number;
  includeVat: boolean;
  onNavigate: (tab: TabId, utility?: 'electricitate' | 'gaze') => void;
}

type Season = 'iarna' | 'vara';
type DwellingId = 'garsoniera' | 'ap2' | 'ap3' | 'casa';
type HeatingMode = 'centrala_gaze' | 'termoficare' | 'doar_electric';

const DWELLINGS: Array<{
  id: DwellingId;
  label: string;
  baseElecKwh: number;
  winterGasKwh: number;
  summerGasKwh: number;
}> = [
  { id: 'garsoniera', label: 'Garsonieră', baseElecKwh: 110, winterGasKwh: 650, summerGasKwh: 120 },
  { id: 'ap2', label: 'Ap. 2 camere', baseElecKwh: 185, winterGasKwh: 1150, summerGasKwh: 160 },
  { id: 'ap3', label: 'Ap. 3–4 camere', baseElecKwh: 265, winterGasKwh: 1650, summerGasKwh: 200 },
  { id: 'casa', label: 'Casă / Vilă', baseElecKwh: 380, winterGasKwh: 2900, summerGasKwh: 260 },
];

const PERSON_COUNTS: Array<{ count: number; label: string; extraElecKwh: number; waterM3: number }> = [
  { count: 1, label: '1 pers.', extraElecKwh: 0, waterM3: 4 },
  { count: 2, label: '2 pers.', extraElecKwh: 45, waterM3: 8 },
  { count: 3, label: '3–4 pers.', extraElecKwh: 105, waterM3: 14 },
  { count: 5, label: '5+ pers.', extraElecKwh: 170, waterM3: 20 },
];

function computeEstimatedConsumptions(
  dwellingId: DwellingId,
  personCount: number,
  season: Season,
  heating: HeatingMode,
) {
  const d = DWELLINGS.find((x) => x.id === dwellingId) ?? DWELLINGS[1];
  const p = PERSON_COUNTS.find((x) => x.count === personCount) ?? PERSON_COUNTS[1];

  let elecKwh = d.baseElecKwh + p.extraElecKwh;
  if (season === 'vara') {
    // Aer condiționat moderat vara
    elecKwh += dwellingId === 'casa' ? 70 : 35;
  }
  if (heating === 'doar_electric' && season === 'iarna') {
    // Încălzire electrică / pompă de căldură
    elecKwh += Math.round(d.winterGasKwh * 0.42);
  }

  let gasKwh = 0;
  if (heating === 'centrala_gaze') {
    gasKwh = season === 'iarna' ? d.winterGasKwh : d.summerGasKwh;
  } else if (heating === 'termoficare') {
    gasKwh = 120; // Doar aragaz / gătit
  }

  return {
    elecKwh: Math.max(40, Math.round(elecKwh)),
    gasKwh: Math.max(0, Math.round(gasKwh)),
    waterM3: p.waterM3,
  };
}

export function HouseCostView({
  selectedCounty,
  water,
  userProfile,
  expertMode,
  currency,
  fxEurRon,
  includeVat,
  onNavigate,
}: HouseCostViewProps) {
  const [season, setSeason] = useState<Season>('iarna');
  const [dwelling, setDwelling] = useState<DwellingId>('ap2');
  const [persons, setPersons] = useState<number>(2);
  const [heating, setHeating] = useState<HeatingMode>(() =>
    userProfile.gasProviderId === 'none' ? 'doar_electric' : 'centrala_gaze',
  );

  useEffect(() => {
    if (userProfile.gasProviderId === 'none') {
      setHeating('doar_electric');
    }
  }, [userProfile.gasProviderId]);

  const [showCustom, setShowCustom] = useState(false);
  const [customElec, setCustomElec] = useState<number | null>(null);
  const [customGas, setCustomGas] = useState<number | null>(null);
  const [customWater, setCustomWater] = useState<number | null>(null);

  const [elecData, setElecData] = useState<OffersResponse | null>(null);
  const [gasData, setGasData] = useState<OffersResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const effectiveVat = expertMode ? includeVat : true;
  const effectiveCurrency: Currency = expertMode ? currency : 'RON';
  const moneyUnit = effectiveCurrency === 'EUR' ? 'EUR' : 'lei';
  const countyLabel = getCountyLabel(selectedCounty);
  const zoneId = getZoneForCounty(selectedCounty);

  const presetCons = useMemo(
    () => computeEstimatedConsumptions(dwelling, persons, season, heating),
    [dwelling, persons, season, heating],
  );

  const winterCons = useMemo(
    () => computeEstimatedConsumptions(dwelling, persons, 'iarna', heating),
    [dwelling, persons, heating],
  );
  const summerCons = useMemo(
    () => computeEstimatedConsumptions(dwelling, persons, 'vara', heating),
    [dwelling, persons, heating],
  );

  const elecKwh = customElec ?? presetCons.elecKwh;
  const gasKwh = customGas ?? presetCons.gasKwh;
  const waterM3 = customWater ?? presetCons.waterM3;

  // Reset manual overrides when changing presets
  const resetOverrides = () => {
    setCustomElec(null);
    setCustomGas(null);
    setCustomWater(null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const elecUrl = apiUrl(`/api/offers?utility=electricitate&client_type=casnic&zone=${zoneId}&consumption=${Math.max(10, elecKwh)}&include_vat=${effectiveVat}`);
    const gasQueryKwh = Math.max(50, gasKwh || 150);
    const gasUrl = apiUrl(`/api/offers?utility=gaze&client_type=casnic&zone=${zoneId}&consumption=${gasQueryKwh}&include_vat=${effectiveVat}`);

    Promise.all([
      fetch(elecUrl).then((r) => r.json() as Promise<OffersResponse>),
      fetch(gasUrl).then((r) => r.json() as Promise<OffersResponse>),
    ])
      .then(([eRes, gRes]) => {
        if (!cancelled) {
          setElecData(eRes);
          setGasData(gRes);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [zoneId, elecKwh, gasKwh, effectiveVat]);

  const noWaterConnection = userProfile.waterOperatorId === 'none';
  const waterOp = resolveWaterOperator(water, selectedCounty, userProfile.waterOperatorId);
  const waterUnitRon = waterOp ? (effectiveVat ? waterOp.total_with_vat : waterOp.total_no_vat) : 0;
  const waterMonthlyRon = noWaterConnection ? 0 : waterUnitRon * waterM3;

  const elecBest = elecData?.offers[0] ?? null;
  const elecWorst = elecData && elecData.offers.length > 1 ? elecData.offers[elecData.offers.length - 1] : elecBest;
  const userElecOffer =
    userProfile.electricityProviderId !== 'other'
      ? (elecData?.offers.find((o) => o.provider_id === userProfile.electricityProviderId) ?? null)
      : null;

  const elecMonthlyBestRon = elecBest?.estimate.estimated_monthly_bill_ron ?? 0;
  const elecCompareOffer = userElecOffer ?? elecWorst;
  const elecMonthlyWorstRon = elecCompareOffer?.estimate.estimated_monthly_bill_ron ?? elecMonthlyBestRon;

  const gasBest = gasKwh > 0 ? (gasData?.offers[0] ?? null) : null;
  const gasWorst =
    gasKwh > 0 && gasData && gasData.offers.length > 1
      ? gasData.offers[gasData.offers.length - 1]
      : gasBest;
  const userGasOffer =
    gasKwh > 0 && userProfile.gasProviderId !== 'other' && userProfile.gasProviderId !== 'none'
      ? (gasData?.offers.find((o) => o.provider_id === userProfile.gasProviderId) ?? null)
      : null;

  const gasMonthlyBestRon = gasBest ? gasBest.estimate.estimated_monthly_bill_ron : 0;
  const gasCompareOffer = userGasOffer ?? gasWorst;
  const gasMonthlyWorstRon = gasCompareOffer ? gasCompareOffer.estimate.estimated_monthly_bill_ron : 0;

  const hasPersonalCompare = Boolean(userElecOffer || userGasOffer);
  const personalProvidersSummary = [
    userElecOffer ? getElecProviderLabel(userProfile.electricityProviderId) : null,
    userGasOffer ? getGasProviderLabel(userProfile.gasProviderId) : null,
  ]
    .filter(Boolean)
    .join(' + ');

  const totalMonthlyBestRon = elecMonthlyBestRon + gasMonthlyBestRon + waterMonthlyRon;
  const totalMonthlyWorstRon = elecMonthlyWorstRon + gasMonthlyWorstRon + waterMonthlyRon;

  // Realistic 12-month estimate: 5 winter months + 7 summer/shoulder months
  const elecUnitBest = elecBest?.estimate.effective_price_per_kwh ?? 0;
  const elecUnitWorst = elecCompareOffer?.estimate.effective_price_per_kwh ?? elecUnitBest;
  const gasUnitBest = gasData?.offers[0]?.estimate.effective_price_per_kwh ?? 0;
  const gasUnitWorst =
    (userGasOffer ?? (gasData && gasData.offers.length > 1 ? gasData.offers[gasData.offers.length - 1] : null))
      ?.estimate.effective_price_per_kwh ?? gasUnitBest;

  const realisticAnnualBestRon =
    customElec !== null || customGas !== null || customWater !== null
      ? totalMonthlyBestRon * 12
      : 5 * (winterCons.elecKwh * elecUnitBest + winterCons.gasKwh * gasUnitBest + waterMonthlyRon) +
        7 * (summerCons.elecKwh * elecUnitBest + summerCons.gasKwh * gasUnitBest + waterMonthlyRon);

  const realisticAnnualWorstRon =
    customElec !== null || customGas !== null || customWater !== null
      ? totalMonthlyWorstRon * 12
      : 5 * (winterCons.elecKwh * elecUnitWorst + winterCons.gasKwh * gasUnitWorst + waterMonthlyRon) +
        7 * (summerCons.elecKwh * elecUnitWorst + summerCons.gasKwh * gasUnitWorst + waterMonthlyRon);

  const annualSavingsRon = Math.max(0, realisticAnnualWorstRon - realisticAnnualBestRon);

  const elecSharePct = totalMonthlyBestRon > 0 ? (elecMonthlyBestRon / totalMonthlyBestRon) * 100 : 0;
  const gasSharePct = totalMonthlyBestRon > 0 ? (gasMonthlyBestRon / totalMonthlyBestRon) * 100 : 0;
  const waterSharePct = totalMonthlyBestRon > 0 ? (waterMonthlyRon / totalMonthlyBestRon) * 100 : 0;

  const dwellingLabel = DWELLINGS.find((d) => d.id === dwelling)?.label ?? 'Locuință';
  const personsLabel = PERSON_COUNTS.find((p) => p.count === persons)?.label ?? `${persons} persoane`;

  const whatsAppMessage = useMemo(() => {
    const shareLink = getPublicShareLink(selectedCounty, 'house');
    const seasonText = season === 'iarna' ? 'lună de iarnă' : 'lună de vară';
    return (
      `Costul estimat al utilităților pentru ${dwellingLabel} (${personsLabel}) în ${countyLabel} — ${seasonText}:\n` +
      `• Curent (${fmtInt(elecKwh)} kWh): ~${fmtNum(elecMonthlyBestRon, 0)} lei/lună\n` +
      (gasKwh > 0 ? `• Gaze (${fmtInt(gasKwh)} kWh): ~${fmtNum(gasMonthlyBestRon, 0)} lei/lună\n` : '') +
      `• Apă și canal (${waterM3} m³): ~${fmtNum(waterMonthlyRon, 0)} lei/lună\n` +
      `• TOTAL: ~${fmtNum(totalMonthlyBestRon, 0)} lei/lună (~${fmtNum(realisticAnnualBestRon, 0)} lei/an)\n\n` +
      `Calculează și pentru casa ta pe UtilitățiRO: ${shareLink}`
    );
  }, [
    selectedCounty,
    season,
    dwellingLabel,
    personsLabel,
    countyLabel,
    elecKwh,
    elecMonthlyBestRon,
    gasKwh,
    gasMonthlyBestRon,
    waterM3,
    waterMonthlyRon,
    totalMonthlyBestRon,
    realisticAnnualBestRon,
  ]);

  return (
    <div className="space-y-8">
      {/* 1. CONFIGURATION CARD */}
      <section className="bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              Buget complet de utilități · {countyLabel}
            </div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
              Cât costă casa ta pe lună (curent + gaze + apă)
            </h1>
            <p className="text-[15px] text-ink-muted">
              Alege tipul locuinței, câți locuiți în casă și sezonul. Adunăm automat tarifele actuale din {countyLabel}.
            </p>
          </div>

          {/* Season Switch */}
          <div
            className="inline-flex p-1 rounded-lg bg-canvas border border-border gap-1 self-start shrink-0"
            role="group"
            aria-label="Sezon"
          >
            <button
              type="button"
              onClick={() => {
                setSeason('iarna');
                resetOverrides();
              }}
              className={cn(
                'inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-md text-sm font-semibold transition-colors duration-150 cursor-pointer',
                season === 'iarna' ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
              )}
            >
              <Snowflake className="size-4 shrink-0" aria-hidden="true" />
              Lună de iarnă
            </button>
            <button
              type="button"
              onClick={() => {
                setSeason('vara');
                resetOverrides();
              }}
              className={cn(
                'inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-md text-sm font-semibold transition-colors duration-150 cursor-pointer',
                season === 'vara' ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink',
              )}
            >
              <Sun className="size-4 shrink-0" aria-hidden="true" />
              Lună de vară
            </button>
          </div>
        </div>

        {/* Step 1: Dwelling */}
        <div className="space-y-2.5">
          <div className="text-sm font-semibold text-ink">1. Tipul locuinței</div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {DWELLINGS.map((d) => {
              const active = dwelling === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setDwelling(d.id);
                    resetOverrides();
                  }}
                  className={cn(
                    'min-h-12 px-3 py-3 rounded-lg border text-left transition-colors duration-150 cursor-pointer flex items-center gap-2',
                    active
                      ? 'bg-primary-soft border-primary text-ink font-semibold'
                      : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                  )}
                >
                  {d.id === 'casa' ? (
                    <Home className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                  ) : (
                    <Building2 className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                  )}
                  <span className="text-sm whitespace-nowrap">{d.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2 & 3: Persons + Heating */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-1">
          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <Users className="size-4 text-ink-muted" aria-hidden="true" />
              <span>2. Câte persoane locuiesc</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PERSON_COUNTS.map((p) => {
                const active = persons === p.count;
                return (
                  <button
                    key={p.count}
                    type="button"
                    onClick={() => {
                      setPersons(p.count);
                      resetOverrides();
                    }}
                    className={cn(
                      'min-h-11 px-3 py-2 rounded-lg border text-sm transition-colors duration-150 cursor-pointer text-center',
                      active
                        ? 'bg-primary-soft border-primary text-primary font-semibold'
                        : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-sm font-semibold text-ink flex items-center gap-1.5">
              <Flame className="size-4 text-ink-muted" aria-hidden="true" />
              <span>3. Cum încălzești casa</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  ['centrala_gaze', 'Centrală pe gaze'],
                  ['termoficare', 'Bloc / termoficare'],
                  ['doar_electric', 'Doar curent'],
                ] as Array<[HeatingMode, string]>
              ).map(([id, label]) => {
                const active = heating === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setHeating(id);
                      resetOverrides();
                    }}
                    className={cn(
                      'min-h-11 px-3 py-2 rounded-lg border text-sm transition-colors duration-150 cursor-pointer text-center',
                      active
                        ? 'bg-primary-soft border-primary text-primary font-semibold'
                        : 'bg-canvas border-border text-ink hover:bg-surface-subtle font-medium',
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Collapsible exact meter customization */}
        <div className="border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setShowCustom((v) => !v)}
            aria-expanded={showCustom}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-muted hover:text-ink transition-colors duration-150 cursor-pointer"
          >
            <span>Ajustează consumul exact de pe contoarele tale (opțional)</span>
            {showCustom ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>

          {showCustom && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="house-elec-kwh" className="block text-xs font-semibold text-ink-muted mb-1">
                  Curent electric (kWh / lună)
                </label>
                <input
                  id="house-elec-kwh"
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={10000}
                  value={elecKwh}
                  onChange={(e) => setCustomElec(Math.max(10, Number(e.target.value) || 10))}
                  className="w-full min-h-10 px-3 rounded-lg bg-canvas border border-border-strong font-bold tabular-nums text-sm text-ink"
                />
              </div>
              <div>
                <label htmlFor="house-gas-kwh" className="block text-xs font-semibold text-ink-muted mb-1">
                  Gaze naturale (kWh / lună)
                </label>
                <input
                  id="house-gas-kwh"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={20000}
                  value={gasKwh}
                  onChange={(e) => setCustomGas(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full min-h-10 px-3 rounded-lg bg-canvas border border-border-strong font-bold tabular-nums text-sm text-ink"
                />
              </div>
              <div>
                <label htmlFor="house-water-m3" className="block text-xs font-semibold text-ink-muted mb-1">
                  Apă și canalizare (m³ / lună)
                </label>
                <input
                  id="house-water-m3"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={200}
                  value={waterM3}
                  onChange={(e) => setCustomWater(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full min-h-10 px-3 rounded-lg bg-canvas border border-border-strong font-bold tabular-nums text-sm text-ink"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 2. UNIFIED SUMMARY LEDGER */}
      <section className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-border">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              <span>
                Total estimat · {season === 'iarna' ? 'Lună de iarnă' : 'Lună de vară'} · {countyLabel}
              </span>
              {loading && <span>· Se actualizează…</span>}
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-4xl sm:text-5xl font-bold tabular-nums tracking-tight text-ink leading-none">
                ~{fmtNum(convertCurrency(totalMonthlyBestRon, effectiveCurrency, fxEurRon), 0)}{' '}
                <span className="text-xl font-semibold text-ink-muted">{moneyUnit}/lună</span>
              </span>
            </div>
            <p className="text-sm text-ink-muted">
              Calculat cu cele mai ieftine oferte din {countyLabel}
              {effectiveVat ? ', cu toate taxele și TVA incluse' : ', fără TVA'}.
              {heating === 'termoficare' && (
                <span> (Notă: întreținerea la bloc / termoficarea nu este inclusă în calcul.)</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('offers', 'electricitate')}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors duration-150 cursor-pointer"
            >
              <span>Verifică factura ta</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </button>
            <WhatsAppButton message={whatsAppMessage} label="Trimite pe WhatsApp" />
          </div>
        </div>

        {/* Key Annual Figures Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border bg-canvas/50">
          <div className="p-5">
            <div className="text-xs font-medium text-ink-muted">Estimare pe un an întreg</div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-ink">
              ~{fmtNum(convertCurrency(realisticAnnualBestRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}/an
            </div>
            <div className="text-xs text-ink-subtle mt-1">
              {customElec === null && customGas === null && customWater === null
                ? '5 luni de iarnă + 7 luni mai calde'
                : 'Calculat pe baza consumului introdus × 12'}
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-ink-muted">
              {hasPersonalCompare ? `Cu furnizorii tăi (${personalProvidersSummary})` : 'Cu ofertele cele mai scumpe'}
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-ink">
              ~{fmtNum(convertCurrency(realisticAnnualWorstRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}/an
            </div>
            <div className="text-xs text-ink-subtle mt-1">
              ~{fmtNum(convertCurrency(totalMonthlyWorstRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}/lună în sezonul ales
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs font-medium text-ink-muted">
              {hasPersonalCompare ? 'Economia ta posibilă pe an' : 'Economie posibilă pe an'}
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums text-positive">
              {annualSavingsRon >= 50
                ? `~${fmtNum(convertCurrency(annualSavingsRon, effectiveCurrency, fxEurRon), 0)} ${moneyUnit}/an`
                : hasPersonalCompare
                  ? 'Ești deja la cel mai bun preț'
                  : 'Minimă'}
            </div>
            <div className="text-xs text-ink-subtle mt-1">
              {hasPersonalCompare
                ? 'Față de furnizorii selectați în profilul tău'
                : 'Alegând cel mai avantajos furnizor de curent și gaze'}
            </div>
          </div>
        </div>

        {/* Clean Flat Proportion Bar */}
        <div className="p-6 border-t border-border space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Cum se împarte bugetul lunar al casei</span>
            <span className="tabular-nums">100%</span>
          </div>
          <div className="w-full h-3.5 rounded-md overflow-hidden flex bg-surface-subtle" role="img" aria-label="Distribuția cheltuielilor lunare între curent, gaze și apă">
            {elecSharePct > 0 && (
              <div
                style={{ width: `${elecSharePct}%` }}
                className="bg-primary h-full"
                title={`Curent: ${fmtNum(elecSharePct, 0)}%`}
              />
            )}
            {gasSharePct > 0 && (
              <div
                style={{ width: `${gasSharePct}%` }}
                className="bg-gas h-full"
                title={`Gaze: ${fmtNum(gasSharePct, 0)}%`}
              />
            )}
            {waterSharePct > 0 && (
              <div
                style={{ width: `${waterSharePct}%` }}
                className="bg-water h-full"
                title={`Apă: ${fmtNum(waterSharePct, 0)}%`}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-primary inline-block" aria-hidden="true" />
              Curent: <strong className="text-ink tabular-nums">{fmtNum(elecSharePct, 0)}%</strong>
            </span>
            {gasKwh > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-xs bg-gas inline-block" aria-hidden="true" />
                Gaze: <strong className="text-ink tabular-nums">{fmtNum(gasSharePct, 0)}%</strong>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-xs bg-water inline-block" aria-hidden="true" />
              Apă și canal: <strong className="text-ink tabular-nums">{fmtNum(waterSharePct, 0)}%</strong>
            </span>
          </div>
        </div>

        {/* 3-Row Itemized Breakdown */}
        <div className="divide-y divide-border border-t border-border">
          {/* Electricity */}
          <div className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <Zap className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>Curent electric</span>
                <span className="text-xs font-normal text-ink-subtle tabular-nums">
                  ({fmtInt(elecKwh)} kWh/lună)
                </span>
              </div>
              <div className="text-xs text-ink-muted pl-6">
                Cel mai ieftin: <strong className="text-ink">{elecBest?.provider_name || '—'}</strong> ·{' '}
                {elecBest
                  ? `${fmtNum(convertCurrency(elecBest.estimate.effective_price_per_kwh, effectiveCurrency, fxEurRon), 2)} ${moneyUnit}/kWh`
                  : '—'}
              </div>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-5 pl-6 sm:pl-0">
              <div className="text-right">
                <div className="text-lg font-bold tabular-nums text-ink">
                  ~{fmtNum(convertCurrency(elecMonthlyBestRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}/lună
                </div>
                {elecMonthlyWorstRon - elecMonthlyBestRon >= 10 && (
                  <div className="text-xs text-ink-subtle tabular-nums">
                    până la ~{fmtNum(convertCurrency(elecMonthlyWorstRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('offers', 'electricitate')}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
              >
                Vezi oferte →
              </button>
            </div>
          </div>

          {/* Gas */}
          <div className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <Flame className="size-4 text-gas shrink-0" aria-hidden="true" />
                <span>Gaze naturale</span>
                <span className="text-xs font-normal text-ink-subtle tabular-nums">
                  ({fmtInt(gasKwh)} kWh/lună)
                </span>
              </div>
              <div className="text-xs text-ink-muted pl-6">
                {gasKwh > 0 ? (
                  <>
                    Cel mai ieftin: <strong className="text-ink">{gasBest?.provider_name || '—'}</strong> ·{' '}
                    {gasBest
                      ? `${fmtNum(convertCurrency(gasBest.estimate.effective_price_per_kwh, effectiveCurrency, fxEurRon), 2)} ${moneyUnit}/kWh (plafon max. 0,31)`
                      : '—'}
                  </>
                ) : (
                  'Nu folosești gaze naturale în configurația aleasă'
                )}
              </div>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-5 pl-6 sm:pl-0">
              <div className="text-right">
                <div className="text-lg font-bold tabular-nums text-ink">
                  {gasKwh > 0
                    ? `~${fmtNum(convertCurrency(gasMonthlyBestRon, effectiveCurrency, fxEurRon), 0)} ${moneyUnit}/lună`
                    : `0 ${moneyUnit}/lună`}
                </div>
                {gasKwh > 0 && gasMonthlyWorstRon - gasMonthlyBestRon >= 10 && (
                  <div className="text-xs text-ink-subtle tabular-nums">
                    până la ~{fmtNum(convertCurrency(gasMonthlyWorstRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('offers', 'gaze')}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
              >
                Vezi oferte →
              </button>
            </div>
          </div>

          {/* Water */}
          <div className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <Droplets className="size-4 text-water shrink-0" aria-hidden="true" />
                <span>Apă și canalizare</span>
                <span className="text-xs font-normal text-ink-subtle tabular-nums">
                  ({noWaterConnection ? 'puț propriu' : `${waterM3} m³/lună`})
                </span>
              </div>
              <div className="text-xs text-ink-muted pl-6">
                {noWaterConnection ? (
                  'Ai selectat puț propriu / fără racordare la rețea în profilul tău'
                ) : (
                  <>
                    Operator {countyLabel}: <strong className="text-ink">{waterOp?.name || '—'}</strong> ·{' '}
                    {waterOp
                      ? `${fmtNum(convertCurrency(waterUnitRon, effectiveCurrency, fxEurRon), 2)} ${moneyUnit}/m³`
                      : '—'}
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-5 pl-6 sm:pl-0">
              <div className="text-right">
                <div className="text-lg font-bold tabular-nums text-ink">
                  {noWaterConnection
                    ? `0 ${moneyUnit}/lună`
                    : `~${fmtNum(convertCurrency(waterMonthlyRon, effectiveCurrency, fxEurRon), 0)} ${moneyUnit}/lună`}
                </div>
                <div className="text-xs text-ink-subtle">
                  {noWaterConnection ? 'Fără factură lunară' : 'Tarif unic aprobat ANRSC'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('water')}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
              >
                Harta apei →
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
