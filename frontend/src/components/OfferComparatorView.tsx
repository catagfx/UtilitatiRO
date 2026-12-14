import { ExternalLink, Flame, History, Info, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Currency, OfferItem, OffersResponse } from '../types/api';
import { convertCurrency, fmtInt, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';

interface OfferComparatorViewProps {
  currency: Currency;
  fxEurRon: number;
  includeVat: boolean;
}

export function OfferComparatorView({ currency, fxEurRon, includeVat }: OfferComparatorViewProps) {
  const [utility, setUtility] = useState<'electricitate' | 'gaze'>('electricitate');
  const [clientType, setClientType] = useState<'casnic' | 'noncasnic'>('casnic');
  const [pricingType, setPricingType] = useState<'all' | 'fix' | 'variabil'>('all');
  const [zone, setZone] = useState('deer-ts');
  const [consumption, setConsumption] = useState(250);
  const [data, setData] = useState<OffersResponse | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<OfferItem | null>(null);
  const [loading, setLoading] = useState(false);

  const handleUtilitySwitch = (next: 'electricitate' | 'gaze') => {
    setUtility(next);
    setConsumption(next === 'gaze' ? 1200 : 250);
    setSelectedOffer(null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      utility,
      client_type: clientType,
      pricing_type: pricingType,
      zone,
      consumption: String(consumption),
      include_vat: String(includeVat),
    });

    fetch(`/api/offers?${qs}`)
      .then((r) => r.json())
      .then((res: OffersResponse) => {
        if (cancelled) return;
        setData(res);
        setSelectedOffer((prev) => {
          if (prev) {
            const updated = res.offers.find((o) => o.id === prev.id);
            if (updated) return updated;
          }
          return res.offers[0] || null;
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [utility, clientType, pricingType, zone, consumption, includeVat]);

  const moneyUnit = currency === 'EUR' ? 'EUR' : 'lei';
  const presets = utility === 'electricitate' ? [100, 250, 400, 750] : [400, 1200, 2500, 4000];
  const sliderMax = utility === 'electricitate' ? 1500 : 6000;

  return (
    <div className="space-y-5">
      {/* Control Panel */}
      <section className="bg-surface border border-border rounded p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleUtilitySwitch('electricitate')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[4px] border text-sm font-medium transition-colors cursor-pointer ${
                utility === 'electricitate'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-canvas text-ink-muted border-border hover:text-ink'
              }`}
            >
              <Zap className="w-4 h-4" />
              Energie electrică
            </button>
            <button
              type="button"
              onClick={() => handleUtilitySwitch('gaze')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[4px] border text-sm font-medium transition-colors cursor-pointer ${
                utility === 'gaze'
                  ? 'bg-gas text-white border-gas'
                  : 'bg-canvas text-ink-muted border-border hover:text-ink'
              }`}
            >
              <Flame className="w-4 h-4" />
              Gaze naturale
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            {/* Client type */}
            <div className="inline-flex rounded-[2px] border border-border bg-canvas p-0.5">
              {(['casnic', 'noncasnic'] as const).map((ct) => (
                <button
                  key={ct}
                  type="button"
                  onClick={() => setClientType(ct)}
                  className={`px-3 py-1 rounded-[2px] font-medium cursor-pointer ${
                    clientType === ct ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {ct === 'casnic' ? 'Casnic' : 'Non-casnic (IMM)'}
                </button>
              ))}
            </div>

            {/* Pricing type */}
            <select
              aria-label="Tip preț"
              value={pricingType}
              onChange={(e) => setPricingType(e.target.value as 'all' | 'fix' | 'variabil')}
              className="px-2.5 py-1.5 bg-canvas border border-border rounded-[2px] text-ink cursor-pointer"
            >
              <option value="all">Toate tipurile de preț</option>
              <option value="fix">Doar preț fix</option>
              <option value="variabil">Doar preț variabil</option>
            </select>
          </div>
        </div>

        {/* Zone + Consumption Estimator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-border/80">
          <div className="lg:col-span-5">
            <label className="block text-xs font-medium text-ink-muted mb-1.5">
              Operator de distribuție (zona rețelei)
            </label>
            <select
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-canvas border border-border rounded-[2px] text-ink cursor-pointer"
            >
              {(data?.distribution_zones ?? []).map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name} ({z.region})
                </option>
              ))}
            </select>
            {data?.selected_zone && (
              <p className="mt-1.5 text-[11px] text-ink-subtle font-mono">
                Tarif distribuție:{' '}
                {fmtNum(
                  utility === 'electricitate'
                    ? data.selected_zone.electricity_dist_no_vat
                    : data.selected_zone.gas_dist_no_vat,
                  4,
                )}{' '}
                lei/kWh (fără TVA)
              </p>
            )}
          </div>

          <div className="lg:col-span-7">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-ink-muted">
                Consum lunar estimat ({utility === 'gaze' ? 'kWh termic' : 'kWh electric'})
              </label>
              <div className="flex items-center gap-1.5">
                {presets.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setConsumption(val)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded-[2px] border cursor-pointer ${
                      consumption === val
                        ? 'bg-ink text-white border-ink'
                        : 'bg-canvas text-ink-muted border-border hover:text-ink'
                    }`}
                  >
                    {fmtInt(val)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="range"
                min={25}
                max={sliderMax}
                step={utility === 'gaze' ? 50 : 10}
                value={consumption}
                onChange={(e) => setConsumption(Number(e.target.value))}
                className={`flex-1 ${utility === 'gaze' ? 'accent-gas' : 'accent-primary'}`}
              />
              <div className="flex items-center border border-border rounded-[2px] bg-canvas px-2.5 py-1.5">
                <input
                  type="number"
                  min={10}
                  max={50000}
                  value={consumption}
                  onChange={(e) => setConsumption(Math.max(10, Number(e.target.value) || 10))}
                  className="w-20 text-right font-mono tabular-nums text-sm font-semibold text-ink bg-transparent focus:outline-none"
                />
                <span className="ml-1.5 text-xs text-ink-subtle">kWh</span>
              </div>
            </div>
          </div>
        </div>

        {/* Gas OUG 12/2026 note */}
        {utility === 'gaze' && clientType === 'casnic' && data?.gas_protection_ref && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-[2px] bg-gas-soft border border-gas/25 text-xs text-ink">
            <Info className="w-4 h-4 text-gas shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold">Mecanism de protecție gaze naturale:</strong>{' '}
              {data.gas_protection_ref}. Tabelul afișează atât costul efectiv estimat pe factură (cu
              plafon aplicat unde este cazul), cât și prețul din contract.
            </div>
          </div>
        )}
      </section>

      {/* Main split: Offer table + Inspector */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 bg-surface border border-border rounded overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">
                Clasament oferte — {utility === 'electricitate' ? 'Electricitate' : 'Gaze naturale'} (
                {clientType === 'casnic' ? 'Casnic' : 'IMM'})
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Sortate după costul lunar estimat pentru{' '}
                <span className="font-mono text-ink">{fmtInt(consumption)} kWh/lună</span> ·{' '}
                {includeVat ? `cu TVA ${Math.round((data?.vat_rate ?? 0.21) * 100)}% inclus` : 'fără TVA'}
              </p>
            </div>
            {loading && <span className="text-xs text-ink-subtle">Se recalculează...</span>}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-canvas border-b border-border text-[11px] font-semibold text-ink-muted">
                  <th className="py-2.5 px-4">Furnizor & Ofertă</th>
                  <th className="py-2.5 px-3 text-right">Preț efectiv</th>
                  <th className="py-2.5 px-3 text-right">Abonament/zi</th>
                  <th className="py-2.5 px-3 text-right">Cost lunar estimat</th>
                  <th className="py-2.5 px-4 text-right">Diferență</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {(data?.offers ?? []).map((offer) => {
                  const isSelected = selectedOffer?.id === offer.id;
                  const billDisp = convertCurrency(offer.estimate.estimated_monthly_bill_ron, currency, fxEurRon);
                  const unitDisp = convertCurrency(offer.estimate.effective_price_per_kwh, currency, fxEurRon);
                  const subDisp = convertCurrency(
                    includeVat
                      ? offer.estimate.daily_subscription_with_vat
                      : offer.estimate.daily_subscription_no_vat,
                    currency,
                    fxEurRon,
                  );
                  const diffDisp = convertCurrency(offer.diff_vs_cheapest_ron, currency, fxEurRon);

                  return (
                    <tr
                      key={offer.id}
                      onClick={() => setSelectedOffer(offer)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-primary-soft/60' : 'hover:bg-canvas/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-ink-subtle w-4">{offer.rank}.</span>
                          <div>
                            <div className="font-semibold text-ink flex items-center gap-2 flex-wrap">
                              <span>{offer.provider_name}</span>
                              <span className="font-normal text-ink-muted">— {offer.name}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <span
                                className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium ${
                                  offer.pricing_type === 'fix'
                                    ? 'bg-surface-subtle text-ink'
                                    : 'bg-gas-soft text-gas'
                                }`}
                              >
                                {offer.pricing_type === 'fix' ? 'Preț fix' : 'Variabil'} · {offer.contract_months} luni
                              </span>
                              {offer.scrape_status === 'live_scraped' && (
                                <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-primary-soft text-primary">
                                  Verificat live HTML
                                </span>
                              )}
                              {offer.estimate.gas_cap_applied && (
                                <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-positive-soft text-positive">
                                  Plafon OUG 12/2026
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-ink">
                        {fmtNum(unitDisp, 4)}
                        <span className="block text-[10px] font-normal text-ink-subtle">{moneyUnit}/kWh</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-muted">
                        {offer.estimate.daily_subscription_no_vat > 0
                          ? `${fmtNum(subDisp, 2)} ${moneyUnit}`
                          : '0,00'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-sm font-semibold text-ink">
                        {fmtNum(billDisp, 2)} <span className="text-xs font-normal text-ink-muted">{moneyUnit}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {offer.rank === 1 ? (
                          <span className="px-2 py-0.5 rounded-[2px] bg-positive-soft text-positive font-medium text-[11px]">
                            Cel mai mic
                          </span>
                        ) : (
                          <span className="text-negative font-medium">
                            +{fmtNum(diffDisp, 2)} {moneyUnit}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Component Breakdown & Historical Version Audit */}
        <div className="xl:col-span-4 bg-surface border border-border rounded divide-y divide-border">
          {selectedOffer ? (
            <>
              <div className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-ink-muted">{selectedOffer.provider_name}</div>
                    <h3 className="text-base font-semibold text-ink mt-0.5">{selectedOffer.name}</h3>
                  </div>
                  <a
                    href={selectedOffer.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-primary font-medium hover:underline shrink-0"
                  >
                    Ofertă oficială
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-xs text-ink-muted mt-2 leading-relaxed">{selectedOffer.notes}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-mono text-ink-subtle">
                  <span className="px-1.5 py-0.5 bg-canvas border border-border rounded-[2px]">
                    Valabil: {fmtShortDateRo(selectedOffer.valid_from)} –{' '}
                    {selectedOffer.valid_to ? fmtShortDateRo(selectedOffer.valid_to) : 'nedeterminat'}
                  </span>
                  <span className="px-1.5 py-0.5 bg-canvas border border-border rounded-[2px]">
                    v{selectedOffer.version_no} · {shortHash(selectedOffer.content_hash)}
                  </span>
                </div>
              </div>

              {/* Explicit component breakdown */}
              <div className="p-5 space-y-2.5 text-xs">
                <h4 className="font-semibold text-ink">
                  Defalcare factură ({fmtInt(selectedOffer.estimate.monthly_kwh)} kWh/lună)
                </h4>
                {[
                  {
                    label: 'Energie activă (furnizor)',
                    val: selectedOffer.estimate.components_monthly_ron.energie,
                    unitNote: `${fmtNum(selectedOffer.estimate.components_ron_kwh_no_vat.energie, 4)} lei/kWh`,
                  },
                  {
                    label: `Distribuție (${data?.selected_zone.name})`,
                    val: selectedOffer.estimate.components_monthly_ron.distributie,
                    unitNote: `${fmtNum(selectedOffer.estimate.components_ron_kwh_no_vat.distributie, 4)} lei/kWh`,
                  },
                  {
                    label: 'Transport, sistem, cogenerare & accize',
                    val: selectedOffer.estimate.components_monthly_ron.transport_taxe,
                    unitNote: `${fmtNum(selectedOffer.estimate.components_ron_kwh_no_vat.transport_taxe, 4)} lei/kWh`,
                  },
                  {
                    label: 'Abonament fix (30 zile)',
                    val: selectedOffer.estimate.components_monthly_ron.abonament,
                    unitNote: `${fmtNum(selectedOffer.estimate.daily_subscription_no_vat, 2)} lei/zi`,
                  },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-ink">{row.label}</div>
                      <div className="text-[11px] font-mono text-ink-subtle">{row.unitNote}</div>
                    </div>
                    <span className="font-mono tabular-nums font-medium text-ink">
                      {fmtNum(convertCurrency(row.val, currency, fxEurRon), 2)} {moneyUnit}
                    </span>
                  </div>
                ))}

                {includeVat && (
                  <div className="flex items-center justify-between pt-2 border-t border-border/70">
                    <span className="text-ink-muted">
                      TVA ({Math.round(selectedOffer.estimate.vat_rate * 100)}%)
                    </span>
                    <span className="font-mono tabular-nums text-ink">
                      {fmtNum(
                        convertCurrency(selectedOffer.estimate.components_monthly_ron.tva, currency, fxEurRon),
                        2,
                      )}{' '}
                      {moneyUnit}
                    </span>
                  </div>
                )}

                {selectedOffer.estimate.gas_cap_applied && (
                  <div className="flex items-center justify-between text-positive bg-positive-soft px-2.5 py-1.5 rounded-[2px]">
                    <span>Economie plafon OUG 12/2026</span>
                    <span className="font-mono tabular-nums font-semibold">
                      -{fmtNum(convertCurrency(selectedOffer.estimate.gas_cap_savings_ron, currency, fxEurRon), 2)}{' '}
                      {moneyUnit}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2.5 border-t border-border text-sm font-semibold text-ink">
                  <span>Total lunar estimat ({includeVat ? 'cu TVA' : 'fără TVA'})</span>
                  <span className="font-mono tabular-nums">
                    {fmtNum(
                      convertCurrency(selectedOffer.estimate.estimated_monthly_bill_ron, currency, fxEurRon),
                      2,
                    )}{' '}
                    {moneyUnit}
                  </span>
                </div>
              </div>

              {/* Historical versions */}
              <div className="p-5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-3">
                  <History className="w-3.5 h-3.5 text-ink-muted" />
                  <span>Istoric modificări preț energie activă</span>
                </div>
                <div className="space-y-2">
                  {selectedOffer.history.map((h, idx) => {
                    const prev = idx > 0 ? selectedOffer.history[idx - 1] : null;
                    const diffPct =
                      prev && prev.active_energy_no_vat > 0
                        ? ((h.active_energy_no_vat - prev.active_energy_no_vat) / prev.active_energy_no_vat) * 100
                        : null;
                    return (
                      <div
                        key={h.date}
                        className="flex items-center justify-between text-xs py-1.5 px-2.5 bg-canvas border border-border/70 rounded-[2px]"
                      >
                        <span className="font-mono text-ink-muted">{fmtShortDateRo(h.date)}</span>
                        <div className="flex items-center gap-2 font-mono tabular-nums">
                          <span className="font-semibold text-ink">
                            {fmtNum(h.active_energy_no_vat, 4)} lei/kWh
                          </span>
                          {diffPct !== null && (
                            <span className={diffPct > 0 ? 'text-negative' : 'text-positive'}>
                              ({diffPct > 0 ? '+' : ''}
                              {fmtNum(diffPct, 1)}%)
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="p-5 text-xs text-ink-muted">Selectează o ofertă din tabel pentru defalcare.</div>
          )}
        </div>
      </section>
    </div>
  );
}
