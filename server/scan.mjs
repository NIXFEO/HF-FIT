import { execFile } from 'node:child_process';
import { CONFIG_VERSION, HFClient, normalize, mapLimit } from './hf.mjs';
import { FALLBACK_LOCALE, normalizeLocale, serverT } from './i18n.mjs';
import {
  addEvents, getModel, getModels, getSettings, load, updateMeta, upsertModels,
} from './store.mjs';

let status = {
  running: false,
  mode: null,
  phase: '',
  phaseKey: null,
  phaseVars: null,
  done: 0,
  total: 0,
  startedAt: null,
  finishedAt: null,
  error: null,
  errorKey: null,
  errorVars: null,
  found: 0,
  added: 0,
};

const BACKFILL_BATCH = Number(process.env.HFFIT_BACKFILL_BATCH) || 300;

function setPhase(key, vars, locale) {
  status.phaseKey = key;
  status.phaseVars = vars || null;
  status.phase = key ? serverT(locale, key, vars) : '';
}

function setError(error, locale) {
  if (error?.messageKey) {
    status.errorKey = error.messageKey;
    status.errorVars = error.messageVars || {};
    status.error = serverT(locale, status.errorKey, status.errorVars);
  } else {
    status.errorKey = null;
    status.errorVars = null;
    status.error = error?.message || null;
  }
  return status.error;
}

function setErrorKey(key, vars, locale) {
  status.errorKey = key;
  status.errorVars = vars || {};
  status.error = serverT(locale, key, status.errorVars);
  return status.error;
}

function persistedError(locale) {
  const meta = load().meta;
  if (meta.lastErrorKey) return serverT(locale, meta.lastErrorKey, meta.lastErrorVars);
  return meta.lastError;
}

function metaError() {
  return {
    lastError: status.error || null,
    lastErrorKey: status.error ? status.errorKey : null,
    lastErrorVars: status.error ? status.errorVars : null,
  };
}

export function scanStatus(locale = FALLBACK_LOCALE) {
  const lang = normalizeLocale(locale);
  const meta = load().meta;
  return {
    running: status.running,
    mode: status.mode,
    phase: status.phaseKey ? serverT(lang, status.phaseKey, status.phaseVars) : status.phase,
    done: status.done,
    total: status.total,
    startedAt: status.startedAt,
    finishedAt: status.finishedAt,
    error: status.errorKey ? serverT(lang, status.errorKey, status.errorVars) : status.error,
    found: status.found,
    added: status.added,
    lastScanAt: meta.lastScanAt,
    lastError: persistedError(lang),
  };
}

export function busy() {
  return status.running;
}

function client(locale) {
  return new HFClient(() => getSettings().token, locale);
}

function watchMatches(model) {
  const st = load();
  return st.watch.some((w) => w.id === model.id || w.id === model.author);
}

function isInteresting(model, settings) {
  if (watchMatches(model)) return true;
  if (settings.showAllNew) return true;
  return (model.likes || 0) >= settings.minLikes || (model.downloads || 0) >= settings.minDownloads;
}

async function withDetails(client, models, limit = models.length, onProgress) {
  const slice = models.slice(0, limit);
  const out = await mapLimit(slice, 4, async (m) => {
    try {
      const d = await client.detail(m.id);
      // config.json (of the repository or its base model): without it, no exact KV cache.
      const { config, from } = client.configFor
        ? await client.configFor(m.id, d.tags || m.tags || [])
        : { config: null, from: null };
      const n = normalize(m, d, config);
      if (!config) {
        // Do not overwrite a config already read during an earlier pass.
        const prev = getModel(m.id)?.config;
        if (prev?.num_hidden_layers) n.config = { ...prev, ...n.config };
      }
      onProgress?.();
      return { ...n, configFrom: from, configAt: new Date().toISOString(), configVersion: CONFIG_VERSION, detailError: null };
    } catch (e) {
      onProgress?.();
      return { ...m, detailError: e.message };
    }
  });
  return out.filter(Boolean);
}

async function retryFailedDetails(hf) {
  const failed = getModels().filter((m) => m.detailError).slice(0, 25);
  if (!failed.length) return;
  const retried = await withDetails(hf, failed);
  upsertModels(retried);
}

async function fetchNewForTask(hf, task, since) {
  const stopAt = since ? since.getTime() - 60_000 : null;
  return hf.listAll(
    { task, sort: 'createdAt', direction: -1, limit: 100 },
    {
      maxPages: since ? 20 : 1,
      maxItems: since ? 2000 : 80,
      stopWhen: stopAt == null ? null : (batch) => {
        if (!batch.length) return false;
        const oldest = new Date(batch[batch.length - 1].createdAt).getTime();
        return Number.isFinite(oldest) && oldest < stopAt;
      },
    },
  );
}

function finishScan(patch = {}) {
  status = { ...status, running: false, finishedAt: new Date().toISOString(), ...patch };
}

