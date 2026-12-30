import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addWatch, getModel, getModels, getSettings, isWatched, load, publicSettings,
  removeWatch, updateSettings, upsertModels, dataDir, markEventsRead, updateState,
} from './server/store.mjs';
import { bandwidthEstimate, detectLocal, GPU_PRESETS } from './server/hardware.mjs';
import { computeFit, installCommand, isShardedVariant, localizedTiers } from './server/fit.mjs';
import { HFClient, detailedRecord } from './server/hf.mjs';
import { importLocalModels, localInventory } from './server/local.mjs';
import { runScan, scanStatus, schedule, busy, notify } from './server/scan.mjs';
import { createHostPolicy } from './server/security.mjs';
import { FALLBACK_LOCALE, localeFromHeader, serverT } from './server/i18n.mjs';
import {
  ValidationError, parseLimit, pathId, validateEventsRead, validateLocalImport,
  validateMachine, validateScan, validateSettingsPatch, validateWatch,
} from './server/validate.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';
const SERVE_DIST = process.argv.includes('--serve-dist');
const EXTRA_HOSTS = (process.env.HFFIT_ALLOWED_HOSTS || '')
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean);
const hostAllowed = createHostPolicy({ bindHost: HOST, allowedHosts: EXTRA_HOSTS });

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function ensureLocalMachine() {
  const detected = detectLocal();
  return updateState((st) => {
    const existing = st.machines.find((m) => m.id === 'local');
    st.machines = [
      { ...detected, ...(existing?.customized ? existing : {}), id: 'local', local: true },
      ...st.machines.filter((m) => m.id !== 'local'),
    ];
    return st.machines;
  });
}

function getMachine(id) {
  const st = load();
  return st.machines.find((m) => m.id === id) || st.machines[0];
}

function prevConfig(id) {
  const prev = getModel(id)?.config;
  return prev?.num_hidden_layers ? prev : null;
}

const fitCache = new Map();
let localImportPromise = null;
function fitKey(model, machine, settings, locale) {
  return [
    model.id, model.lastModified, model.detailAt, model.configAt,
    machine.id, machine.vramGb, machine.ramGb, machine.unified, machine.bandwidthGbps, machine.diskFreeGb,
    settings.contextTokens, settings.quantPreference, locale,
  ].join('|');
}

function requestError(locale, error) {
  if (error?.messageKey) return serverT(locale, error.messageKey, error.messageVars);
  return error?.message || serverT(locale, 'error.internal');
}

function invalid(locale, key, vars = {}) {
  return new ValidationError(serverT(locale, key, vars), key, vars);
}

function localizeEventTitle(event, locale) {
  if (event?.titleKey) return serverT(locale, event.titleKey, event.titleVars);
  const key = event?.kind === 'model-update'
    ? 'scan.eventUpdated'
    : event?.kind === 'watch-match'
      ? 'scan.eventWatch'
      : 'scan.eventNew';
  return serverT(locale, key);
}

function decorate(models, machine, settings, local = null, locale = FALLBACK_LOCALE) {
  const watched = new Set(load().watch.map((w) => w.id));
  const installed = local?.byHf || {};
  return models.map((m) => {
    const key = fitKey(m, machine, settings, locale);
    let fit = fitCache.get(key);
    if (!fit) {
      fit = computeFit(m, machine, settings, locale);
      fitCache.set(key, fit);
      if (fitCache.size > 5000) fitCache.clear();
    }
    return {
      id: m.id,
      author: m.author,
      createdAt: m.createdAt,
      lastModified: m.lastModified,
      downloads: m.downloads || 0,
      likes: m.likes || 0,
      license: m.license,
      gated: m.gated,
      pipeline_tag: m.pipeline_tag,
      format: m.format || (m.quants?.length ? 'GGUF' : 'Transformers'),
      isGguf: Boolean(m.quants?.length) || /gguf/i.test(m.id),
      isMlx: /mlx/i.test(m.id) || (m.tags || []).includes('mlx'),
      params: m.params,
      paramsLabel: fit.paramsLabel,
      quants: (m.quants || []).map((q) => ({ label: q.label, bytes: q.bytes })),
      tags: (m.tags || []).filter((t) => !t.startsWith('base_model')).slice(0, 12),
      url: `https://huggingface.co/${m.id}`,
      watched: watched.has(m.id),
      installed: installed[m.id] || [],
      install: installCommand(m, fit.best, locale),
      installSharded: isShardedVariant(fit.best),
      fit,
    };
  });
}

