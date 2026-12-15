import * as echarts from 'echarts';
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  Currency,
  GasWholesaleResponse,
  OffersResponse,
  PzuResponse,
  SenResponse,
  TabId,
  WaterResponse,
} from '../types/api';
import { cn } from '../utils/cn';
import { apiUrl } from '../utils/api';
import { getCountyLabel, getZoneForCounty } from '../utils/counties';
import {
  convertCurrency,
  fmtInt,
  fmtNum,
  fmtShortDateRo,
  fmtSignedPct,
  shortHash,
} from '../utils/format';
import { getPublicShareLink } from '../utils/share';
import { resolveWaterOperator, type UserUtilityProfile } from '../utils/profile';
import { WhatsAppButton } from './WhatsAppButton';

interface LiveMarketViewProps {
  pzu: PzuResponse | null;
  gasWholesale: GasWholesaleResponse | null;
  sen: SenResponse | null;
  water: WaterResponse | null;
  selectedCounty: string;
  userProfile: UserUtilityProfile;
  onOpenProfileModal: () => void;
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
  { key: 'gas_mw', label: 'Hidrocarburi / Gaz', simpleLabel: 'Gaze naturale', color: '#B45309' },
  { key: 'nuclear_mw', label: 'Nuclear (Cernavodă)', simpleLabel: 'Centrala nucleară', color: '#5B21B6' },
  { key: 'hydro_mw', label: 'Hidro', simpleLabel: 'Hidrocentrale', color: '#0369A1' },
  { key: 'wind_mw', label: 'Eolian', simpleLabel: 'Eoliene (vânt)', color: '#0D6E6E' },
  { key: 'coal_mw', label: 'Cărbune', simpleLabel: 'Cărbune', color: '#475569' },
  { key: 'solar_mw', label: 'Fotovoltaic', simpleLabel: 'Panouri solare', color: '#A16207' },
  { key: 'biomass_mw', label: 'Biomasă', simpleLabel: 'Biomasă', color: '#136F42' },
  { key: 'storage_mw', label: 'Stocare / Baterii', simpleLabel: 'Stocare baterii', color: '#0F52BA' },
];

