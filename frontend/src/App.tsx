import { BellRing, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertsHistoryView } from './components/AlertsHistoryView';
import { Header } from './components/Header';
import { LiveMarketView } from './components/LiveMarketView';
import { OfferComparatorView } from './components/OfferComparatorView';
import { SourcesHealthView } from './components/SourcesHealthView';
import { WaterMapView } from './components/WaterMapView';
import { useLiveStream } from './hooks/useLiveStream';
import type { AlertEvent, Currency, PzuResponse, SenResponse, TabId } from './types/api';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'offers' || t === 'water' || t === 'alerts' || t === 'health' ? t : 'live';
  });

  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  };
  const [currency, setCurrency] = useState<Currency>('RON');
  const [includeVat, setIncludeVat] = useState<boolean>(true);
  const [resolution, setResolution] = useState<'15m' | '60m'>('15m');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const [pzu, setPzu] = useState<PzuResponse | null>(null);
  const [sen, setSen] = useState<SenResponse | null>(null);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [toastAlert, setToastAlert] = useState<AlertEvent | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadPzu = useCallback(async (date: string, res: '15m' | '60m') => {
    const qs = new URLSearchParams({ resolution: res });
    if (date) qs.set('date', date);
    const data = (await fetch(`/api/market/pzu?${qs}`).then((r) => r.json())) as PzuResponse;
    setPzu(data);
    if (!date && data.delivery_date) setSelectedDate(data.delivery_date);
  }, []);

  const loadInitial = useCallback(async () => {
    const [senRes, alertsRes] = await Promise.all([
      fetch('/api/grid/sen').then((r) => r.json() as Promise<SenResponse>),
      fetch('/api/alerts').then((r) => r.json() as Promise<{ events: AlertEvent[] }>),
    ]);
    setSen(senRes);
    setEvents(alertsRes.events || []);
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    loadPzu(selectedDate, resolution);
  }, [selectedDate, resolution, loadPzu]);

  const handleSenUpdate = useCallback((data: SenResponse) => {
    setSen(data);
  }, []);

  const handlePzuUpdate = useCallback(
    (data: PzuResponse) => {
      if (!selectedDate || selectedDate === data.delivery_date) {
        if (resolution === '15m') setPzu(data);
        else loadPzu(data.delivery_date, resolution);
      }
    },
    [selectedDate, resolution, loadPzu],
  );

  const handleAlert = useCallback((ev: AlertEvent) => {
    setEvents((prev) => [ev, ...prev.filter((x) => x.id !== ev.id)].slice(0, 40));
    setToastAlert(ev);
  }, []);

  const { connected } = useLiveStream({
    onSenUpdate: handleSenUpdate,
    onPzuUpdate: handlePzuUpdate,
    onAlert: handleAlert,
  });

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetch('/api/collectors/transelectrica-sen/run', { method: 'POST' }),
        fetch('/api/collectors/opcom-pzu/run', { method: 'POST' }),
      ]);
      await Promise.all([loadPzu(selectedDate, resolution), loadInitial()]);
    } finally {
      setRefreshing(false);
    }
  };

  const fxEurRon = pzu?.fx_eur_ron || 5.3487;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
        currency={currency}
        onCurrencyChange={setCurrency}
        includeVat={includeVat}
        onIncludeVatChange={setIncludeVat}
        sseConnected={connected}
        gridTimestamp={sen?.latest?.grid_timestamp ?? null}
        fxEurRon={fxEurRon}
        alertCount={events.length}
      />

      {toastAlert && (
        <div className="max-w-[1440px] w-full mx-auto px-4 lg:px-6 pt-4">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded bg-ink text-white text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <BellRing className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{toastAlert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastAlert(null)}
              className="p-1 text-white/70 hover:text-white cursor-pointer"
              aria-label="Închide notificarea"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-5">
        {activeTab === 'live' && (
          <LiveMarketView
            pzu={pzu}
            sen={sen}
            currency={currency}
            resolution={resolution}
            selectedDate={selectedDate}
            onResolutionChange={setResolution}
            onDateChange={setSelectedDate}
            onRefresh={handleManualRefresh}
            refreshing={refreshing}
          />
        )}

        {activeTab === 'offers' && (
          <OfferComparatorView
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
          />
        )}

        {activeTab === 'water' && (
          <WaterMapView
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsHistoryView
            currency={currency}
            fxEurRon={fxEurRon}
            liveEvents={events}
            onEventsSynced={setEvents}
          />
        )}

        {activeTab === 'health' && <SourcesHealthView />}
      </main>

      <footer className="border-t border-border bg-surface mt-8">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
          <span>
            UtilitățiRO — Prototip monitorizare prețuri utilități România (OPCOM PZU · Transelectrica SEN ·
            ANRE/POSF · ANRSC)
          </span>
          <span className="font-mono">
            Date cu caracter informativ · TVA 21% energie/gaze · TVA 11% apă
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
