import * as echarts from 'echarts';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Droplets,
  ExternalLink,
  Flame,
  Lightbulb,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  Currency,
  OffersResponse,
  PzuResponse,
  SenResponse,
  TabId,
  WaterResponse,
} from '../types/api';
import { getCountyLabel, getZoneForCounty } from '../utils/counties';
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
  water: WaterResponse | null;
  selectedCounty: string;
  expertMode: boolean;
  currency: Currency;
  resolution: '15m' | '60m';
  selectedDate: string;
  onResolutionChange: (res: '15m' | '60m') => void;
  onDateChange: (date: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onNavigate: (tab: TabId, presetUtility?: 'electricitate' | 'gaze') => void;
}

const GENERATION_META: Array<{
  key: keyof NonNullable<SenResponse['latest']>;
  label: string;
  simpleLabel: string;
  color: string;
}> = [
  { key: 'gas_mw', label: 'Hidrocarburi / Gaz', simpleLabel: 'Gaze naturale', color: '#D97706' },
  { key: 'nuclear_mw', label: 'Nuclear (Cernavodă)', simpleLabel: 'Centrala nucleară', color: '#6D28D9' },
  { key: 'hydro_mw', label: 'Hidro', simpleLabel: 'Apă (hidrocentrale)', color: '#0284C7' },
  { key: 'wind_mw', label: 'Eolian', simpleLabel: 'Vânt (eoliene)', color: '#0A7B75' },
  { key: 'coal_mw', label: 'Cărbune', simpleLabel: 'Cărbune', color: '#475569' },
  { key: 'solar_mw', label: 'Fotovoltaic', simpleLabel: 'Soare (panouri solare)', color: '#CA8A04' },
  { key: 'biomass_mw', label: 'Biomasă', simpleLabel: 'Biomasă', color: '#15803D' },
  { key: 'storage_mw', label: 'Stocare / Baterii', simpleLabel: 'Baterii de stocare', color: '#1459E6' },
];

