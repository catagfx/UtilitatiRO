import { Bell, Droplets, Flame, Home, MapPin, Server, SlidersHorizontal, Zap } from 'lucide-react';
import type { Currency, TabId } from '../types/api';
import { ROMANIA_COUNTIES } from '../utils/counties';
import { fmtNum } from '../utils/format';

interface HeaderProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  selectedCounty: string;
  onCountyChange: (county: string) => void;
  expertMode: boolean;
  onExpertModeChange: (expert: boolean) => void;
  currency: Currency;
  onCurrencyChange: (c: Currency) => void;
  includeVat: boolean;
  onIncludeVatChange: (v: boolean) => void;
  sseConnected: boolean;
  gridTimestamp: string | null;
  fxEurRon: number;
  alertCount: number;
}

export function Header({
  activeTab,
  onTabChange,
  selectedCounty,
  onCountyChange,
  expertMode,
  onExpertModeChange,
  currency,
  onCurrencyChange,
  includeVat,
  onIncludeVatChange,
  sseConnected,
  gridTimestamp,
  fxEurRon,
  alertCount,
}: HeaderProps) {
  const tabs: Array<{ id: TabId; label: string; icon: typeof Home; activeStyle: string }> = [
    {
      id: 'live',
      label: expertMode ? 'Piața Live (PZU & SEN)' : 'Acasă',
      icon: Home,
      activeStyle: 'bg-primary text-white border-primary shadow-xs',
    },
    {
      id: 'offers',
      label: expertMode ? 'Comparator Oferte' : 'Curent & Gaze',
      icon: Flame,
      activeStyle: 'bg-gas text-white border-gas shadow-xs',
    },
    {
      id: 'water',
      label: expertMode ? 'Hartă Apă & Canal' : 'Apă',
      icon: Droplets,
      activeStyle: 'bg-water text-white border-water shadow-xs',
    },
    {
      id: 'alerts',
      label: 'Alerte',
      icon: Bell,
      activeStyle: 'bg-ink text-white border-ink shadow-xs',
    },
  ];

  if (expertMode) {
    tabs.push({
      id: 'health',
      label: 'Date tehnice & Health',
      icon: Server,
      activeStyle: 'bg-ink text-white border-ink shadow-xs',
    });
  }

  return (
    <header className="sticky top-0 z-30 bg-surface border-b border-border shadow-[0_1px_4px_rgba(16,32,51,0.04)]">
      <div className={`${expertMode ? 'max-w-[1400px]' : 'max-w-[1160px]'} mx-auto px-4 sm:px-6`}>
        {/* Top Row: Brand + County Picker + Simple/Expert Switch */}
        <div className="py-2.5 sm:py-3 flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => onTabChange('live')}
            className="flex items-center gap-2.5 sm:gap-3 text-left cursor-pointer group min-w-0"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-primary flex items-center justify-center text-white shrink-0">
              <Zap className="w-5 h-5 stroke-[2.25]" />
            </div>
            <div className="leading-tight truncate">
              <div className="font-bold text-[17px] sm:text-[18px] tracking-tight text-ink group-hover:text-primary transition-colors">
                UtilitățiRO
              </div>
              <div className="text-[13px] text-ink-muted hidden md:block">
                Prețuri la curent, gaze și apă pe înțelesul tuturor
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global County Picker — effortless personalization */}
            <label className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-primary-soft border border-primary/20 text-sm text-ink cursor-pointer">
              <MapPin className="w-4 h-4 text-primary shrink-0" />
              <span className="hidden lg:inline text-ink-muted font-medium">Județul tău:</span>
              <select
                aria-label="Alege județul tău"
                value={selectedCounty}
                onChange={(e) => onCountyChange(e.target.value)}
                className="font-semibold text-primary bg-transparent focus:outline-none cursor-pointer pr-0.5 max-w-[125px] sm:max-w-none"
              >
                {ROMANIA_COUNTIES.map((c) => (
                  <option key={c.key} value={c.key} className="text-ink bg-white">
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Reassuring Live Badge */}
            <div
              className="hidden md:inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-positive-soft text-positive text-xs font-semibold"
              title="Datele se actualizează automat din surse oficiale românești"
            >
              <span className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-positive live-dot' : 'bg-warning'}`} />
              <span>{sseConnected ? 'Actualizat live' : 'Se actualizează...'}</span>
              {expertMode && gridTimestamp && (
                <span className="font-mono font-normal border-l border-positive/30 pl-2">
                  SEN {gridTimestamp.slice(11)}
                </span>
              )}
            </div>

            {/* Mode Switch: Simplu vs Avansat (desktop; pe mobil e în subsol ca să nu încarce antetul) */}
            <button
              type="button"
              onClick={() => onExpertModeChange(!expertMode)}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                expertMode
                  ? 'bg-ink text-white border-ink'
                  : 'bg-surface text-ink-muted border-border hover:text-ink hover:bg-canvas'
              }`}
              title="Comută între modul simplu (pe înțelesul tuturor) și modul avansat (date tehnice de bursă)"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Mod avansat</span>
              <span
                className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  expertMode ? 'bg-white/20 text-white' : 'bg-surface-subtle text-ink-subtle'
                }`}
              >
                {expertMode ? 'PORNIT' : 'OPRIT'}
              </span>
            </button>
          </div>
        </div>

        {/* Expert-only quick controls row */}
        {expertMode && (
          <div className="pb-2.5 flex flex-wrap items-center justify-end gap-2.5 text-xs border-t border-border/60 pt-2">
            <span className="text-ink-muted">
              Curs BCE: <strong className="font-mono text-ink">1 EUR = {fmtNum(fxEurRon, 4)} RON</strong>
            </span>
            <div className="inline-flex rounded-lg border border-border bg-canvas p-0.5">
              {(['RON', 'EUR'] as Currency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onCurrencyChange(c)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    currency === c ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onIncludeVatChange(!includeVat)}
              className={`px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                includeVat
                  ? 'bg-primary-soft border-primary/30 text-primary'
                  : 'bg-canvas border-border text-ink-muted'
              }`}
            >
              {includeVat ? 'Prețuri cu TVA' : 'Prețuri fără TVA'}
            </button>
          </div>
        )}

        {/* Primary Navigation Buttons — all 4 visible on mobile without horizontal scrolling */}
        <nav className={`pb-2.5 pt-1 ${expertMode ? 'flex overflow-x-auto' : 'grid grid-cols-4 sm:flex'} gap-1.5 sm:gap-2`}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const shortMobileLabel = tab.id === 'offers' && !expertMode ? 'Factură' : tab.label;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2 sm:px-5 py-2 sm:py-2.5 min-h-[44px] rounded-xl border text-xs sm:text-[15px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? tab.activeStyle
                    : 'bg-canvas border-border text-ink hover:bg-surface-subtle'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="sm:hidden">{shortMobileLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.id === 'alerts' && alertCount > 0 && (
                  <span
                    className={`hidden sm:inline-block px-2 py-0.5 text-xs font-mono rounded-full font-bold ${
                      active ? 'bg-white/25 text-white' : 'bg-negative-soft text-negative'
                    }`}
                  >
                    {alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
