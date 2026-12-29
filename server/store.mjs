import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = process.env.HFFIT_DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const LOCK_FILE = path.join(DATA_DIR, 'store.lock');
const SECRET_DIR = process.env.HFFIT_CONFIG_DIR || path.join(os.homedir(), '.config', 'hf-fit');
const SECRET_FILE = path.join(SECRET_DIR, 'config.json');
const LOCK_TIMEOUT_MS = 15_000;
const LOCK_STALE_MS = 30_000;

const DEFAULT_SETTINGS = {
  tasks: ['text-generation', 'image-text-to-text'],
  minLikes: 3,
  minDownloads: 200,
  showAllNew: false,
  pollHours: 6,
  contextTokens: 8192,
  quantPreference: 'balanced', // balanced | quality | speed
  notifyDesktop: true,
  token: null,
};

const DEFAULT_STATE = {
  version: 2,
  settings: { ...DEFAULT_SETTINGS },
  machines: [],
  models: {},
  watch: [],
  events: [],
  meta: {
    lastScanAt: null,
    lastScanMode: null,
    lastError: null,
    seededAt: null,
  },
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function atomicWrite(file, content, mode) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, { mode });
    fs.renameSync(tmp, file);
    if (mode) fs.chmodSync(file, mode);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* already renamed */ }
  }
}

export function readSecret() {
  try {
    const raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
    return raw.token || null;
  } catch {
    return null;
  }
}

export function writeSecret(token) {
  ensureDir(SECRET_DIR);
  const payload = { token: token || null, updatedAt: new Date().toISOString() };
  atomicWrite(SECRET_FILE, JSON.stringify(payload, null, 2), 0o600);
}

let state = null;
let stateSignature = null;
let lockDepth = 0;

const sleepCell = new Int32Array(new SharedArrayBuffer(4));

function sleep(ms) {
  Atomics.wait(sleepCell, 0, 0, ms);
}

function normalizeState(parsed) {
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const base = structuredClone(DEFAULT_STATE);
  const next = {
    ...base,
    ...source,
    settings: { ...base.settings, ...(source.settings || {}) },
    machines: Array.isArray(source.machines) ? source.machines : [],
    models: source.models && typeof source.models === 'object' && !Array.isArray(source.models) ? source.models : {},
    watch: Array.isArray(source.watch) ? source.watch : [],
    events: Array.isArray(source.events) ? source.events : [],
    meta: { ...base.meta, ...(source.meta || {}) },
  };
  // The token never lives in data/store.json.
  next.settings.token = null;
  return next;
}

function readDisk() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function fileSignature() {
  try {
    const s = fs.statSync(DATA_FILE);
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return 'missing';
  }
}

function writeState(next) {
  const copy = { ...next, settings: { ...next.settings, token: null } };
  atomicWrite(DATA_FILE, JSON.stringify(copy, null, 1), 0o600);
  state = next;
  stateSignature = fileSignature();
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function breakStaleLock() {
  let raw;
  let stat;
  let info;
  try {
    raw = fs.readFileSync(LOCK_FILE, 'utf8');
    stat = fs.statSync(LOCK_FILE);
    info = JSON.parse(raw);
  } catch {
    return;
  }
  const stale = Date.now() - stat.mtimeMs > LOCK_STALE_MS;
  if (processAlive(info?.pid) && !stale) return;
  try {
    // Only remove the lock we observed: another process may have replaced it.
    if (fs.readFileSync(LOCK_FILE, 'utf8') === raw) fs.unlinkSync(LOCK_FILE);
  } catch { /* already released */ }
}

// The lock is taken by another process. Windows reports a lock file that
// another process is deleting as EPERM or EACCES, not EEXIST: wait for it too.
function lockBusy(error) {
  if (error.code === 'EEXIST') return true;
  return process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);
}

