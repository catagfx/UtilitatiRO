import type { WaterOperator, WaterResponse } from '../types/api';

export interface UserUtilityProfile {
  county: string;
  electricityProviderId: string; // provider_id | 'other'
  gasProviderId: string; // provider_id | 'other' | 'none'
  waterOperatorId: string; // 'auto' | operator.id | 'none'
  completed: boolean;
}

export const PROFILE_STORAGE_KEY = 'utilitati_profile_v1';

export const ELECTRICITY_PROVIDERS: Array<{ id: string; label: string; hint?: string }> = [
  { id: 'hidroelectrica', label: 'Hidroelectrica' },
  { id: 'ppc-energie', label: 'PPC Energie', hint: 'fost Enel' },
  { id: 'electrica-furnizare', label: 'Electrica Furnizare' },
  { id: 'eon-energie', label: 'E.ON Energie' },
  { id: 'engie-romania', label: 'Engie România' },
  { id: 'premier-energy', label: 'Premier Energy' },
  { id: 'other', label: 'Alt furnizor / Nu știu' },
];

export const GAS_PROVIDERS: Array<{ id: string; label: string }> = [
  { id: 'engie-gaze', label: 'Engie România' },
  { id: 'eon-gaze', label: 'E.ON Energie' },
  { id: 'premier-gaze', label: 'Premier Energy' },
  { id: 'ppc-gaze', label: 'PPC Energie' },
  { id: 'electrica-gaze', label: 'Electrica Furnizare' },
  { id: 'nova-power-gas', label: 'Nova Power & Gas' },
  { id: 'none', label: 'Nu am gaze' },
  { id: 'other', label: 'Alt furnizor / Nu știu' },
];

export function getElecProviderLabel(id: string): string {
  return ELECTRICITY_PROVIDERS.find((p) => p.id === id)?.label ?? 'Alt furnizor';
}

export function getGasProviderLabel(id: string): string {
  return GAS_PROVIDERS.find((p) => p.id === id)?.label ?? 'Alt furnizor';
}

export function resolveWaterOperator(
  water: WaterResponse | null,
  county: string,
  waterOperatorId: string,
): WaterOperator | null {
  if (!water || waterOperatorId === 'none') return null;
  if (waterOperatorId && waterOperatorId !== 'auto') {
    const exact = water.operators.find((o) => o.id === waterOperatorId);
    if (exact) return exact;
  }
  return water.by_county[county] ?? null;
}

export function loadSavedProfile(fallbackCounty: string): UserUtilityProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserUtilityProfile>;
      return {
        county: parsed.county || fallbackCounty,
        electricityProviderId: parsed.electricityProviderId || 'other',
        gasProviderId: parsed.gasProviderId || 'other',
        waterOperatorId: parsed.waterOperatorId || 'auto',
        completed: Boolean(parsed.completed),
      };
    }
  } catch {
    // ignore storage errors
  }

  return {
    county: fallbackCounty,
    electricityProviderId: 'other',
    gasProviderId: 'other',
    waterOperatorId: 'auto',
    completed: false,
  };
}

export function saveProfile(profile: UserUtilityProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    localStorage.setItem('utilitati_county', profile.county);
  } catch {
    // ignore storage errors
  }
}

export function hasSelectedPersonalProviders(profile: UserUtilityProfile): boolean {
  return (
    profile.electricityProviderId !== 'other' ||
    profile.gasProviderId !== 'other' ||
    profile.waterOperatorId !== 'auto'
  );
}