function relevance(m) {
  const downloads = Math.log10((m.downloads || 0) + 1);
  const likes = Math.log10((m.likes || 0) + 1);
  const ageDays = m.createdAt ? (Date.now() - new Date(m.createdAt)) / 86400_000 : 365;
  const fresh = Math.max(0, 30 - ageDays) / 10;
  return downloads + likes * 2.5 + fresh * 3;
}

const SORTS = {
  fit: (a, b) => b.fit.score - a.fit.score || relevance(b) - relevance(a),
  relevance: (a, b) => relevance(b) - relevance(a),
  new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  likes: (a, b) => b.likes - a.likes,
  downloads: (a, b) => b.downloads - a.downloads,
  params: (a, b) => (b.params || 0) - (a.params || 0),
  name: (a, b) => a.id.localeCompare(b.id),
};

const VERDICTS = new Set(['fits', 'any', 'gpu', 'tight', 'shared', 'hybrid', 'cpu', 'no', 'unknown']);
const TASK_RE = /^[a-z0-9][a-z0-9-]{0,63}$/i;

function send(res, code, body, headers = {}) {
  const isText = typeof body === 'string' || body instanceof Buffer;
  res.writeHead(code, {
    'content-type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(isText ? body : JSON.stringify(body));
}

async function readBody(req, locale = FALLBACK_LOCALE) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1_000_000) {
      const e = new ValidationError(serverT(locale, 'error.bodyTooLarge'), 'error.bodyTooLarge');
      e.statusCode = 413;
      throw e;
    }
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ValidationError(serverT(locale, 'error.invalidJson'), 'error.invalidJson');
  }
}

function slug(name) {
  return (name || 'pc').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'pc';
}

function decodePathId(raw, locale = FALLBACK_LOCALE) {
  try {
    return pathId(decodeURIComponent(raw), locale);
  } catch (e) {
    if (e instanceof URIError) throw invalid(locale, 'error.invalidId');
    throw e;
  }
}

