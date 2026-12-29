let currentLocale = 'fr';

export function normalizeApiLocale(value) {
  return String(value || '').toLowerCase().startsWith('en') ? 'en' : 'fr';
}

export function setApiLocale(value) {
  currentLocale = normalizeApiLocale(value);
}

async function req(path, opts = {}) {
  const { headers: extraHeaders, ...rest } = opts;
  const res = await fetch(path, {
    ...rest,
    headers: {
      'content-type': 'application/json',
      'x-hffit-request': '1',
      'accept-language': currentLocale,
      ...extraHeaders,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (currentLocale === 'en' ? `Error ${res.status}` : `Erreur ${res.status}`));
  return data;
}

export const api = {
  state: () => req('/api/state'),
  models: (params) => req(`/api/models?${new URLSearchParams(params)}`),
  model: (id) => req(`/api/models/${encodeURI(id)}`),
  refreshModel: (id) => req(`/api/models/${encodeURIComponent(id)}/refresh`, { method: 'POST', body: '{}' }),
  scan: (payload) => req('/api/scan', { method: 'POST', body: JSON.stringify(payload) }),
  scanStatus: () => req('/api/scan'),
  events: () => req('/api/events'),
  readEvents: (payload) => req('/api/events/read', { method: 'POST', body: JSON.stringify(payload) }),
  watch: (id, remove = false) => req('/api/watch', { method: 'POST', body: JSON.stringify({ id, remove }) }),
  settings: (settings) => req('/api/settings', { method: 'POST', body: JSON.stringify({ settings }) }),
  machine: (payload) => req('/api/machines', { method: 'POST', body: JSON.stringify(payload) }),
  search: (q) => req(`/api/search?q=${encodeURIComponent(q)}`),
  notifyTest: () => req('/api/notify-test'),
  localModels: (refresh = false) => req(`/api/local/models${refresh ? '?refresh=1' : ''}`),
  importLocal: (refresh = false) => req('/api/local/import', {
    method: 'POST',
    body: JSON.stringify({ refresh }),
  }),
};

export function ago(iso, locale = currentLocale) {
  const lang = normalizeApiLocale(locale);
  if (!iso) return lang === 'en' ? 'never' : 'jamais';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return lang === 'en' ? 'just now' : "a l'instant";
  if (s < 3600) return lang === 'en' ? `${Math.round(s / 60)} min ago` : `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return lang === 'en' ? `${Math.round(s / 3600)} h ago` : `il y a ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  if (lang === 'en') return d === 1 ? 'yesterday' : `${d} d ago`;
  return d === 1 ? 'hier' : `il y a ${d} j`;
}

export function bytes(n, locale = currentLocale) {
  if (n == null) return '?';
  const en = normalizeApiLocale(locale) === 'en';
  const gb = n / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} ${en ? 'GB' : 'Go'}`;
  return `${Math.round(n / 1024 ** 2)} ${en ? 'MB' : 'Mo'}`;
}

export function num(n) {
  if (n == null) return '0';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} k`;
  return String(n);
}

export function frNum(n, digits = 1, locale = currentLocale) {
  if (n == null || Number.isNaN(Number(n))) return '?';
  // Compatibilite avec les appels historiques frNum(valeur, locale).
  if (typeof digits === 'string') {
    locale = digits;
    digits = 1;
  }
  const fractionDigits = Math.min(20, Math.max(0, Math.trunc(Number(digits) || 0)));
  const lang = normalizeApiLocale(locale);
  return Number(n).toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function formatInt(n, locale = currentLocale) {
  if (n == null || !Number.isFinite(Number(n))) return '?';
  return Number(n).toLocaleString(normalizeApiLocale(locale) === 'en' ? 'en-US' : 'fr-FR');
}

export function formatParams(n, locale = currentLocale) {
  const en = normalizeApiLocale(locale) === 'en';
  if (!n) return en ? 'size ?' : 'taille ?';
  const decimal = (value, digits) => (en ? value.toFixed(digits) : value.toFixed(digits).replace('.', ','));
  if (n >= 1e12) return `${decimal(n / 1e12, 1)} T`;
  if (n >= 1e9) {
    const v = n / 1e9;
    return `${v >= 10 ? Math.round(v) : decimal(v, 1)} ${en ? 'B' : 'Md'}`;
  }
  return `${Math.round(n / 1e6)} M`;
}
