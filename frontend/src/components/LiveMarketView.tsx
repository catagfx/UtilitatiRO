import * as echarts from 'echarts';
import { ArrowDownRight, ArrowUpRight, ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, PzuResponse, SenResponse } from '../types/api';
import {
  convertCurrency,
  fmtInt,
  fmtNum,
  fmtShortDateRo,
  fmtSignedPct,
  shortHash,
} from '../utils/format';

interface LiveMarketViewProps {
  pzu: PzuResponse | null;
  sen: SenResponse | null;
  currency: Currency;
  resolution: '15m' | '60m';
  selectedDate: string;
  onResolutionChange: (res: '15m' | '60m') => void;
  onDateChange: (date: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}

const GENERATION_META: Array<{ key: keyof NonNullable<SenResponse['latest']>; label: string; color: string }> = [
  { key: 'gas_mw', label: 'Hidrocarburi / Gaz', color: '#D97706' },
  { key: 'nuclear_mw', label: 'Nuclear (Cernavodă)', color: '#6D28D9' },
  { key: 'hydro_mw', label: 'Hidro', color: '#0284C7' },
  { key: 'wind_mw', label: 'Eolian', color: '#0B7A75' },
  { key: 'coal_mw', label: 'Cărbune', color: '#475569' },
  { key: 'solar_mw', label: 'Fotovoltaic', color: '#EAB308' },
  { key: 'biomass_mw', label: 'Biomasă', color: '#15803D' },
  { key: 'storage_mw', label: 'Stocare / Baterii', color: '#155EEF' },
];

export function LiveMarketView({
  pzu,
  sen,
  currency,
  resolution,
  selectedDate,
  onResolutionChange,
  onDateChange,
  onRefresh,
  refreshing,
}: LiveMarketViewProps) {
  const [showYesterday, setShowYesterday] = useState(true);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const fx = pzu?.fx_eur_ron || 5.3487;
  const unitLabel = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
  const kwhUnitLabel = currency === 'EUR' ? 'EUR/kWh' : 'lei/kWh';

  useEffect(() => {
    if (!chartContainerRef.current) return;
    if (!chartInstanceRef.current) {
      chartInstanceRef.current = echarts.init(chartContainerRef.current);
    }
    const chart = chartInstanceRef.current;

    if (!pzu || pzu.intervals.length === 0) {
      chart.clear();
      return;
    }

    const labels = pzu.intervals.map((row) => row.ts.slice(11, 16));
    const prices = pzu.intervals.map((row) =>
      Number(convertCurrency(row.price_ron_mwh, currency, fx).toFixed(2)),
    );
    const volumes = pzu.intervals.map((row) => row.volume_mw ?? 0);

    const prevMap = new Map(pzu.yesterday_intervals.map((r) => [r.interval_index, r.price_ron_mwh]));
    const yesterdayPrices = pzu.intervals.map((row) => {
      const val = prevMap.get(row.interval_index);
      return val !== undefined ? Number(convertCurrency(val, currency, fx).toFixed(2)) : null;
    });

    const avgVal = Number(convertCurrency(pzu.summary.base_ron_mwh, currency, fx).toFixed(2));
    const currentLabel =
      pzu.is_today && pzu.current_interval_index
        ? pzu.intervals.find((i) => i.interval_index === pzu.current_interval_index)?.ts.slice(11, 16)
        : null;

    const markLineData: Array<Record<string, unknown>> = [
      {
        yAxis: avgVal,
        name: 'Media zilei',
        lineStyle: { color: '#4A5D73', type: 'dashed', width: 1.2 },
        label: {
          formatter: `Medie zi: ${fmtNum(avgVal, 2)}`,
          position: 'insideEndTop',
          color: '#4A5D73',
          fontFamily: 'IBM Plex Mono',
          fontSize: 11,
        },
      },
    ];

    if (currentLabel) {
      markLineData.push({
        xAxis: currentLabel,
        name: 'Acum',
        lineStyle: { color: '#C81E1E', type: 'solid', width: 1.5 },
        label: {
          formatter: `Acum (${pzu.bucharest_time})`,
          position: 'insideEndTop',
          color: '#C81E1E',
          fontFamily: 'IBM Plex Mono',
          fontSize: 11,
          fontWeight: 600,
        },
      });
    }

    const series: echarts.SeriesOption[] = [
      {
        name: 'Volum tranzacționat (MW)',
        type: 'bar',
        yAxisIndex: 1,
        data: volumes,
        barMaxWidth: resolution === '15m' ? 5 : 16,
        itemStyle: { color: 'rgba(148, 163, 184, 0.28)' },
        z: 1,
      },
      {
        name: `PZU ${fmtShortDateRo(pzu.delivery_date)} (${unitLabel})`,
        type: 'line',
        yAxisIndex: 0,
        step: resolution === '15m' ? 'end' : undefined,
        smooth: resolution === '60m' ? 0.15 : false,
        showSymbol: resolution === '60m',
        symbolSize: 5,
        data: prices,
        lineStyle: { color: '#155EEF', width: 2.2 },
        itemStyle: { color: '#155EEF' },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(21, 94, 239, 0.16)' },
            { offset: 1, color: 'rgba(21, 94, 239, 0.01)' },
          ]),
        },
        markLine: {
          silent: true,
          symbol: 'none',
          data: markLineData as never,
        },
        z: 3,
      },
    ];

