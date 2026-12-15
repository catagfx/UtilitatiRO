import { BellRing, SlidersHorizontal, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AlertsHistoryView } from './components/AlertsHistoryView';
import { Header } from './components/Header';
import { HouseCostView } from './components/HouseCostView';
import { LiveMarketView } from './components/LiveMarketView';
import { OfferComparatorView } from './components/OfferComparatorView';
import { OnboardingProfileModal } from './components/OnboardingProfileModal';
import { SourcesHealthView } from './components/SourcesHealthView';
import { WaterMapView } from './components/WaterMapView';
import { useLiveStream } from './hooks/useLiveStream';
import type {
  AlertEvent,
  Currency,
  GasWholesaleResponse,
  PzuResponse,
  SenResponse,
  TabId,
  WaterResponse,
} from './types/api';
import { cn } from './utils/cn';
import { apiUrl, getApiBaseUrl } from './utils/api';
import { ROMANIA_COUNTIES } from './utils/counties';
import { loadSavedProfile, saveProfile, type UserUtilityProfile } from './utils/profile';

const VALID_TABS: TabId[] = ['live', 'offers', 'house', 'water', 'alerts', 'health'];
const VALID_COUNTY_KEYS = new Set(ROMANIA_COUNTIES.map((c) => c.key));

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const t = new URLSearchParams(window.location.search).get('tab') as TabId | null;
    return t && VALID_TABS.includes(t) ? t : 'live';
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
    const fromUrl = new URLSearchParams(window.location.search).get('judet');
    if (fromUrl && VALID_COUNTY_KEYS.has(fromUrl)) return fromUrl;
    try {
      const saved = localStorage.getItem('utilitati_county');
      if (saved && VALID_COUNTY_KEYS.has(saved)) return saved;
    } catch {
      // ignore
    }
    return 'Brasov';
  });

  const [userProfile, setUserProfile] = useState<UserUtilityProfile>(() => loadSavedProfile(selectedCounty));
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('onboarding') === '1') return true;
    const saved = loadSavedProfile('Brasov');
    if (saved.completed) return false;
    // Nu întrerupem pe cineva care deschide un link direct de pe WhatsApp (?tab=...) sau ?mode=expert
    if (params.has('tab') || params.get('mode') === 'expert') return false;
    return true;
  });

  const [presetUtility, setPresetUtility] = useState<'electricitate' | 'gaze'>('electricitate');
  const [currency, setCurrency] = useState<Currency>('RON');
  const [includeVat, setIncludeVat] = useState<boolean>(true);
  const [resolution, setResolution] = useState<'15m' | '60m'>('15m');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const [pzu, setPzu] = useState<PzuResponse | null>(null);
  const [gasWholesale, setGasWholesale] = useState<GasWholesaleResponse | null>(null);
  const [sen, setSen] = useState<SenResponse | null>(null);
  const [water, setWater] = useState<WaterResponse | null>(null);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [toastAlert, setToastAlert] = useState<AlertEvent | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [apiWakingUp, setApiWakingUp] = useState(false);

  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    url.searchParams.set('judet', selectedCounty);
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
    setUserProfile((prev) => {
      const next = { ...prev, county };
      saveProfile(next);
      return next;
    });
    const url = new URL(window.location.href);
    url.searchParams.set('judet', county);
    window.history.replaceState({}, '', url.toString());
  };

  const handleSaveProfile = (next: UserUtilityProfile) => {
    const completedProfile = { ...next, completed: true };
    setUserProfile(completedProfile);
    setSelectedCounty(completedProfile.county);
    saveProfile(completedProfile);
    setProfileModalOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.set('judet', completedProfile.county);
    url.searchParams.delete('onboarding');
    window.history.replaceState({}, '', url.toString());
  };

  const handleSkipProfile = () => {
    setUserProfile((prev) => {
      const dismissed = { ...prev, completed: true };
      saveProfile(dismissed);
      return dismissed;
    });
    setProfileModalOpen(false);
  };

  const handleNavigate = (tab: TabId, utility?: 'electricitate' | 'gaze') => {
    if (utility) setPresetUtility(utility);
    handleTabChange(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loadPzu = useCallback(async (date: string, res: '15m' | '60m') => {
    try {
      const qs = new URLSearchParams({ resolution: res });
      if (date) qs.set('date', date);
      const r = await fetch(apiUrl(`/api/market/pzu?${qs}`));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as PzuResponse;
      setPzu(data);
      setApiWakingUp(false);
      if (!date && data.delivery_date) setSelectedDate(data.delivery_date);
    } catch {
      setApiWakingUp(true);
    }
  }, []);

  const loadInitial = useCallback(async () => {
    try {
      const [senRes, alertsRes, waterRes, gasRes] = await Promise.all([
        fetch(apiUrl('/api/grid/sen')).then((r) => r.json() as Promise<SenResponse>),
        fetch(apiUrl('/api/alerts')).then((r) => r.json() as Promise<{ events: AlertEvent[] }>),
        fetch(apiUrl('/api/water')).then((r) => r.json() as Promise<WaterResponse>),
        fetch(apiUrl('/api/market/gas'))
          .then((r) => (r.ok ? (r.json() as Promise<GasWholesaleResponse>) : null))
          .catch(() => null),
      ]);
      setSen(senRes);
      setEvents(alertsRes.events || []);
      setWater(waterRes);
      if (gasRes) setGasWholesale(gasRes);
      setApiWakingUp(false);
    } catch {
      setApiWakingUp(true);
    }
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
        fetch(apiUrl('/api/collectors/transelectrica-sen/run'), { method: 'POST' }),
        fetch(apiUrl('/api/collectors/opcom-pzu/run'), { method: 'POST' }),
        fetch(apiUrl('/api/collectors/brm-gas/run'), { method: 'POST' }),
      ]);
      await Promise.all([loadPzu(selectedDate, resolution), loadInitial()]);
    } finally {
      setRefreshing(false);
    }
  };

  const fxEurRon = pzu?.fx_eur_ron || gasWholesale?.fx_eur_ron || 5.3487;
  const maxWidth = expertMode ? 'max-w-[1380px]' : 'max-w-[1120px]';

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-ink">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
        selectedCounty={selectedCounty}
        onCountyChange={handleCountyChange}
        userProfile={userProfile}
        onOpenProfileModal={() => setProfileModalOpen(true)}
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

      {apiWakingUp && (
        <div
          role="status"
          aria-live="polite"
          className={cn(maxWidth, 'w-full mx-auto px-4 sm:px-6 pt-4')}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-warning-soft border border-warning/30 text-sm text-ink">
            <div className="min-w-0">
              <strong className="text-warning">Serverul de date se pornește…</strong>{' '}
              <span className="text-ink-muted">
                Pe planul gratuit Render prima pornire durează 20–40 secunde ({getApiBaseUrl() || 'API local'}).
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                loadInitial();
                loadPzu(selectedDate, resolution);
              }}
              className="min-h-9 px-3.5 py-1.5 rounded-lg bg-surface border border-border-strong text-xs font-semibold text-ink hover:bg-canvas cursor-pointer shrink-0"
            >
              Reîncearcă acum
            </button>
          </div>
        </div>
      )}

      {toastAlert && (
        <div
          role="status"
          aria-live="polite"
          className={cn(maxWidth, 'w-full mx-auto px-4 sm:px-6 pt-4')}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-ink text-white text-sm">
            <div className="flex items-center gap-2.5 min-w-0">
              <BellRing className="size-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{toastAlert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastAlert(null)}
              className="p-1 text-white/75 hover:text-white cursor-pointer"
              aria-label="Închide notificarea"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <main id="main-content" className={cn('flex-1 w-full mx-auto px-4 sm:px-6 py-6 sm:py-8', maxWidth)}>
        {activeTab === 'live' && (
          <LiveMarketView
            pzu={pzu}
            gasWholesale={gasWholesale}
            sen={sen}
            water={water}
            selectedCounty={selectedCounty}
            userProfile={userProfile}
            onOpenProfileModal={() => setProfileModalOpen(true)}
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
            userProfile={userProfile}
            expertMode={expertMode}
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
          />
        )}

        {activeTab === 'house' && (
          <HouseCostView
            selectedCounty={selectedCounty}
            water={water}
            userProfile={userProfile}
            expertMode={expertMode}
            currency={currency}
            fxEurRon={fxEurRon}
            includeVat={includeVat}
            onNavigate={handleNavigate}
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

      <footer className="border-t border-border bg-surface mt-12 safe-bottom">
        <div
          className={cn(
            maxWidth,
            'mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-sm text-ink-muted',
          )}
        >
          <div>
            <strong className="text-ink" translate="no">UtilitățiRO</strong> — informații publice despre prețurile la
            curent, gaze și apă în România.
            <span className="block sm:inline sm:ml-2 text-xs text-ink-subtle">
              Surse oficiale: OPCOM, Transelectrica, BRM, TTF, ANRE, ANRSC.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => handleExpertModeChange(!expertMode)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-primary cursor-pointer"
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>{expertMode ? 'Revino la modul simplu' : 'Mod avansat (MWh / EUR / API)'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                handleExpertModeChange(true);
                handleTabChange('health');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-xs font-semibold text-ink-muted hover:text-primary cursor-pointer"
            >
              Surse & Audit
            </button>
          </div>
        </div>
      </footer>
      <OnboardingProfileModal
        open={profileModalOpen}
        initialProfile={userProfile}
        water={water}
        onSave={handleSaveProfile}
        onSkip={handleSkipProfile}
      />
    </div>
  );
}

export default App;
