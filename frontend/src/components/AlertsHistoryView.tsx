import * as echarts from 'echarts';
import { Bell, CheckCircle2, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AlertEvent, AlertRule, Currency, PzuHistoryItem } from '../types/api';
import { convertCurrency, fmtNum, fmtShortDateRo } from '../utils/format';

interface AlertsHistoryViewProps {
  expertMode: boolean;
  currency: Currency;
  fxEurRon: number;
  liveEvents: AlertEvent[];
  onEventsSynced: (events: AlertEvent[]) => void;
}

const SIMPLE_PRESETS = [
  {
    title: 'Când curentul devine ieftin',
    desc: 'Primești anunț când prețul pe bursă scade sub 0,80 lei/kWh.',
    payload: { name: 'Curent ieftin sub 0,80 lei/kWh', metric: 'pzu_ron_mwh', operator: 'lt', threshold: 800, channel: 'in_app', target: 'Pe acest site' },
  },
  {
    title: 'Când e oră scumpă de vârf',
    desc: 'Primești anunț când curentul pe bursă trece de 1,80 lei/kWh.',
    payload: { name: 'Atenție: oră scumpă peste 1,80 lei/kWh', metric: 'pzu_ron_mwh', operator: 'gt', threshold: 1800, channel: 'in_app', target: 'Pe acest site' },
  },
  {
    title: 'Când România exportă curent',
    desc: 'Te anunțăm când producția națională depășește consumul cu peste 300 MW.',
    payload: { name: 'România exportă peste 300 MW', metric: 'sen_balance_mw', operator: 'lt', threshold: -300, channel: 'in_app', target: 'Pe acest site' },
  },
];

const FRIENDLY_RULE_TITLES: Record<string, string> = {
  'rule-pzu-low': 'Curent ieftin sub 0,80 lei/kWh',
  'rule-pzu-peak': 'Oră scumpă peste 1,60 lei/kWh',
  'rule-sen-export': 'România exportă mult curent',
};

function getRuleTitle(rule: AlertRule, expertMode: boolean): string {
  if (!expertMode && FRIENDLY_RULE_TITLES[rule.id]) return FRIENDLY_RULE_TITLES[rule.id];
  return rule.name;
}

function describeRulePlain(rule: AlertRule, expertMode: boolean): string {
  if (expertMode) {
    return `${rule.metric} ${rule.operator} ${fmtNum(rule.threshold, 2)} · canal: ${rule.channel} (${rule.target || 'local'})`;
  }
  const dir = rule.operator === 'lt' || rule.operator === 'lte' ? 'scade sub' : 'trece peste';
  if (rule.metric === 'pzu_ron_mwh') {
    return `Când prețul curentului pe bursă ${dir} ${fmtNum(rule.threshold / 1000, 2)} lei/kWh`;
  }
  if (rule.metric === 'sen_balance_mw') {
    return `Când exportul de curent al României depășește ${fmtNum(Math.abs(rule.threshold), 0)} MW`;
  }
  return `Prag urmărit: ${dir} ${fmtNum(rule.threshold, 2)}`;
}