    if (showYesterday && pzu.yesterday_date && yesterdayPrices.some((v) => v !== null)) {
      series.push({
        name: `Ieri ${fmtShortDateRo(pzu.yesterday_date)} (${unitLabel})`,
        type: 'line',
        yAxisIndex: 0,
        showSymbol: false,
        data: yesterdayPrices,
        lineStyle: { color: '#94A3B8', width: 1.5, type: 'dashed' },
        itemStyle: { color: '#94A3B8' },
        z: 2,
      });
    }

    chart.setOption(
      {
        animationDuration: 300,
        grid: { top: 52, right: 58, bottom: 32, left: 66 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#FFFFFF',
          borderColor: '#B9C6D6',
          borderWidth: 1,
          textStyle: { color: '#0F1D2E', fontFamily: 'Plus Jakarta Sans', fontSize: 12 },
          axisPointer: { type: 'cross', lineStyle: { color: '#6C7E93' } },
        },
        legend: {
          top: 0,
          left: 0,
          textStyle: { color: '#4A5D73', fontSize: 12, fontFamily: 'Plus Jakarta Sans' },
          itemWidth: 14,
          itemHeight: 8,
        },
        xAxis: {
          type: 'category',
          data: labels,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#D8E0EA' } },
          axisLabel: {
            color: '#4A5D73',
            fontFamily: 'IBM Plex Mono',
            fontSize: 11,
            interval: resolution === '15m' ? 7 : 1,
          },
        },
        yAxis: [
          {
            type: 'value',
            name: unitLabel,
            nameGap: 14,
            nameTextStyle: { color: '#6C7E93', fontSize: 11, align: 'left' },
            splitLine: { lineStyle: { color: '#EDF2F7' } },
            axisLabel: { color: '#4A5D73', fontFamily: 'IBM Plex Mono', fontSize: 11 },
          },
          {
            type: 'value',
            name: 'MW',
            nameGap: 14,
            nameTextStyle: { color: '#6C7E93', fontSize: 11 },
            splitLine: { show: false },
            axisLabel: { color: '#6C7E93', fontFamily: 'IBM Plex Mono', fontSize: 11 },
          },
        ],
        series,
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pzu, currency, fx, resolution, showYesterday, unitLabel]);

  useEffect(() => {
    return () => {
      chartInstanceRef.current?.dispose();
      chartInstanceRef.current = null;
    };
  }, []);