export function LiveMarketView({
  pzu,
  gasWholesale,
  sen,
  water,
  selectedCounty,
  userProfile,
  onOpenProfileModal,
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
  const [marketChartTab, setMarketChartTab] = useState<'electricity' | 'gas'>('electricity');
  const [countyElec, setCountyElec] = useState<OffersResponse | null>(null);
  const [countyGas, setCountyGas] = useState<OffersResponse | null>(null);

  const simpleChartRef = useRef<HTMLDivElement | null>(null);
  const simpleInstanceRef = useRef<echarts.ECharts | null>(null);
  const gasChartRef = useRef<HTMLDivElement | null>(null);
  const gasInstanceRef = useRef<echarts.ECharts | null>(null);
  const expertChartRef = useRef<HTMLDivElement | null>(null);
  const expertInstanceRef = useRef<echarts.ECharts | null>(null);

  const fx = pzu?.fx_eur_ron || gasWholesale?.fx_eur_ron || 5.3487;
  const countyLabel = getCountyLabel(selectedCounty);
  const zoneId = getZoneForCounty(selectedCounty);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(apiUrl(`/api/offers?utility=electricitate&client_type=casnic&zone=${zoneId}&consumption=220&include_vat=true`)).then(
        (r) => r.json() as Promise<OffersResponse>,
      ),
      fetch(apiUrl(`/api/offers?utility=gaze&client_type=casnic&zone=${zoneId}&consumption=1200&include_vat=true`)).then(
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

  // 1. Grafic simplu electricitate (24h, culori plate, fără gradiente)
  useEffect(() => {
    if (expertMode || marketChartTab !== 'electricity' || !simpleChartRef.current) return;
    const el = simpleChartRef.current;
    const chart = echarts.getInstanceByDom(el) ?? echarts.init(el);
    simpleInstanceRef.current = chart;
    if (hourlyBars.length === 0) return;

    const nowHour = pzu?.bucharest_time ? Number(pzu.bucharest_time.slice(0, 2)) : -1;
    const nowLabel = nowHour >= 0 ? `${String(nowHour).padStart(2, '0')}:00` : null;

    chart.setOption(
      {
        animation: false,
        grid: { top: 38, right: 16, bottom: 32, left: 52 },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: '#FFFFFF',
          borderColor: '#B8C2D0',
          borderWidth: 1,
          textStyle: { color: '#111827', fontFamily: 'Plus Jakarta Sans', fontSize: 13 },
          formatter: (params: Array<{ name: string; value: number }>) => {
            const p = params[0];
            if (!p) return '';
            const bar = hourlyBars.find((b) => b.label === p.name);
            const tag =
              bar?.level === 'cheap'
                ? '<span style="color:#136F42;font-weight:700">Oră ieftină</span>'
                : bar?.level === 'peak'
                  ? '<span style="color:#B91C1C;font-weight:700">Oră de vârf</span>'
                  : '<span style="color:#9A5B06;font-weight:700">Preț obișnuit</span>';
            return `<div style="font-weight:700;margin-bottom:3px">Ora ${p.name}</div><div>Preț bursă: <strong>${fmtNum(
              p.value,
              2,
            )} lei/kWh</strong></div><div style="margin-top:2px">${tag}</div>`;
          },
        },
        xAxis: {
          type: 'category',
          data: hourlyBars.map((b) => b.label),
          axisLine: { lineStyle: { color: '#DDE2E9' } },
          axisLabel: { color: '#4B5563', fontSize: 12, interval: 2 },
        },
        yAxis: {
          type: 'value',
          name: 'lei/kWh',
          nameGap: 12,
          nameTextStyle: { color: '#6B7280', fontSize: 11 },
          splitLine: { lineStyle: { color: '#EDF0F4' } },
          axisLabel: { color: '#4B5563', fontSize: 12 },
        },
        series: [
          {
            type: 'bar',
            barMaxWidth: 24,
            data: hourlyBars.map((b) => ({
              value: b.priceKwh,
              itemStyle: {
                borderRadius: [4, 4, 0, 0],
                color: b.level === 'cheap' ? '#15803D' : b.level === 'peak' ? '#B91C1C' : '#D97706',
                opacity: b.hour === nowHour ? 1 : 0.82,
                borderColor: b.hour === nowHour ? '#111827' : 'transparent',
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
                      lineStyle: { color: '#111827', width: 1.5, type: 'dashed' },
                      label: {
                        formatter: `Acum (${pzu?.bucharest_time})`,
                        color: '#111827',
                        fontWeight: 700,
                        fontSize: 11,
                        backgroundColor: '#FFFFFF',
                        padding: [2, 6],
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
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, [expertMode, marketChartTab, hourlyBars, pzu]);

  // 2. Grafic Gaze Angro (BRM România Spot + TTF Europa vs Plafon OUG 12/2026)
  useEffect(() => {
    if ((!expertMode && marketChartTab !== 'gas') || !gasChartRef.current) return;
    const el = gasChartRef.current;
    const chart = echarts.getInstanceByDom(el) ?? echarts.init(el);
    gasInstanceRef.current = chart;

    const brm = gasWholesale?.history_brm ?? [];
    const ttf = gasWholesale?.history_ttf ?? [];
    if (brm.length === 0 && ttf.length === 0) return;

    const allDates = Array.from(new Set([...brm.map((x) => x.delivery_date), ...ttf.map((x) => x.delivery_date)])).sort();
    const brmMap = new Map(brm.map((x) => [x.delivery_date, x]));
    const ttfMap = new Map(ttf.map((x) => [x.delivery_date, x]));

    const unit = expertMode ? (currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh') : 'lei/kWh';
    const conv = (ronMwh: number | undefined | null) => {
      if (ronMwh == null) return null;
      if (!expertMode) return Number((ronMwh / 1000).toFixed(3));
      return Number(convertCurrency(ronMwh, currency, fx).toFixed(2));
    };

    const capVal = !expertMode
      ? 0.31
      : Number(convertCurrency(310, currency, fx).toFixed(2));

    chart.setOption(
      {
        animation: false,
        grid: { top: 48, right: 20, bottom: 32, left: 60 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#FFFFFF',
          borderColor: '#B8C2D0',
          borderWidth: 1,
          textStyle: { color: '#111827', fontSize: 13 },
        },
        legend: { top: 0, left: 0, textStyle: { color: '#4B5563', fontSize: 12 } },
        xAxis: {
          type: 'category',
          data: allDates.map(fmtShortDateRo),
          axisLine: { lineStyle: { color: '#DDE2E9' } },
          axisLabel: { color: '#4B5563', fontSize: 11 },
        },
        yAxis: {
          type: 'value',
          name: unit,
          nameGap: 14,
          nameTextStyle: { color: '#6B7280', fontSize: 11 },
          splitLine: { lineStyle: { color: '#EDF0F4' } },
          axisLabel: { color: '#4B5563', fontSize: 11 },
        },
        series: [
          {
            name: 'Bursa Română (BRM Gaze Spot)',
            type: 'line',
            connectNulls: true,
            symbolSize: 6,
            data: allDates.map((d) => conv(brmMap.get(d)?.price_ron_mwh)),
            lineStyle: { color: '#B45309', width: 2.5 },
            itemStyle: { color: '#B45309' },
            markLine: {
              silent: true,
              symbol: 'none',
              data: [
                {
                  yAxis: capVal,
                  lineStyle: { color: '#136F42', type: 'dashed', width: 1.5 },
                  label: {
                    formatter: `Plafon legal populație (${fmtNum(capVal, expertMode ? 0 : 2)} ${unit})`,
                    position: 'insideEndTop',
                    color: '#136F42',
                    fontSize: 11,
                    fontWeight: 600,
                  },
                },
              ],
            },
          },
          {
            name: 'Reper european (TTF)',
            type: 'line',
            connectNulls: true,
            symbolSize: 5,
            data: allDates.map((d) => conv(ttfMap.get(d)?.price_ron_mwh)),
            lineStyle: { color: '#4B5563', width: 1.8, type: 'dashed' },
            itemStyle: { color: '#4B5563' },
          },
        ],
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [expertMode, marketChartTab, gasWholesale, currency, fx]);

  // 3. Grafic avansat OPCOM PZU (flat translucent fill, ZERO gradient)
  useEffect(() => {
    if (!expertMode || !expertChartRef.current) return;
    const el = expertChartRef.current;
    const chart = echarts.getInstanceByDom(el) ?? echarts.init(el);
    expertInstanceRef.current = chart;
    if (!pzu || pzu.intervals.length === 0) return;

    const unitLabel = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
    const labels = pzu.intervals.map((row) => row.ts.slice(11, 16));
    const prices = pzu.intervals.map((row) => Number(convertCurrency(row.price_ron_mwh, currency, fx).toFixed(2)));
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
        lineStyle: { color: '#4B5563', type: 'dashed', width: 1.2 },
        label: { formatter: `Medie zi: ${fmtNum(avgVal, 2)}`, position: 'insideEndTop', color: '#4B5563', fontSize: 11 },
      },
    ];
    if (currentLabel) {
      markLineData.push({
        xAxis: currentLabel,
        lineStyle: { color: '#B91C1C', type: 'solid', width: 1.5 },
        label: { formatter: `Acum (${pzu.bucharest_time})`, position: 'insideEndTop', color: '#B91C1C', fontSize: 11, fontWeight: 600 },
      });
    }

    const series: echarts.SeriesOption[] = [
      {
        name: 'Volum tranzacționat (MW)',
        type: 'bar',
        yAxisIndex: 1,
        data: volumes,
        barMaxWidth: resolution === '15m' ? 5 : 16,
        itemStyle: { color: 'rgba(148, 163, 184, 0.25)' },
        z: 1,
      },
      {
        name: `PZU ${fmtShortDateRo(pzu.delivery_date)} (${unitLabel})`,
        type: 'line',
        yAxisIndex: 0,
        step: resolution === '15m' ? 'end' : undefined,
        showSymbol: resolution === '60m',
        data: prices,
        lineStyle: { color: '#0F52BA', width: 2.2 },
        itemStyle: { color: '#0F52BA' },
        areaStyle: { color: 'rgba(15, 82, 186, 0.08)' },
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
        lineStyle: { color: '#9CA3AF', width: 1.5, type: 'dashed' },
        itemStyle: { color: '#9CA3AF' },
        z: 2,
      });
    }

    chart.setOption(
      {
        animation: false,
        grid: { top: 52, right: 58, bottom: 32, left: 66 },
        tooltip: { trigger: 'axis', backgroundColor: '#FFFFFF', borderColor: '#B8C2D0', borderWidth: 1, textStyle: { color: '#111827', fontSize: 12 } },
        legend: { top: 0, left: 0, textStyle: { color: '#4B5563', fontSize: 12 } },
        xAxis: {
          type: 'category',
          data: labels,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#DDE2E9' } },
          axisLabel: { color: '#4B5563', fontFamily: 'IBM Plex Mono', fontSize: 11, interval: resolution === '15m' ? 7 : 1 },
        },
        yAxis: [
          { type: 'value', name: unitLabel, nameGap: 14, nameTextStyle: { color: '#6B7280', fontSize: 11 }, splitLine: { lineStyle: { color: '#EDF0F4' } }, axisLabel: { color: '#4B5563', fontFamily: 'IBM Plex Mono', fontSize: 11 } },
          { type: 'value', name: 'MW', nameGap: 14, nameTextStyle: { color: '#6B7280', fontSize: 11 }, splitLine: { show: false }, axisLabel: { color: '#6B7280', fontFamily: 'IBM Plex Mono', fontSize: 11 } },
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
      gasInstanceRef.current?.dispose();
      gasInstanceRef.current = null;
      expertInstanceRef.current?.dispose();
      expertInstanceRef.current = null;
    };
  }, []);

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

  const countyWater = resolveWaterOperator(water, selectedCounty, userProfile.waterOperatorId);
  const noWaterConnection = userProfile.waterOperatorId === 'none';
  const noGasConnection = userProfile.gasProviderId === 'none';
  const cheapestElec = countyElec?.offers[0] ?? null;
  const cheapestGas = countyGas?.offers[0] ?? null;
  const userElecOffer =
    userProfile.electricityProviderId !== 'other'
      ? (countyElec?.offers.find((o) => o.provider_id === userProfile.electricityProviderId) ?? null)
      : null;
  const userGasOffer =
    userProfile.gasProviderId !== 'other' && userProfile.gasProviderId !== 'none'
      ? (countyGas?.offers.find((o) => o.provider_id === userProfile.gasProviderId) ?? null)
      : null;
  const elecSavingsAnnualRon =
    userElecOffer && cheapestElec
      ? Math.max(0, (userElecOffer.estimate.estimated_monthly_bill_ron - cheapestElec.estimate.estimated_monthly_bill_ron) * 12)
      : 0;
  const gasSavingsAnnualRon =
    userGasOffer && cheapestGas
      ? Math.max(0, (userGasOffer.estimate.estimated_monthly_bill_ron - cheapestGas.estimate.estimated_monthly_bill_ron) * 12)
      : 0;
  const latestBrm = gasWholesale?.latest_brm_da ?? null;

  const whatsAppSummary = [
    `Prețuri utilități azi (${countyLabel}):`,
    cheapestElec ? `• Curent electric (cel mai mic): ${fmtNum(cheapestElec.estimate.effective_price_per_kwh, 2)} lei/kWh (~${fmtNum(cheapestElec.estimate.estimated_monthly_bill_ron, 0)} lei/lună la 2 camere)` : null,
    cheapestGas ? `• Gaze naturale (protejat prin lege): ${fmtNum(cheapestGas.estimate.effective_price_per_kwh, 2)} lei/kWh` : null,
    countyWater ? `• Apă + canal (${countyWater.name}): ${fmtNum(countyWater.total_with_vat, 2)} lei/m³` : null,
    pzu ? `• Bursă curent acum: ${fmtNum(pzu.summary.current_ron_kwh, 2)} lei/kWh (cel mai ieftin azi la ${pzu.summary.min_interval?.ts.slice(11, 16) ?? '—'})` : null,
    getPublicShareLink(selectedCounty, 'live'),
  ]
    .filter(Boolean)
    .join('\n');

  // ===========================================================================
  // MOD SIMPLU — EDITORIAL, CALM, O SINGURĂ ACȚIUNE PRINCIPALĂ, ZERO SLOP
  // ===========================================================================
  if (!expertMode) {
    const verdict = isCheapNow
      ? { pill: 'bg-positive-soft text-positive', dot: 'bg-positive', title: 'Acum curentul este ieftin', note: `Cu ${fmtNum(Math.abs(deltaAvg), 0)}% sub media de azi.` }
      : isExpensiveNow
        ? { pill: 'bg-negative-soft text-negative', dot: 'bg-negative', title: 'Acum este oră de vârf', note: `Cu ${fmtNum(deltaAvg, 0)}% peste media de azi. Dacă poți, amână consumul mare.` }
        : { pill: 'bg-warning-soft text-warning', dot: 'bg-warning', title: 'Preț obișnuit la această oră', note: `Aproape de media zilei (${fmtNum((pzu?.summary.base_ron_mwh ?? 0) / 1000, 2)} lei/kWh pe bursă).` };

    return (
      <div key="simple-mode-root" className="space-y-6">
        {/* 1. Hero Editorial Section — 1 single primary CTA (Hick's Law) */}
        <section className="bg-surface border border-border rounded-xl p-6 sm:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className={cn('inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-semibold', verdict.pill)}>
                <span className={cn('size-2 rounded-full', verdict.dot)} aria-hidden="true" />
                <span>{verdict.title}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-ink leading-tight">
                Prețurile utilităților în {countyLabel}, actualizate azi la {pzu?.bucharest_time || '…'}
              </h1>

              <p className="text-base text-ink-muted leading-relaxed">
                {verdict.note} Vezi în 10 secunde dacă plătești prea mult la factură sau cât costă lunar casa ta.
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('offers', 'electricitate')}
                  className="inline-flex items-center justify-center min-h-11 px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors duration-150 cursor-pointer"
                >
                  Verifică dacă plătești prea mult
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('house')}
                  className="inline-flex items-center justify-center min-h-11 px-4 py-2.5 rounded-lg bg-surface border border-border text-ink text-sm font-semibold hover:bg-surface-subtle transition-colors duration-150 cursor-pointer"
                >
                  Calculează costul casei
                </button>
                <WhatsAppButton message={whatsAppSummary} label="Trimite pe WhatsApp" />
              </div>
            </div>

            {/* Clean Numeric Readout Column */}
            <div className="lg:col-span-5 bg-canvas border border-border rounded-xl p-5 space-y-4">
              {!pzu ? (
                <div className="space-y-3 animate-pulse">
                  <div className="h-4 w-40 bg-surface-subtle rounded" />
                  <div className="h-10 w-36 bg-surface-subtle rounded" />
                  <div className="h-12 w-full bg-surface-subtle rounded" />
                </div>
              ) : (
                <>
                  <div>
                    <div className="text-sm text-ink-muted">Curent pe bursă acum</div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-3xl sm:text-4xl font-bold tabular-nums text-ink">
                        {fmtNum(pzu.summary.current_ron_kwh, 2)}
                      </span>
                      <span className="text-sm font-semibold text-ink-muted">lei / kWh</span>
                    </div>
                  </div>

                  <dl className="pt-3 border-t border-border space-y-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Cel mai ieftin azi</dt>
                      <dd className="font-semibold tabular-nums text-positive">
                        {pzu.summary.min_interval
                          ? `${fmtNum(pzu.summary.min_interval.price_ron_mwh / 1000, 2)} lei (${pzu.summary.min_interval.ts.slice(11, 16)})`
                          : '—'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-ink-muted">Cel mai scump azi</dt>
                      <dd className="font-semibold tabular-nums text-negative">
                        {pzu.summary.max_interval
                          ? `${fmtNum(pzu.summary.max_interval.price_ron_mwh / 1000, 2)} lei (${pzu.summary.max_interval.ts.slice(11, 16)})`
                          : '—'}
                      </dd>
                    </div>
                    {latestBrm && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/70">
                        <dt className="text-ink-muted">Gaze pe bursă (BRM)</dt>
                        <dd className="font-semibold tabular-nums text-ink whitespace-nowrap shrink-0">
                          {fmtNum(latestBrm.price_ron_kwh, 2)} lei/kWh
                        </dd>
                      </div>
                    )}
                  </dl>
                </>
              )}
            </div>
          </div>
        </section>

        {/* 2. Unified 3-Column Utility Ledger for User's County (personalized to chosen suppliers!) */}
        <section aria-labelledby="county-summary-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="county-summary-heading" className="text-lg font-bold text-ink">
              {userElecOffer || userGasOffer || noGasConnection || noWaterConnection
                ? `Utilitățile tale în județul ${countyLabel}`
                : `Tarife de referință în județul ${countyLabel}`}
            </h2>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-ink-subtle">Prețuri finale cu TVA inclus</span>
              <button
                type="button"
                onClick={onOpenProfileModal}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                Schimbă furnizorii mei
              </button>
            </div>
          </div>

          <div className="bg-surface border border-border rounded-xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
            <div className="p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink-muted">
                    {userElecOffer ? `Curent · ${userElecOffer.provider_name}` : 'Curent electric (cel mai mic)'}
                  </span>
                  {userElecOffer && elecSavingsAnnualRon < 60 && (
                    <span className="text-xs font-semibold text-positive">Cel mai bun preț</span>
                  )}
                </div>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold tabular-nums text-ink">
                    {userElecOffer
                      ? fmtNum(userElecOffer.estimate.effective_price_per_kwh, 2)
                      : cheapestElec
                        ? fmtNum(cheapestElec.estimate.effective_price_per_kwh, 2)
                        : '—'}
                  </span>
                  <span className="text-sm text-ink-muted">lei/kWh</span>
                </div>
                <p className="mt-2 text-sm text-ink-muted">
                  {userElecOffer && cheapestElec ? (
                    elecSavingsAnnualRon >= 60 ? (
                      <>
                        Aprox.{' '}
                        <strong className="text-ink tabular-nums">
                          {fmtNum(userElecOffer.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                        </strong>{' '}
                        (2 cam.).{' '}
                        <span className="text-positive font-semibold">
                          Poți economisi ~{fmtNum(elecSavingsAnnualRon, 0)} lei/an
                        </span>{' '}
                        la {cheapestElec.provider_name}.
                      </>
                    ) : (
                      <>
                        Ești deja la cel mai bun tarif din {countyLabel} (~
                        <strong className="text-ink tabular-nums">
                          {fmtNum(userElecOffer.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                        </strong>{' '}
                        la 2 camere).
                      </>
                    )
                  ) : cheapestElec ? (
                    <>
                      <strong className="text-ink">{cheapestElec.provider_name}</strong> · aprox.{' '}
                      <strong className="text-ink tabular-nums">
                        {fmtNum(cheapestElec.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                      </strong>{' '}
                      la 2 camere.
                    </>
                  ) : (
                    'Se încarcă ofertele…'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('offers', 'electricitate')}
                className="self-start text-sm font-semibold text-primary hover:underline cursor-pointer"
              >
                {userElecOffer && elecSavingsAnnualRon >= 60 ? 'Vezi cum economisești' : 'Compară ofertele de curent'}
              </button>
            </div>

            <div className="p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink-muted truncate">
                    {noGasConnection
                      ? 'Gaze naturale'
                      : userGasOffer
                        ? `Gaze · ${userGasOffer.provider_name}`
                        : 'Gaze naturale'}
                  </span>
                  {!noGasConnection && <span className="text-xs font-semibold text-positive shrink-0">Protejat prin lege</span>}
                </div>
                {noGasConnection ? (
                  <>
                    <div className="mt-2 text-2xl font-bold text-ink">Nu ai gaze</div>
                    <p className="mt-2 text-sm text-ink-muted">
                      Ai ales că locuința ta nu folosește gaze naturale. Calculele de buget folosesc doar curent și apă.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-3xl font-bold tabular-nums text-ink">
                        {userGasOffer
                          ? fmtNum(userGasOffer.estimate.effective_price_per_kwh, 2)
                          : cheapestGas
                            ? fmtNum(cheapestGas.estimate.effective_price_per_kwh, 2)
                            : '—'}
                      </span>
                      <span className="text-sm text-ink-muted">lei/kWh</span>
                    </div>
                    <p className="mt-2 text-sm text-ink-muted">
                      {userGasOffer && cheapestGas ? (
                        gasSavingsAnnualRon >= 60 ? (
                          <>
                            Aprox.{' '}
                            <strong className="text-ink tabular-nums">
                              {fmtNum(userGasOffer.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                            </strong>{' '}
                            iarna.{' '}
                            <span className="text-positive font-semibold">
                              Economie ~{fmtNum(gasSavingsAnnualRon, 0)} lei/an
                            </span>{' '}
                            la {cheapestGas.provider_name}.
                          </>
                        ) : (
                          <>
                            Tarif protejat prin plafonul legal (~
                            <strong className="text-ink tabular-nums">
                              {fmtNum(userGasOffer.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                            </strong>{' '}
                            într-o lună de iarnă).
                          </>
                        )
                      ) : cheapestGas ? (
                        <>
                          <strong className="text-ink">{cheapestGas.provider_name}</strong> · aprox.{' '}
                          <strong className="text-ink tabular-nums">
                            {fmtNum(cheapestGas.estimate.estimated_monthly_bill_ron, 0)} lei/lună
                          </strong>{' '}
                          într-o lună de iarnă.
                        </>
                      ) : (
                        'Se încarcă ofertele…'
                      )}
                    </p>
                  </>
                )}
              </div>
              {noGasConnection ? (
                <button
                  type="button"
                  onClick={onOpenProfileModal}
                  className="self-start text-sm font-semibold text-primary hover:underline cursor-pointer"
                >
                  Adaugă furnizor de gaze
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('offers', 'gaze')}
                  className="self-start text-sm font-semibold text-primary hover:underline cursor-pointer"
                >
                  Compară ofertele la gaze
                </button>
              )}
            </div>

            <div className="p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-ink-muted truncate">
                  Apă și canal · {noWaterConnection ? 'Puț propriu' : countyWater?.name || countyLabel}
                </div>
                {noWaterConnection ? (
                  <>
                    <div className="mt-2 text-2xl font-bold text-ink">Fără factură</div>
                    <p className="mt-2 text-sm text-ink-muted">
                      Ai ales puț propriu / fără racordare la rețea. Poți verifica oricând tarifele din țară pe hartă.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mt-2 flex items-baseline gap-1.5">
                      <span className="text-3xl font-bold tabular-nums text-ink">
                        {countyWater ? fmtNum(countyWater.total_with_vat, 2) : '—'}
                      </span>
                      <span className="text-sm text-ink-muted">lei/m³</span>
                    </div>
                    <p className="mt-2 text-sm text-ink-muted">
                      {countyWater ? (
                        <>
                          Apă {fmtNum(countyWater.water_with_vat, 2)} lei + canal {fmtNum(countyWater.sewerage_with_vat, 2)} lei · aprox.{' '}
                          <strong className="text-ink tabular-nums">
                            {fmtNum(countyWater.total_with_vat * 8, 0)} lei/lună
                          </strong>{' '}
                          (2 persoane).
                        </>
                      ) : (
                        'Se încarcă tarifele…'
                      )}
                    </p>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('water')}
                className="self-start text-sm font-semibold text-primary hover:underline cursor-pointer"
              >
                Vezi harta pe toate județele
              </button>
            </div>
          </div>
        </section>

        {/* 3. Live Wholesale Charts: Electricity (24h) + Gas (BRM & TTF) */}
        <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-ink">
                {marketChartTab === 'electricity'
                  ? 'La ce ore este mai ieftin curentul azi?'
                  : 'Cum evoluează prețul gazelor pe bursă (BRM și Europa)?'}
              </h2>
              <p className="text-sm text-ink-muted mt-0.5">
                {marketChartTab === 'electricity'
                  ? 'Verde arată orele ieftine, roșu arată orele de vârf (preț de bursă, fără taxe).'
                  : 'Comparație între bursa din România (BRM), reperul european TTF și plafonul legal de 0,31 lei/kWh.'}
              </p>
            </div>

            <div className="inline-flex rounded-lg border border-border bg-canvas p-1 text-sm" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={marketChartTab === 'electricity'}
                onClick={() => setMarketChartTab('electricity')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md font-semibold transition-colors duration-150 cursor-pointer',
                  marketChartTab === 'electricity' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink',
                )}
              >
                Curent (pe ore)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={marketChartTab === 'gas'}
                onClick={() => setMarketChartTab('gas')}
                className={cn(
                  'px-3.5 py-1.5 rounded-md font-semibold transition-colors duration-150 cursor-pointer',
                  marketChartTab === 'gas' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink',
                )}
              >
                Gaze angro (BRM)
              </button>
            </div>
          </div>

          {marketChartTab === 'electricity' ? (
            <div key="simple-elec-panel" ref={simpleChartRef} className="w-full h-[300px]" />
          ) : (
            <div key="simple-gas-panel" className="space-y-4">
              {latestBrm && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div className="p-3.5 rounded-lg bg-canvas border border-border">
                    <div className="text-xs text-ink-muted">Bursa Română (BRM — {fmtShortDateRo(latestBrm.delivery_date)})</div>
                    <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                      {fmtNum(latestBrm.price_ron_kwh, 3)} lei/kWh
                    </div>
                    <div className="text-xs text-ink-subtle tabular-nums">
                      {fmtNum(latestBrm.price_ron_mwh, 2)} lei/MWh
                      {latestBrm.delta_vs_prev_pct != null ? ` (${fmtSignedPct(latestBrm.delta_vs_prev_pct)} vs ziua ant.)` : ''}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-canvas border border-border">
                    <div className="text-xs text-ink-muted">Reper european TTF</div>
                    <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                      {gasWholesale?.latest_ttf ? `${fmtNum(gasWholesale.latest_ttf.price_ron_kwh, 3)} lei/kWh` : '—'}
                    </div>
                    <div className="text-xs text-ink-subtle tabular-nums">
                      {gasWholesale?.latest_ttf?.price_eur_mwh != null
                        ? `${fmtNum(gasWholesale.latest_ttf.price_eur_mwh, 2)} EUR/MWh`
                        : '—'}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-positive-soft border border-positive/25">
                    <div className="text-xs text-positive font-semibold">Plafon legal casnic (până la 31.03.2027)</div>
                    <div className="mt-1 text-xl font-bold tabular-nums text-ink">0,310 lei/kWh</div>
                    <div className="text-xs text-ink-muted">Cu distribuție și TVA 21% incluse</div>
                  </div>
                </div>
              )}
              <div ref={gasChartRef} className="w-full h-[290px]" />
            </div>
          )}
        </section>

        {/* 4. Plain-language Grid Production Summary */}
        {senLatest && (
          <section className="bg-surface border border-border rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-ink">De unde vine curentul României acum</h2>
                <p className="text-sm text-ink-muted mt-0.5">
                  {isExporting
                    ? `Producția (${fmtInt(senLatest.production_mw)} MW) depășește consumul (${fmtInt(senLatest.consumption_mw)} MW) — România exportă ${fmtInt(Math.abs(senLatest.balance_mw))} MW.`
                    : `Consumul (${fmtInt(senLatest.consumption_mw)} MW) depășește producția (${fmtInt(senLatest.production_mw)} MW) — România importă ${fmtInt(Math.abs(senLatest.balance_mw))} MW.`}
                </p>
              </div>
              <span className="text-xs text-ink-subtle font-mono tabular-nums">
                Transelectrica · {senLatest.grid_timestamp.slice(11)}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {generationMix
                .filter((g) => g.mw > 0)
                .slice(0, 4)
                .map((item) => (
                  <div key={item.key} className="p-3.5 rounded-lg bg-canvas border border-border">
                    <div className="text-xs font-medium text-ink-muted">{item.simpleLabel}</div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="text-xl font-bold tabular-nums text-ink">{fmtNum(item.pct, 0)}%</span>
                      <span className="text-xs font-mono tabular-nums text-ink-subtle">{fmtInt(item.mw)} MW</span>
                    </div>
                    <div className="mt-2 h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                      <div className="h-full" style={{ width: `${Math.min(100, item.pct)}%`, backgroundColor: item.color }} />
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
  // MOD AVANSAT — OPCOM PZU + ENTSO-E + BRM GAZE + TTF + TRANSELECTRICA SCADA
  // ===========================================================================
  const unitLabel = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
  const kwhUnitLabel = currency === 'EUR' ? 'EUR/kWh' : 'lei/kWh';
  const isCheaperNow = deltaAvg <= 0;

  return (
    <div key="expert-mode-root" className="space-y-5">
      <section className="bg-surface border border-border rounded-xl grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border">
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Preț PZU acum {pzu?.is_today ? `(${pzu.bucharest_time})` : '(interval 1)'}</span>
            <span className="font-mono text-[11px] text-ink-subtle">OPCOM PT15M</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold text-ink">
              {pzu ? fmtNum(convertCurrency(pzu.summary.current_ron_mwh, currency, fx), 2) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-muted">{unitLabel}</span>
          </div>
          <div className="mt-2 flex items-center flex-wrap gap-2">
            <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono tabular-nums font-medium', isCheaperNow ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative')}>
              {isCheaperNow ? <ArrowDownRight className="size-3.5" aria-hidden="true" /> : <ArrowUpRight className="size-3.5" aria-hidden="true" />}
              {fmtSignedPct(deltaAvg)} vs media zilei
            </span>
            <span className="text-xs font-mono tabular-nums text-ink-subtle">
              {pzu ? `${fmtNum(convertCurrency(pzu.summary.current_ron_kwh, currency, fx), 4)} ${kwhUnitLabel}` : ''}
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>ROPEX_DAM Base & ENTSO-E</span>
            {pzu?.summary.base_vs_yesterday_pct != null && (
              <span className={cn('font-mono tabular-nums font-medium', pzu.summary.base_vs_yesterday_pct <= 0 ? 'text-positive' : 'text-negative')}>
                {fmtSignedPct(pzu.summary.base_vs_yesterday_pct)} vs ieri
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold text-ink">
              {pzu ? fmtNum(convertCurrency(pzu.summary.base_ron_mwh, currency, fx), 2) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-muted">{unitLabel}</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
            <span>Vârf: <strong className="font-mono text-ink">{pzu?.summary.peak_ron_mwh ? fmtNum(convertCurrency(pzu.summary.peak_ron_mwh, currency, fx), 0) : '—'}</strong></span>
            <span>Gol: <strong className="font-mono text-ink">{pzu?.summary.off_peak_ron_mwh ? fmtNum(convertCurrency(pzu.summary.off_peak_ron_mwh, currency, fx), 0) : '—'}</strong></span>
          </div>
          {pzu?.summary.entsoe_avg_eur_mwh != null && (
            <div className="mt-1.5 text-[11px] font-mono tabular-nums text-ink-subtle">
              ENTSO-E BZN RO: {fmtNum(pzu.summary.entsoe_avg_eur_mwh, 2)} EUR/MWh
            </div>
          )}
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Gaze angro BRM Spot & TTF</span>
            <span className="font-mono text-[11px] text-ink-subtle">{latestBrm ? fmtShortDateRo(latestBrm.delivery_date) : '—'}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold text-ink">
              {latestBrm ? fmtNum(convertCurrency(latestBrm.price_ron_mwh, currency, fx), 2) : '—'}
            </span>
            <span className="text-xs font-medium text-ink-muted">{unitLabel}</span>
          </div>
          <div className="mt-2 text-xs text-ink-muted space-y-1">
            <div>
              TTF Europa:{' '}
              <strong className="font-mono tabular-nums text-ink">
                {gasWholesale?.latest_ttf?.price_eur_mwh != null ? `${fmtNum(gasWholesale.latest_ttf.price_eur_mwh, 2)} EUR/MWh` : '—'}
              </strong>
            </div>
            <div>
              Volum BRM:{' '}
              <strong className="font-mono tabular-nums text-ink">
                {latestBrm?.volume_mwh != null ? `${fmtInt(latestBrm.volume_mwh)} MWh` : '—'}
              </strong>
            </div>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span>Dispecerat SEN (Transelectrica)</span>
            <span className="font-mono text-[11px] text-ink-subtle">{senLatest ? senLatest.grid_timestamp.slice(11) : '—'}</span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono tabular-nums text-[26px] font-semibold text-ink">
              {senLatest ? fmtInt(senLatest.consumption_mw) : '—'}
            </span>
            <span className="text-xs text-ink-muted">MW consum</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">
              Prod: <strong className="font-mono tabular-nums text-ink">{senLatest ? `${fmtInt(senLatest.production_mw)} MW` : '—'}</strong>
            </span>
            {senLatest && (
              <span className={cn('px-2 py-0.5 rounded font-mono tabular-nums font-medium', isExporting ? 'bg-positive-soft text-positive' : 'bg-negative-soft text-negative')}>
                {isExporting ? 'Export' : 'Import'} {fmtInt(Math.abs(senLatest.balance_mw))} MW
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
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
                  <button type="button" onClick={() => onResolutionChange('15m')} className={cn('px-2.5 py-1 rounded-md font-medium cursor-pointer', resolution === '15m' ? 'bg-primary text-white' : 'text-ink-muted')}>15 min</button>
                  <button type="button" onClick={() => onResolutionChange('60m')} className={cn('px-2.5 py-1 rounded-md font-medium cursor-pointer', resolution === '60m' ? 'bg-primary text-white' : 'text-ink-muted')}>Orar</button>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted px-2 cursor-pointer">
                  <input type="checkbox" checked={showYesterday} onChange={(e) => setShowYesterday(e.target.checked)} className="accent-primary" />
                  <span>Compară ieri</span>
                </label>
                <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-ink hover:bg-canvas cursor-pointer">
                  <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
                  Actualizează
                </button>
              </div>
            </div>
            <div className="p-4">
              <div ref={expertChartRef} className="w-full h-[350px]" />
            </div>
            <div className="px-5 py-2.5 bg-canvas/70 border-t border-border flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
              <div className="flex items-center gap-3">
                <a href={pzu?.source.url || 'https://www.opcom.ro'} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 font-medium">
                  {pzu?.source.name || 'OPCOM'} <ExternalLink className="size-3" aria-hidden="true" />
                </a>
                {pzu?.source.content_hash && (
                  <span className="font-mono bg-surface border border-border px-1.5 py-0.5 rounded">SHA-256: {shortHash(pzu.source.content_hash)}</span>
                )}
              </div>
              <span className="font-mono tabular-nums">Colectat: {pzu?.source.fetched_at ? new Date(pzu.source.fetched_at).toLocaleString('ro-RO') : '—'}</span>
            </div>
          </div>

          {/* Expert Wholesale Gas Chart */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Piața angro gaze naturale — BRM România vs. TTF Europa</h2>
                <p className="text-xs text-ink-muted mt-0.5">Contracte zilnice Day-Ahead (BRM) și reper european ICE TTF</p>
              </div>
              <a href="https://brm.ro/piata-gaze-naturale/" target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">
                BRM <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </div>
            <div className="p-4">
              <div ref={gasChartRef} className="w-full h-[250px]" />
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 bg-surface border border-border rounded-xl divide-y divide-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Mix producție SEN (live)</h2>
              <p className="text-xs text-ink-muted mt-0.5">Transelectrica SCADA · la 20s</p>
            </div>
            <a href="https://www.transelectrica.ro/ro/web/tel/sistemul-energetic-national" target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1">
              Sursă <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </div>
          <div className="p-5 space-y-3">
            {generationMix.map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-ink font-medium">
                    <span className="size-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} aria-hidden="true" />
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
                    <span className={cn('text-[11px] font-medium', mw === 0 ? 'text-ink-subtle' : mw < 0 ? 'text-positive' : 'text-negative')}>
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
