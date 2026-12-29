import { FALLBACK_LOCALE, serverT } from './i18n.mjs';

export class ValidationError extends Error {
  constructor(message, key = null, vars = {}) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
    if (key) {
      this.messageKey = key;
      this.messageVars = vars;
    }
  }
}

function fail(locale, key, vars = {}) {
  return new ValidationError(serverT(locale, key, vars), key, vars);
}

function label(locale, key) {
  return serverT(locale, key);
}

const QUANT_PREFERENCES = new Set(['balanced', 'quality', 'speed']);
const SCAN_MODES = new Set(['new', 'seed', 'watch', 'search', 'trending', 'backfill']);
const AUTHOR_RE = /^[a-z0-9][a-z0-9._-]{0,95}$/i;
const MODEL_RE = /^[a-z0-9][a-z0-9._-]{0,95}\/[a-z0-9][a-z0-9._-]{0,95}$/i;
const TASK_RE = /^[a-z0-9][a-z0-9-]{0,63}$/i;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertObject(value, labelKey, locale) {
  if (!isObject(value)) {
    throw fail(locale, 'validate.invalid', { label: label(locale, labelKey) });
  }
}

function text(value, labelKey, locale, { min = 1, max = 200, empty = false } = {}) {
  const name = label(locale, labelKey);
  if (typeof value !== 'string') throw fail(locale, 'validate.string', { label: name });
  const v = value.trim();
  if (!empty && v.length < min) throw fail(locale, 'validate.required', { label: name });
  if (v.length > max) throw fail(locale, 'validate.tooLong', { label: name });
  return v;
}

function finite(value, labelKey, locale, { min = 0, max = Number.MAX_SAFE_INTEGER, integer = false } = {}) {
  const name = label(locale, labelKey);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw fail(locale, 'validate.finite', { label: name });
  }
  if (integer && !Number.isInteger(value)) throw fail(locale, 'validate.integer', { label: name });
  if (value < min || value > max) throw fail(locale, 'validate.range', { label: name });
  return value;
}

export function validateSettingsPatch(patch, locale = FALLBACK_LOCALE) {
  assertObject(patch, 'label.settings', locale);
  const out = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'token') {
      if (typeof value !== 'string') throw fail(locale, 'validate.tokenInvalid');
      if (value.length > 4096) throw fail(locale, 'validate.tokenTooLong');
      out.token = value.trim();
      continue;
    }
    if (key === 'tasks') {
      if (!Array.isArray(value) || value.length > 10) throw fail(locale, 'validate.tasksInvalid');
      out.tasks = [...new Set(value.map((task) => {
        if (typeof task !== 'string' || !TASK_RE.test(task)) throw fail(locale, 'validate.taskInvalid');
        return task;
      }))];
    } else if (key === 'minLikes') {
      out.minLikes = finite(value, 'label.minLikes', locale, { min: 0, max: 1e9, integer: true });
    } else if (key === 'minDownloads') {
      out.minDownloads = finite(value, 'label.minDownloads', locale, { min: 0, max: 1e9, integer: true });
    } else if (key === 'showAllNew' || key === 'notifyDesktop') {
      if (typeof value !== 'boolean') throw fail(locale, 'validate.boolean', { label: key });
      out[key] = value;
    } else if (key === 'pollHours') {
      out.pollHours = finite(value, 'label.pollHours', locale, { min: 0.25, max: 168 });
    } else if (key === 'contextTokens') {
      out.contextTokens = finite(value, 'label.contextTokens', locale, { min: 512, max: 1_048_576, integer: true });
    } else if (key === 'quantPreference') {
      if (!QUANT_PREFERENCES.has(value)) throw fail(locale, 'validate.quantInvalid');
      out.quantPreference = value;
    } else {
      throw fail(locale, 'validate.unknownSetting', { key });
    }
  }
  return out;
}