function acquireLock() {
  if (lockDepth > 0) {
    lockDepth += 1;
    return;
  }
  ensureDir(DATA_DIR);
  const started = Date.now();
  while (true) {
    try {
      const fd = fs.openSync(LOCK_FILE, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      fs.closeSync(fd);
      lockDepth = 1;
      return;
    } catch (e) {
      if (!lockBusy(e)) throw e;
      breakStaleLock();
      if (Date.now() - started > LOCK_TIMEOUT_MS) {
        throw new Error('Storage busy: another HF Fit process holds the lock');
      }
      sleep(10 + Math.floor(Math.random() * 20));
    }
  }
}

function releaseLock() {
  if (lockDepth === 0) return;
  lockDepth -= 1;
  if (lockDepth > 0) return;
  try { fs.unlinkSync(LOCK_FILE); } catch { /* already released */ }
}

function withLock(fn) {
  acquireLock();
  try {
    return fn();
  } finally {
    releaseLock();
  }
}

export function load() {
  const signature = fileSignature();
  if (!state || (lockDepth === 0 && signature !== stateSignature)) {
    state = normalizeState(readDisk());
    stateSignature = signature;
  }
  return state;
}

export function getSettings() {
  const s = load().settings;
  return { ...s, token: readSecret() };
}

export function publicSettings() {
  const s = getSettings();
  return { ...s, token: undefined, tokenConfigured: Boolean(s.token) };
}

/**
 * Synchronous transaction: inter-process lock, re-read from disk, mutation,
 * then atomic replace. Every write goes through here so that a server, a CLI
 * and a daemon never overwrite each other.
 */
export function updateState(mutator) {
  return withLock(() => {
    const nested = lockDepth > 1;
    const latest = nested ? state : normalizeState(readDisk());
    const draft = structuredClone(latest);
    const previous = state;
    state = draft;
    try {
      const result = mutator(draft);
      writeState(draft);
      return result;
    } catch (e) {
      state = previous;
      throw e;
    }
  });
}

// Mutation helpers persist immediately: save() is still exported for
// compatibility, but there is no deferred write left to lose.
export function save() {}

export function saveNow() {
  if (!state) return;
  updateState(() => {});
}

export function updateSettings(patch) {
  return updateState(() => {
    const s = load().settings;
    const { token, ...rest } = patch || {};
    for (const [k, v] of Object.entries(rest)) {
      if (Object.hasOwn(DEFAULT_SETTINGS, k)) s[k] = v;
    }
    if (typeof token === 'string') writeSecret(token.trim() || null);
    return publicSettings();
  });
}

export function upsertModels(list) {
  if (!Array.isArray(list) || !list.length) return 0;
  return updateState((st) => {
    let changed = 0;
    for (const m of list) {
      if (!m?.id) continue;
      const prev = st.models[m.id];
      st.models[m.id] = {
        ...(prev || {}),
        ...m,
        firstSeenAt: prev?.firstSeenAt || new Date().toISOString(),
        local: true,
      };
      changed += 1;
    }
    return changed;
  });
}

export function getModels() {
  return Object.values(load().models);
}

export function getModel(id) {
  return load().models[id] || null;
}

export function addEvents(events) {
  if (!Array.isArray(events) || !events.length) return [];
  return updateState((st) => {
    const known = new Set(st.events.map((e) => e.id));
    const fresh = [];
    for (const event of events) {
      if (!event?.id || known.has(event.id)) continue;
      known.add(event.id);
      fresh.push(event);
    }
    if (fresh.length) {
      st.events.unshift(...fresh);
      st.events = st.events.slice(0, 500);
    }
    return fresh;
  });
}

export function markEventsRead({ all = false, ids = [] } = {}) {
  return updateState((st) => {
    const wanted = new Set(ids);
    for (const e of st.events) {
      if (all || wanted.has(e.id)) e.read = true;
    }
    return st.events.filter((e) => !e.read).length;
  });
}

export function updateMeta(patch) {
  return updateState((st) => {
    if (typeof patch === 'function') patch(st.meta);
    else Object.assign(st.meta, patch);
    return { ...st.meta };
  });
}

export function addWatch(id) {
  return updateState((st) => {
    const kind = id.includes('/') ? 'model' : 'author';
    if (st.watch.some((w) => w.id === id)) return false;
    st.watch.push({ id, kind, addedAt: new Date().toISOString() });
    return true;
  });
}

export function removeWatch(id) {
  return updateState((st) => {
    const before = st.watch.length;
    st.watch = st.watch.filter((w) => w.id !== id);
    return st.watch.length !== before;
  });
}

export function isWatched(id) {
  return load().watch.some((w) => w.id === id);
}

export function dataDir() {
  return DATA_DIR;
}

export function saveAgentsFile(rel, content) {
  const file = path.join(DATA_DIR, rel);
  atomicWrite(file, content, 0o600);
  return file;
}