export function LiveMarketView({
  pzu,
  sen,
  water,
  selectedCounty,
  expertMode,
  currency,
  resolution,
  selectedDate,
  onResolutionChange,
  onDateChange,
  onRefresh,
  refreshing,
  onNavigate,
}: LiveMarketViewProps) {
  const [showYesterday, setShowYesterday] = useState(true);
  const [countyElec, setCountyElec] = useState<OffersResponse | null>(null);
  const [countyGas, setCountyGas] = useState<OffersResponse | null>(null);

  const simpleChartRef = useRef<HTMLDivElement | null>(null);
  const simpleInstanceRef = useRef<echarts.ECharts | null>(null);
  const expertChartRef = useRef<HTMLDivElement | null>(null);
  const expertInstanceRef = useRef<echarts.ECharts | null>(null);

  const fx = pzu?.fx_eur_ron || 5.3487;
  const countyLabel = getCountyLabel(selectedCounty);
  const zoneId = getZoneForCounty(selectedCounty);

  // Încărcăm rapid cea mai ieftină ofertă de curent și gaze pentru județul utilizatorului (apartament 2 camere: 220 kWh curent, 1200 kWh gaze iarna)
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/offers?utility=electricitate&client_type=casnic&zone=${zoneId}&consumption=220&include_vat=true`).then(
        (r) => r.json() as Promise<OffersResponse>,
      ),
      fetch(`/api/offers?utility=gaze&client_type=casnic&zone=${zoneId}&consumption=1200&include_vat=true`).then(
        (r) => r.json() as Promise<OffersResponse>,
      ),
    ]).then(([elec, gas]) => {
      if (!cancelled) {
        setCountyElec(elec);
        setCountyGas(gas);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [zoneId]);

  const hourlyBars = useMemo(() => {
    if (!pzu || pzu.intervals.length === 0) return [];
    // Grupăm întotdeauna pe 24 de ore clare (00:00 .. 23:00) pentru graficul prietenos
    const byHour = new Map<number, number[]>();
    for (const row of pzu.intervals) {
      const h = Number(row.ts.slice(11, 13));
      if (!byHour.has(h)) byHour.set(h, []);
      byHour.get(h)!.push(row.price_ron_mwh / 1000);
    }
    const baseKwh = (pzu.summary.base_ron_mwh || 1500) / 1000;
    return Array.from({ length: 24 }, (_, h) => {
      const vals = byHour.get(h) ?? [];
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      let level: 'cheap' | 'normal' | 'peak' = 'normal';
      if (avg <= baseKwh * 0.9) level = 'cheap';
      else if (avg >= baseKwh * 1.12) level = 'peak';
      return { hour: h, label: `${String(h).padStart(2, '0')}:00`, priceKwh: Number(avg.toFixed(2)), level };
    });
  }, [pzu]);

  // Graficul simplu (bare colorate semafor pe 24 de ore în lei/kWh)
  useEffect(() => {
    if (expertMode || !simpleChartRef.current) return;
    if (!simpleInstanceRef.current) {
      simpleInstanceRef.current = echarts.init(simpleChartRef.current);
    }
    const chart = simpleInstanceRef.current;
    if (hourlyBars.length === 0) return;

    const nowHour = pzu?.bucharest_time ? Number(pzu.bucharest_time.slice(0, 2)) : -1;
    const nowLabel = nowHour >= 0 ? `${String(nowHour).padStart(2, '0')}:00` : null;

    chart.setOption(
      {
        animationDuration: 280,
        grid: { top: 36, right: 20, bottom: 34, left: 54 },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: '#FFFFFF',
          borderColor: '#B8C5D6',
          borderWidth: 1,
          textStyle: { color: '#102033', fontFamily: 'Plus Jakarta Sans', fontSize: 14 },
          formatter: (params: Array<{ name: string; value: number }>) => {
            const p = params[0];
            if (!p) return '';
            const bar = hourlyBars.find((b) => b.label === p.name);
            const tag =
              bar?.level === 'cheap'
                ? '<span style="color:#127A48;font-weight:700">Oră ieftină</span>'
                : bar?.level === 'peak'
                  ? '<span style="color:#C81E1E;font-weight:700">Oră de vârf (scump)</span>'
                  : '<span style="color:#B45309;font-weight:700">Preț obișnuit</span>';
            return `<div style="font-weight:700;margin-bottom:4px">Ora ${p.name}</div><div>Preț bursă: <strong>${fmtNum(
              p.value,
              2,
            )} lei/kWh</strong></div><div style="margin-top:3px">${tag}</div>`;
          },
        },
        xAxis: {
          type: 'category',
          data: hourlyBars.map((b) => b.label),
          axisLine: { lineStyle: { color: '#DCE4EE' } },
          axisLabel: { color: '#44576D', fontSize: 12, interval: 2 },
        },
        yAxis: {
          type: 'value',
          name: 'lei/kWh',
          nameGap: 12,
          nameTextStyle: { color: '#66798F', fontSize: 12 },
          splitLine: { lineStyle: { color: '#EEF2F7' } },
          axisLabel: { color: '#44576D', fontSize: 12 },
        },
        series: [
          {
            type: 'bar',
            barMaxWidth: 26,
            data: hourlyBars.map((b) => ({
              value: b.priceKwh,
              itemStyle: {
                borderRadius: [6, 6, 0, 0],
                color:
                  b.level === 'cheap'
                    ? '#16A34A'
                    : b.level === 'peak'
                      ? '#DC2626'
                      : '#F59E0B',
                opacity: b.hour === nowHour ? 1 : 0.85,
                borderColor: b.hour === nowHour ? '#102033' : 'transparent',
                borderWidth: b.hour === nowHour ? 2 : 0,
              },
            })),
            markLine: nowLabel
              ? {
                  silent: true,
                  symbol: 'none',
                  data: [
                    {
                      xAxis: nowLabel,
                      lineStyle: { color: '#102033', width: 2, type: 'dashed' },
                      label: {
                        formatter: `Acum (${pzu?.bucharest_time})`,
                        color: '#102033',
                        fontWeight: 700,
                        fontSize: 12,
                        backgroundColor: '#FFFFFF',
                        padding: [2, 6],
                        borderRadius: 4,
                      },
                    },
                  ],
                }
              : undefined,
          },
        ],
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [expertMode, hourlyBars, pzu]);

  // Graficul avansat (OPCOM PT15M / Orar + volum MW + comparație ieri)
  useEffect(() => {
    if (!expertMode || !expertChartRef.current) return;
    if (!expertInstanceRef.current) {
      expertInstanceRef.current = echarts.init(expertChartRef.current);
    }
    const chart = expertInstanceRef.current;
    if (!pzu || pzu.intervals.length === 0) {
      chart.clear();
      return;
    }

    const unitLabel = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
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
        lineStyle: { color: '#44576D', type: 'dashed', width: 1.2 },
        label: { formatter: `Medie zi: ${fmtNum(avgVal, 2)}`, position: 'insideEndTop', color: '#44576D', fontSize: 11 },
      },
    ];
    if (currentLabel) {
      markLineData.push({
        xAxis: currentLabel,
        lineStyle: { color: '#C81E1E', type: 'solid', width: 1.5 },
        label: { formatter: `Acum (${pzu.bucharest_time})`, position: 'insideEndTop', color: '#C81E1E', fontSize: 11, fontWeight: 600 },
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
        data: prices,
        lineStyle: { color: '#1459E6', width: 2.2 },
        itemStyle: { color: '#1459E6' },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(20, 89, 230, 0.16)' },
            { offset: 1, color: 'rgba(20, 89, 230, 0.01)' },
          ]),
        },
        markLine: { silent: true, symbol: 'none', data: markLineData as never },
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
        animationDuration: 280,
        grid: { top: 52, right: 58, bottom: 32, left: 66 },
        tooltip: { trigger: 'axis', backgroundColor: '#FFFFFF', borderColor: '#B8C5D6', borderWidth: 1, textStyle: { color: '#102033', fontSize: 12 } },
        legend: { top: 0, left: 0, textStyle: { color: '#44576D', fontSize: 12 } },
        xAxis: {
          type: 'category',
          data: labels,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#DCE4EE' } },
          axisLabel: { color: '#44576D', fontFamily: 'IBM Plex Mono', fontSize: 11, interval: resolution === '15m' ? 7 : 1 },
        },
        yAxis: [
          { type: 'value', name: unitLabel, nameGap: 14, nameTextStyle: { color: '#66798F', fontSize: 11 }, splitLine: { lineStyle: { color: '#EEF2F7' } }, axisLabel: { color: '#44576D', fontFamily: 'IBM Plex Mono', fontSize: 11 } },
          { type: 'value', name: 'MW', nameGap: 14, nameTextStyle: { color: '#66798F', fontSize: 11 }, splitLine: { show: false }, axisLabel: { color: '#66798F', fontFamily: 'IBM Plex Mono', fontSize: 11 } },
        ],
        series,
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [expertMode, pzu, currency, fx, resolution, showYesterday]);

  useEffect(() => {
    return () => {
      simpleInstanceRef.current?.dispose();
      simpleInstanceRef.current = null;
      expertInstanceRef.current?.dispose();
      expertInstanceRef.current = null;
    };
  }, [expertMode]);

  const generationMix = useMemo(() => {
    const latest = sen?.latest;
    if (!latest) return [];
    const totalPositive = GENERATION_META.reduce((s, item) => s + Math.max(0, Number(latest[item.key]) || 0), 0);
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
  const isCheapNow = deltaAvg <= -5;
  const isExpensiveNow = deltaAvg >= 10;
  const senLatest = sen?.latest;
  const isExporting = (senLatest?.balance_mw ?? 0) < 0;

  const countyWater = water?.by_county[selectedCounty] ?? null;
  const cheapestElec = countyElec?.offers[0] ?? null;
  const cheapestGas = countyGas?.offers[0] ?? null;

  // ===========================================================================
  // MOD SIMPLU (IMPLICIT — PE ÎNȚELESUL TUTUROR, ZERO JARGON)
  // ===========================================================================
  if (!expertMode) {
    const statusBadge = isCheapNow
      ? { bg: 'bg-positive-soft text-positive border-positive/25', dot: 'bg-positive', title: 'Acum curentul este ieftin', desc: `Este cu ${fmtNum(Math.abs(deltaAvg), 0)}% sub media de azi. Moment bun pentru electrocasnice.` }
      : isExpensiveNow
        ? { bg: 'bg-negative-soft text-negative border-negative/25', dot: 'bg-negative', title: 'Acum este oră de vârf (scump)', desc: `Prețul pe bursă este cu ${fmtNum(deltaAvg, 0)}% peste media zilei. Dacă poți, amână consumul mare.` }
        : { bg: 'bg-warning-soft text-warning border-warning/25', dot: 'bg-warning', title: 'Preț obișnuit la această oră', desc: `Prețul de acum este aproape de media zilei (${fmtNum((pzu?.summary.base_ron_mwh ?? 0) / 1000, 2)} lei/kWh pe bursă).` };

    return (
      <div className="space-y-6">
        {/* 1. Verdictul clar al zilei */}
        <section className="bg-surface border border-border rounded-2xl p-6 sm:p-7 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-sm font-bold ${statusBadge.bg}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${statusBadge.dot}`} />
                <span>{statusBadge.title}</span>
              </div>

              <h1 className="text-2xl sm:text-[28px] font-bold text-ink tracking-tight leading-snug">
                Prețul curentului azi în România — actualizat la ora {pzu?.bucharest_time || '—'}
              </h1>

              <p className="text-[15px] sm:text-base text-ink-muted leading-relaxed">
                {statusBadge.desc}
              </p>
            </div>

            {/* Big clear number in lei/kWh */}
            <div className="bg-canvas border border-border rounded-2xl p-5 sm:min-w-[270px] shrink-0">
              <div className="text-sm text-ink-muted font-medium">Preț curent pe bursă acum</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-4xl font-bold tabular-nums text-ink">
                  {pzu ? fmtNum(pzu.summary.current_ron_kwh, 2) : '—'}
                </span>
                <span className="text-base font-semibold text-ink-muted">lei / kWh</span>
              </div>
              <div className="mt-3 pt-3 border-t border-border space-y-1.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-positive font-semibold">Cel mai ieftin azi:</span>
                  <span className="tabular-nums font-bold text-ink">
                    {pzu?.summary.min_interval
                      ? `${fmtNum(pzu.summary.min_interval.price_ron_mwh / 1000, 2)} lei (${pzu.summary.min_interval.ts.slice(11, 16)})`
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-negative font-semibold">Cel mai scump azi:</span>
                  <span className="tabular-nums font-bold text-ink">
                    {pzu?.summary.max_interval
                      ? `${fmtNum(pzu.summary.max_interval.price_ron_mwh / 1000, 2)} lei (${pzu.summary.max_interval.ts.slice(11, 16)})`
                      : '—'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. 3 Carduri simple pentru județul tău */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-ink">
              Pe scurt, pentru județul {countyLabel}
            </h2>
            <span className="text-sm text-ink-muted hidden sm:inline">
              Toate prețurile includ TVA, exact ca pe factură
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Electricitate */}
            <div className="bg-surface border border-border rounded-2xl p-6 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-base text-ink">Curent electric</div>
                    <div className="text-xs text-ink-muted">Cea mai mică ofertă acum</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tabular-nums text-ink">
                      {cheapestElec ? fmtNum(cheapestElec.estimate.effective_price_per_kwh, 2) : '—'}
                    </span>
                    <span className="text-sm font-semibold text-ink-muted">lei / kWh</span>
                  </div>
                  <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
                    <strong>{cheapestElec?.provider_name || 'Hidroelectrica'}</strong> — aprox.{' '}
                    <strong className="text-ink tabular-nums">
                      {cheapestElec ? `${fmtNum(cheapestElec.estimate.estimated_monthly_bill_ron, 0)} lei/lună` : '—'}
                    </strong>{' '}
                    pentru un apartament de 2 camere.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('offers', 'electricitate')}
                className="w-full py-3 px-4 rounded-xl bg-primary text-white font-semibold text-[15px] hover:bg-primary/90 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Calculează factura ta</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Gaze naturale */}
            <div className="bg-surface border border-border rounded-2xl p-6 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-gas-soft text-gas flex items-center justify-center">
                    <Flame className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-base text-ink">Gaze naturale</div>
                    <div className="text-xs text-positive font-semibold">Preț protejat prin lege</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tabular-nums text-ink">
                      {cheapestGas ? fmtNum(cheapestGas.estimate.effective_price_per_kwh, 2) : '—'}
                    </span>
                    <span className="text-sm font-semibold text-ink-muted">lei / kWh</span>
                  </div>
                  <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
                    <strong>{cheapestGas?.provider_name || 'Nova / Engie'}</strong> — aprox.{' '}
                    <strong className="text-ink tabular-nums">
                      {cheapestGas ? `${fmtNum(cheapestGas.estimate.estimated_monthly_bill_ron, 0)} lei/lună` : '—'}
                    </strong>{' '}
                    într-o lună de iarnă (1.200 kWh).
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('offers', 'gaze')}
                className="w-full py-3 px-4 rounded-xl bg-gas text-white font-semibold text-[15px] hover:bg-gas/90 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Compară ofertele la gaze</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Apă și canalizare */}
            <div className="bg-surface border border-border rounded-2xl p-6 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-water-soft text-water flex items-center justify-center">
                    <Droplets className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-base text-ink">Apă și canalizare</div>
                    <div className="text-xs text-ink-muted truncate max-w-[200px]">
                      {countyWater?.name || `Județul ${countyLabel}`}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold tabular-nums text-ink">
                      {countyWater ? fmtNum(countyWater.total_with_vat, 2) : '—'}
                    </span>
                    <span className="text-sm font-semibold text-ink-muted">lei / m³</span>
                  </div>
                  <p className="text-sm text-ink-muted mt-1.5 leading-relaxed">
                    Apă + canalizare cu TVA inclus — aprox.{' '}
                    <strong className="text-ink tabular-nums">
                      {countyWater ? `${fmtNum(countyWater.total_with_vat * 8, 0)} lei/lună` : '—'}
                    </strong>{' '}
                    pentru 2 persoane (8 m³).
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('water')}
                className="w-full py-3 px-4 rounded-xl bg-water text-white font-semibold text-[15px] hover:bg-water/90 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Vezi prețul apei în țară</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Graficul simplu pe ore — semafor */}
        <section className="bg-surface border border-border rounded-2xl p-6 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
            <div>
              <h2 className="text-xl font-bold text-ink flex items-center gap-2">
                <Clock className="w-5 h-5 text-primary" />
                La ce ore este mai ieftin curentul azi?
              </h2>
              <p className="text-sm text-ink-muted mt-1">
                Barele <strong className="text-positive">verzi</strong> arată orele cele mai ieftine pe bursă, iar cele{' '}
                <strong className="text-negative">roșii</strong> arată orele scumpe de vârf.
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="inline-flex items-center gap-1.5 text-positive">
                <span className="w-3 h-3 rounded-sm bg-[#16A34A]" /> Ieftin
              </span>
              <span className="inline-flex items-center gap-1.5 text-warning">
                <span className="w-3 h-3 rounded-sm bg-[#F59E0B]" /> Obișnuit
              </span>
              <span className="inline-flex items-center gap-1.5 text-negative">
                <span className="w-3 h-3 rounded-sm bg-[#DC2626]" /> Scump
              </span>
            </div>
          </div>

          <div ref={simpleChartRef} className="w-full h-[310px]" />

          <div className="mt-3 p-3.5 rounded-xl bg-canvas border border-border/80 flex items-start gap-2.5 text-sm text-ink-muted">
            <Lightbulb className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <span>
              <strong className="text-ink">De reținut:</strong> Dacă ai contract cu preț fix la furnizor, plătești același tarif
              la orice oră. Prețul de pe bursă contează direct dacă ai tarif dinamic sau dacă urmărești tendința pieței înainte
              să alegi o ofertă nouă.
            </span>
          </div>
        </section>

        {/* 4. De unde vine curentul României chiar acum — pe înțelesul tuturor */}
        {senLatest && (
          <section className="bg-surface border border-border rounded-2xl p-6 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-bold text-ink">De unde vine curentul României chiar acum</h2>
                <p className="text-sm text-ink-muted mt-0.5">
                  {isExporting
                    ? `România produce acum mai mult curent decât consumă — exportăm ${fmtInt(Math.abs(senLatest.balance_mw))} MW către vecini.`
                    : `România consumă acum mai mult decât produce — importăm ${fmtInt(Math.abs(senLatest.balance_mw))} MW din țările vecine.`}
                </p>
              </div>
              <span
                className={`px-3.5 py-1.5 rounded-full text-sm font-bold ${
                  isExporting ? 'bg-positive-soft text-positive' : 'bg-warning-soft text-warning'
                }`}
              >
                {isExporting ? 'Producție suficientă (Export)' : 'Consum ridicat (Import)'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {generationMix
                .filter((g) => g.mw > 0)
                .slice(0, 4)
                .map((item) => (
                  <div key={item.key} className="p-4 rounded-xl bg-canvas border border-border/80">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                      <span>{item.simpleLabel}</span>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="text-2xl font-bold tabular-nums text-ink">{fmtNum(item.pct, 0)}%</span>
                      <span className="text-xs text-ink-subtle tabular-nums">{fmtInt(item.mw)} MW</span>
                    </div>
                    <div className="mt-2 h-2 bg-surface-subtle rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, item.pct)}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // ===========================================================================
  // MOD AVANSAT (DISPECERAT COMPLET OPCOM PZU + ENTSO-E + TRANSELECTRICA SCADA)
  // ===========================================================================
  const unitLabel = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
  const kwhUnitLabel = currency === 'EUR' ? 'EUR/kWh' : 'lei/kWh';
  const isCheaperNow = deltaAvg <= 0;

  return (
    <div className="space-y-5">
      <section className="bg-surface border border-border rounded-xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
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
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono tabular-nums font-medium ${
                isCheaperNow ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'
              }`}
            >
              {isCheaperNow ? <ArrowDownRight className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
              {fmtSignedPct(deltaAvg)} vs media zilei
            </span>
            <span className="text-xs font-mono tabular-nums text-ink-subtle">
              {pzu ? `${fmtNum(convertCurrency(pzu.summary.current_ron_kwh, currency, fx), 4)} ${kwhUnitLabel}` : ''}
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Medie zilnică ROPEX_DAM Base</span>
            {pzu?.summary.base_vs_yesterday_pct != null && (
              <span className={`font-mono tabular-nums font-medium ${pzu.summary.base_vs_yesterday_pct <= 0 ? 'text-positive' : 'text-negative'}`}>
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
          <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-ink-muted">
            <div>Vârf: <span className="font-mono tabular-nums text-ink font-medium">{pzu?.summary.peak_ron_mwh ? fmtNum(convertCurrency(pzu.summary.peak_ron_mwh, currency, fx), 0) : '—'}</span></div>
            <div>Gol: <span className="font-mono tabular-nums text-ink font-medium">{pzu?.summary.off_peak_ron_mwh ? fmtNum(convertCurrency(pzu.summary.off_peak_ron_mwh, currency, fx), 0) : '—'}</span></div>
          </div>
          {pzu?.summary.entsoe_avg_eur_mwh != null && (
            <div className="mt-1.5 text-[11px] text-ink-subtle font-mono tabular-nums">
              ENTSO-E BZN RO: {fmtNum(pzu.summary.entsoe_avg_eur_mwh, 2)} EUR/MWh
            </div>
          )}
        </div>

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
                {pzu?.summary.min_interval ? `${fmtNum(convertCurrency(pzu.summary.min_interval.price_ron_mwh, currency, fx), 2)} ${unitLabel} (${pzu.summary.min_interval.ts.slice(11, 16)})` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-negative font-medium">Maxim zilnic</span>
              <span className="font-mono tabular-nums text-ink font-semibold">
                {pzu?.summary.max_interval ? `${fmtNum(convertCurrency(pzu.summary.max_interval.price_ron_mwh, currency, fx), 2)} ${unitLabel} (${pzu.summary.max_interval.ts.slice(11, 16)})` : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Sistemul Energetic Național (SEN)</span>
            <span className="font-mono text-[11px] text-ink-subtle">{senLatest ? senLatest.grid_timestamp.slice(11) : '—'}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold tracking-tight text-ink">
              {senLatest ? fmtInt(senLatest.consumption_mw) : '—'}
            </span>
            <span className="text-xs text-ink-muted">MW consum</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">
              Producție: <strong className="font-mono tabular-nums text-ink">{senLatest ? `${fmtInt(senLatest.production_mw)} MW` : '—'}</strong>
            </span>
            {senLatest && (
              <span className={`px-2 py-0.5 rounded font-mono tabular-nums font-medium ${isExporting ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative'}`}>
                {isExporting ? 'Export' : 'Import'} {fmtInt(Math.abs(senLatest.balance_mw))} MW
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-surface border border-border rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Curba de preț OPCOM PZU — România (BZN RO)</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                PIP și volum tranzacționat pentru <span className="font-mono text-ink">{fmtShortDateRo(selectedDate || pzu?.delivery_date || '')}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pzu && pzu.available_dates.length > 0 && (
                <select
                  aria-label="Ziua de livrare OPCOM"
                  value={selectedDate || pzu.delivery_date}
                  onChange={(e) => onDateChange(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono bg-canvas border border-border rounded-lg text-ink cursor-pointer"
                >
                  {pzu.available_dates.map((d) => (
                    <option key={d} value={d}>{fmtShortDateRo(d)}</option>
                  ))}
                </select>
              )}
              <div className="inline-flex rounded-lg border border-border bg-canvas p-0.5 text-xs">
                <button type="button" onClick={() => onResolutionChange('15m')} className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${resolution === '15m' ? 'bg-primary text-white' : 'text-ink-muted'}`}>15 min</button>
                <button type="button" onClick={() => onResolutionChange('60m')} className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${resolution === '60m' ? 'bg-primary text-white' : 'text-ink-muted'}`}>Orar</button>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted px-2 cursor-pointer">
                <input type="checkbox" checked={showYesterday} onChange={(e) => setShowYesterday(e.target.checked)} className="accent-primary" />
                <span>Compară ieri</span>
              </label>
              <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-ink hover:bg-canvas cursor-pointer">
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Actualizează
              </button>
            </div>
          </div>
          <div className="p-4">
            <div ref={expertChartRef} className="w-full h-[380px]" />
          </div>
          <div className="px-5 py-2.5 bg-canvas/70 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <div className="flex items-center gap-3">
              <a href={pzu?.source.url || 'https://www.opcom.ro'} target="_blank" rel="noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 font-medium">
                {pzu?.source.name || 'OPCOM'} <ExternalLink className="w-3 h-3" />
              </a>
              {pzu?.source.content_hash && (
                <span className="font-mono bg-surface border border-border px-1.5 py-0.5 rounded">SHA-256: {shortHash(pzu.source.content_hash)}</span>
              )}
            </div>
            <span className="font-mono tabular-nums">Colectat: {pzu?.source.fetched_at ? new Date(pzu.source.fetched_at).toLocaleString('ro-RO') : '—'}</span>
          </div>
        </div>

        <div className="lg:col-span-4 bg-surface border border-border rounded-xl divide-y divide-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Mix producție SEN (live)</h2>
              <p className="text-xs text-ink-muted mt-0.5">Transelectrica SCADA · la 20s</p>
            </div>
            <a href="https://www.transelectrica.ro/ro/web/tel/sistemul-energetic-national" target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">
              Sursă <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="p-5 space-y-3">
            {generationMix.map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-ink font-medium">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                  <span className="font-mono tabular-nums text-ink">
                    <strong>{fmtInt(item.mw)}</strong> MW <span className="text-ink-subtle">({fmtNum(item.pct, 1)}%)</span>
                  </span>
                </div>
                <div className="w-full h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                  <div className="h-full" style={{ width: `${Math.min(100, Math.max(0, item.pct))}%`, backgroundColor: item.color }} />
                </div>
              </div>
            ))}
          </div>
          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-ink">Schimburi transfrontaliere</h3>
              <span className="text-[11px] text-ink-subtle">(-) export / (+) import</span>
            </div>
            <div className="space-y-2">
              {crossBorderEntries.map(([country, mw]) => (
                <div key={country} className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-canvas border border-border/70 text-xs">
                  <span className="font-medium text-ink">{country}</span>
                  <div className="flex items-center gap-2">
                    <span className={`text-[11px] font-medium ${mw === 0 ? 'text-ink-subtle' : mw < 0 ? 'text-positive' : 'text-negative'}`}>
                      {mw === 0 ? 'Neutru' : mw < 0 ? 'Export' : 'Import'}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-ink min-w-[82px] text-right whitespace-nowrap">
                      {mw > 0 ? `+${fmtInt(mw)}` : fmtInt(mw)} MW
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