export async function runScan({ mode = 'new', query = null, locale = FALLBACK_LOCALE } = {}) {
  if (status.running) return { skipped: true };
  const lang = normalizeLocale(locale);
  status = {
    running: true, mode, phase: '', phaseKey: 'scan.connecting', phaseVars: null, done: 0, total: 0,
    startedAt: new Date().toISOString(), finishedAt: null, error: null, errorKey: null, errorVars: null,
    found: 0, added: 0,
  };
  setPhase('scan.connecting', null, lang);
  const settings = getSettings();
  const hf = client(lang);

  try {
    if (mode === 'search') {
      if (!query || !String(query).trim()) {
        const message = setErrorKey('error.queryEmpty', {}, lang);
        finishScan();
        return { error: message };
      }
      setPhase('scan.search', { query }, lang);
      const raw = await hf.list({ query, limit: 40, sort: 'downloads', direction: -1 });
      status.total = raw.length;
      setPhase('scan.readingCards', null, lang);
      const detailed = await withDetails(hf, raw, 24, () => { status.done += 1; });
      upsertModels(detailed);
      status.added = detailed.length;
      status.found = detailed.length;
      finishScan();
      return { count: detailed.length };
    }

    if (mode === 'backfill') {
      // Backfill: records read before config.json and real sizes were read, or
      // with an older list of config keys (CONFIG_VERSION).
      const pending = getModels()
        .filter((m) => !m.detailError && (!m.configAt || (m.configVersion || 1) < CONFIG_VERSION))
        .sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
      const batch = pending.slice(0, BACKFILL_BATCH);
      status.total = batch.length;
      setPhase('scan.backfill', { done: batch.length, total: pending.length }, lang);
      const detailed = await withDetails(hf, batch, batch.length, () => { status.done += 1; });
      // A failed record keeps its data: it will be retried in the next batch.
      const ok = detailed.filter((m) => !m.detailError);
      upsertModels(ok);
      const failed = detailed.length - ok.length;
      status.added = ok.length;
      status.found = ok.length;
      if (failed) setErrorKey('scan.unreadCards', { count: failed }, lang);
      finishScan();
      return { updated: ok.length, failed, remaining: pending.length - ok.length };
    }

    if (mode === 'watch') {
      await retryFailedDetails(hf);
      const st = load();
      const targets = [];
      for (const w of st.watch) {
        if (w.kind === 'model') {
          const known = getModel(w.id);
          targets.push(known || { id: w.id, author: w.id.split('/')[0] });
        } else {
          setPhase('scan.author', { author: w.id }, lang);
          try {
            const list = await hf.author(w.id);
            targets.push(...list);
          } catch (e) {
            setError(e, lang);
          }
        }
      }
      const uniqTargets = [...new Map(targets.map((m) => [m.id, m])).values()];
      status.total = uniqTargets.length;
      setPhase('scan.updatingList', null, lang);
      const detailed = await withDetails(hf, uniqTargets, uniqTargets.length, () => { status.done += 1; });
      const events = [];
      for (const m of detailed) {
        const prev = getModel(m.id);
        if (prev && m.lastModified && prev.lastModified && prev.lastModified !== m.lastModified) {
          events.push({
            id: `upd:${m.id}:${m.lastModified}`,
            kind: 'model-update',
            modelId: m.id,
            title: serverT(lang, 'scan.eventUpdated'),
            titleKey: 'scan.eventUpdated',
            at: new Date().toISOString(),
            read: false,
          });
        }
      }
      upsertModels(detailed);
      const fresh = addEvents(events);
      const failedDetails = detailed.filter((m) => m.detailError).length;
      if (!status.error && failedDetails) setErrorKey('scan.unreadCards', { count: failedDetails }, lang);
      updateMeta(metaError());
      status.added = detailed.length;
      finishScan();
      if (fresh.length) {
        notify(
          serverT(lang, 'scan.updatesTitle', { count: fresh.length }),
          fresh.map((e) => e.modelId).slice(0, 3).join(', '),
        );
      }
      return { updated: detailed.length, events: fresh.length, partial: Boolean(status.error) };
    }

    if (mode === 'seed' || mode === 'trending') {
      await retryFailedDetails(hf);
      const tasks = settings.tasks.length ? settings.tasks : ['text-generation'];
      const all = [];
      let taskFailures = 0;
      for (const task of tasks) {
        setPhase('scan.popular', { task }, lang);
        try {
          const raw = await hf.list({ task, sort: 'trendingScore', direction: -1, limit: 40 });
          all.push(...raw);
        } catch (e) {
          taskFailures += 1;
          setError(e, lang);
        }
      }
      const uniq = [...new Map(all.map((m) => [m.id, m])).values()];
      status.total = uniq.length;
      setPhase('scan.readingCards', null, lang);
      const detailed = await withDetails(hf, uniq, 50, () => { status.done += 1; });
      upsertModels(detailed);
      const complete = taskFailures === 0;
      const now = new Date().toISOString();
      updateMeta((meta) => {
        if (complete) {
          if (!meta.seededAt) meta.seededAt = now;
          meta.lastScanAt = now;
          meta.lastError = null;
          meta.lastErrorKey = null;
          meta.lastErrorVars = null;
        } else {
          // Do not move the watermark: the next pass will retry everything.
          meta.lastError = status.error;
          meta.lastErrorKey = status.errorKey;
          meta.lastErrorVars = status.errorVars;
        }
        meta.lastScanMode = mode;
      });
      status.added = detailed.length;
      status.found = detailed.length;
      finishScan();
      return { count: detailed.length, partial: !complete };
    }

    // mode === 'new'
    await retryFailedDetails(hf);
    const sinceRaw = load().meta.lastScanAt;
    const parsedSince = sinceRaw ? new Date(sinceRaw) : null;
    const since = parsedSince && Number.isFinite(parsedSince.getTime()) ? parsedSince : null;
    const tasks = settings.tasks.length ? settings.tasks : ['text-generation'];
    const raw = [];
    let complete = true;
    for (const task of tasks) {
      setPhase('scan.newItems', { task }, lang);
      try {
        const result = await fetchNewForTask(hf, task, since);
        raw.push(...result.items);
        if (!result.complete) {
          complete = false;
          setErrorKey('scan.tooMany', {}, lang);
        }
      } catch (e) {
        complete = false;
        setError(e, lang);
      }
    }
    const uniq = [...new Map(raw.map((m) => [m.id, m])).values()];
    const candidates = since
      ? uniq.filter((m) => new Date(m.createdAt) > new Date(since.getTime() - 60_000))
      : uniq.slice(0, 30);
    status.total = candidates.length;
    setPhase('scan.checking', { count: candidates.length }, lang);
    const detailed = await withDetails(hf, candidates, candidates.length, () => { status.done += 1; });
    const known = new Set(getModels().map((m) => m.id));
    const interesting = detailed.filter((m) => !m.detailError && (isInteresting(m, settings) || !known.has(m.id)));

    upsertModels(detailed);
    const events = [];
    for (const m of interesting) {
      if (known.has(m.id)) continue;
      if (!isInteresting(m, settings)) continue;
      const watched = watchMatches(m);
      events.push({
        id: `new:${m.id}`,
        kind: watched ? 'watch-match' : 'new-model',
        modelId: m.id,
        title: serverT(lang, watched ? 'scan.eventWatch' : 'scan.eventNew'),
        titleKey: watched ? 'scan.eventWatch' : 'scan.eventNew',
        at: new Date().toISOString(),
        read: false,
      });
    }
    const fresh = addEvents(events);
    const detailFailures = detailed.filter((m) => m.detailError).length;
    if (detailFailures && !status.error) setErrorKey('scan.unreadCards', { count: detailFailures }, lang);
    const now = new Date().toISOString();
    updateMeta((meta) => {
      if (complete) meta.lastScanAt = now;
      meta.lastScanMode = 'new';
      Object.assign(meta, metaError());
    });

    status.added = detailed.length;
    status.found = fresh.length;
    finishScan();
    if (fresh.length) {
      notify(
        serverT(lang, fresh.length > 1 ? 'scan.newTitleMany' : 'scan.newTitleOne', { count: fresh.length }),
        fresh.slice(0, 3).map((e) => e.modelId).join(', '),
      );
    }
    return { scanned: detailed.length, events: fresh.length, partial: !complete };
  } catch (e) {
    setError(e, lang);
    try {
      updateMeta(metaError());
    } catch {
      // If storage is unavailable, the in-memory status is authoritative.
    }
    finishScan();
    return { error: status.error };
  }
}

