import test, { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fit-scan-'));
process.env.HFFIT_DATA_DIR = path.join(TMP, 'data');
process.env.HFFIT_CONFIG_DIR = path.join(TMP, 'config');

const { CONFIG_VERSION, HFClient } = await import('../server/hf.mjs');
const { runScan, scanStatus } = await import('../server/scan.mjs');
const store = await import('../server/store.mjs');
const { getModel, load, updateMeta, updateState } = store;

const original = {
  list: HFClient.prototype.list,
  listAll: HFClient.prototype.listAll,
  detail: HFClient.prototype.detail,
  author: HFClient.prototype.author,
  config: HFClient.prototype.config,
};

let configCalls = [];
const FAKE_CONFIG = {
  num_hidden_layers: 4, hidden_size: 256, num_attention_heads: 4, max_position_embeddings: 2048,
};

function raw(id = 'acme/model') {
  const now = new Date().toISOString();
  return {
    id,
    author: id.split('/')[0],
    createdAt: now,
    lastModified: now,
    downloads: 0,
    likes: 0,
    tags: [],
  };
}

function fakeDetail(model) {
  return {
    ...model,
    siblings: [],
    safetensors: { total: 1_000_000, parameters: { BF16: 1_000_000 } },
  };
}

function installFake({ items = [raw()], complete = true, error = null, config = FAKE_CONFIG } = {}) {
  // No network call: config.json is simulated like everything else.
  configCalls = [];
  HFClient.prototype.config = async (id) => {
    configCalls.push(id);
    return typeof config === 'function' ? config(id) : config;
  };
  HFClient.prototype.list = async () => {
    if (error) throw error;
    return items;
  };
  HFClient.prototype.listAll = async () => {
    if (error) throw error;
    return { items, complete };
  };
  HFClient.prototype.detail = async (id) => {
    if (error) throw error;
    const model = items.find((item) => item.id === id) || raw(id);
    return fakeDetail(model);
  };
}

beforeEach(() => {
  updateState((draft) => {
    draft.models = {};
    draft.events = [];
    draft.watch = [];
    draft.settings.notifyDesktop = false;
    draft.meta = {
      lastScanAt: null,
      lastScanMode: null,
      lastError: null,
      seededAt: null,
    };
  });
});

afterEach(() => {
  Object.assign(HFClient.prototype, original);
});

after(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed scan persists models and the initial watermark', async () => {
  installFake();
  const result = await runScan({ mode: 'seed' });
  assert.deepEqual(result, { count: 1, partial: false });

  const disk = JSON.parse(fs.readFileSync(path.join(process.env.HFFIT_DATA_DIR, 'store.json'), 'utf8'));
  assert.ok(disk.models['acme/model']);
  assert.ok(disk.meta.seededAt);
  assert.ok(disk.meta.lastScanAt);
  assert.equal(disk.meta.lastScanMode, 'seed');
  assert.equal(disk.meta.lastError, null);
});

test('complete new scan advances lastScanAt', async () => {
  const old = new Date(Date.now() - 3_600_000).toISOString();
  updateMeta({ lastScanAt: old, seededAt: old });
  installFake();

  const result = await runScan({ mode: 'new' });
  assert.equal(result.partial, false);
  assert.equal(result.scanned, 1);

  const meta = load().meta;
  assert.notEqual(meta.lastScanAt, old);
  assert.ok(Date.parse(meta.lastScanAt) >= Date.parse(old));
  assert.equal(meta.lastScanMode, 'new');
  assert.equal(meta.lastError, null);
});

test('partial new scan keeps the watermark and persists the error', async () => {
  const old = '2020-01-01T00:00:00.000Z';
  updateMeta({ lastScanAt: old, seededAt: old });
  installFake({ complete: false });

  const result = await runScan({ mode: 'new' });
  assert.equal(result.partial, true);

  const meta = load().meta;
  assert.equal(meta.lastScanAt, old);
  assert.equal(meta.lastScanMode, 'new');
  assert.match(meta.lastError, /partial scan/);
  assert.match(scanStatus().error, /partial scan/);
  assert.equal(scanStatus().running, false);
});