async function api(req, res, url) {
  const locale = localeFromHeader(req.headers['accept-language']);
  const t = (key, vars = {}) => serverT(locale, key, vars);
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // without "api"
  const route = parts.join('/');

  if (req.method === 'GET' && (route === 'health' || route === 'healthz')) {
    return send(res, 200, {
      ok: true,
      service: 'hf-fit',
      uptime: Math.round(process.uptime()),
      now: new Date().toISOString(),
    });
  }

  const requestedMachine = url.searchParams.get('machine');
  if (requestedMachine) pathId(requestedMachine, locale);
  const settings = getSettings();
  const machine = getMachine(requestedMachine || 'local');

  if (req.method === 'GET' && route === 'state') {
    const st = load();
    const local = await localInventory({ locale }).catch(() => null);
    return send(res, 200, {
      settings: publicSettings(),
      machines: st.machines,
      activeMachineId: machine.id,
      scan: scanStatus(locale),
      watch: st.watch,
      local: local ? {
        at: local.at,
        counts: local.counts,
        sources: local.sources,
      } : null,
      eventsUnread: st.events.filter((e) => !e.read).length,
      counts: {
        models: st.models ? Object.keys(st.models).length : 0,
        events: st.events.length,
        watch: st.watch.length,
      },
      tiers: localizedTiers(locale),
      presets: GPU_PRESETS,
      dataDir: dataDir(),
      now: new Date().toISOString(),
    });
  }

  if (req.method === 'GET' && route === 'models') {
    const sp = url.searchParams;
    const rawQ = (sp.get('q') || '').trim();
    if (rawQ.length > 200) throw invalid(locale, 'error.searchTooLong');
    const q = rawQ.toLowerCase();
    const verdict = sp.get('verdict') || '';
    const task = sp.get('task') || '';
    const sort = sp.get('sort') || 'fit';
    const onlyWatched = sp.get('watched') === '1';
    if (verdict && !VERDICTS.has(verdict)) throw invalid(locale, 'error.verdictUnknown');
    if (task && !TASK_RE.test(task)) throw invalid(locale, 'error.taskInvalid');
    if (!SORTS[sort]) throw invalid(locale, 'error.sortUnknown');
    const limit = parseLimit(sp.get('limit'), locale);

    let list = getModels().filter((m) => !m.detailError);
    const local = await localInventory({ locale }).catch(() => null);
    list = decorate(list, machine, settings, local, locale);

    if (q) list = list.filter((m) => m.id.toLowerCase().includes(q) || (m.license || '').includes(q));
    if (task) list = list.filter((m) => m.pipeline_tag === task);
    if (onlyWatched) list = list.filter((m) => m.watched);

    // Statistics over the whole scope, before the verdict filter.
    const stats = {
      fits: list.filter((m) => ['gpu', 'tight', 'shared'].includes(m.fit.verdict)).length,
      gpu: list.filter((m) => m.fit.verdict === 'gpu').length,
      tooBig: list.filter((m) => m.fit.verdict === 'no').length,
    };
    const scope = list.length;

    if (verdict === 'fits') list = list.filter((m) => ['gpu', 'tight', 'shared'].includes(m.fit.verdict));
    else if (verdict === 'any') list = list.filter((m) => m.fit.verdict !== 'no');
    else if (verdict) list = list.filter((m) => m.fit.verdict === verdict);

    list.sort(SORTS[sort] || SORTS.fit);
    return send(res, 200, {
      total: scope,
      shown: list.length,
      machine,
      items: list.slice(0, limit),
      stats,
    });
  }

  if (req.method === 'GET' && parts[0] === 'models' && parts[1]) {
    const id = decodePathId(parts.slice(1).join('/'), locale);
    const m = getModel(id);
    if (!m) return send(res, 404, { error: t('error.modelUnknown') });
    const local = await localInventory({ locale }).catch(() => null);
    const [item] = decorate([m], machine, settings, local, locale);
    return send(res, 200, { item });
  }

  if (req.method === 'POST' && parts[0] === 'models' && parts.length >= 3 && parts.at(-1) === 'refresh') {
    const id = decodePathId(parts.slice(1, -1).join('/'), locale);
    try {
      const hf = new HFClient(() => settings.token, locale);
      const raw = await hf.detail(id);
      const { config, from } = await hf.configFor(id, raw.tags || []);
      const model = detailedRecord(raw, raw, config, from);
      if (!config && prevConfig(id)) model.config = { ...prevConfig(id), ...model.config };
      upsertModels([model]);
      const local = await localInventory({ locale }).catch(() => null);
      const [item] = decorate([model], machine, settings, local, locale);
      return send(res, 200, { item });
    } catch (e) {
      return send(res, 502, { error: requestError(locale, e) });
    }
  }

  if (req.method === 'POST' && route === 'scan') {
    const body = await readBody(req, locale);
    const { mode, query } = validateScan(body, locale);
    if (busy()) return send(res, 409, { error: t('error.scanBusy') });
    runScan({ mode, query, locale })
      .then(() => {
        if (!['search', 'watch', 'backfill'].includes(mode) && !busy()) return runScan({ mode: 'watch', locale });
        return null;
      })
      .catch(() => {});
    return send(res, 202, { started: true, scan: scanStatus(locale) });
  }

  if (req.method === 'GET' && route === 'scan') {
    return send(res, 200, scanStatus(locale));
  }

  if (req.method === 'GET' && route === 'events') {
    const st = load();
    const unreadOnly = url.searchParams.get('unread') === '1';
    const events = (unreadOnly ? st.events.filter((e) => !e.read) : st.events).slice(0, 200);
    const models = Object.fromEntries(st.models ? Object.entries(st.models) : []);
    return send(res, 200, {
      events: events.map((e) => {
        const m = models[e.modelId];
        return {
          ...e,
          title: localizeEventTitle(e, locale),
          model: m ? { id: m.id, author: m.author, license: m.license, createdAt: m.createdAt } : null,
        };
      }),
      unread: st.events.filter((e) => !e.read).length,
    });
  }

  if (req.method === 'POST' && route === 'events/read') {
    const body = await readBody(req, locale);
    const { all, ids } = validateEventsRead(body, locale);
    const unread = markEventsRead({ all, ids });
    return send(res, 200, { ok: true, unread });
  }

  if (req.method === 'POST' && route === 'watch') {
    const body = await readBody(req, locale);
    const { id, remove } = validateWatch(body, locale);
    const changed = remove ? removeWatch(id) : addWatch(id);
    return send(res, 200, { ok: true, watched: isWatched(id), changed });
  }

  if (req.method === 'GET' && route === 'local/models') {
    const local = await localInventory({ refresh: url.searchParams.get('refresh') === '1', locale });
    const payload = { ...local };
    delete payload.byHf;
    return send(res, 200, payload);
  }

  if (req.method === 'POST' && route === 'local/import') {
    const { refresh } = validateLocalImport(await readBody(req, locale), locale);
    if (localImportPromise) return send(res, 409, { error: t('error.importBusy') });
    const run = (async () => {
      const inventory = await localInventory({ refresh, locale });
      const result = await importLocalModels({ inventory, locale });
      return { inventory, result };
    })();
    localImportPromise = run;
    try {
      const { inventory, result } = await run;
      return send(res, 200, {
        ...result,
        local: { at: inventory.at, counts: inventory.counts },
      });
    } finally {
      if (localImportPromise === run) localImportPromise = null;
    }
  }

  if (req.method === 'POST' && route === 'settings') {
    const body = await readBody(req, locale);
    const patch = validateSettingsPatch(body.settings ?? body, locale);
    if (patch.token) {
      const tk = patch.token;
      try {
        const r = await fetch('https://huggingface.co/api/whoami-v2', {
          headers: { authorization: `Bearer ${tk}`, 'user-agent': 'hf-fit/0.1' },
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) return send(res, 400, { error: t('error.tokenRejected', { status: r.status }) });
      } catch (e) {
        if (e.name !== 'TimeoutError' && e.name !== 'AbortError') {
          return send(res, 502, { error: t('error.tokenNetwork') });
        }
      }
    }
    const next = updateSettings(patch);
    schedule();
    return send(res, 200, { settings: next });
  }

  if (req.method === 'POST' && route === 'machines') {
    const body = await readBody(req, locale);
    if (body.op === 'detect') {
      const fresh = detectLocal();
      const machines = updateState((st) => {
        st.machines = st.machines.map((m) => (m.id === 'local' ? { ...fresh, id: 'local', local: true } : m));
        return st.machines;
      });
      fitCache.clear();
      return send(res, 200, { machines });
    }
    if (body.op === 'add') {
      const input = validateMachine(body.machine ?? {}, { locale });
      const id = `${slug(input.name)}-${Math.random().toString(36).slice(2, 6)}`;
      const machineNew = {
        ...input,
        id,
        gpuName: input.gpuName ?? null,
        local: false,
      };
      if (!machineNew.bandwidthGbps) {
        // 0 = auto: the same tables as the local machine, from the GPU or chip name.
        const bandwidth = bandwidthEstimate(machineNew.gpuName, machineNew.vramGb || 1, machineNew);
        machineNew.bandwidthGbps = bandwidth.gbps;
        machineNew.bandwidthAssumed = bandwidth.assumed;
      }
      const machines = updateState((st) => {
        st.machines.push(machineNew);
        return st.machines;
      });
      return send(res, 200, { machines, id });
    }
    if (body.op === 'update') {
      const id = pathId(body.id, locale);
      const patch = validateMachine(body.machine, { partial: true, locale });
      const machines = updateState((st) => {
        if (!st.machines.some((m) => m.id === id)) return null;
        // A bandwidth typed in by the user is no longer an assumption.
        const typed = patch.bandwidthGbps > 0 ? { bandwidthAssumed: false } : {};
        st.machines = st.machines.map((m) => (m.id === id ? { ...m, ...patch, ...typed, id: m.id, customized: true } : m));
        return st.machines;
      });
      if (!machines) return send(res, 404, { error: t('error.machineUnknown') });
      fitCache.clear();
      return send(res, 200, { machines });
    }
    if (body.op === 'remove') {
      const id = pathId(body.id, locale);
      if (id === 'local') return send(res, 400, { error: t('error.machineLocal') });
      const machines = updateState((st) => {
        if (!st.machines.some((m) => m.id === id)) return null;
        st.machines = st.machines.filter((m) => m.id !== id);
        return st.machines;
      });
      if (!machines) return send(res, 404, { error: t('error.machineUnknown') });
      return send(res, 200, { machines });
    }
    return send(res, 400, { error: t('error.operationUnknown') });
  }

  if (req.method === 'GET' && route === 'search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) throw invalid(locale, 'error.queryEmpty');
    if (q.length > 200) throw invalid(locale, 'error.searchTooLong');
    try {
      const hf = new HFClient(() => settings.token, locale);
      const raw = await hf.list({ query: q, limit: 24, sort: 'downloads', direction: -1 });
      return send(res, 200, {
        results: raw.map((m) => ({ id: m.id, downloads: m.downloads, likes: m.likes, pipeline_tag: m.pipeline_tag, createdAt: m.createdAt })),
      });
    } catch (e) {
      return send(res, 502, { error: requestError(locale, e) });
    }
  }

  if (req.method === 'GET' && route === 'notify-test') {
    notify('HF Fit', t('notify.test'));
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: t('error.routeUnknown') });
}

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function serveStatic(req, res, url, locale = FALLBACK_LOCALE) {
  if (!SERVE_DIST) return send(res, 404, serverT(locale, 'error.viteDev'));
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, serverT(locale, 'error.invalidUri'));
  }

  let file = path.resolve(DIST_DIR, `.${pathname}`);
  if (!inside(DIST_DIR, file)) return send(res, 403, serverT(locale, 'error.forbidden'));

  try {
    if (!fs.statSync(file).isFile()) file = path.join(DIST_DIR, 'index.html');
    const realRoot = fs.realpathSync(DIST_DIR);
    file = fs.realpathSync(file);
    if (!inside(realRoot, file)) return send(res, 403, serverT(locale, 'error.forbidden'));
  } catch {
    return send(res, 404, serverT(locale, 'error.fileNotFound'));
  }

  const ext = path.extname(file);
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
  });
  const stream = fs.createReadStream(file);
  stream.on('error', (e) => {
    console.error('[static]', e.message);
    res.destroy();
  });
  stream.pipe(res);
}

