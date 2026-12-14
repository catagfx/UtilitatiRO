import type { Currency } from '../types/api';

const numCache = new Map<string, Intl.NumberFormat>();

export function fmtNum(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const key = `ro-${decimals}`;
  let fmt = numCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat('ro-RO', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    numCache.set(key, fmt);
  }
  return fmt.format(value);
}

export function fmtInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 }).format(Math.round(value));
}

export function fmtSignedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${fmtNum(value, 1)}%`;
}

export function fmtPriceMwh(
  ronMwh: number | null | undefined,
  currency: Currency,
  fxEurRon: number,
): string {
  if (ronMwh === null || ronMwh === undefined) return '—';
  if (currency === 'EUR') {
    return `${fmtNum(ronMwh / fxEurRon, 2)} EUR/MWh`;
  }
  return `${fmtNum(ronMwh, 2)} lei/MWh`;
}

export function convertCurrency(ron: number, currency: Currency, fxEurRon: number): number {
  return currency === 'EUR' ? ron / fxEurRon : ron;
}

export function fmtShortDateRo(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function fmtTimeShort(isoOrTs: string | null | undefined): string {
  if (!isoOrTs) return '—';
  if (isoOrTs.includes('T')) {
    const dt = new Date(isoOrTs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
  }
  return isoOrTs.slice(-8);
}

export function shortHash(hash: string | null | undefined): string {
  if (!hash) return '—';
  return hash.slice(0, 8);
}