test('Hugging Face failures persist lastError and leave the scanner idle', async () => {
  const old = '2020-01-01T00:00:00.000Z';
  updateMeta({ lastScanAt: old, seededAt: old });
  installFake({ error: new Error('panne reseau') });

  const result = await runScan({ mode: 'new' });
  assert.equal(result.partial, true);
  assert.equal(load().meta.lastScanAt, old);
  assert.match(load().meta.lastError, /panne reseau/);
  assert.equal(scanStatus().running, false);
});

test('watch scan persists update events without desktop notification', async () => {
  const model = raw();
  const previous = { ...model, lastModified: '2020-01-01T00:00:00.000Z', detailError: null };
  updateState((draft) => {
    draft.watch = [{ id: model.id, kind: 'model', addedAt: new Date().toISOString() }];
    draft.models = { [model.id]: previous };
  });
  installFake({ items: [model] });

  const result = await runScan({ mode: 'watch' });
  assert.equal(result.updated, 1);
  assert.equal(result.events, 1);

  const disk = load();
  assert.equal(disk.events[0].kind, 'model-update');
  assert.equal(disk.events[0].modelId, model.id);
  assert.equal(getModel(model.id).lastModified, model.lastModified);
  assert.equal(disk.meta.lastError, null);
});
test('scans store config.json so the KV cache can be computed', async () => {
  installFake();
  await runScan({ mode: 'seed' });
  const model = getModel('acme/model');
  assert.equal(model.config.num_hidden_layers, 4);
  assert.equal(model.configFrom, 'acme/model');
  assert.ok(model.configAt);
  assert.deepEqual(configCalls, ['acme/model']);
});

test('a GGUF repository falls back to the config of its base model', async () => {
  const item = { ...raw('acme/model-GGUF'), tags: ['gguf', 'base_model:quantized:acme/base'] };
  installFake({ items: [item], config: (id) => (id === 'acme/base' ? FAKE_CONFIG : null) });
  await runScan({ mode: 'seed' });
  const model = getModel('acme/model-GGUF');
  assert.equal(model.configFrom, 'acme/base');
  assert.equal(model.config.num_hidden_layers, 4);
  assert.deepEqual(configCalls, ['acme/model-GGUF', 'acme/base']);
});

test('backfill refreshes records read before config.json or with older config keys, and keeps failures', async () => {
  updateState((draft) => {
    draft.models['acme/old'] = { id: 'acme/old', author: 'acme', params: 5, downloads: 10 };
    draft.models['acme/stale'] = { id: 'acme/stale', author: 'acme', downloads: 5, configAt: '2026-01-01T00:00:00.000Z' };
    draft.models['acme/done'] = { id: 'acme/done', author: 'acme', configAt: '2026-01-01T00:00:00.000Z', configVersion: CONFIG_VERSION };
  });
  installFake({ config: null });
  const result = await runScan({ mode: 'backfill' });
  assert.deepEqual(result, { updated: 2, failed: 0, remaining: 0 });
  assert.ok(getModel('acme/old').configAt);
  assert.equal(getModel('acme/old').configFrom, null);
  assert.equal(getModel('acme/old').configVersion, CONFIG_VERSION);
  assert.equal(getModel('acme/stale').configVersion, CONFIG_VERSION);
  assert.equal(getModel('acme/done').configAt, '2026-01-01T00:00:00.000Z');
  assert.equal(scanStatus().running, false);

  updateState((draft) => {
    draft.models['acme/broken'] = { id: 'acme/broken', author: 'acme', params: 7 };
  });
  installFake({ error: new Error('HF indisponible') });
  const failed = await runScan({ mode: 'backfill' });
  assert.equal(failed.updated, 0);
  assert.equal(failed.failed, 1);
  assert.equal(getModel('acme/broken').params, 7);
  assert.equal(getModel('acme/broken').configAt, undefined);
});