if (SERVE_DIST && !fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('No build found: run `npm run build` before `npm start`.');
  process.exit(1);
}

ensureLocalMachine();
if (process.env.HFFIT_AUTO_SCAN !== '0') schedule();

const server = http.createServer(async (req, res) => {
  const locale = localeFromHeader(req.headers['accept-language']);
  try {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
    if (!hostAllowed(req.headers.host)) {
      return send(res, 403, { error: serverT(locale, 'error.hostNotAllowed') });
    }
    // The client-supplied Host must never be used as the URL base.
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') {
        return send(res, 204, '', { allow: 'GET,POST,OPTIONS' });
      }
      // Browsers cannot add this header cross-origin without a preflight.
      if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-hffit-request'] !== '1') {
        return send(res, 403, { error: serverT(locale, 'error.requestNotAllowed') });
      }
      return await api(req, res, url);
    }
    if (req.method !== 'GET') return send(res, 405, serverT(locale, 'error.methodNotAllowed'));
    return serveStatic(req, res, url, locale);
  } catch (e) {
    const status = Number.isInteger(e.statusCode) ? e.statusCode : 500;
    if (status >= 500) console.error('[api]', e.stack || e.message);
    if (res.headersSent) return res.destroy();
    return send(res, status, {
      error: status >= 500 ? serverT(locale, 'error.internal') : requestError(locale, e),
    });
  }
});

server.headersTimeout = 15_000;
server.requestTimeout = 60_000;
server.keepAliveTimeout = 5_000;

server.listen(PORT, HOST, () => {
  const st = load();
  console.log(`HF Fit API  http://${HOST}:${PORT}`);
  console.log(`Machine    ${st.machines[0]?.name} · ${st.machines[0]?.ramGb} GB RAM · ${st.machines[0]?.vramGb} GB VRAM`);
  if (!SERVE_DIST) console.log('Interface  npm run dev (Vite on :5173)');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => process.exit(0));
}
