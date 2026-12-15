import {
  Bell,
  Calculator,
  Droplets,
  FileSearch,
  Home,
  MapPin,
  Server,
  SlidersHorizontal,
  UserCog,
  Zap,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Currency, TabId } from '../types/api';
import { cn } from '../utils/cn';
import { ROMANIA_COUNTIES } from '../utils/counties';
import { fmtNum } from '../utils/format';
import { hasSelectedPersonalProviders, type UserUtilityProfile } from '../utils/profile';

interface HeaderProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  selectedCounty: string;
  onCountyChange: (county: string) => void;
  userProfile: UserUtilityProfile;
  onOpenProfileModal: () => void;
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
  userProfile,
  onOpenProfileModal,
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
  const tabs: Array<{ id: TabId; label: string; mobileLabel: string; icon: typeof Home }> = [
    { id: 'live', label: expertMode ? 'Piața Live' : 'Azi', mobileLabel: 'Azi', icon: Home },
    { id: 'offers', label: 'Verifică factura', mobileLabel: 'Factură', icon: FileSearch },
    { id: 'house', label: 'Costul casei', mobileLabel: 'Casa', icon: Calculator },
    { id: 'water', label: 'Apă', mobileLabel: 'Apă', icon: Droplets },
    { id: 'alerts', label: 'Alerte', mobileLabel: 'Alerte', icon: Bell },
  ];

  if (expertMode) {
    tabs.push({ id: 'health', label: 'Date tehnice', mobileLabel: 'Tehnic', icon: Server });
  }

  const containerWidth = expertMode ? 'max-w-[1380px]' : 'max-w-[1120px]';
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(112);

  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeight = () => setHeaderHeight(Math.ceil(el.getBoundingClientRect().height));
    syncHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [expertMode]);

  return (
    <>
      <header
        ref={headerRef}
        className="fixed top-0 inset-x-0 z-30 bg-surface border-b border-border safe-top"
      >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-white focus:rounded-lg"
      >
        Sari direct la conținut
      </a>

      <div className={cn(containerWidth, 'mx-auto px-4 sm:px-6')}>
        {/* Top Row: Brand + County Picker + Status + Expert Toggle */}
        <div className="py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onTabChange('live')}
            className="flex items-center gap-2.5 text-left cursor-pointer min-w-0 group"
          >
            <span
              className="size-8 rounded-lg bg-primary text-white flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Zap className="size-4 stroke-[2.25]" />
            </span>
            <span className="leading-tight truncate">
              <span className="block font-bold text-[17px] text-ink group-hover:text-primary transition-colors duration-150" translate="no">
                UtilitățiRO
              </span>
              <span className="hidden md:block text-xs text-ink-subtle">
                Prețuri actuale la curent, gaze și apă
              </span>
            </span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="global-county-select"
              className="inline-flex items-center gap-1.5 min-h-10 px-2.5 sm:px-3 rounded-lg bg-canvas border border-border text-sm text-ink cursor-pointer hover:border-border-strong transition-colors duration-150"
            >
              <MapPin className="size-4 text-primary shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline text-ink-muted">Județ:</span>
              <select
                id="global-county-select"
                name="judet"
                value={selectedCounty}
                onChange={(e) => onCountyChange(e.target.value)}
                className="font-semibold text-ink bg-transparent focus-visible:outline-none cursor-pointer max-w-[105px] sm:max-w-none"
              >
                {ROMANIA_COUNTIES.map((c) => (
                  <option key={c.key} value={c.key} className="bg-surface text-ink">
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={onOpenProfileModal}
              aria-label="Configurează furnizorii mei de utilități"
              className={cn(
                'inline-flex items-center gap-1.5 min-h-10 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold transition-colors duration-150 cursor-pointer shrink-0',
                hasSelectedPersonalProviders(userProfile)
                  ? 'bg-primary-soft border-primary/30 text-primary hover:bg-primary-soft/80'
                  : 'bg-surface border-border text-ink hover:bg-canvas hover:border-border-strong',
              )}
            >
              <UserCog className="size-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Furnizorii mei</span>
            </button>

            <div
              className="hidden md:inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-ink-muted"
              aria-live="polite"
            >
              <span
                className={cn(
                  'size-2 rounded-full shrink-0',
                  sseConnected ? 'bg-positive' : 'bg-warning',
                )}
                aria-hidden="true"
              />
              <span>{sseConnected ? 'Date actualizate' : 'Se reconectează…'}</span>
              {expertMode && gridTimestamp && (
                <span className="font-mono tabular-nums text-ink-subtle border-l border-border pl-2">
                  SEN {gridTimestamp.slice(11)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => onExpertModeChange(!expertMode)}
              aria-pressed={expertMode}
              className={cn(
                'hidden sm:inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg border text-xs font-semibold transition-colors duration-150 cursor-pointer',
                expertMode
                  ? 'bg-ink text-white border-ink'
                  : 'bg-surface text-ink-muted border-border hover:text-ink hover:border-border-strong',
              )}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span>{expertMode ? 'Mod avansat: pornit' : 'Mod avansat'}</span>
            </button>
          </div>
        </div>

        {/* Expert currency & VAT bar */}
        {expertMode && (
          <div className="pb-2.5 pt-2 border-t border-border/70 flex flex-wrap items-center justify-end gap-3 text-xs">
            <span className="text-ink-muted">
              Curs BCE: <strong className="font-mono tabular-nums text-ink">1 EUR = {fmtNum(fxEurRon, 4)} RON</strong>
            </span>
            <div className="inline-flex rounded-lg border border-border bg-canvas p-0.5" role="group" aria-label="Monedă">
              {(['RON', 'EUR'] as Currency[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onCurrencyChange(c)}
                  className={cn(
                    'px-2.5 py-1 rounded-md font-semibold transition-colors duration-150 cursor-pointer',
                    currency === c ? 'bg-ink text-white' : 'text-ink-muted hover:text-ink',
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onIncludeVatChange(!includeVat)}
              aria-pressed={includeVat}
              className={cn(
                'px-3 py-1.5 rounded-lg border font-semibold transition-colors duration-150 cursor-pointer',
                includeVat
                  ? 'bg-primary-soft border-primary/30 text-primary'
                  : 'bg-canvas border-border text-ink-muted hover:text-ink',
              )}
            >
              {includeVat ? 'Cu TVA inclus' : 'Fără TVA'}
            </button>
          </div>
        )}

        {/* Editorial Underline Navigation — crisp, high-clarity, zero pill clutter */}
        <nav
          aria-label="Navigație principală"
          className={cn(
            'border-t border-border/70 -mx-4 px-4 sm:mx-0 sm:px-0',
            expertMode ? 'flex items-center gap-1 overflow-x-auto' : 'grid grid-cols-5 sm:flex sm:items-center sm:gap-2',
          )}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onTabChange(tab.id)}
                className={cn(
                  'inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 min-h-12 px-1 sm:px-3.5 py-2 border-b-2 text-[11px] sm:text-sm font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer',
                  active
                    ? 'border-primary text-primary'
                    : 'border-transparent text-ink-muted hover:text-ink hover:border-border-strong',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{tab.mobileLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.id === 'alerts' && alertCount > 0 && (
                  <span className="hidden sm:inline-flex items-center justify-center min-w-5 h-5 px-1.5 text-[11px] font-mono tabular-nums rounded-full bg-negative-soft text-negative font-semibold">
                    {alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
      </header>
      <div aria-hidden="true" style={{ height: headerHeight }} className="shrink-0" />
    </>
  );
}
