import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Flame,
  History,
  Home,
  Info,
  ShieldCheck,
  Upload,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, OfferItem, OffersResponse } from '../types/api';
import { cn } from '../utils/cn';
import { apiUrl } from '../utils/api';
import { getCountyLabel, getZoneForCounty } from '../utils/counties';
import { convertCurrency, fmtInt, fmtNum, fmtShortDateRo, shortHash } from '../utils/format';
import { getPublicShareLink } from '../utils/share';
import type { UserUtilityProfile } from '../utils/profile';
import { WhatsAppButton } from './WhatsAppButton';

interface OfferComparatorViewProps {
  selectedCounty: string;
  initialUtility?: 'electricitate' | 'gaze';
  userProfile: UserUtilityProfile;
  expertMode: boolean;
  currency: Currency;
  fxEurRon: number;
  includeVat: boolean;
}

const ELEC_PRESETS = [
  { label: 'Garsonieră', sub: '~120 kWh/lună', kwh: 120 },
  { label: 'Apartament 2 camere', sub: '~220 kWh/lună', kwh: 220 },
  { label: 'Apartament 3–4 camere', sub: '~350 kWh/lună', kwh: 350 },
  { label: 'Casă', sub: '~550 kWh/lună', kwh: 550 },
];

const GAS_PRESETS = [
  { label: 'Doar aragaz / gătit', sub: '~150 kWh/lună', kwh: 150 },
  { label: 'Apartament (primăvară/toamnă)', sub: '~450 kWh/lună', kwh: 450 },
  { label: 'Apartament (iarnă)', sub: '~1.200 kWh/lună', kwh: 1200 },
  { label: 'Casă (iarnă)', sub: '~2.800 kWh/lună', kwh: 2800 },
];

const SWITCH_STEPS = [
  {
    step: '1',
    title: 'Alege oferta mai ieftină',
    desc: 'Compară prețul final pe kWh cu TVA inclus și verifică dacă există abonament zilnic.',
  },
  {
    step: '2',
    title: 'Intră pe POSF sau la furnizor',
    desc: 'Poți face schimbarea gratuit pe portalul oficial ANRE (posf.ro) sau direct online.',
  },
  {
    step: '3',
    title: 'Pregătește 2 documente',
    desc: 'Ai nevoie doar de cartea de identitate și ultima factură (pentru codul POD / CLC).',
  },
  {
    step: '4',
    title: 'Fără întrerupere, fără costuri',
    desc: 'Furnizorul nou rezolvă tot în max. 21 de zile. Nu se taie curentul sau gazele.',
  },
];

interface ParsedBillInfo {
  fileName: string;
  detectedAmountRon: number | null;
  detectedKwh: number | null;
  detectedProvider: string | null;
  detectedUtility: 'electricitate' | 'gaze' | null;
  note: string;
}

function parseRomanianNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  // Format românesc: 1.234,56 sau 320,40 sau 320.40
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;
  if (hasComma && hasDot) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length === 2 && parts[1].length === 3) {
      normalized = cleaned.replace('.', '');
    }
  }
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseLocalBillText(text: string, fileName: string): ParsedBillInfo {
  const compact = text.replace(/\u0000/g, ' ').replace(/[^\x20-\x7E\u00A0-\u024F\n]/g, ' ');

  const lower = compact.toLowerCase();
  let detectedUtility: 'electricitate' | 'gaze' | null = null;
  if (/(gaze naturale|cod clc|mc\s*\/\s*kwh|engie|distrigaz|delgaz grid gaze)/i.test(lower)) {
    detectedUtility = 'gaze';
  } else if (/(energie electric|cod pod|hidroelectrica|electrica furnizare|ppc energie|enel)/i.test(lower)) {
    detectedUtility = 'electricitate';
  }

  const providerMatchers: Array<[RegExp, string]> = [
    [/hidroelectrica/i, 'Hidroelectrica'],
    [/ppc\s*energie|enel/i, 'PPC Energie'],
    [/electrica\s*furnizare/i, 'Electrica Furnizare'],
    [/e\.?on\s*energie/i, 'E.ON Energie'],
    [/engie/i, 'ENGIE Romania'],
    [/premier\s*energy/i, 'Premier Energy'],
    [/nova\s*power/i, 'Nova Power & Gas'],
  ];
  let detectedProvider: string | null = null;
  for (const [rx, label] of providerMatchers) {
    if (rx.test(compact)) {
      detectedProvider = label;
      break;
    }
  }

  let detectedAmountRon: number | null = null;
  const amountPatterns = [
    /(?:total\s+de\s+plat[aă]|suma\s+de\s+plat[aă]|total\s+factur[aă]|de\s+plat[aă])\D{0,25}(\d{1,3}(?:[.\s]\d{3})*(?:[.,]\d{2})?|\d+(?:[.,]\d{1,2})?)\s*(?:lei|ron)?/i,
    /(\d{1,3}(?:[.\s]\d{3})*[.,]\d{2})\s*(?:lei|ron)/i,
  ];
  for (const rx of amountPatterns) {
    const m = compact.match(rx);
    if (m?.[1]) {
      const val = parseRomanianNumber(m[1]);
      if (val && val >= 15 && val <= 25000) {
        detectedAmountRon = Math.round(val * 100) / 100;
        break;
      }
    }
  }

  let detectedKwh: number | null = null;
  const kwhPatterns = [
    /(?:consum(?:\s+facturat|\s+total|\s+energie)?|cantitate)\D{0,25}(\d{1,4}(?:[.\s]\d{3})*(?:[.,]\d{1,2})?)\s*kwh/i,
    /(\d{2,5}(?:[.,]\d{1,2})?)\s*kwh/i,
  ];
  for (const rx of kwhPatterns) {
    const m = compact.match(rx);
    if (m?.[1]) {
      const val = parseRomanianNumber(m[1]);
      if (val && val >= 10 && val <= 30000) {
        detectedKwh = Math.round(val);
        break;
      }
    }
  }

  const foundSomething = detectedAmountRon !== null || detectedKwh !== null || detectedProvider !== null;
  const note = foundSomething
    ? 'Date extrase local din fișier. Verifică valorile de mai jos și ajustează-le dacă este necesar.'
    : 'Acest fișier PDF pare scanat (imagine) sau comprimat cu fonturi protejate. Scrie direct suma totală plătită în câmpul din stânga — durează 5 secunde.';

  return {
    fileName,
    detectedAmountRon,
    detectedKwh,
    detectedProvider,
    detectedUtility,
    note,
  };
}

