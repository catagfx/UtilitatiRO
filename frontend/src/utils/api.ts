const API_STORAGE_KEY = 'utilitati_api_base';
const DEFAULT_CLOUD_API = 'https://utilitati-ro-api.onrender.com';

function normalizeBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (w.Capacitor?.isNativePlatform?.()) return true;
  return window.location.protocol === 'capacitor:' || window.location.protocol === 'file:';
}

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const fromQuery = new URLSearchParams(window.location.search).get('api');
    if (fromQuery !== null) {
      const cleaned = normalizeBase(fromQuery);
      try {
        if (cleaned === '' || cleaned === 'local') {
          localStorage.removeItem(API_STORAGE_KEY);
          return '';
        }
        if (/^https?:\/\//i.test(cleaned)) {
          localStorage.setItem(API_STORAGE_KEY, cleaned);
          return cleaned;
        }
      } catch {
        // ignore storage errors
      }
    }

    try {
      const saved = localStorage.getItem(API_STORAGE_KEY);
      if (saved && /^https?:\/\//i.test(saved)) return normalizeBase(saved);
    } catch {
      // ignore
    }
  }

  const fromEnv = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  if (fromEnv && /^https?:\/\//i.test(fromEnv)) {
    return normalizeBase(fromEnv);
  }

  // Pe GitHub Pages sau în aplicația Android/iOS Capacitor, dacă nu e setat alt server, folosim API-ul Render
  if (typeof window !== 'undefined') {
    if (window.location.hostname.endsWith('.github.io') || isCapacitorRuntime()) {
      return DEFAULT_CLOUD_API;
    }
  }

  return '';
}

export function setCustomApiBaseUrl(url: string): void {
  const cleaned = normalizeBase(url);
  try {
    if (!cleaned) localStorage.removeItem(API_STORAGE_KEY);
    else if (/^https?:\/\//i.test(cleaned)) localStorage.setItem(API_STORAGE_KEY, cleaned);
  } catch {
    // ignore
  }
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