export function validateMachine(input, { partial = false, locale = FALLBACK_LOCALE } = {}) {
  assertObject(input, 'label.machine', locale);
  const allowed = new Set(['name', 'gpuName', 'ramGb', 'vramGb', 'unified', 'bandwidthGbps', 'diskFreeGb']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw fail(locale, 'validate.unknownMachineField', { key });
  }
  if (partial && Object.keys(input).length === 0) throw fail(locale, 'validate.noMachineChange');

  const out = {};
  if (!partial || input.name !== undefined) {
    out.name = input.name === undefined ? 'PC' : text(input.name, 'label.name', locale, { max: 80 });
  }
  if (!partial || input.gpuName !== undefined) {
    out.gpuName = input.gpuName == null || input.gpuName === ''
      ? null
      : text(input.gpuName, 'label.gpu', locale, { max: 120 });
  }
  if (!partial || input.ramGb !== undefined) {
    out.ramGb = input.ramGb === undefined ? 16 : finite(input.ramGb, 'label.ram', locale, { min: 0.5, max: 4096 });
  }
  if (!partial || input.vramGb !== undefined) {
    out.vramGb = input.vramGb === undefined ? 0 : finite(input.vramGb, 'label.vram', locale, { min: 0, max: 4096 });
  }
  if (!partial || input.unified !== undefined) {
    if (input.unified !== undefined && typeof input.unified !== 'boolean') {
      throw fail(locale, 'validate.boolean', { label: label(locale, 'label.unified') });
    }
    out.unified = input.unified ?? false;
  }
  if (!partial || input.bandwidthGbps !== undefined) {
    out.bandwidthGbps = input.bandwidthGbps === undefined
      ? 0
      : finite(input.bandwidthGbps, 'label.bandwidth', locale, { min: 0, max: 100000 });
  }
  if (!partial || input.diskFreeGb !== undefined) {
    out.diskFreeGb = input.diskFreeGb == null
      ? null
      : finite(input.diskFreeGb, 'label.diskFree', locale, { min: 0, max: 1_000_000 });
  }
  return out;
}

export function validateScan(body, locale = FALLBACK_LOCALE) {
  assertObject(body, 'label.scan', locale);
  const mode = body.mode ?? 'new';
  if (!SCAN_MODES.has(mode)) throw fail(locale, 'validate.scanMode');
  let query = body.q ?? null;
  if (query != null) query = text(query, 'label.search', locale, { max: 200 });
  if (mode === 'search' && !query) throw fail(locale, 'validate.searchQueryEmpty');
  return { mode, query };
}

export function validateWatch(body, locale = FALLBACK_LOCALE) {
  assertObject(body, 'label.watchlist', locale);
  const id = text(body.id, 'label.id', locale, { max: 200 });
  if (id.includes('/') ? !MODEL_RE.test(id) : !AUTHOR_RE.test(id)) {
    throw fail(locale, 'validate.hfIdInvalid');
  }
  if (body.remove !== undefined && typeof body.remove !== 'boolean') {
    throw fail(locale, 'validate.removeInvalid');
  }
  return { id, remove: body.remove === true };
}

export function validateEventsRead(body, locale = FALLBACK_LOCALE) {
  assertObject(body, 'label.events', locale);
  if (body.all !== undefined && typeof body.all !== 'boolean') {
    throw fail(locale, 'validate.allInvalid');
  }
  if (body.ids !== undefined && !Array.isArray(body.ids)) {
    throw fail(locale, 'validate.idsInvalid');
  }
  const ids = (body.ids || []).map((id) => text(id, 'label.id', locale, { max: 300 }));
  if (ids.length > 1000) throw fail(locale, 'validate.tooManyIds');
  return { all: body.all === true, ids };
}

export function validateLocalImport(body, locale = FALLBACK_LOCALE) {
  assertObject(body, 'label.localImport', locale);
  for (const key of Object.keys(body)) {
    if (key !== 'refresh') throw fail(locale, 'validate.importField', { key });
  }
  if (body.refresh !== undefined && typeof body.refresh !== 'boolean') {
    throw fail(locale, 'validate.refreshInvalid');
  }
  return { refresh: body.refresh === true };
}

export function parseLimit(value, locale = FALLBACK_LOCALE) {
  if (value == null || value === '') return 200;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw fail(locale, 'validate.limitInvalid');
  return n;
}

export function pathId(value, locale = FALLBACK_LOCALE) {
  return text(value, 'label.id', locale, { max: 300 });
}