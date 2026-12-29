import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = 'hf_<fake-token-never-exposed>';
let TMP;
let child;
let port;
let base;
let logs = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port: available } = server.address();
      server.close(() => resolve(available));
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer() {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Serveur arrete avant d'etre pret.\n${logs}`);
    }
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {
      // Le serveur n'ecoute pas encore.
    }
    await delay(100);
  }
  throw new Error(`Serveur injoignable.\n${logs}`);
}

async function request(pathname, { method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(`${base}${pathname}`, { method, headers, body });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Certaines reponses peuvent etre vides ou non JSON.
  }
  return { response, text, json };
}

function rawHostRequest(hostHeader, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/health',
        method: 'GET',
        headers: { Host: hostHeader, ...headers },
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

before(async () => {
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fit-api-'));
  const dataDir = path.join(TMP, 'data');
  const configDir = path.join(TMP, 'config');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ token: SECRET }));
  const at = '2026-01-01T00:00:00.000Z';
  fs.writeFileSync(path.join(dataDir, 'store.json'), JSON.stringify({
    version: 2,
    settings: {},
    machines: [],
    models: {
      'org/m-8B': {
        id: 'org/m-8B',
        author: 'org',
        createdAt: at,
        lastModified: at,
        downloads: 10,
        likes: 2,
        params: 8e9,
        quants: [{ label: 'Q4_K_M', bytes: Math.round(4.9 * 1024 ** 3), file: 'm-Q4_K_M.gguf' }],
        tags: [],
      },
    },
    watch: [],
    events: [
      {
        id: 'new:org/m-8B', kind: 'new-model', modelId: 'org/m-8B',
        title: 'Titre persiste', titleKey: 'scan.eventNew', at, read: false,
      },
      {
        id: 'upd:org/m-8B:legacy', kind: 'model-update', modelId: 'org/m-8B',
        title: 'Ancien titre', at, read: false,
      },
    ],
    meta: {
      lastError: 'Limite de requetes Hugging Face (429). Reessaie dans une minute.',
      lastErrorKey: 'hf.rateLimited',
      lastErrorVars: {},
    },
  }));

  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      HFFIT_DATA_DIR: dataDir,
      HFFIT_CONFIG_DIR: configDir,
      HFFIT_AUTO_SCAN: '0',
      HFFIT_OLLAMA_URL: 'http://127.0.0.1:1',
      HFFIT_LMSTUDIO_URL: 'http://127.0.0.1:1',
      OLLAMA_MODELS: path.join(TMP, 'no-ollama'),
      HFFIT_LMSTUDIO_MODELS_DIR: path.join(TMP, 'no-lmstudio'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => { logs += chunk; });
  child.stderr.on('data', (chunk) => { logs += chunk; });
  await waitForServer();
});

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await exited;
  }
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('health endpoint is available and carries security headers', async () => {
  const { response, json } = await request('/api/health');
  assert.equal(response.status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.service, 'hf-fit');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  // Polices embarquees : aucune origine tierce (CDN de polices) n'est autorisee.
  assert.match(csp, /font-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /https?:\/\//);
});

test('state exposes tokenConfigured but never the token itself', async () => {
  const { response, text, json } = await request('/api/state');
  assert.equal(response.status, 200);
  assert.equal(json.settings.tokenConfigured, true);
  assert.equal('token' in json.settings, false);
  assert.equal(text.includes(SECRET), false);
  assert.ok(json.machines.some((machine) => machine.id === 'local'));
});

test('state labels and persisted scan errors follow Accept-Language', async () => {
  const fr = await request('/api/state', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  assert.equal(fr.response.status, 200);
  assert.equal(fr.json.tiers.gpu, 'Tient en VRAM');
  assert.match(fr.json.scan.lastError, /Limite de requetes/);

  const en = await request('/api/state', {
    headers: { 'accept-language': 'en-US,en;q=0.9' },
  });
  assert.equal(en.response.status, 200);
  assert.equal(en.json.tiers.gpu, 'Fits in VRAM');
  assert.match(en.json.scan.lastError, /Hugging Face rate limit/);

  // Langue non prise en charge ou absente : l'anglais est le defaut.
  const fallback = await request('/api/state', {
    headers: { 'accept-language': 'de-DE,de;q=0.9' },
  });
  assert.equal(fallback.json.tiers.gpu, 'Fits in VRAM');
  const none = await request('/api/state');
  assert.equal(none.json.tiers.gpu, 'Fits in VRAM');
});

test('fit cache is separated by locale and technical values stay stable', async () => {
  const fr = await request('/api/models?limit=1', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  const en = await request('/api/models?limit=1', {
    headers: { 'accept-language': 'en' },
  });
  assert.equal(fr.response.status, 200);
  assert.equal(en.response.status, 200);
  assert.equal(fr.json.items.length, 1);
  assert.equal(en.json.items.length, 1);

  const frItem = fr.json.items[0];
  const enItem = en.json.items[0];
  assert.equal(frItem.paramsLabel, '8.0 Md');
  assert.equal(enItem.paramsLabel, '8.0 B');
  assert.equal(frItem.fit.verdict, enItem.fit.verdict);
  assert.equal(frItem.fit.kvSource, enItem.fit.kvSource);
  assert.deepEqual(
    enItem.fit.variants.map((v) => v.key),
    frItem.fit.variants.map((v) => v.key),
  );

  const frState = await request('/api/state', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  const enState = await request('/api/state', { headers: { 'accept-language': 'en' } });
  assert.equal(frItem.fit.verdictLabel, frState.json.tiers[frItem.fit.verdict]);
  assert.equal(enItem.fit.verdictLabel, enState.json.tiers[enItem.fit.verdict]);
});

test('event titles are relocalized from titleKey and legacy kinds', async () => {
  const fr = await request('/api/events', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  const en = await request('/api/events', { headers: { 'accept-language': 'en' } });
  assert.equal(fr.response.status, 200);
  assert.equal(en.response.status, 200);

  const frNew = fr.json.events.find((event) => event.id === 'new:org/m-8B');
  const enNew = en.json.events.find((event) => event.id === 'new:org/m-8B');
  assert.equal(frNew.title, 'Nouveau modele');
  assert.equal(enNew.title, 'New model');
  assert.equal(enNew.kind, frNew.kind);

  const frLegacy = fr.json.events.find((event) => event.id === 'upd:org/m-8B:legacy');
  const enLegacy = en.json.events.find((event) => event.id === 'upd:org/m-8B:legacy');
  assert.equal(frLegacy.title, 'Modele mis a jour');
  assert.equal(enLegacy.title, 'Model updated');
  assert.equal(enLegacy.kind, 'model-update');
});

test('model query parameters are validated', async () => {
  for (const pathname of [
    '/api/models?limit=0',
    '/api/models?limit=1001',
    '/api/models?verdict=bogus',
    '/api/models?sort=bogus',
    `/api/models?q=${'x'.repeat(201)}`,
  ]) {
    const { response, json } = await request(pathname);
    assert.equal(response.status, 400, pathname);
    assert.ok(json.error, pathname);
  }

  const valid = await request('/api/models?limit=1');
  assert.equal(valid.response.status, 200);
  assert.ok(Array.isArray(valid.json.items));
});

test('cross-origin writes without the request header are rejected', async () => {
  const { response, json } = await request('/api/scan', { method: 'POST', body: '{}' });
  assert.equal(response.status, 403);
  assert.match(json.error, /Request not allowed/);
});

test('request bodies and identifiers are validated', async () => {
  const headers = { 'content-type': 'application/json', 'x-hffit-request': '1' };
  const cases = [
    ['/api/scan', { mode: 'bogus' }],
    ['/api/watch', { id: '../../etc/passwd' }],
    ['/api/settings', { settings: { unknown: true } }],
    ['/api/machines', { op: 'add', machine: { ramGb: -1 } }],
  ];
  for (const [pathname, payload] of cases) {
    const { response, json } = await request(pathname, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    assert.equal(response.status, 400, pathname);
    assert.ok(json.error, pathname);
  }

  const malformed = await request('/api/scan', { method: 'POST', headers, body: '{' });
  assert.equal(malformed.response.status, 400);
  assert.match(malformed.json.error, /Invalid JSON/);
});

test('validation and API errors are localized by Accept-Language', async () => {
  const enHeaders = {
    'content-type': 'application/json',
    'x-hffit-request': '1',
    'accept-language': 'en',
  };

  const limitFr = await request('/api/models?limit=0', { headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  const limitEn = await request('/api/models?limit=0', { headers: { 'accept-language': 'en' } });
  assert.equal(limitFr.json.error, 'Limite invalide');
  assert.equal(limitEn.json.error, 'Invalid limit');

  const cases = [
    ['/api/scan', { mode: 'bogus' }, 'Unknown scan mode'],
    ['/api/settings', { settings: { unknown: true } }, 'Unknown setting: unknown'],
    ['/api/local/import', { refresh: 'yes' }, 'Invalid refresh field'],
  ];
  for (const [pathname, payload, message] of cases) {
    const { response, json } = await request(pathname, {
      method: 'POST',
      headers: enHeaders,
      body: JSON.stringify(payload),
    });
    assert.equal(response.status, 400, pathname);
    assert.equal(json.error, message, pathname);
  }

  const malformed = await request('/api/scan', { method: 'POST', headers: enHeaders, body: '{' });
  assert.equal(malformed.response.status, 400);
  assert.equal(malformed.json.error, 'Invalid JSON');

  const missing = await request('/api/models/org/missing', { headers: { 'accept-language': 'en' } });
  assert.equal(missing.response.status, 404);
  assert.equal(missing.json.error, 'Unknown model');

  const crossOrigin = await request('/api/scan', {
    method: 'POST',
    headers: { 'accept-language': 'en' },
    body: '{}',
  });
  assert.equal(crossOrigin.response.status, 403);
  assert.equal(crossOrigin.json.error, 'Request not allowed');
});

test('local endpoints expose inventory and validate import requests', async () => {
  const { response, json } = await request('/api/local/models?refresh=1');
  assert.equal(response.status, 200);
  assert.equal(json.counts.total, 0);
  assert.deepEqual(Object.keys(json.sources).sort(), ['lmstudio', 'ollama']);
  assert.ok(Array.isArray(json.items));
  assert.equal('byHf' in json, false);

  const headers = { 'content-type': 'application/json', 'x-hffit-request': '1' };
  const invalid = await request('/api/local/import', {
    method: 'POST',
    headers,
    body: JSON.stringify({ refresh: 'yes' }),
  });
  assert.equal(invalid.response.status, 400);

  const imported = await request('/api/local/import', {
    method: 'POST',
    headers,
    body: JSON.stringify({ refresh: true }),
  });
  assert.equal(imported.response.status, 200);
  assert.equal(imported.json.total, 0);
  assert.equal(imported.json.imported, 0);
  assert.equal(imported.json.failed, 0);
  assert.deepEqual(imported.json.items, []);
  assert.deepEqual(imported.json.errors, []);
  assert.equal(imported.json.local.counts.total, 0);
  assert.equal(typeof imported.json.local.at, 'string');
});

test('untrusted Host headers are rejected', async () => {
  const local = await rawHostRequest(`127.0.0.1:${port}`);
  assert.equal(local.status, 200);

  const remote = await rawHostRequest('evil.example');
  assert.equal(remote.status, 403);
  assert.match(remote.body, /Host not allowed/);

  const remoteFr = await rawHostRequest('evil.example', { 'accept-language': 'fr' });
  assert.equal(remoteFr.status, 403);
  assert.match(remoteFr.body, /Hote non autorise/);
});