import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_VERSION, HFClient, mapLimit, normalize } from './hf.mjs';
import { getModels, getSettings, upsertModels } from './store.mjs';
import {
  FALLBACK_LOCALE, localizedError, normalizeLocale, serverT,
} from './i18n.mjs';

const OLLAMA_URL = 'http://127.0.0.1:11434';
const LM_STUDIO_URL = 'http://127.0.0.1:1234';
const CACHE_MS = 30_000;
const TIMEOUT_MS = 900;
const HF_ID_RE = /^[a-z0-9][a-z0-9._-]{0,95}\/[a-z0-9][a-z0-9._-]{0,95}$/i;
const QUANT_SUFFIX_RE = /(?:[-_.](?:IQ\d+_[A-Z0-9]+|Q\d+(?:_K)?(?:_[SML])?|Q\d+_\d+|BF16|F16|F32|FP16))+$/i;

const caches = new Map();

function cacheFor(locale) {
  let cache = caches.get(locale);
  if (!cache) {
    cache = { at: 0, value: null, pending: null };
    caches.set(locale, cache);
  }
  return cache;
}

function cleanBase(value, fallback) {
  try {
    const raw = String(value || '').trim() || fallback;
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (!['http:', 'https:'].includes(url.protocol)) return fallback;
    url.username = '';
    url.password = '';
    return url.href.replace(/\/$/, '');
  } catch {
    return fallback;
  }
}

function ollamaUrl() {
  return cleanBase(process.env.HFFIT_OLLAMA_URL || process.env.OLLAMA_HOST, OLLAMA_URL);
}

function lmStudioUrl() {
  return cleanBase(process.env.HFFIT_LMSTUDIO_URL, LM_STUDIO_URL);
}

function errorMessage(error, locale = FALLBACK_LOCALE) {
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
    return serverT(locale, 'local.timeout');
  }
  if (error?.messageKey) return serverT(locale, error.messageKey, error.messageVars);
  return error?.message || serverT(locale, 'local.unavailable');
}

function localized(error, locale) {
  if (error?.messageKey) return serverT(locale, error.messageKey, error.messageVars);
  return error?.message || serverT(locale, 'local.unavailable');
}

async function fetchJson(url, { fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS, locale = FALLBACK_LOCALE } = {}) {
  if (typeof fetchImpl !== 'function') throw localizedError(locale, 'local.fetchUnavailable');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function validHfId(value) {
  return typeof value === 'string' && HF_ID_RE.test(value) ? value : null;
}

function stripTag(name) {
  return String(name || '').trim().replace(/:[^/:]+$/, '');
}

/** Ollama uses hf.co/<namespace>/<repo>:<tag> for HF models. */
export function parseOllamaHfId(name) {
  const raw = String(name || '').trim();
  if (!raw) return null;
  const withoutRegistry = raw.replace(/^hf\.co\//i, '');
  if (withoutRegistry === raw && !raw.includes('/')) return null;
  const parts = stripTag(withoutRegistry).split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  return validHfId(parts.join('/'));
}

/**
 * LM Studio stores models by publisher/repo. The API identifier may also
 * contain the GGUF file name: only the first two segments are HF.
 */
export function parseLmStudioHfId(id) {
  const raw = String(id || '').trim().replace(/\\/g, '/');
  if (!raw) return null;
  const parts = raw.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const namespace = parts[0];
  const repo = parts[1].replace(/\.(?:gguf|safetensors)$/i, '');
  return validHfId(`${namespace}/${repo}`);
}

function token(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\.(?:gguf|safetensors)$/i, '')
    .replace(/:[^/:]+$/, '')
    .replace(QUANT_SUFFIX_RE, '')
    .replace(/[-_. ]?(?:gguf|mlx)$/i, '')
    .replace(/[^a-z0-9]+/g, '');
}

function aliasesFor(id) {
  const clean = String(id || '').replace(/^hf\.co\//i, '').replace(/\.git$/i, '');
  const [namespace, ...rest] = clean.split('/');
  const repo = rest.join('/');
  const aliases = new Set([clean.toLowerCase()]);
  if (namespace && repo) {
    aliases.add(repo.toLowerCase());
    for (const value of [repo, repo.replace(/[-_. ]?(?:gguf|mlx)$/i, '')]) {
      const t = token(value);
      if (t.length >= 5) aliases.add(t);
    }
  }
  return aliases;
}

function buildCatalogIndex(models) {
  const index = new Map();
  for (const model of models) {
    if (!validHfId(model?.id)) continue;
    for (const alias of aliasesFor(model.id)) {
      if (!index.has(alias)) index.set(alias, new Set());
      index.get(alias).add(model.id);
    }
  }
  return index;
}

/** Conservative matching: an ambiguous alias must not create a false badge. */
export function associateInstalled(item, catalog = []) {
  const direct = validHfId(item?.hfId);
  if (direct) return { hfId: direct, match: 'registry' };

  const index = buildCatalogIndex(catalog);
  const seeds = [item?.name, item?.repo, item?.fileName, item?.id];
  for (const seed of seeds) {
    const t = token(seed);
    if (t.length < 5) continue;
    const matches = [...(index.get(t) || [])];
    if (matches.length === 1) return { hfId: matches[0], match: 'catalogue' };
    const directMatches = [...(index.get(String(seed || '').toLowerCase()) || [])];
    if (directMatches.length === 1) return { hfId: directMatches[0], match: 'catalogue' };
  }
  return { hfId: null, match: null };
}

function walkFiles(dir, maxDepth, visit, depth = 0) {
  if (depth > maxDepth) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, maxDepth, visit, depth + 1);
    else if (entry.isFile()) visit(full);
  }
}