function profileProviderForUtility(profile: UserUtilityProfile, util: 'electricitate' | 'gaze'): string {
  const id = util === 'gaze' ? profile.gasProviderId : profile.electricityProviderId;
  return id && id !== 'other' && id !== 'none' ? id : 'unknown';
}

export function OfferComparatorView({
  selectedCounty,
  initialUtility = 'electricitate',
  userProfile,
  expertMode,
  currency,
  fxEurRon,
  includeVat,
}: OfferComparatorViewProps) {
  const [utility, setUtility] = useState<'electricitate' | 'gaze'>(initialUtility);
  const [clientType, setClientType] = useState<'casnic' | 'noncasnic'>('casnic');
  const [pricingType, setPricingType] = useState<'all' | 'fix' | 'variabil'>('all');
  const [zoneOverride, setZoneOverride] = useState<string | null>(null);
  const [consumption, setConsumption] = useState(initialUtility === 'gaze' ? 1200 : 220);
  const [data, setData] = useState<OffersResponse | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // „Verifică factura mea” state
  const [checkMode, setCheckMode] = useState<'manual' | 'file'>('manual');
  const [billAmountInput, setBillAmountInput] = useState<string>(initialUtility === 'gaze' ? '420' : '320');
  const [billKwhInput, setBillKwhInput] = useState<string>('');
  const [currentProviderId, setCurrentProviderId] = useState<string>(() =>
    profileProviderForUtility(userProfile, initialUtility),
  );
  const [parsedBill, setParsedBill] = useState<ParsedBillInfo | null>(null);
  const [showSwitchGuide, setShowSwitchGuide] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setUtility(initialUtility);
    setConsumption(initialUtility === 'gaze' ? 1200 : 220);
    setBillAmountInput(initialUtility === 'gaze' ? '420' : '320');
    setBillKwhInput('');
    setCurrentProviderId(profileProviderForUtility(userProfile, initialUtility));
    setExpandedId(null);
  }, [initialUtility, userProfile.electricityProviderId, userProfile.gasProviderId]);

  const effectiveZone = expertMode && zoneOverride ? zoneOverride : getZoneForCounty(selectedCounty);
  const effectiveVat = expertMode ? includeVat : true;
  const effectiveCurrency: Currency = expertMode ? currency : 'RON';
  const moneyUnit = effectiveCurrency === 'EUR' ? 'EUR' : 'lei';
  const countyLabel = getCountyLabel(selectedCounty);

  const handleUtilitySwitch = (next: 'electricitate' | 'gaze') => {
    setUtility(next);
    setConsumption(next === 'gaze' ? 1200 : 220);
    setBillAmountInput(next === 'gaze' ? '420' : '320');
    setBillKwhInput('');
    setCurrentProviderId(profileProviderForUtility(userProfile, next));
    setParsedBill(null);
    setExpandedId(null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      utility,
      client_type: expertMode ? clientType : 'casnic',
      pricing_type: expertMode ? pricingType : 'all',
      zone: effectiveZone,
      consumption: String(consumption),
      include_vat: String(effectiveVat),
    });

    fetch(apiUrl(`/api/offers?${qs}`))
      .then((r) => r.json())
      .then((res: OffersResponse) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [utility, clientType, pricingType, effectiveZone, consumption, effectiveVat, expertMode]);

  const presets = utility === 'electricitate' ? ELEC_PRESETS : GAS_PRESETS;
  const offers = data?.offers ?? [];
  const bestOffer: OfferItem | null = offers[0] ?? null;

  // Unique providers for the "Furnizorul tău actual" select
  const providerOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; unitPriceRon: number }>();
    for (const o of offers) {
      const existing = map.get(o.provider_id);
      if (!existing || o.estimate.effective_price_per_kwh > existing.unitPriceRon) {
        map.set(o.provider_id, {
          id: o.provider_id,
          name: o.provider_name,
          unitPriceRon: o.estimate.effective_price_per_kwh,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ro'));
  }, [offers]);

  // Compute „Verifică factura mea” savings dynamically from real county tariffs
  const billAnalysis = useMemo(() => {
    if (!bestOffer) return null;
    const paidRon = parseRomanianNumber(billAmountInput);
    const explicitKwh = parseRomanianNumber(billKwhInput);
    if (!paidRon && !explicitKwh) return null;

    // Reference unit price for user's current provider (or upper-market typical tariff if unknown)
    const typicalHigherOffer =
      offers.length > 2
        ? offers[Math.max(1, Math.floor(offers.length * 0.7))]
        : offers[offers.length - 1] ?? bestOffer;

    const selectedProvider = providerOptions.find((p) => p.id === currentProviderId) ?? null;
    const referenceUnitRon = selectedProvider
      ? selectedProvider.unitPriceRon
      : Math.max(typicalHigherOffer.estimate.effective_price_per_kwh, bestOffer.estimate.effective_price_per_kwh * 1.15);

    const estimatedKwh = explicitKwh
      ? Math.round(explicitKwh)
      : Math.max(15, Math.round((paidRon as number) / Math.max(referenceUnitRon, 0.2)));

    const currentBillRon = paidRon ?? Math.round(estimatedKwh * referenceUnitRon);

    // Recalculate cheapest offer monthly cost at user's exact/estimated kWh
    const bestFixedDailyRon = bestOffer.estimate.daily_subscription_with_vat;
    const bestVariableUnitRon =
      bestOffer.estimate.monthly_kwh > 0
        ? Math.max(
            0.15,
            (bestOffer.estimate.estimated_monthly_bill_ron - bestFixedDailyRon * 30) /
              bestOffer.estimate.monthly_kwh,
          )
        : bestOffer.estimate.effective_price_per_kwh;

    let bestBillAtUserKwh = estimatedKwh * bestVariableUnitRon + bestFixedDailyRon * 30;
    if (utility === 'gaze' && data?.gas_protection_cap_ron_kwh_with_vat) {
      const capBill = estimatedKwh * data.gas_protection_cap_ron_kwh_with_vat;
      bestBillAtUserKwh = Math.min(bestBillAtUserKwh, capBill);
    }

    const monthlySavingsRon = Math.max(0, currentBillRon - bestBillAtUserKwh);
    const annualSavingsRon = monthlySavingsRon * 12;
    const currentEffectivePerKwh = estimatedKwh > 0 ? currentBillRon / estimatedKwh : referenceUnitRon;
    const bestEffectivePerKwh = estimatedKwh > 0 ? bestBillAtUserKwh / estimatedKwh : bestOffer.estimate.effective_price_per_kwh;

    return {
      estimatedKwh,
      usedExplicitKwh: Boolean(explicitKwh),
      currentBillRon,
      bestBillAtUserKwh,
      monthlySavingsRon,
      annualSavingsRon,
      currentEffectivePerKwh,
      bestEffectivePerKwh,
      providerLabel: selectedProvider ? selectedProvider.name : 'furnizorul actual',
    };
  }, [bestOffer, offers, providerOptions, currentProviderId, billAmountInput, billKwhInput, utility, data]);

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const textUtf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
      const result = parseLocalBillText(textUtf8, file.name);
      setParsedBill(result);

      if (result.detectedUtility && result.detectedUtility !== utility) {
        setUtility(result.detectedUtility);
      }
      if (result.detectedAmountRon !== null) {
        setBillAmountInput(String(Math.round(result.detectedAmountRon)));
      }
      if (result.detectedKwh !== null) {
        setBillKwhInput(String(result.detectedKwh));
        setConsumption(result.detectedKwh);
      }
      if (result.detectedProvider) {
        const match = providerOptions.find((p) =>
          p.name.toLowerCase().includes(result.detectedProvider!.toLowerCase().split(' ')[0]),
        );
        if (match) setCurrentProviderId(match.id);
      }
    } catch {
      setParsedBill({
        fileName: file.name,
        detectedAmountRon: null,
        detectedKwh: null,
        detectedProvider: null,
        detectedUtility: null,
        note: 'Nu am putut citi fișierul local. Introdu suma plătită în câmpul din modul rapid.',
      });
    }
  };

  const whatsAppBillMessage = useMemo(() => {
    const shareLink = getPublicShareLink(selectedCounty, 'offers');
    const utilLabel = utility === 'gaze' ? 'gaze naturale' : 'curent electric';
    if (billAnalysis && bestOffer) {
      if (billAnalysis.monthlySavingsRon >= 15) {
        return (
          `Am verificat factura la ${utilLabel} pe UtilitățiRO (${countyLabel}):\n` +
          `• Factura actuală: ~${fmtNum(billAnalysis.currentBillRon, 0)} lei/lună (~${fmtInt(billAnalysis.estimatedKwh)} kWh)\n` +
          `• Cea mai ieftină ofertă (${bestOffer.provider_name}): ~${fmtNum(billAnalysis.bestBillAtUserKwh, 0)} lei/lună\n` +
          `• Economie estimată: ~${fmtNum(billAnalysis.monthlySavingsRon, 0)} lei/lună (~${fmtNum(billAnalysis.annualSavingsRon, 0)} lei/an)\n\n` +
          `Verifică și factura ta aici: ${shareLink}`
        );
      }
      return (
        `Am verificat factura la ${utilLabel} pe UtilitățiRO (${countyLabel}):\n` +
        `• Cea mai ieftină ofertă acum: ${bestOffer.provider_name} — ${fmtNum(bestOffer.estimate.effective_price_per_kwh, 2)} lei/kWh (TVA inclus)\n\n` +
        `Vezi ofertele din ${countyLabel}: ${shareLink}`
      );
    }
    return `Compară ofertele de ${utilLabel} din ${countyLabel} pe UtilitățiRO: ${shareLink}`;
  }, [billAnalysis, bestOffer, selectedCounty, countyLabel, utility]);

  return (
    <div className="space-y-8">
      {/* 1. VERIFICĂ FACTURA MEA — Hero Actionable Tool */}
      <section className="bg-surface border border-border rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
              Verificare rapidă · {countyLabel}
            </div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
              Verifică dacă plătești prea mult pe factură
            </h1>
            <p className="text-[15px] text-ink-muted">
              Spune-ne cât ai plătit luna trecută sau încarcă factura (rămâne doar pe telefonul tău). Îți arătăm
              imediat cât poți economisi pe an în {countyLabel}.
            </p>
          </div>

          {/* Utility switch */}
          <div
            className="inline-flex w-full sm:w-auto p-1 rounded-lg bg-canvas border border-border gap-1 self-start shrink-0"
            role="group"
            aria-label="Alege utilitatea"
          >
            <button
              type="button"
              onClick={() => handleUtilitySwitch('electricitate')}
              className={cn(
                'flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 py-2 rounded-md text-sm font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer',
                utility === 'electricitate'
                  ? 'bg-primary text-white'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Zap className="size-4 shrink-0" aria-hidden="true" />
              Curent electric
            </button>
            <button
              type="button"
              onClick={() => handleUtilitySwitch('gaze')}
              className={cn(
                'flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 min-h-10 px-3.5 py-2 rounded-md text-sm font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer',
                utility === 'gaze'
                  ? 'bg-primary text-white'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Flame className="size-4 shrink-0" aria-hidden="true" />
              Gaze naturale
            </button>
          </div>
        </div>

        {/* Mode selector: Manual (10s) vs Local PDF/TXT */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          <button
            type="button"
            onClick={() => setCheckMode('manual')}
            className={cn(
              'inline-flex items-center gap-2 min-h-10 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors duration-150 cursor-pointer border',
              checkMode === 'manual'
                ? 'bg-primary-soft text-primary border-primary/30'
                : 'bg-canvas text-ink-muted border-border hover:text-ink',
            )}
          >
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            Introdu suma plătită (10 secunde)
          </button>
          <button
            type="button"
            onClick={() => setCheckMode('file')}
            className={cn(
              'inline-flex items-center gap-2 min-h-10 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors duration-150 cursor-pointer border',
              checkMode === 'file'
                ? 'bg-primary-soft text-primary border-primary/30'
                : 'bg-canvas text-ink-muted border-border hover:text-ink',
            )}
          >
            <Upload className="size-4 shrink-0" aria-hidden="true" />
            Încarcă factura (PDF / TXT)
          </button>
        </div>

        {/* Inputs + Live Verdict */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Form or Upload */}
          <div className="lg:col-span-6 space-y-4">
            {checkMode === 'file' && (
              <div className="p-4 rounded-xl bg-canvas border border-dashed border-border-strong space-y-3">
                <div className="flex items-start gap-3">
                  <Upload className="size-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-ink">
                      Încarcă factura PDF sau TXT de la furnizor
                    </div>
                    <p className="text-xs text-ink-muted">
                      Citirea se face 100% local, în browser. Fișierul nu este încărcat și nu pleacă de pe
                      dispozitivul tău.
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.csv,application/pdf,text/plain"
                  onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
                  className="sr-only"
                  id="bill-file-upload"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="bill-file-upload"
                    className="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-lg bg-surface border border-border-strong text-sm font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
                  >
                    <Upload className="size-4 text-primary" aria-hidden="true" />
                    Alege fișierul facturii
                  </label>
                  {parsedBill && (
                    <span className="text-xs font-mono text-ink-muted truncate max-w-[220px]">
                      {parsedBill.fileName}
                    </span>
                  )}
                </div>
                {parsedBill && (
                  <p className="text-xs text-ink-muted bg-surface border border-border rounded-lg p-3">
                    {parsedBill.note}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="bill-amount-ron" className="block text-sm font-semibold text-ink mb-1.5">
                  Cât ai plătit ultima factură?
                </label>
                <div className="flex items-center bg-canvas border border-border-strong rounded-lg px-3 min-h-11 focus-within:border-primary">
                  <input
                    id="bill-amount-ron"
                    name="bill_amount_ron"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={billAmountInput}
                    onChange={(e) => setBillAmountInput(e.target.value)}
                    placeholder={utility === 'gaze' ? '420' : '320'}
                    className="w-full text-base font-bold tabular-nums text-ink bg-transparent focus:outline-none"
                  />
                  <span className="ml-2 text-sm text-ink-muted font-medium shrink-0">lei / lună</span>
                </div>
              </div>

              <div>
                <label htmlFor="bill-provider-select" className="block text-sm font-semibold text-ink mb-1.5">
                  Furnizorul tău actual
                </label>
                <select
                  id="bill-provider-select"
                  name="current_provider"
                  value={currentProviderId}
                  onChange={(e) => setCurrentProviderId(e.target.value)}
                  className="w-full min-h-11 px-3 rounded-lg bg-canvas border border-border-strong text-sm font-medium text-ink cursor-pointer"
                >
                  <option value="unknown">Nu știu / Alt furnizor</option>
                  {providerOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="bill-exact-kwh" className="block text-sm font-medium text-ink-muted mb-1.5">
                Consumul de pe factură în kWh <span className="text-ink-subtle">(opțional — îl estimăm noi dacă nu știi)</span>
              </label>
              <div className="flex items-center bg-canvas border border-border rounded-lg px-3 min-h-11 max-w-xs focus-within:border-primary">
                <input
                  id="bill-exact-kwh"
                  name="bill_exact_kwh"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={billKwhInput}
                  onChange={(e) => setBillKwhInput(e.target.value)}
                  placeholder={billAnalysis ? `Estimat: ~${fmtInt(billAnalysis.estimatedKwh)}` : 'ex: 240'}
                  className="w-full text-sm font-semibold tabular-nums text-ink bg-transparent focus:outline-none"
                />
                <span className="ml-2 text-xs text-ink-muted shrink-0">kWh / lună</span>
              </div>
            </div>
          </div>

          {/* Right: Verdict Ledger */}
          <div className="lg:col-span-6">
            {billAnalysis && bestOffer ? (
              <div className="rounded-xl border border-border bg-canvas p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                      Rezultat pentru {countyLabel}
                    </div>
                    {billAnalysis.monthlySavingsRon >= 15 ? (
                      <h2 className="mt-1 text-xl sm:text-2xl font-bold text-ink leading-snug">
                        Poți economisi{' '}
                        <span className="text-positive tabular-nums">
                          ~{fmtNum(convertCurrency(billAnalysis.annualSavingsRon, effectiveCurrency, fxEurRon), 0)}{' '}
                          {moneyUnit}/an
                        </span>
                      </h2>
                    ) : (
                      <h2 className="mt-1 text-xl font-bold text-ink leading-snug">
                        Factura ta este deja foarte bună
                      </h2>
                    )}
                    <p className="text-sm text-ink-muted mt-1">
                      {billAnalysis.monthlySavingsRon >= 15 ? (
                        <>
                          Aproximativ{' '}
                          <strong className="text-ink tabular-nums">
                            {fmtNum(convertCurrency(billAnalysis.monthlySavingsRon, effectiveCurrency, fxEurRon), 0)}{' '}
                            {moneyUnit}/lună
                          </strong>{' '}
                          mai puțin la {bestOffer.provider_name} ({bestOffer.name}), pentru un consum{' '}
                          {billAnalysis.usedExplicitKwh ? 'introdus' : 'estimat'} de{' '}
                          <strong className="text-ink tabular-nums">{fmtInt(billAnalysis.estimatedKwh)} kWh/lună</strong>.
                        </>
                      ) : (
                        <>
                          Pentru ~{fmtInt(billAnalysis.estimatedKwh)} kWh/lună, ești deja la nivelul celei mai ieftine
                          oferte din {countyLabel} ({bestOffer.provider_name}).
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Crisp side-by-side comparison */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="bg-surface border border-border rounded-lg p-3.5">
                    <div className="text-xs text-ink-muted">Plătești acum</div>
                    <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                      {fmtNum(convertCurrency(billAnalysis.currentBillRon, effectiveCurrency, fxEurRon), 0)}{' '}
                      <span className="text-xs font-medium text-ink-muted">{moneyUnit}/lună</span>
                    </div>
                    <div className="text-xs text-ink-subtle tabular-nums mt-0.5">
                      ~{fmtNum(convertCurrency(billAnalysis.currentEffectivePerKwh, effectiveCurrency, fxEurRon), 2)}{' '}
                      {moneyUnit}/kWh
                    </div>
                  </div>
                  <div className="bg-surface border border-positive/40 rounded-lg p-3.5">
                    <div className="text-xs font-semibold text-positive truncate">
                      {bestOffer.provider_name}
                    </div>
                    <div className="mt-1 text-xl font-bold tabular-nums text-ink">
                      {fmtNum(convertCurrency(billAnalysis.bestBillAtUserKwh, effectiveCurrency, fxEurRon), 0)}{' '}
                      <span className="text-xs font-medium text-ink-muted">{moneyUnit}/lună</span>
                    </div>
                    <div className="text-xs text-positive font-medium tabular-nums mt-0.5">
                      {fmtNum(convertCurrency(billAnalysis.bestEffectivePerKwh, effectiveCurrency, fxEurRon), 2)}{' '}
                      {moneyUnit}/kWh
                    </div>
                  </div>
                </div>

                {/* Single Primary CTA + Secondary WhatsApp + Apply to list */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={bestOffer.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors duration-150"
                  >
                    <span>Vezi oferta {bestOffer.provider_name}</span>
                    <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
                  </a>
                  <WhatsAppButton message={whatsAppBillMessage} label="Trimite pe WhatsApp" />
                  {consumption !== billAnalysis.estimatedKwh && (
                    <button
                      type="button"
                      onClick={() => setConsumption(billAnalysis.estimatedKwh)}
                      className="text-xs font-semibold text-primary hover:underline cursor-pointer py-2"
                    >
                      Aplică {fmtInt(billAnalysis.estimatedKwh)} kWh în lista de mai jos
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-canvas p-5 text-sm text-ink-muted">
                Introdu suma de pe ultima factură pentru a vedea economia estimată în {countyLabel}.
              </div>
            )}
          </div>
        </div>

        {/* Gas cap info strip */}
        {utility === 'gaze' && (
          <div className="flex items-start gap-3 p-4 rounded-lg bg-gas-soft border border-gas/20 text-sm text-ink">
            <ShieldCheck className="size-5 text-gas shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>Protecție legală la gaze:</strong> Până pe <strong>31 martie 2027</strong>, prețul final pentru
              populație este limitat prin OUG nr. 12/2026 la cel mult <strong>0,31 lei/kWh</strong> (TVA inclus).
              Plătești mereu valoarea mai mică dintre contract și plafon.
            </div>
          </div>
        )}

        {/* 4-Step Free Switching Guide (POSF) */}
        <div className="border-t border-border pt-4">
          <button
            type="button"
            onClick={() => setShowSwitchGuide((v) => !v)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-ink hover:text-primary transition-colors duration-150 cursor-pointer"
            aria-expanded={showSwitchGuide}
          >
            <span>Cum schimbi furnizorul gratuit în 4 pași (fără întrerupere)</span>
            {showSwitchGuide ? (
              <ChevronUp className="size-4 text-ink-muted" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
            )}
          </button>

          {showSwitchGuide && (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {SWITCH_STEPS.map((s) => (
                  <div key={s.step} className="p-4 rounded-lg bg-canvas border border-border space-y-1.5">
                    <div className="text-xs font-mono font-semibold text-primary">Pasul {s.step}</div>
                    <div className="font-bold text-sm text-ink">{s.title}</div>
                    <p className="text-xs text-ink-muted leading-relaxed">{s.desc}</p>
                  </div>
                ))}
              </div>
              <a
                href="https://posf.ro/comparator"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
              >
                <span>Deschide portalul oficial gratuit POSF (ANRE)</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </section>

      {/* 2. ALL OFFERS IN COUNTY — Clean Comparator Ledger */}
      <section className="space-y-4">
        <div className="bg-surface border border-border rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-ink">
                Toate ofertele din {countyLabel} ({offers.length})
              </h2>
              <p className="text-sm text-ink-muted mt-0.5">
                Ordonate automat de la cea mai mică factură lunară, cu toate taxele și rețeaua incluse.
              </p>
            </div>
            {loading && <span className="text-xs text-ink-subtle">Se recalculează…</span>}
          </div>

          {/* Household Type Presets */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {presets.map((p) => {
              const active = consumption === p.kwh;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setConsumption(p.kwh)}
                  className={cn(
                    'p-3.5 rounded-lg border text-left transition-colors duration-150 cursor-pointer',
                    active
                      ? 'bg-primary-soft border-primary text-ink'
                      : 'bg-canvas border-border text-ink hover:bg-surface-subtle',
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    {p.kwh >= 500 ? (
                      <Home className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                    ) : (
                      <Building2 className="size-4 text-ink-muted shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{p.label}</span>
                  </div>
                  <div className="text-xs text-ink-muted mt-1">{p.sub}</div>
                </button>
              );
            })}
          </div>

          {/* Exact kWh + Distribution zone */}
          <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-sm font-medium text-ink-muted" htmlFor="exact-kwh">
                Consum pentru comparație:
              </label>
              <div className="inline-flex items-center bg-canvas border border-border-strong rounded-lg px-3 min-h-10">
                <input
                  id="exact-kwh"
                  name="comparison_kwh"
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={50000}
                  value={consumption}
                  onChange={(e) => setConsumption(Math.max(10, Number(e.target.value) || 10))}
                  className="w-20 text-right font-bold tabular-nums text-sm text-ink bg-transparent focus:outline-none"
                />
                <span className="ml-2 text-xs text-ink-muted font-medium">kWh / lună</span>
              </div>
            </div>

            {expertMode ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Operator distribuție"
                  value={effectiveZone}
                  onChange={(e) => setZoneOverride(e.target.value)}
                  className="min-h-9 px-3 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
                >
                  {(data?.distribution_zones ?? []).map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Tip client"
                  value={clientType}
                  onChange={(e) => setClientType(e.target.value as 'casnic' | 'noncasnic')}
                  className="min-h-9 px-3 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
                >
                  <option value="casnic">Client casnic</option>
                  <option value="noncasnic">Firmă / IMM</option>
                </select>
                <select
                  aria-label="Tip preț"
                  value={pricingType}
                  onChange={(e) => setPricingType(e.target.value as 'all' | 'fix' | 'variabil')}
                  className="min-h-9 px-3 bg-canvas border border-border rounded-lg text-ink cursor-pointer"
                >
                  <option value="all">Fix + Variabil</option>
                  <option value="fix">Doar preț fix</option>
                  <option value="variabil">Doar variabil</option>
                </select>
              </div>
            ) : (
              <div className="text-xs text-ink-subtle">
                Rețea {countyLabel}: <strong className="text-ink-muted">{data?.selected_zone.name || '—'}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Clean Offer Rows */}
        <div className="bg-surface border border-border rounded-xl divide-y divide-border overflow-hidden">
          {offers.map((offer) => {
            const expanded = expandedId === offer.id;
            const isUserProvider = currentProviderId !== 'unknown' && offer.provider_id === currentProviderId;
            const billDisp = convertCurrency(offer.estimate.estimated_monthly_bill_ron, effectiveCurrency, fxEurRon);
            const unitDisp = convertCurrency(offer.estimate.effective_price_per_kwh, effectiveCurrency, fxEurRon);
            const diffDisp = convertCurrency(offer.diff_vs_cheapest_ron, effectiveCurrency, fxEurRon);
            const subWithVat = convertCurrency(offer.estimate.daily_subscription_with_vat, effectiveCurrency, fxEurRon);

            return (
              <div
                key={offer.id}
                className={cn(
                  offer.rank === 1 ? 'bg-positive-soft/25' : isUserProvider ? 'bg-primary-soft/35' : undefined,
                )}
              >
                <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  {/* Left: Provider + Plain Badges */}
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className={cn(
                          'size-6 rounded-md flex items-center justify-center text-xs font-bold tabular-nums shrink-0',
                          offer.rank === 1
                            ? 'bg-positive text-white'
                            : 'bg-surface-subtle text-ink-muted',
                        )}
                      >
                        {offer.rank}
                      </span>
                      <h3 className="text-base font-bold text-ink">{offer.provider_name}</h3>
                      <span className="text-sm text-ink-muted">— {offer.name}</span>
                      {isUserProvider && (
                        <span className="px-2 py-0.5 rounded-md bg-primary-soft text-primary text-xs font-semibold">
                          Furnizorul tău actual
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-8 text-xs text-ink-muted">
                      <span>{offer.pricing_type === 'fix' ? 'Preț fix 12 luni' : 'Preț variabil'}</span>
                      <span aria-hidden="true">·</span>
                      {offer.estimate.daily_subscription_no_vat > 0 ? (
                        <span className="text-warning font-medium">
                          Abonament {fmtNum(subWithVat, 2)} {moneyUnit}/zi
                        </span>
                      ) : (
                        <span className="text-positive font-medium inline-flex items-center gap-1">
                          <CheckCircle2 className="size-3.5" aria-hidden="true" />
                          Fără abonament zilnic
                        </span>
                      )}
                      {offer.scrape_status === 'live_scraped' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-primary font-medium">Verificat live</span>
                        </>
                      )}
                      {offer.estimate.gas_cap_applied && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-positive font-medium">Plafon legal 0,31 lei/kWh</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Price + Expand */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pl-8 sm:pl-0 shrink-0">
                    <div className="text-left sm:text-right">
                      <div className="text-2xl font-bold tabular-nums text-ink leading-none">
                        {fmtNum(billDisp, 0)}{' '}
                        <span className="text-xs font-semibold text-ink-muted">{moneyUnit}/lună</span>
                      </div>
                      <div className="text-xs text-ink-muted tabular-nums mt-1">
                        {fmtNum(unitDisp, 2)} {moneyUnit}/kWh
                        {offer.rank === 1 ? (
                          <span className="ml-2 font-semibold text-positive">Cel mai ieftin</span>
                        ) : (
                          <span className="ml-2 font-semibold text-negative">
                            +{fmtNum(diffDisp, 0)} {moneyUnit}/lună
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : offer.id)}
                      aria-expanded={expanded}
                      className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg border border-border bg-surface text-xs font-semibold text-ink hover:bg-surface-subtle transition-colors duration-150 cursor-pointer"
                    >
                      <span>{expanded ? 'Ascunde' : 'Detalii factură'}</span>
                      {expanded ? (
                        <ChevronUp className="size-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-5 pb-5 pt-4 border-t border-border bg-canvas grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
                    <div className="space-y-2.5">
                      <h4 className="font-semibold text-ink text-sm">
                        Componentele facturii pentru {fmtInt(offer.estimate.monthly_kwh)} kWh/lună
                      </h4>
                      <div className="space-y-1.5 bg-surface border border-border rounded-lg p-4 text-xs sm:text-sm">
                        <div className="flex justify-between">
                          <span className="text-ink-muted">Energia activă (furnizor)</span>
                          <strong className="tabular-nums">
                            {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.energie, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-ink-muted">Transport și distribuție (rețea)</span>
                          <strong className="tabular-nums">
                            {fmtNum(
                              convertCurrency(
                                offer.estimate.components_monthly_ron.distributie +
                                  offer.estimate.components_monthly_ron.transport_taxe,
                                effectiveCurrency,
                                fxEurRon,
                              ),
                              2,
                            )}{' '}
                            {moneyUnit}
                          </strong>
                        </div>
                        {offer.estimate.components_monthly_ron.abonament > 0 && (
                          <div className="flex justify-between">
                            <span className="text-ink-muted">Abonament fix (30 zile)</span>
                            <strong className="tabular-nums">
                              {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.abonament, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </strong>
                          </div>
                        )}
                        {effectiveVat && (
                          <div className="flex justify-between">
                            <span className="text-ink-muted">TVA ({Math.round(offer.estimate.vat_rate * 100)}%)</span>
                            <strong className="tabular-nums">
                              {fmtNum(convertCurrency(offer.estimate.components_monthly_ron.tva, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </strong>
                          </div>
                        )}
                        {offer.estimate.gas_cap_applied && (
                          <div className="flex justify-between text-positive font-semibold">
                            <span>Reducere din plafonul legal</span>
                            <span className="tabular-nums">
                              -{fmtNum(convertCurrency(offer.estimate.gas_cap_savings_ron, effectiveCurrency, fxEurRon), 2)} {moneyUnit}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between pt-2 border-t border-border font-bold text-ink">
                          <span>Total estimat lunar</span>
                          <span className="tabular-nums">
                            {fmtNum(billDisp, 2)} {moneyUnit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 flex flex-col justify-between">
                      <div className="space-y-2.5">
                        <div className="flex items-start gap-2 text-xs sm:text-sm text-ink-muted">
                          <Info className="size-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{offer.notes}</span>
                        </div>
                        {expertMode && (
                          <div className="pt-1 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                              <History className="size-3.5" aria-hidden="true" />
                              <span>Audit v{offer.version_no} · {shortHash(offer.content_hash)}</span>
                            </div>
                            {offer.history.map((h) => (
                              <div
                                key={h.date}
                                className="flex justify-between text-xs font-mono text-ink-muted bg-surface px-2.5 py-1 rounded border border-border"
                              >
                                <span>{fmtShortDateRo(h.date)}</span>
                                <span>{fmtNum(h.active_energy_no_vat, 4)} lei/kWh (fără TVA)</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2">
                        <a
                          href={offer.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-lg bg-primary text-white font-semibold text-sm hover:bg-primary-hover transition-colors duration-150"
                        >
                          <span>Pagina oficială a ofertei</span>
                          <ExternalLink className="size-4" aria-hidden="true" />
                        </a>
                        <a
                          href="https://posf.ro/comparator"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 min-h-10 px-3.5 py-2 rounded-lg border border-border bg-surface text-ink font-semibold text-sm hover:bg-surface-subtle transition-colors duration-150"
                        >
                          <span>Schimbă pe POSF</span>
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