export function AlertsHistoryView({
  expertMode,
  currency,
  fxEurRon,
  liveEvents,
  onEventsSynced,
}: AlertsHistoryViewProps) {
  const [history, setHistory] = useState<PzuHistoryItem[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [events, setEvents] = useState<AlertEvent[]>(liveEvents);

  const [name, setName] = useState('');
  const [direction, setDirection] = useState<'lt' | 'gt'>('lt');
  const [thresholdKwh, setThresholdKwh] = useState('0.80');
  const [channel, setChannel] = useState<AlertRule['channel']>('in_app');
  const [target, setTarget] = useState('');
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
    if (history.length === 0) return;

    const unit = expertMode ? (currency === 'EUR' ? 'EUR/MWh' : 'lei/MWh') : 'lei/kWh';
    const conv = (ronMwh: number) =>
      expertMode
        ? Number(convertCurrency(ronMwh, currency, fxEurRon).toFixed(2))
        : Number((ronMwh / 1000).toFixed(2));

    chart.setOption(
      {
        animationDuration: 280,
        grid: { top: 52, right: 24, bottom: 32, left: 60 },
        tooltip: { trigger: 'axis', backgroundColor: '#FFFFFF', borderColor: '#B8C5D6', borderWidth: 1, textStyle: { color: '#102033', fontSize: 13 } },
        legend: { top: 0, left: 0, textStyle: { color: '#44576D', fontSize: 13 } },
        xAxis: {
          type: 'category',
          data: history.map((d) => fmtShortDateRo(d.delivery_date)),
          axisLine: { lineStyle: { color: '#DCE4EE' } },
          axisLabel: { color: '#44576D', fontSize: 12 },
        },
        yAxis: {
          type: 'value',
          name: unit,
          nameGap: 14,
          nameTextStyle: { color: '#66798F', fontSize: 12 },
          splitLine: { lineStyle: { color: '#EEF2F7' } },
          axisLabel: { color: '#44576D', fontSize: 12 },
        },
        series: [
          {
            name: expertMode ? 'ROPEX Peak (vârf)' : 'Ore de vârf (scump)',
            type: 'line',
            smooth: 0.2,
            data: history.map((d) => conv(d.peak_ron_mwh)),
            lineStyle: { color: '#DC2626', width: 2.2 },
            itemStyle: { color: '#DC2626' },
          },
          {
            name: expertMode ? 'ROPEX Base (medie zi)' : 'Media zilei',
            type: 'line',
            smooth: 0.2,
            data: history.map((d) => conv(d.base_ron_mwh)),
            lineStyle: { color: '#1459E6', width: 3 },
            itemStyle: { color: '#1459E6' },
          },
          {
            name: expertMode ? 'ROPEX Off-Peak (gol)' : 'Ore ieftine (noapte)',
            type: 'line',
            smooth: 0.2,
            data: history.map((d) => conv(d.off_peak_ron_mwh)),
            lineStyle: { color: '#127A48', width: 2.2, type: 'dashed' },
            itemStyle: { color: '#127A48' },
          },
        ],
      },
      true,
    );

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [history, expertMode, currency, fxEurRon]);

  useEffect(() => {
    return () => {
      instanceRef.current?.dispose();
      instanceRef.current = null;
    };
  }, []);

  const addPreset = async (payload: (typeof SIMPLE_PRESETS)[number]['payload']) => {
    await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await loadAlerts();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const kwhVal = Number(thresholdKwh.replace(',', '.'));
    if (!Number.isFinite(kwhVal) || kwhVal <= 0) return;
    setSubmitting(true);
    try {
      const label = name.trim() || `Curent ${direction === 'lt' ? 'sub' : 'peste'} ${fmtNum(kwhVal, 2)} lei/kWh`;
      await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: label,
          metric: 'pzu_ron_mwh',
          operator: direction,
          threshold: Math.round(kwhVal * 1000),
          channel,
          target: target.trim() || 'Pe acest site',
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
    <div className="space-y-6">
      {/* 1-Click Friendly Presets */}
      <section className="bg-surface border border-border rounded-2xl p-6 space-y-4 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
        <div>
          <h1 className="text-2xl font-bold text-ink">Alerte automate de preț</h1>
          <p className="text-[15px] text-ink-muted mt-1">
            Nu trebuie să verifici zilnic site-ul — apasă pe o variantă de mai jos și te anunțăm noi automat.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {SIMPLE_PRESETS.map((p) => (
            <button
              key={p.title}
              type="button"
              onClick={() => addPreset(p.payload)}
              className="p-4 rounded-xl bg-canvas border border-border hover:border-primary hover:bg-primary-soft/40 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2"
            >
              <div>
                <div className="font-bold text-[15px] text-ink">{p.title}</div>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">{p.desc}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-primary">
                <Plus className="w-3.5 h-3.5" /> Adaugă această alertă
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Active Rules + Triggered Log */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="text-base font-bold text-ink">Alertele tale active ({rules.length})</h2>
            </div>
            <div className="divide-y divide-border">
              {rules.map((rule) => (
                <div key={rule.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-[15px] text-ink flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${rule.enabled ? 'bg-positive' : 'bg-border-strong'}`} />
                      <span className="truncate">{getRuleTitle(rule, expertMode)}</span>
                    </div>
                    <div className="text-sm text-ink-muted mt-0.5 pl-4">
                      {describeRulePlain(rule, expertMode)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => testRule(rule.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-canvas text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-primary" />
                      Testează
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleRule(rule)}
                      className="px-3 py-2 rounded-xl border border-border bg-canvas text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {rule.enabled ? 'Pauză' : 'Pornește'}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRule(rule.id)}
                      className="p-2 rounded-xl border border-border text-ink-muted hover:text-negative cursor-pointer"
                      aria-label="Șterge alerta"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Simple Custom Alert Form */}
          <form onSubmit={handleCreate} className="bg-surface border border-border rounded-2xl p-5 space-y-4 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
            <h3 className="text-base font-bold text-ink">Creează alerta ta</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm">
              <div className="sm:col-span-2">
                <label className="block text-ink-muted font-medium mb-1">Numele alertei (opțional)</label>
                <input
                  type="text"
                  placeholder="ex: Anunță-mă să pornesc mașina de spălat"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-canvas border border-border rounded-xl text-ink"
                />
              </div>
              <div>
                <label className="block text-ink-muted font-medium mb-1">Când prețul curentului</label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'lt' | 'gt')}
                  className="w-full px-3.5 py-2.5 bg-canvas border border-border rounded-xl text-ink"
                >
                  <option value="lt">scade sub</option>
                  <option value="gt">trece peste</option>
                </select>
              </div>
              <div>
                <label className="block text-ink-muted font-medium mb-1">Valoare (lei / kWh)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.10"
                  required
                  value={thresholdKwh}
                  onChange={(e) => setThresholdKwh(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-canvas border border-border rounded-xl font-bold tabular-nums text-ink"
                />
              </div>
              <div>
                <label className="block text-ink-muted font-medium mb-1">Unde să primești mesajul</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as AlertRule['channel'])}
                  className="w-full px-3.5 py-2.5 bg-canvas border border-border rounded-xl text-ink"
                >
                  <option value="in_app">Direct aici pe site</option>
                  <option value="email">Pe Email</option>
                  <option value="telegram">Pe Telegram</option>
                </select>
              </div>
              <div>
                <label className="block text-ink-muted font-medium mb-1">Adresă email sau cont (opțional)</label>
                <input
                  type="text"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="ex: nume@gmail.com"
                  className="w-full px-3.5 py-2.5 bg-canvas border border-border rounded-xl text-ink"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary/90 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Salvează alerta
            </button>
          </form>
        </div>

        {/* Triggered Alert Log */}
        <div className="lg:col-span-5 bg-surface border border-border rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-primary" />
              <h2 className="text-base font-bold text-ink">Anunțuri primite</h2>
            </div>
            <span className="text-xs font-semibold text-ink-muted">{events.length} mesaje</span>
          </div>
          <div className="divide-y divide-border max-h-[460px] overflow-y-auto text-sm">
            {events.length === 0 ? (
              <div className="p-6 text-ink-muted leading-relaxed">
                Nu ai primit încă niciun anunț. Apasă butonul <strong>„Testează”</strong> pe oricare alertă din stânga
                ca să vezi cum apare o notificare live.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="p-4 space-y-1">
                  <div className="font-bold text-ink">{ev.rule_name}</div>
                  <p className="text-ink-muted text-xs leading-relaxed">{ev.message}</p>
                  <div className="text-[11px] text-ink-subtle">
                    {new Date(ev.triggered_at).toLocaleString('ro-RO')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 7-Day Price Trend */}
      <section className="bg-surface border border-border rounded-2xl p-6 shadow-[0_1px_3px_rgba(16,32,51,0.04)]">
        <div className="mb-3">
          <h2 className="text-lg font-bold text-ink">
            Cum a evoluat prețul curentului în ultimele {history.length || 5} zile
          </h2>
          <p className="text-sm text-ink-muted">
            Vezi dintr-o privire dacă prețul curentului pe bursă a scăzut sau a crescut zilele acestea.
          </p>
        </div>
        <div ref={chartRef} className="w-full h-[270px]" />
      </section>
    </div>
  );
}