function ollamaDiskModels(rootDir) {
  const root = rootDir || process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
  const manifests = path.join(root, 'manifests');
  const models = [];
  let present = false;
  try {
    present = fs.statSync(manifests).isDirectory();
  } catch {
    return { present: false, models };
  }

  walkFiles(manifests, 6, (file) => {
    const rel = path.relative(manifests, file).split(path.sep);
    if (rel.length < 3) return;
    const tag = rel.at(-1);
    let name;
    if (rel[0] === 'registry.ollama.ai' && rel[1] === 'library') {
      name = `${rel.slice(2, -1).join('/')}:${tag}`;
    } else if (rel[0] === 'hf.co') {
      name = `${rel.slice(0, -1).join('/')}:${tag}`;
    } else {
      name = `${rel.slice(1, -1).join('/')}:${tag}`;
    }
    let bytes = null;
    let modifiedAt = null;
    try {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      const sizes = (manifest.layers || []).map((layer) => Number(layer.size)).filter(Number.isFinite);
      if (sizes.length) bytes = sizes.reduce((sum, size) => sum + size, 0);
      modifiedAt = fs.statSync(file).mtime.toISOString();
    } catch {
      // An unreadable manifest must not make the whole detection fail.
    }
    models.push({
      key: `ollama:${name}`,
      source: 'ollama',
      name,
      hfId: parseOllamaHfId(name),
      size: bytes,
      modifiedAt,
      format: 'GGUF',
    });
  });
  return { present, models };
}

export async function detectOllama(options = {}) {
  const root = cleanBase(options.baseUrl || ollamaUrl(), OLLAMA_URL);
  const locale = normalizeLocale(options.locale);
  let api = { ok: false, models: [], error: null };
  try {
    const payload = await fetchJson(`${root}/api/tags`, { ...options, locale });
    const raw = Array.isArray(payload?.models) ? payload.models : [];
    api = {
      ok: true,
      error: null,
      models: raw.map((model) => {
        const name = String(model.name || model.model || '').trim();
        if (!name) return null;
        return {
          key: `ollama:${name}`,
          source: 'ollama',
          name,
          hfId: parseOllamaHfId(name),
          size: Number.isFinite(model.size) ? model.size : null,
          digest: typeof model.digest === 'string' ? model.digest : null,
          modifiedAt: model.modified_at || null,
          quantization: model.details?.quantization_level || null,
          format: model.details?.format || null,
          parameters: model.details?.parameter_size || null,
          family: model.details?.family || null,
        };
      }).filter(Boolean),
    };
  } catch (error) {
    api = { ok: false, models: [], error: errorMessage(error, locale) };
  }

  const disk = options.disk !== false ? ollamaDiskModels(options.modelsDir) : { present: false, models: [] };
  const byName = new Map();
  if (!api.ok) for (const model of disk.models) byName.set(model.name, model);
  for (const model of api.models) byName.set(model.name, model);
  const models = [...byName.values()];
  return {
    available: api.ok || disk.present || models.length > 0,
    running: api.ok,
    url: root,
    error: api.ok ? null : disk.present ? serverT(locale, 'local.apiStopped') : api.error,
    fromDisk: !api.ok && disk.models.length > 0,
    models,
  };
}

