import { BellRing, SlidersHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertsHistoryView } from './components/AlertsHistoryView';
import { Header } from './components/Header';
import { LiveMarketView } from './components/LiveMarketView';
import { OfferComparatorView } from './components/OfferComparatorView';
import { SourcesHealthView } from './components/SourcesHealthView';
import { WaterMapView } from './components/WaterMapView';
import { useLiveStream } from './hooks/useLiveStream';
import type { AlertEvent, Currency, PzuResponse, SenResponse, TabId, WaterResponse } from './types/api';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'offers' || t === 'water' || t === 'alerts' || t === 'health' ? t : 'live';
  });

  const [expertMode, setExpertMode] = useState<boolean>(() => {
    const urlMode = new URLSearchParams(window.location.search).get('mode');
    if (urlMode === 'expert') return true;
    if (urlMode === 'simple') return false;
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'health') return true;
    try {
      return localStorage.getItem('utilitati_expert_mode') === 'true';
    } catch {
      return false;
    }
  });

  const [selectedCounty, setSelectedCounty] = useState<string>(() => {
    try {
      return localStorage.getItem('utilitati_county') || 'Brasov';
    } catch {
      return 'Brasov';
    }
  });

  const [presetUtility, setPresetUtility] = useState<'electricitate' | 'gaze'>('electricitate');
  const [currency, setCurrency] = useState<Currency>('RON');
  const [includeVat, setIncludeVat] = useState<boolean>(true);
  const [resolution, setResolution] = useState<'15m' | '60m'>('15m');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const [pzu, setPzu] = useState<PzuResponse | null>(null);
  const [sen, setSen] = useState<SenResponse | null>(null);
  const [water, setWater] = useState<WaterResponse | null>(null);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [toastAlert, setToastAlert] = useState<AlertEvent | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    window.history.replaceState({}, '', url.toString());
  };

  const handleExpertModeChange = (next: boolean) => {
    setExpertMode(next);
    try {
      localStorage.setItem('utilitati_expert_mode', String(next));
    } catch {
      // ignore
    }
    if (!next && activeTab === 'health') {
      handleTabChange('live');
    }
  };

  const handleCountyChange = (county: string) => {
    setSelectedCounty(county);
    try {
      localStorage.setItem('utilitati_county', county);
    } catch {
      // ignore
    }
  };

  const handleNavigate = (tab: TabId, utility?: 'electricitate' | 'gaze') => {
    if (utility) setPresetUtility(utility);
    handleTabChange(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loadPzu = useCallback(async (date: string, res: '15m' | '60m') => {
    const qs = new URLSearchParams({ resolution: res });
    if (date) qs.set('date', date);
    const data = (await fetch(`/api/market/pzu?${qs}`).then((r) => r.json())) as PzuResponse;
    setPzu(data);
    if (!date && data.delivery_date) setSelectedDate(data.delivery_date);
  }, []);

  const loadInitial = useCallback(async () => {
    const [senRes, alertsRes, waterRes] = await Promise.all([
      fetch('/api/grid/sen').then((r) => r.json() as Promise<SenResponse>),
      fetch('/api/alerts').then((r) => r.json() as Promise<{ events: AlertEvent[] }>),
      fetch('/api/water').then((r) => r.json() as Promise<WaterResponse>),
    ]);
    setSen(senRes);
    setEvents(alertsRes.events || []);
    setWater(waterRes);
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
  const maxWidth = expertMode ? 'max-w-[1400px]' : 'max-w-[1160px]';

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
        selectedCounty={selectedCounty}
        onCountyChange={handleCountyChange}
        expertMode={expertMode}
        onExpertModeChange={handleExpertModeChange}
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
        <div className={`${maxWidth} w-full mx-auto px-4 sm:px-6 pt-4`}>
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-ink text-white text-sm">
            <div className="flex items-center gap-2.5 min-w-0">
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

      <main className={`flex-1 ${maxWidth} w-full mx-auto px-4 sm:px-6 py-6`}>
        {activeTab === 'live' && (
          <LiveMarketView
            pzu={pzu}
            sen={sen}
            water={water}
            selectedCounty={selectedCounty}
            expertMode={expertMode}
            currency={currency}
            resolution={resolution}
            selectedDate={selectedDate}
            onResolutionChange={setResolution}
            onDateChange={setSelectedDate}
            onRefresh={handleManualRefresh}
            refreshing={refreshing}
            onNavigate={handleNavigate}
          />
        )}

        {activeTab === 'offers' && (
          <OfferComparatorView
            selectedCounty={selectedCounty}
            initialUtility={presetUtility}
            expertMode={expertMode}
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
          />
        )}

        {activeTab === 'water' && (
          <WaterMapView
            selectedCounty={selectedCounty}
            onCountyChange={handleCountyChange}
            expertMode={expertMode}
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsHistoryView
            expertMode={expertMode}
            currency={currency}
            fxEurRon={fxEurRon}
            liveEvents={events}
            onEventsSynced={setEvents}
          />
        )}

        {activeTab === 'health' && <SourcesHealthView />}
      </main>

      <footer className="border-t border-border bg-surface mt-10">
        <div className={`${maxWidth} mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted`}>
          <div>
            <strong>UtilitățiRO</strong> — informații publice despre prețurile la curent, gaze și apă în România.
            <span className="block sm:inline sm:ml-2 text-xs text-ink-subtle">
              Date cu caracter informativ (surse oficiale OPCOM, Transelectrica, ANRE, ANRSC).
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              handleExpertModeChange(true);
              handleTabChange('health');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-primary cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Surse oficiale & Date tehnice</span>
          </button>
        </div>
      </footer>
    </div>
  );
}

export default App;
