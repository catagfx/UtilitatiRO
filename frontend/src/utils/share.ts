const PUBLIC_WEB_URL = 'https://catagfx.github.io/UtilitatiRO/';

/**
 * Generează link oficial WhatsApp (https://wa.me/?text=...) pentru partajare rapidă
 * de pe telefon sau calculator, cu formatare clară în limba română.
 */
export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function getPublicShareLink(countyKey: string, tab?: string): string {
  if (typeof window === 'undefined') return PUBLIC_WEB_URL;
  const isLocalApp =
    window.location.hostname === 'localhost' ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:';

  const url = new URL(isLocalApp ? PUBLIC_WEB_URL : window.location.href);
  url.searchParams.set('judet', countyKey);
  if (tab) url.searchParams.set('tab', tab);
  url.searchParams.delete('mode');
  url.searchParams.delete('onboarding');
  return url.toString();
}
