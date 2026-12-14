import { Activity, Bell, Droplets, Flame, Radio, Server, Zap } from 'lucide-react';
import type { Currency, TabId } from '../types/api';
import { fmtNum } from '../utils/format';

interface HeaderProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  currency: Currency;
  onCurrencyChange: (c: Currency) => void;
  includeVat: boolean;
  onIncludeVatChange: (v: boolean) => void;
  sseConnected: boolean;
  gridTimestamp: string | null;
  fxEurRon: number;
  alertCount: number;
}

const TABS: Array<{ id: TabId; label: string; icon: typeof Zap; accent: string }> = [
  { id: 'live', label: 'Piața Live (PZU & SEN)', icon: Activity, accent: 'border-primary text-primary' },
  { id: 'offers', label: 'Comparator Oferte', icon: Flame, accent: 'border-gas text-gas' },
  { id: 'water', label: 'Hartă Apă & Canal', icon: Droplets, accent: 'border-water text-water' },
  { id: 'alerts', label: 'Alerte & Istoric', icon: Bell, accent: 'border-ink text-ink' },
  { id: 'health', label: 'Surse & Health', icon: Server, accent: 'border-ink text-ink' },
];

export function Header({
  activeTab,
  onTabChange,
  currency,
  onCurrencyChange,
  includeVat,
  onIncludeVatChange,
  sseConnected,
  gridTimestamp,
  fxEurRon,
  alertCount,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-surface border-b border-border">
      {/* Top instrument strip */}
      <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-white shrink-0">
            <Zap className="w-4 h-4 stroke-[2.25]" />
          </div>
          <div className="leading-tight truncate">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[15px] tracking-tight text-ink">UtilitățiRO</span>
              <span className="hidden sm:inline-block text-xs text-ink-subtle font-normal">
                Observator prețuri energie, gaze și apă
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          {/* Live SSE & SEN telemetry beacon */}
          <div
            className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded bg-surface-subtle border border-border text-xs"
            title="Conexiune Server-Sent Events către Dispeceratul Transelectrica SEN și OPCOM PZU"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                sseConnected ? 'bg-positive live-dot' : 'bg-negative'
              }`}
            />
            <span className="font-medium text-ink">{sseConnected ? 'Live SSE' : 'Reconectare'}</span>
            {gridTimestamp && (
              <span className="font-mono tabular-nums text-ink-muted border-l border-border pl-2">
                SEN {gridTimestamp.slice(11)}
              </span>
            )}
          </div>

          {/* FX rate */}
          <div className="hidden xl:flex items-center gap-1.5 text-xs text-ink-muted">
            <Radio className="w-3.5 h-3.5 text-ink-subtle" />
            <span>EUR/RON</span>
            <span className="font-mono tabular-nums font-medium text-ink">{fmtNum(fxEurRon, 4)}</span>
          </div>

          {/* Currency toggle */}
          <div className="inline-flex rounded border border-border bg-canvas p-0.5 text-xs">
            {(['RON', 'EUR'] as Currency[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onCurrencyChange(c)}
                className={`px-2.5 py-1 rounded-[2px] font-medium transition-colors cursor-pointer ${
                  currency === c
                    ? 'bg-ink text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {/* TVA toggle */}
          <button
            type="button"
            onClick={() => onIncludeVatChange(!includeVat)}
            className={`px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer ${
              includeVat
                ? 'bg-primary-soft border-primary/30 text-primary'
                : 'bg-canvas border-border text-ink-muted hover:text-ink'
            }`}
            title="Comută afișarea prețurilor cu TVA inclus (21% electricitate/gaze, 11% apă) sau fără TVA"
          >
            {includeVat ? 'Cu TVA' : 'Fără TVA'}
          </button>
        </div>
      </div>

      {/* Navigation bar */}
      <nav className="max-w-[1440px] mx-auto px-4 lg:px-6 flex items-center gap-1 overflow-x-auto border-t border-border/70">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2.5 text-[13px] font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? tab.accent
                  : 'border-transparent text-ink-muted hover:text-ink hover:border-border-strong'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.id === 'alerts' && alertCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded-full bg-negative-soft text-negative font-semibold">
                  {alertCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