export function notify(title, body) {
  const settings = getSettings();
  if (!settings.notifyDesktop) return;
  if (process.platform === 'darwin') {
    const script = `display notification ${JSON.stringify(body || '')} with title ${JSON.stringify(title)}`;
    execFile('osascript', ['-e', script], () => {});
  } else if (process.platform === 'linux') {
    execFile('notify-send', [title, body || ''], () => {});
  }
}

let timer = null;

export function schedule() {
  clearInterval(timer);
  const hours = Number(getSettings().pollHours) || 6;
  const ms = Math.max(hours, 0.25) * 3600_000;
  timer = setInterval(() => {
    if (busy()) return;
    runScan({ mode: 'new' })
      .then(() => (busy() ? null : runScan({ mode: 'watch' })))
      .catch(() => {});
  }, ms);
  timer.unref?.();
  // First scan if the store is empty or too old.
  const st = load();
  const last = st.meta.lastScanAt ? new Date(st.meta.lastScanAt).getTime() : 0;
  if (Date.now() - last > ms) {
    setTimeout(() => {
      if (busy()) return;
      const first = st.meta.seededAt ? runScan({ mode: 'new' }) : runScan({ mode: 'seed' });
      first.then(() => (busy() ? null : runScan({ mode: 'watch' }))).catch(() => {});
    }, 1500).unref?.();
  }
  return { hours };
}

export function stopSchedule() {
  clearInterval(timer);
  timer = null;
}

export async function seedDemoWatch() {
  for (const a of ['Qwen', 'meta-llama', 'google']) addWatch(a);
}
