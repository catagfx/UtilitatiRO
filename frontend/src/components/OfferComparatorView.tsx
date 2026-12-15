import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  History,
  Home,
  Info,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Currency, OfferItem, OffersResponse } from '../types/api';
import { getCountyLabel, getZoneForCounty } from '../utils/counties';
import { convertCurrency, fmtInt, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';

interface OfferComparatorViewProps {
  selectedCounty: string;
  initialUtility?: 'electricitate' | 'gaze';
  expertMode: boolean;
  currency: Currency;
  fxEurRon: number;
  includeVat: boolean;
}

const ELEC_PRESETS = [
  { label: 'Garsonieră', sub: '~120 kWh/lună', kwh: 120 },
  { label: 'Apartament 2 camere', sub: '~220 kWh/lună', kwh: 220 },
  { label: 'Apartament 3–4 camere', sub: '~350 kWh/lună', kwh: 350 },
  { label: 'Casă', sub: '~550 kWh/lună', kwh: 550 },
];

const GAS_PRESETS = [
  { label: 'Doar aragaz / gătit', sub: '~150 kWh/lună', kwh: 150 },
  { label: 'Apartament (primăvară/toamnă)', sub: '~450 kWh/lună', kwh: 450 },
  { label: 'Apartament (iarnă)', sub: '~1.200 kWh/lună', kwh: 1200 },
  { label: 'Casă (iarnă)', sub: '~2.800 kWh/lună', kwh: 2800 },
];

export function OfferComparatorView({
  selectedCounty,
  initialUtility = 'electricitate',
  expertMode,
  currency,
  fxEurRon,
  includeVat,
}: OfferComparatorViewProps) {
  const [utility, setUtility] = useState<'electricitate' | 'gaze'>(initialUtility);
  const [clientType, setClientType] = useState<'casnic' | 'noncasnic'>('casnic');
  const [pricingType, setPricingType] = useState<'all' | 'fix' | 'variabil'>('all');
  const [zoneOverride, setZoneOverride] = useState<string | null>(null);
  const [consumption, setConsumption] = useState(initialUtility === 'gaze' ? 1200 : 220);
  const [data, setData] = useState<OffersResponse | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setUtility(initialUtility);
    setConsumption(initialUtility === 'gaze' ? 1200 : 220);
    setExpandedId(null);
  }, [initialUtility]);

  const effectiveZone = expertMode && zoneOverride ? zoneOverride : getZoneForCounty(selectedCounty);
  const effectiveVat = expertMode ? includeVat : true;
  const effectiveCurrency: Currency = expertMode ? currency : 'RON';
  const moneyUnit = effectiveCurrency === 'EUR' ? 'EUR' : 'lei';
  const countyLabel = getCountyLabel(selectedCounty);

  const handleUtilitySwitch = (next: 'electricitate' | 'gaze') => {
    setUtility(next);
    setConsumption(next === 'gaze' ? 1200 : 220);
    setExpandedId(null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      utility,
      client_type: expertMode ? clientType : 'casnic',
      pricing_type: expertMode ? pricingType : 'all',
      zone: effectiveZone,
      consumption: String(consumption),
      include_vat: String(effectiveVat),
    });

    fetch(`/api/offers?${qs}`)
      .then((r) => r.json())
      .then((res: OffersResponse) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [utility, clientType, pricingType, effectiveZone, consumption, effectiveVat, expertMode]);

  const presets = utility === 'electricitate' ? ELEC_PRESETS : GAS_PRESETS;
  const bestOffer: OfferItem | null = data?.offers[0] ?? null;
  const worstOffer: OfferItem | null = data && data.offers.length > 1 ? data.offers[data.offers.length - 1] : null;
  const annualSavingsRon =
    bestOffer && worstOffer
      ? Math.max(0, (worstOffer.estimate.estimated_monthly_bill_ron - bestOffer.estimate.estimated_monthly_bill_ron) * 12)
      : 0;

  return (
    <div className="space-y-6">
      {/* Step 1 & 2: Friendly Wizard Card */}
      <section className="bg-surface border border-border rounded-2xl p-6 space-y-6 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              Calculator simplu de factură — {countyLabel}
            </h1>
            <p className="text-[15px] text-ink-muted mt-1">
              Alege ce vrei să compari și tipul locuinței tale. Îți arătăm imediat cine are cea mai mică factură.
            </p>
          </div>

          {/* Utility Big Switch */}
          <div className="inline-flex p-1 rounded-xl bg-canvas border border-border gap-1">
            <button
              type="button"
              onClick={() => handleUtilitySwitch('electricitate')}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-[15px] font-semibold transition-colors cursor-pointer ${
                utility === 'electricitate'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Zap className="w-4 h-4" />
              Curent electric
            </button>
            <button
              type="button"
              onClick={() => handleUtilitySwitch('gaze')}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-[15px] font-semibold transition-colors cursor-pointer ${
                utility === 'gaze'
                  ? 'bg-gas text-white shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Flame className="w-4 h-4" />
              Gaze naturale
            </button>
          </div>
        </div>

        {/* Household Type Cards — no need to know kWh! */}
        <div className="space-y-3">
          <div className="text-sm font-semibold text-ink">
            1. Ce tip de locuință ai? <span className="font-normal text-ink-muted">(apasă o variantă)</span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {presets.map((p) => {
              const active = consumption === p.kwh;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setConsumption(p.kwh)}
                  className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? utility === 'gaze'
                        ? 'bg-gas-soft border-gas text-ink ring-1 ring-gas'
                        : 'bg-primary-soft border-primary text-ink ring-1 ring-primary'
                      : 'bg-canvas border-border text-ink hover:bg-surface-subtle'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-[15px]">
                    {p.kwh >= 500 ? <Home className="w-4 h-4 shrink-0" /> : <Building2 className="w-4 h-4 shrink-0" />}
                    <span>{p.label}</span>
                  </div>
                  <div className="text-xs text-ink-muted mt-1">{p.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional exact consumption input */}
        <div className="pt-4 border-t border-border/80 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-medium text-ink-muted" htmlFor="exact-kwh">
              Sau scrie consumul exact de pe factura ta:
            </label>
            <div className="inline-flex items-center bg-canvas border border-border-strong rounded-xl px-3 py-2">
              <input
                id="exact-kwh"
                type="number"
                min={10}
                max={50000}
                value={consumption}
                onChange={(e) => setConsumption(Math.max(10, Number(e.target.value) || 10))}
                className="w-24 text-right font-bold tabular-nums text-base text-ink bg-transparent focus:outline-none"
              />
              <span className="ml-2 text-sm text-ink-muted font-medium">kWh / lună</span>
            </div>
          </div>

          {/* Expert-only filters */}
          {expertMode ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Operator distribuție"
                value={effectiveZone}
                onChange={(e) => setZoneOverride(e.target.value)}
                className="px-3 py-2 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
              >
                {(data?.distribution_zones ?? []).map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Tip client"
                value={clientType}
                onChange={(e) => setClientType(e.target.value as 'casnic' | 'noncasnic')}
                className="px-3 py-2 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
              >
                <option value="casnic">Client casnic</option>
                <option value="noncasnic">Firmă / IMM</option>
              </select>
              <select
                aria-label="Tip preț"
                value={pricingType}
                onChange={(e) => setPricingType(e.target.value as 'all' | 'fix' | 'variabil')}
                className="px-3 py-2 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
              >
                <option value="all">Fix + Variabil</option>
                <option value="fix">Doar preț fix</option>
                <option value="variabil">Doar variabil</option>
              </select>
            </div>
          ) : (
            <div className="text-xs text-ink-subtle">
              Rețea detectată automat pentru {countyLabel}:{' '}
              <strong className="text-ink-muted">{data?.selected_zone.name || '—'}</strong>
            </div>
          )}
        </div>

        {/* Friendly Gas protection banner */}
        {utility === 'gaze' && (
          <div className="flex items-start gap-3 p-4 rounded-xl bg-gas-soft border border-gas/25 text-sm text-ink">
            <ShieldCheck className="w-5 h-5 text-gas shrink-0 mt-0.5" />
            <div>
              <strong>Veste bună la gaze:</strong> Până pe <strong>31 martie 2027</strong>, prețul pentru
              populație este protejat prin lege la cel mult <strong>0,31 lei/kWh</strong> (cu TVA inclus).
              Plătești întotdeauna suma mai mică dintre contract și plafonul legal.
            </div>
          </div>
        )}
      </section>

      {/* Big Friendly Best-Deal Summary Banner */}
      {bestOffer && (
        <section className="bg-positive-soft border border-positive/30 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-sm font-bold text-positive">
              <Sparkles className="w-4 h-4" />
              <span>Cea mai ieftină variantă pentru tine</span>
            </div>
            <h2 className="text-xl font-bold text-ink">
              {bestOffer.provider_name} — {bestOffer.name}
            </h2>
            <p className="text-[15px] text-ink-muted">
              Estimare lunară:{' '}
              <strong className="text-ink tabular-nums">
                {fmtNum(convertCurrency(bestOffer.estimate.estimated_monthly_bill_ron, effectiveCurrency, fxEurRon), 0)}{' '}
                {moneyUnit}/lună
              </strong>{' '}
              ({fmtNum(convertCurrency(bestOffer.estimate.effective_price_per_kwh, effectiveCurrency, fxEurRon), 2)}{' '}
              {moneyUnit}/kWh{effectiveVat ? ', TVA inclus' : ', fără TVA'}).
              {annualSavingsRon >= 100 && (
                <>
                  {' '}
                  Față de cea mai scumpă ofertă,{' '}
                  <strong className="text-positive tabular-nums">
                    economisești ~{fmtNum(convertCurrency(annualSavingsRon, effectiveCurrency, fxEurRon), 0)} {moneyUnit} pe an
                  </strong>
                  !
                </>
              )}
            </p>
          </div>
          <a
            href={bestOffer.source_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-positive text-white font-semibold text-[15px] hover:bg-positive/90 transition-colors shrink-0"
          >
            <span>Vezi oferta oficială</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </section>
      )}

      {/* Friendly Offer Cards List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink">
            Toate ofertele ordonate de la cea mai ieftină ({data?.offers.length ?? 0})
          </h2>
          {loading && <span className="text-sm text-ink-subtle">Se recalculează...</span>}
        </div>

        <div className="space-y-3">
          {(data?.offers ?? []).map((offer) => {
            const expanded = expandedId === offer.id;
            const billDisp = convertCurrency(offer.estimate.estimated_monthly_bill_ron, effectiveCurrency, fxEurRon);
            const unitDisp = convertCurrency(offer.estimate.effective_price_per_kwh, effectiveCurrency, fxEurRon);
            const diffDisp = convertCurrency(offer.diff_vs_cheapest_ron, effectiveCurrency, fxEurRon);
            const subWithVat = convertCurrency(offer.estimate.daily_subscription_with_vat, effectiveCurrency, fxEurRon);

            return (
              <div
                key={offer.id}
                className={`bg-surface border rounded-2xl overflow-hidden transition-colors shadow-[0_1px_3px_rgba(16,32,51,0.03)] ${
                  offer.rank === 1 ? 'border-positive/50' : 'border-border'
                }`}
              >
                <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  {/* Left: Provider + Plain Badges */}
                  <div className="space-y-2 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                          offer.rank === 1
                            ? 'bg-positive text-white'
                            : 'bg-surface-subtle text-ink-muted'
                        }`}
                      >
                        {offer.rank}
                      </span>
                      <h3 className="text-lg font-bold text-ink">{offer.provider_name}</h3>
                      <span className="text-[15px] text-ink-muted">— {offer.name}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-9 text-xs font-medium">
                      <span className="px-2.5 py-1 rounded-full bg-surface-subtle text-ink">
                        {offer.pricing_type === 'fix' ? 'Preț fix pe 12 luni' : 'Preț variabil'}
                      </span>
                      {offer.estimate.daily_subscription_no_vat > 0 ? (
                        <span className="px-2.5 py-1 rounded-full bg-warning-soft text-warning">
                          Include abonament {fmtNum(subWithVat, 2)} {moneyUnit}/zi
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-positive-soft text-positive inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Fără abonament zilnic
                        </span>
                      )}
                      {offer.scrape_status === 'live_scraped' && (
                        <span className="px-2.5 py-1 rounded-full bg-primary-soft text-primary">
                          Verificat live pe site
                        </span>
                      )}
                      {offer.estimate.gas_cap_applied && (
                        <span className="px-2.5 py-1 rounded-full bg-positive-soft text-positive">
                          Protejat prin plafon legal
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Big Price + Actions */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pl-9 sm:pl-0 shrink-0">
                    <div className="text-left sm:text-right">
                      <div className="text-2xl sm:text-[26px] font-bold tabular-nums text-ink leading-none">
                        {fmtNum(billDisp, 0)}{' '}
                        <span className="text-sm font-semibold text-ink-muted">{moneyUnit} / lună</span>
                      </div>
                      <div className="text-sm text-ink-muted tabular-nums mt-1">
                        {fmtNum(unitDisp, 2)} {moneyUnit}/kWh
                        {offer.rank === 1 ? (
                          <span className="ml-2 font-bold text-positive">Cel mai ieftin</span>
                        ) : (
                          <span className="ml-2 font-semibold text-negative">
                            +{fmtNum(diffDisp, 0)} {moneyUnit}/lună
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : offer.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-canvas text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                    >
                      <span>{expanded ? 'Ascunde detaliile' : 'Vezi detalii'}</span>
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Expanded Plain-Romanian Breakdown */}
                {expanded && (
                  <div className="px-5 pb-5 pt-4 border-t border-border bg-canvas/70 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
                    <div className="space-y-2.5">
                      <h4 className="font-bold text-ink">
                        Din ce se compune factura de {fmtInt(offer.estimate.monthly_kwh)} kWh/lună:
                      </h4>
                      <div className="space-y-1.5 bg-surface border border-border rounded-xl p-4">
                        <div className="flex justify-between">
                          <span className="text-ink-muted">Energia propriu-zisă (furnizor)</span>
                          <strong className="tabular-nums">
                            {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.energie, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-ink-muted">Transport și rețea (cablu/conductă)</span>
                          <strong className="tabular-nums">
                            {fmtNum(
                              convertCurrency(
                                offer.estimate.components_monthly_ron.distributie +
                                  offer.estimate.components_monthly_ron.transport_taxe,
                                effectiveCurrency,
                                fxEurRon,
                              ),
                              2,
                            )}{' '}
                            {moneyUnit}
                          </strong>
                        </div>
                        {offer.estimate.components_monthly_ron.abonament > 0 && (
                          <div className="flex justify-between">
                            <span className="text-ink-muted">Abonament fix (30 zile)</span>
                            <strong className="tabular-nums">
                              {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.abonament, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </strong>
                          </div>
                        )}
                        {effectiveVat && (
                          <div className="flex justify-between">
                            <span className="text-ink-muted">TVA ({Math.round(offer.estimate.vat_rate * 100)}%)</span>
                            <strong className="tabular-nums">
                              {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.tva, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </strong>
                          </div>
                        )}
                        {offer.estimate.gas_cap_applied && (
                          <div className="flex justify-between text-positive font-semibold">
                            <span>Reducere din plafonul legal</span>
                            <span className="tabular-nums">
                              -{fmtNum(convertCurrency(offer.estimate.gas_cap_savings_ron, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-border text-base font-bold text-ink">
                          <span>Total estimat lunar</span>
                          <span className="tabular-nums">
                            {fmtNum(billDisp, 2)} {moneyUnit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex items-start gap-2 text-ink-muted">
                          <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <span>{offer.notes}</span>
                        </div>
                        {expertMode && (
                          <div className="pt-2 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                              <History className="w-3.5 h-3.5" />
                              <span>Istoric modificări & Audit (v{offer.version_no} · {shortHash(offer.content_hash)})</span>
                            </div>
                            {offer.history.map((h) => (
                              <div key={h.date} className="flex justify-between text-xs font-mono text-ink-muted bg-surface px-2.5 py-1 rounded border border-border/70">
                                <span>{fmtShortDateRo(h.date)}</span>
                                <span>{fmtNum(h.active_energy_no_vat, 4)} lei/kWh (fără TVA)</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        <a
                          href={offer.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary/90"
                        >
                          <span>Mergi la pagina ofertei</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                        <a
                          href="https://posf.ro/comparator"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-border bg-surface text-ink font-semibold text-sm hover:bg-surface-subtle"
                        >
                          <span>Schimbă furnizorul pe POSF</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
