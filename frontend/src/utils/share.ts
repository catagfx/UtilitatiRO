/**
 * Generează link oficial WhatsApp (https://wa.me/?text=...) pentru partajare rapidă
 * de pe telefon sau calculator, cu formatare clară în limba română.
 */
export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function getPublicShareLink(countyKey: string, tab?: string): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.searchParams.set('judet', countyKey);
  if (tab) url.searchParams.set('tab', tab);
  url.searchParams.delete('mode');
  return url.toString();
}
