import * as echarts from 'echarts';
import { Bell, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AlertEvent, AlertRule, Currency, PzuHistoryItem } from '../types/api';
import { convertCurrency, fmtNum, fmtShortDateRo } from '../utils/format';

interface AlertsHistoryViewProps {
  currency: Currency;
  fxEurRon: number;
  liveEvents: AlertEvent[];
  onEventsSynced: (events: AlertEvent[]) => void;
}

const METRIC_LABELS: Record<AlertRule['metric'], string> = {
  pzu_ron_mwh: 'Preț PZU (lei/MWh)',
  pzu_eur_mwh: 'Preț PZU (EUR/MWh)',
  sen_balance_mw: 'Sold SEN (MW, negativ = export)',
  elec_offer_ron_kwh: 'Ofertă electricitate (lei/kWh)',
  gas_offer_ron_kwh: 'Ofertă gaze (lei/kWh)',
};

const OP_LABELS: Record<AlertRule['operator'], string> = {
  lt: 'sub (<)',
  lte: 'cel mult (≤)',
  gt: 'peste (>)',
  gte: 'cel puțin (≥)',
};

export function AlertsHistoryView({
  currency,
  fxEurRon,
  liveEvents,
  onEventsSynced,
}: AlertsHistoryViewProps) {
  const [history, setHistory] = useState<PzuHistoryItem[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>(liveEvents);

  // Form state
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<AlertRule['metric']>('pzu_ron_mwh');
  const [operator, setOperator] = useState<AlertRule['operator']>('lt');
  const [threshold, setThreshold] = useState('700');
  const [channel, setChannel] = useState<AlertRule['channel']>('telegram');
  const [target, setTarget] = useState('@canal_energie_ro');
  const [submitting, setSubmitting] = useState(false);

  const chartRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  const loadAlerts = async () => {
    const res = await fetch('/api/alerts').then((r) => r.json());
    setRules(res.rules || []);
    setEvents(res.events || []);
    onEventsSynced(res.events || []);
  };

  useEffect(() => {
    fetch('/api/market/pzu/history?days=7')
      .then((r) => r.json())
      .then((d) => setHistory(d.items || []));
    loadAlerts();
  }, []);

  useEffect(() => {
    if (liveEvents.length > 0) setEvents(liveEvents);
  }, [liveEvents]);

  useEffect(() => {
    if (!chartRef.current) return;
    if (!instanceRef.current) instanceRef.current = echarts.init(chartRef.current);
    const chart = instanceRef.current;

    if (history.length === 0) {
      chart.clear();
      return;
    }

    const unit = currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh';
    const dates = history.map((d) => fmtShortDateRo(d.delivery_date));
    const conv = (v: number) => Number(convertCurrency(v, currency, fxEurRon).toFixed(2));

    chart.setOption(
      {
        animationDuration: 280,
        grid: { top: 52, right: 24, bottom: 32, left: 64 },
        tooltip: {
          trigger: 'axis',
          backgroundColor: '#FFFFFF',
          borderColor: '#B9C6D6',
          borderWidth: 1,
          textStyle: { color: '#0F1D2E', fontSize: 12 },
        },
        legend: { top: 0, left: 0, textStyle: { color: '#4A5D73', fontSize: 12 } },
        xAxis: {
          type: 'category',
          data: dates,
          axisLine: { lineStyle: { color: '#D8E0EA' } },
          axisLabel: { color: '#4A5D73', fontFamily: 'IBM Plex Mono', fontSize: 11 },
        },
        yAxis: {
          type: 'value',
          name: unit,
          nameGap: 14,
          nameTextStyle: { color: '#6C7E93', fontSize: 11 },
          splitLine: { lineStyle: { color: '#EDF2F7' } },
          axisLabel: { color: '#4A5D73', fontFamily: 'IBM Plex Mono', fontSize: 11 },
        },
        series: [
          {
            name: 'ROPEX Peak (vârf)',
            type: 'line',
            data: history.map((d) => conv(d.peak_ron_mwh)),
            lineStyle: { color: '#C81E1E', width: 2 },
            itemStyle: { color: '#C81E1E' },
          },
          {
            name: 'ROPEX Base (medie zi)',
            type: 'line',
            data: history.map((d) => conv(d.base_ron_mwh)),
            lineStyle: { color: '#155EEF', width: 2.5 },
            itemStyle: { color: '#155EEF' },
          },
          {
            name: 'ROPEX Off-Peak (gol)',
            type: 'line',
            data: history.map((d) => conv(d.off_peak_ron_mwh)),
            lineStyle: { color: '#157A4B', width: 2, type: 'dashed' },
            itemStyle: { color: '#157A4B' },
          },
        ],
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [history, currency, fxEurRon]);

  useEffect(() => {
    return () => {
      instanceRef.current?.dispose();
      instanceRef.current = null;
    };
  }, []);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !threshold) return;
    setSubmitting(true);
    try {
      await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          metric,
          operator,
          threshold: Number(threshold),
          channel,
          target: target.trim(),
        }),
      });
      setName('');
      await loadAlerts();
    } finally {
      setSubmitting(false);
    }
  };

  const toggleRule = async (rule: AlertRule) => {
    await fetch(`/api/alerts/${encodeURIComponent(rule.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !rule.enabled }),
    });
    await loadAlerts();
  };

  const deleteRule = async (id: string) => {
    await fetch(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAlerts();
  };

  const testRule = async (id: string) => {
    await fetch(`/api/alerts/${encodeURIComponent(id)}/test`, { method: 'POST' });
    await loadAlerts();
  };

  return (
    <div className="space-y-5">
      {/* 7-Day OPCOM Historical Chart */}
      <section className="bg-surface border border-border rounded">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">
              Evoluție zilnică OPCOM PZU — ultimele {history.length || 7} zile
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Indici oficiali ROPEX_DAM (Base, Peak și Off-Peak) arhivați automat din CSV-urile zilnice OPCOM
            </p>
          </div>
          <span className="font-mono text-xs text-ink-subtle">
            {currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh'}
          </span>
        </div>
        <div className="p-4">
          <div ref={chartRef} className="w-full h-[290px]" />
        </div>
      </section>

      {/* Alert Rules & Triggered Events */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 7 cols: Rules + Add form */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-surface border border-border rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border">
              <h3 className="text-[15px] font-semibold text-ink">Reguli de alertă active</h3>
              <p className="text-xs text-ink-muted mt-0.5">
                Evaluate automat la fiecare ciclu de colectare OPCOM PZU și Transelectrica SEN
              </p>
            </div>

            <div className="divide-y divide-border text-xs">
              {rules.map((rule) => (
                <div key={rule.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-ink flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${rule.enabled ? 'bg-positive' : 'bg-border-strong'}`}
                      />
                      <span className="truncate">{rule.name}</span>
                    </div>
                    <div className="text-ink-muted mt-1 font-mono text-[11px]">
                      {METRIC_LABELS[rule.metric]} {OP_LABELS[rule.operator]} {fmtNum(rule.threshold, 2)} · canal:{' '}
                      <span className="text-ink">{rule.channel}</span> ({rule.target || 'local'})
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => testRule(rule.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[2px] border border-border bg-canvas text-ink hover:bg-surface-subtle cursor-pointer"
                      title="Simulează trimiterea notificării prin SSE"
                    >
                      <Send className="w-3 h-3" />
                      Testează
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleRule(rule)}
                      className="px-2.5 py-1 rounded-[2px] border border-border bg-canvas text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {rule.enabled ? 'Oprește' : 'Activează'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRule(rule.id)}
                      className="p-1.5 rounded-[2px] border border-border text-ink-muted hover:text-negative cursor-pointer"
                      aria-label="Șterge regula"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add rule form */}
          <form onSubmit={handleCreateRule} className="bg-surface border border-border rounded p-5 space-y-3.5">
            <h3 className="text-sm font-semibold text-ink">Adaugă regulă nouă</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block text-ink-muted mb-1">Denumire alertă</label>
                <input
                  type="text"
                  required
                  placeholder="ex: Încărcare EV când PZU scade sub 500 lei/MWh"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 bg-canvas border border-border rounded-[2px] text-ink"
                />
              </div>
              <div>
                <label className="block text-ink-muted mb-1">Metrică monitorizată</label>
                <select
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as AlertRule['metric'])}
                  className="w-full px-3 py-2 bg-canvas border border-border rounded-[2px] text-ink"
                >
                  {Object.entries(METRIC_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-ink-muted mb-1">Condiție</label>
                  <select
                    value={operator}
                    onChange={(e) => setOperator(e.target.value as AlertRule['operator'])}
                    className="w-full px-2.5 py-2 bg-canvas border border-border rounded-[2px] text-ink"
                  >
                    {Object.entries(OP_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-ink-muted mb-1">Prag</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className="w-full px-2.5 py-2 bg-canvas border border-border rounded-[2px] font-mono text-ink"
                  />
                </div>
              </div>
              <div>
                <label className="block text-ink-muted mb-1">Canal notificare</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as AlertRule['channel'])}
                  className="w-full px-3 py-2 bg-canvas border border-border rounded-[2px] text-ink"
                >
                  <option value="in_app">In-app (SSE live)</option>
                  <option value="telegram">Telegram Bot</option>
                  <option value="email">Email (SMTP)</option>
                </select>
              </div>
              <div>
                <label className="block text-ink-muted mb-1">Destinatar</label>
                <input
                  type="text"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="@user sau email@exemplu.ro"
                  className="w-full px-3 py-2 bg-canvas border border-border rounded-[2px] text-ink"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[4px] bg-primary text-white text-xs font-medium hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Salvează regula
            </button>
          </form>
        </div>

        {/* Right 5 cols: Triggered alert log */}
        <div className="lg:col-span-5 bg-surface border border-border rounded overflow-hidden">
          <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-ink" />
              <h3 className="text-[15px] font-semibold text-ink">Jurnal declanșări</h3>
            </div>
            <span className="font-mono text-xs text-ink-subtle">{events.length} evenimente</span>
          </div>
          <div className="divide-y divide-border max-h-[520px] overflow-y-auto text-xs">
            {events.length === 0 ? (
              <div className="p-5 text-ink-muted">
                Nicio alertă declanșată încă. Folosește butonul „Testează” sau setează un prag activ.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{ev.rule_name}</span>
                    <span className="px-1.5 py-0.5 rounded-[2px] bg-surface-subtle font-mono text-[10px] text-ink-muted">
                      {ev.channel}
                    </span>
                  </div>
                  <p className="text-ink-muted leading-relaxed">{ev.message}</p>
                  <div className="font-mono text-[10px] text-ink-subtle">
                    {new Date(ev.triggered_at).toLocaleString('ro-RO')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