/**
 * LM Studio models folders, in order. A folder set in the environment replaces the
 * usual locations, even when it does not exist (like OLLAMA_MODELS).
 */
export function lmStudioModelsDirs(env = process.env, home = os.homedir()) {
  const explicit = [env.HFFIT_LMSTUDIO_MODELS_DIR, env.LM_STUDIO_MODELS_DIR].filter(Boolean);
  if (explicit.length) return explicit;
  return [path.join(home, '.lmstudio', 'models'), path.join(home, '.cache', 'lm-studio', 'models')];
}

function lmStudioDiskModels(rootDir) {
  const candidates = rootDir ? [rootDir] : lmStudioModelsDirs();
  const root = candidates.find((candidate) => {
    try { return fs.statSync(candidate).isDirectory(); } catch { return false; }
  });
  if (!root) return { present: false, models: [] };

  const models = [];
  const seen = new Set();
  walkFiles(root, 5, (file) => {
    const ext = path.extname(file).toLowerCase();
    if (!['.gguf', '.safetensors'].includes(ext)) return;
    const rel = path.relative(root, file).split(path.sep);
    if (rel.length < 2) return;
    const namespace = rel[0];
    const repo = rel[1].replace(/\.(?:gguf|safetensors)$/i, '');
    const hfId = validHfId(`${namespace}/${repo}`);
    if (!hfId) return;
    const isFileModel = rel.length === 2 || ext === '.gguf';
    if (!isFileModel && seen.has(hfId)) return;
    if (!isFileModel) seen.add(hfId);
    let size = null;
    let modifiedAt = null;
    try {
      const stat = fs.statSync(file);
      size = stat.size;
      modifiedAt = stat.mtime.toISOString();
    } catch { /* ignore */ }
    const fileName = rel.at(-1);
    models.push({
      key: `lmstudio:${isFileModel ? rel.join('/') : hfId}`,
      source: 'lmstudio',
      name: isFileModel ? fileName.replace(/\.(?:gguf|safetensors)$/i, '') : hfId,
      repo: hfId,
      fileName,
      hfId,
      publisher: namespace,
      size,
      modifiedAt,
      quantization: /(?:^|[-_.])(IQ\d+_[A-Z0-9]+|Q\d+(?:_K)?(?:_[SML])?|BF16|F16|FP16)(?:[-_.]|$)/i.exec(fileName)?.[1]?.toUpperCase() || null,
      format: ext === '.gguf' ? 'GGUF' : 'MLX',
      fromDisk: true,
    });
  });
  return { present: true, models };
}

async function fetchLmStudioApi(root, options) {
  const locale = normalizeLocale(options.locale);
  try {
    const payload = await fetchJson(`${root}/api/v0/models`, { ...options, locale });
    const list = Array.isArray(payload) ? payload : payload?.data;
    if (!Array.isArray(list)) throw localizedError(locale, 'local.unexpectedFormat');
    return { ok: true, complete: true, error: null, models: list };
  } catch (error) {
    try {
      const payload = await fetchJson(`${root}/v1/models`, { ...options, locale });
      const list = Array.isArray(payload) ? payload : payload?.data;
      if (!Array.isArray(list)) throw localizedError(locale, 'local.unexpectedFormat');
      return { ok: true, complete: false, error: null, models: list };
    } catch {
      return { ok: false, complete: false, error: errorMessage(error, locale), models: [] };
    }
  }
}

export async function detectLmStudio(options = {}) {
  const root = cleanBase(options.baseUrl || lmStudioUrl(), LM_STUDIO_URL);
  const locale = normalizeLocale(options.locale);
  const api = await fetchLmStudioApi(root, { ...options, locale });
  const disk = !api.complete && options.disk !== false
    ? lmStudioDiskModels(options.modelsDir)
    : { present: false, models: [] };

  const apiModels = api.models.map((model) => {
    const id = String(model.id || model.path || model.modelKey || '').trim();
    if (!id) return null;
    return {
      key: `lmstudio:${id}`,
      source: 'lmstudio',
      id,
      name: id.split('/').at(-1),
      repo: id,
      fileName: id.split('/').at(-1),
      hfId: parseLmStudioHfId(id),
      publisher: typeof model.publisher === 'string' ? model.publisher : id.split('/')[0] || null,
      size: Number.isFinite(model.size) ? model.size : null,
      quantization: model.quantization || model.quantization_level || null,
      format: model.compatibility_type || model.type || null,
      state: model.state || null,
      loaded: model.state === 'loaded',
      maxContextLength: Number.isFinite(model.max_context_length) ? model.max_context_length : null,
    };
  }).filter(Boolean);

  const byKey = new Map();
  if (!api.complete) for (const model of disk.models) byKey.set(model.key, model);
  for (const model of apiModels) byKey.set(model.key, model);
  const models = [...byKey.values()];
  return {
    available: api.ok || disk.present || models.length > 0,
    running: api.ok,
    url: root,
    error: api.ok ? null : disk.present ? serverT(locale, 'local.apiStopped') : api.error,
    fromDisk: !api.ok && disk.models.length > 0,
    models,
  };
}