  const generationMix = useMemo(() => {
    const latest = sen?.latest;
    if (!latest) return [];
    const totalPositive = GENERATION_META.reduce((sum, item) => {
      const val = Number(latest[item.key]) || 0;
      return sum + Math.max(0, val);
    }, 0);

    return GENERATION_META.map((item) => {
      const mw = Number(latest[item.key]) || 0;
      const pct = totalPositive > 0 ? (Math.max(0, mw) / totalPositive) * 100 : 0;
      return { ...item, mw, pct };
    }).sort((a, b) => b.mw - a.mw);
  }, [sen]);

  const crossBorderEntries = useMemo(() => {
    if (!sen?.latest?.cross_border) return [];
    return Object.entries(sen.latest.cross_border).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [sen]);

  const deltaAvg = pzu?.summary.delta_vs_daily_avg_pct ?? 0;
  const isCheaperNow = deltaAvg <= 0;
  const senLatest = sen?.latest;
  const isExporting = (senLatest?.balance_mw ?? 0) < 0;

  return (
    <div className="space-y-5">
      {/* Signature Hero Strip: Live Telemetry Instrument Bar */}
      <section className="bg-surface border border-border rounded grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
        {/* Cell 1: Now vs Daily Average */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Preț PZU acum {pzu?.is_today ? `(${pzu.bucharest_time})` : '(interval 1)'}</span>
            <span className="font-mono text-[11px] text-ink-subtle">OPCOM PT15M</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[28px] font-semibold tracking-tight text-ink">
              {pzu ? fmtNum(convertCurrency(pzu.summary.current_ron_mwh, currency, fx), 2) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-muted">{unitLabel}</span>
          </div>
          <div className="mt-2 flex items-center flex-wrap gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[2px] text-xs font-mono tabular-nums font-medium ${
                isCheaperNow ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'
              }`}
            >
              {isCheaperNow ? (
                <ArrowDownRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowUpRight className="w-3.5 h-3.5" />
              )}
              {fmtSignedPct(deltaAvg)} vs media zilei
            </span>
            <span className="text-xs font-mono tabular-nums text-ink-subtle">
              {pzu
                ? `${fmtNum(convertCurrency(pzu.summary.current_ron_kwh, currency, fx), 4)} ${kwhUnitLabel}`
                : ''}
            </span>
          </div>
        </div>

        {/* Cell 2: Base / Peak / Off-Peak */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Medie zilnică ROPEX_DAM Base</span>
            {pzu?.summary.base_vs_yesterday_pct !== null && pzu?.summary.base_vs_yesterday_pct !== undefined && (
              <span
                className={`font-mono tabular-nums font-medium ${
                  pzu.summary.base_vs_yesterday_pct <= 0 ? 'text-positive' : 'text-negative'
                }`}
              >
                {fmtSignedPct(pzu.summary.base_vs_yesterday_pct)} vs ieri
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold tracking-tight text-ink">
              {pzu ? fmtNum(convertCurrency(pzu.summary.base_ron_mwh, currency, fx), 2) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-muted">{unitLabel}</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div className="text-ink-muted">
              Vârf (Peak):{' '}
              <span className="font-mono tabular-nums text-ink font-medium">
                {pzu?.summary.peak_ron_mwh
                  ? fmtNum(convertCurrency(pzu.summary.peak_ron_mwh, currency, fx), 0)
                  : '—'}
              </span>
            </div>
            <div className="text-ink-muted">
              Gol (Off-Peak):{' '}
              <span className="font-mono tabular-nums text-ink font-medium">
                {pzu?.summary.off_peak_ron_mwh
                  ? fmtNum(convertCurrency(pzu.summary.off_peak_ron_mwh, currency, fx), 0)
                  : '—'}
              </span>
            </div>
          </div>
          {pzu?.summary.entsoe_avg_eur_mwh != null && (
            <div className="mt-1.5 text-[11px] text-ink-subtle font-mono tabular-nums">
              ENTSO-E BZN RO: {fmtNum(pzu.summary.entsoe_avg_eur_mwh, 2)} EUR/MWh
            </div>
          )}
        </div>

        {/* Cell 3: Min / Max windows today */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Amplitudine zilnică (min / max)</span>
            <span className="font-mono text-[11px] text-ink-subtle">
              {pzu?.summary.total_volume_mwh ? `${fmtInt(pzu.summary.total_volume_mwh)} MWh` : ''}
            </span>
          </div>
          <div className="mt-2.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-positive font-medium">Minim zilnic</span>
              <span className="font-mono tabular-nums text-ink font-semibold">
                {pzu?.summary.min_interval
                  ? `${fmtNum(convertCurrency(pzu.summary.min_interval.price_ron_mwh, currency, fx), 2)} ${unitLabel}`
                  : '—'}
                <span className="text-ink-subtle font-normal ml-1.5">
                  ({pzu?.summary.min_interval?.ts.slice(11, 16) ?? '—'})
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-negative font-medium">Maxim zilnic</span>
              <span className="font-mono tabular-nums text-ink font-semibold">
                {pzu?.summary.max_interval
                  ? `${fmtNum(convertCurrency(pzu.summary.max_interval.price_ron_mwh, currency, fx), 2)} ${unitLabel}`
                  : '—'}
                <span className="text-ink-subtle font-normal ml-1.5">
                  ({pzu?.summary.max_interval?.ts.slice(11, 16) ?? '—'})
                </span>
              </span>
            </div>
          </div>
          <div className="mt-2 text-[11px] text-ink-subtle">
            Prețuri angro fără tarife de rețea, accize sau TVA.
          </div>
        </div>

        {/* Cell 4: Live Transelectrica SEN Balance */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Sistemul Energetic Național (SEN)</span>
            <span className="font-mono text-[11px] text-ink-subtle">
              {senLatest ? senLatest.grid_timestamp.slice(11) : '—'}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold tracking-tight text-ink">
              {senLatest ? fmtInt(senLatest.consumption_mw) : '—'}
            </span>
            <span className="text-xs text-ink-muted">MW consum</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">
              Producție:{' '}
              <strong className="font-mono tabular-nums text-ink">
                {senLatest ? `${fmtInt(senLatest.production_mw)} MW` : '—'}
              </strong>
            </span>
            {senLatest && (
              <span
                className={`px-2 py-0.5 rounded-[2px] font-mono tabular-nums font-medium ${
                  isExporting ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'
                }`}
              >
                {isExporting ? 'Export' : 'Import'} {fmtInt(Math.abs(senLatest.balance_mw))} MW
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Main Content Grid: 8/12 PZU Curve + 4/12 Transelectrica SEN Mix */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: OPCOM PZU Interactive Chart */}
        <div className="lg:col-span-8 bg-surface border border-border rounded">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">
                Curba de preț OPCOM PZU — România (BZN RO)
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Prețul de Închidere a Pieței (PIP) și volumul tranzacționat pentru{' '}
                <span className="font-mono text-ink">{fmtShortDateRo(selectedDate || pzu?.delivery_date || '')}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Date selector */}
              {pzu && pzu.available_dates.length > 0 && (
                <select
                  aria-label="Ziua de livrare OPCOM"
                  value={selectedDate || pzu.delivery_date}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-canvas border border-border rounded-[2px] text-ink cursor-pointer"
                >
                  {pzu.available_dates.map((d) => (
                    <option key={d} value={d}>
                      {fmtShortDateRo(d)}
                    </option>
                  ))}
                </select>
              )}

              {/* Resolution toggle */}
              <div className="inline-flex rounded-[2px] border border-border bg-canvas p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => onResolutionChange('15m')}
                  className={`px-2.5 py-1 rounded-[2px] font-medium cursor-pointer ${
                    resolution === '15m' ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  15 min
                </button>
                <button
                  type="button"
                  onClick={() => onResolutionChange('60m')}
                  className={`px-2.5 py-1 rounded-[2px] font-medium cursor-pointer ${
                    resolution === '60m' ? 'bg-primary text-white' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Orar
                </button>
              </div>

              {/* Compare yesterday toggle */}
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted px-2 py-1 select-none cursor-pointer">
                <input
                  type="checkbox"
                  checked={showYesterday}
                  onChange={(e) => setShowYesterday(e.target.checked)}
                  className="accent-primary"
                />
                <span>Compară ieri</span>
              </label>

              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[2px] border border-border bg-surface text-xs font-medium text-ink hover:bg-canvas disabled:opacity-50 cursor-pointer"
                title="Reîmprospătează datele de la OPCOM și Transelectrica"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Actualizează</span>
              </button>
            </div>
          </div>

          <div className="p-4">
            <div ref={chartContainerRef} className="w-full h-[380px]" />
          </div>

          {/* Audit & Source Footer */}
          <div className="px-5 py-2.5 bg-canvas/70 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <div className="flex items-center gap-3 flex-wrap">
              <span>
                Sursă:{' '}
                <a
                  href={pzu?.source.url || 'https://www.opcom.ro'}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline inline-flex items-center gap-1 font-medium"
                >
                  {pzu?.source.name || 'OPCOM'}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </span>
              {pzu?.source.content_hash && (
                <span className="font-mono bg-surface border border-border px-1.5 py-0.5 rounded-[2px]">
                  SHA-256: {shortHash(pzu.source.content_hash)}
                </span>
              )}
            </div>
            <span className="font-mono tabular-nums">
              Colectat: {pzu?.source.fetched_at ? new Date(pzu.source.fetched_at).toLocaleString('ro-RO') : '—'}
            </span>
          </div>
        </div>

        {/* Right: Transelectrica Live Generation Mix + Cross-Border */}
        <div className="lg:col-span-4 bg-surface border border-border rounded divide-y divide-border">
          <div className="px-5 py-3.5 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Mix producție SEN (live)</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Transelectrica SCADA · actualizare automată la 20s
              </p>
            </div>
            <a
              href="https://www.transelectrica.ro/ro/web/tel/sistemul-energetic-national"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-primary hover:underline inline-flex items-center gap-1"
            >
              Sursă
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {/* Generation bars */}
          <div className="p-5 space-y-3">
            {generationMix.length === 0 ? (
              <p className="text-xs text-ink-muted">Se colectează telemetria live Transelectrica...</p>
            ) : (
              generationMix.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-ink font-medium">
                      <span
                        className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}
                    </span>
                    <span className="font-mono tabular-nums text-ink">
                      <strong>{fmtInt(item.mw)}</strong> MW
                      <span className="text-ink-subtle ml-1.5">({fmtNum(item.pct, 1)}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-surface-subtle rounded-[1px] overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(0, item.pct))}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Cross-border flows */}
          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-ink">Schimburi transfrontaliere</h3>
              <span className="text-[11px] text-ink-subtle">(-) export / (+) import</span>
            </div>
            <div className="space-y-2">
              {crossBorderEntries.map(([country, mw]) => {
                const exp = mw < 0;
                return (
                  <div
                    key={country}
                    className="flex items-center justify-between py-1.5 px-2.5 rounded-[2px] bg-canvas border border-border/70 text-xs"
                  >
                    <span className="font-medium text-ink">{country}</span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[11px] font-medium ${
                          mw === 0 ? 'text-ink-subtle' : exp ? 'text-positive' : 'text-negative'
                        }`}
                      >
                        {mw === 0 ? 'Neutru' : exp ? 'Export' : 'Import'}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-ink min-w-[82px] text-right whitespace-nowrap">
                        {mw > 0 ? `+${fmtInt(mw)}` : fmtInt(mw)} MW
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