function attachAssociations(models, catalog) {
  const catalogIds = new Set(catalog.map((model) => model?.id).filter(Boolean));
  return models.map((model) => {
    const association = associateInstalled(model, catalog);
    return {
      ...model,
      hfId: association.hfId,
      match: association.match,
      inCatalog: association.hfId ? catalogIds.has(association.hfId) : false,
    };
  });
}

function inventoryPayload(ollama, lmstudio, catalog) {
  const items = attachAssociations([...ollama.models, ...lmstudio.models], catalog);
  const byHf = {};
  for (const item of items) {
    if (!item.hfId) continue;
    const summary = {
      source: item.source,
      name: item.name,
      quantization: item.quantization || null,
      size: item.size || null,
      state: item.state || null,
    };
    if (!byHf[item.hfId]) byHf[item.hfId] = [];
    if (!byHf[item.hfId].some((entry) => entry.source === item.source && entry.name === item.name)) {
      byHf[item.hfId].push(summary);
    }
  }
  return {
    at: new Date().toISOString(),
    sources: {
      ollama: { ...ollama, models: undefined },
      lmstudio: { ...lmstudio, models: undefined },
    },
    counts: {
      total: items.length,
      matched: items.filter((item) => item.hfId).length,
      ollama: ollama.models.length,
      lmstudio: lmstudio.models.length,
    },
    items,
    byHf,
  };
}

/**
 * Local snapshot shared by the catalog badges and the Local import view.
 * The cache avoids querying two local APIs on every render.
 */
export async function localInventory(options = {}) {
  const locale = normalizeLocale(options.locale);
  const custom = options.fetchImpl || options.catalog || options.ollama || options.lmstudio;
  const force = options.refresh === true;
  const cache = cacheFor(locale);
  if (!custom && !force && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  if (!custom && cache.pending) return cache.pending;

  const run = (async () => {
    const [ollama, lmstudio] = await Promise.all([
      detectOllama(options.ollama ? { ...options.ollama, locale } : { fetchImpl: options.fetchImpl, locale }),
      detectLmStudio(options.lmstudio ? { ...options.lmstudio, locale } : { fetchImpl: options.fetchImpl, locale }),
    ]);
    const catalog = options.catalog || getModels();
    return inventoryPayload(ollama, lmstudio, catalog);
  })();

  if (custom) return run;
  cache.pending = run;
  try {
    cache.value = await run;
    cache.at = Date.now();
    return cache.value;
  } finally {
    cache.pending = null;
  }
}

export async function importLocalModels({ inventory = null, hfClient = null, limit = 50, locale = FALLBACK_LOCALE } = {}) {
  const lang = normalizeLocale(locale);
  const local = inventory || await localInventory({ locale: lang });
  const targets = [...new Set(local.items.map((item) => item.hfId).filter(Boolean))].slice(0, limit);
  if (!targets.length) return { total: 0, imported: 0, failed: 0, items: [], errors: [] };

  const hf = hfClient || new HFClient(() => getSettings().token, lang);
  const results = await mapLimit(targets, 4, async (id) => {
    try {
      const raw = await hf.detail(id);
      const { config, from } = hf.configFor
        ? await hf.configFor(id, raw.tags || [])
        : { config: null, from: null };
      const model = { ...normalize(raw, raw, config), configFrom: from, configAt: new Date().toISOString(), configVersion: CONFIG_VERSION };
      return { id, model };
    } catch (error) {
      return { id, error: localized(error, lang) };
    }
  });
  const models = results.filter((result) => result.model).map((result) => result.model);
  if (models.length) upsertModels(models);
  const errors = results.filter((result) => result.error).map((result) => ({ id: result.id, error: result.error }));
  return {
    total: targets.length,
    imported: models.length,
    failed: errors.length,
    items: models.map((model) => ({ id: model.id, params: model.params || null, format: model.format })),
    errors,
  };
}

export function resetLocalInventoryCache() {
  caches.clear();
}