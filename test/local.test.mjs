import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fit-local-'));
process.env.HFFIT_DATA_DIR = path.join(TMP, 'data');
process.env.HFFIT_CONFIG_DIR = path.join(TMP, 'config');

const {
  associateInstalled, detectLmStudio, detectOllama, importLocalModels,
  lmStudioModelsDirs, localInventory, parseLmStudioHfId, parseOllamaHfId,
} = await import('../server/local.mjs');
const { getModel } = await import('../server/store.mjs');

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function unreachable() {
  throw new Error('connexion refusee');
}

after(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('Ollama and LM Studio names map conservatively to Hugging Face ids', () => {
  assert.equal(parseOllamaHfId('hf.co/Qwen/Qwen3-8B-GGUF:Q4_K_M'), 'Qwen/Qwen3-8B-GGUF');
  assert.equal(parseOllamaHfId('acme/custom-model:latest'), 'acme/custom-model');
  assert.equal(parseOllamaHfId('llama3.2:latest'), null);
  assert.equal(parseOllamaHfId('hf.co/too/many/parts:tag'), null);
  assert.equal(parseOllamaHfId('../../etc/passwd'), null);

  assert.equal(parseLmStudioHfId('lmstudio-community/Qwen3-8B-GGUF'), 'lmstudio-community/Qwen3-8B-GGUF');
  assert.equal(parseLmStudioHfId('lmstudio-community/Qwen3-8B-GGUF/model-Q4_K_M.gguf'), 'lmstudio-community/Qwen3-8B-GGUF');
  assert.equal(parseLmStudioHfId('local-model'), null);
});

test('catalog association is unique and never guesses ambiguous names', () => {
  const catalog = [
    { id: 'acme/demo-model-GGUF' },
    { id: 'one/shared-GGUF' },
    { id: 'two/shared-GGUF' },
  ];
  assert.deepEqual(associateInstalled({ name: 'demo-model:latest' }, catalog), {
    hfId: 'acme/demo-model-GGUF',
    match: 'catalogue',
  });
  assert.deepEqual(associateInstalled({ name: 'shared:latest' }, catalog), {
    hfId: null,
    match: null,
  });
  assert.deepEqual(associateInstalled({ name: 'anything', hfId: 'acme/direct-GGUF' }, catalog), {
    hfId: 'acme/direct-GGUF',
    match: 'registry',
  });
});

test('Ollama disk manifests are read when the API is stopped', async () => {
  const modelsDir = path.join(TMP, 'ollama');
  const hfManifest = path.join(modelsDir, 'manifests', 'hf.co', 'acme', 'demo-GGUF', 'Q4_K_M');
  const libraryManifest = path.join(modelsDir, 'manifests', 'registry.ollama.ai', 'library', 'llama3.2', 'latest');
  fs.mkdirSync(path.dirname(hfManifest), { recursive: true });
  fs.mkdirSync(path.dirname(libraryManifest), { recursive: true });
  fs.writeFileSync(hfManifest, JSON.stringify({ layers: [{ size: 10 }, { size: 20 }] }));
  fs.writeFileSync(libraryManifest, JSON.stringify({ layers: [{ size: 7 }] }));

  const result = await detectOllama({
    baseUrl: 'http://127.0.0.1:1',
    fetchImpl: unreachable,
    modelsDir,
    timeoutMs: 50,
  });
  assert.equal(result.available, true);
  assert.equal(result.running, false);
  assert.equal(result.fromDisk, true);
  const hf = result.models.find((model) => model.hfId === 'acme/demo-GGUF');
  assert.ok(hf);
  assert.equal(hf.name, 'hf.co/acme/demo-GGUF:Q4_K_M');
  assert.equal(hf.size, 30);
  assert.ok(result.models.some((model) => model.name === 'llama3.2:latest' && model.hfId === null));
});

test('LM Studio API data is parsed and disk is used as fallback', async () => {
  const api = await detectLmStudio({
    baseUrl: 'http://127.0.0.1:1',
    fetchImpl: async (url) => {
      if (String(url).endsWith('/api/v0/models')) {
        return json({ data: [{ id: 'lmstudio-community/Qwen3-8B-GGUF', state: 'loaded', quantization: 'Q4_K_M', compatibility_type: 'gguf' }] });
      }
      throw new Error('not found');
    },
    disk: false,
  });
  assert.equal(api.running, true);
  assert.equal(api.models[0].hfId, 'lmstudio-community/Qwen3-8B-GGUF');
  assert.equal(api.models[0].loaded, true);

  const modelsDir = path.join(TMP, 'lmstudio');
  const gguf = path.join(modelsDir, 'acme', 'demo-GGUF', 'demo-Q4_K_M.gguf');
  fs.mkdirSync(path.dirname(gguf), { recursive: true });
  fs.writeFileSync(gguf, 'gguf');
  const disk = await detectLmStudio({
    baseUrl: 'http://127.0.0.1:1',
    fetchImpl: unreachable,
    modelsDir,
    timeoutMs: 50,
  });
  assert.equal(disk.fromDisk, true);
  assert.equal(disk.models[0].hfId, 'acme/demo-GGUF');
  assert.equal(disk.models[0].quantization, 'Q4_K_M');
  assert.equal(disk.models[0].size, 4);
});

test('an LM Studio folder set in the environment replaces the usual locations', () => {
  const home = path.join(TMP, 'home');
  assert.deepEqual(lmStudioModelsDirs({}, home), [
    path.join(home, '.lmstudio', 'models'),
    path.join(home, '.cache', 'lm-studio', 'models'),
  ]);
  // Even a folder that does not exist: the real ~/.lmstudio must not be read instead.
  const missing = path.join(TMP, 'no-such-folder');
  assert.deepEqual(lmStudioModelsDirs({ HFFIT_LMSTUDIO_MODELS_DIR: missing }, home), [missing]);
  assert.deepEqual(lmStudioModelsDirs({ LM_STUDIO_MODELS_DIR: missing }, home), [missing]);
});

test('local inventory combines sources and indexes installed Hugging Face repos', async () => {
  const inventory = await localInventory({
    catalog: [{ id: 'acme/demo-GGUF' }],
    ollama: {
      baseUrl: 'http://127.0.0.1:1',
      disk: false,
      fetchImpl: async () => json({ models: [{ name: 'hf.co/acme/demo-GGUF:Q4_K_M', size: 42 }] }),
    },
    lmstudio: {
      baseUrl: 'http://127.0.0.1:1',
      disk: false,
      fetchImpl: async (url) => {
        if (String(url).endsWith('/api/v0/models')) return json({ data: [{ id: 'acme/other-GGUF' }] });
        throw new Error('not found');
      },
    },
  });
  assert.equal(inventory.counts.total, 2);
  assert.equal(inventory.counts.matched, 2);
  assert.equal(inventory.byHf['acme/demo-GGUF'][0].source, 'ollama');
  assert.equal(inventory.byHf['acme/demo-GGUF'][0].size, 42);
  assert.equal(inventory.byHf['acme/other-GGUF'][0].source, 'lmstudio');
  assert.equal(inventory.items.find((item) => item.hfId === 'acme/demo-GGUF').inCatalog, true);
  assert.equal(inventory.items.find((item) => item.hfId === 'acme/other-GGUF').inCatalog, false);
});

test('local import fetches matched repos once and persists them', async () => {
  const inventory = {
    items: [
      { hfId: 'acme/demo-GGUF' },
      { hfId: 'acme/demo-GGUF' },
      { hfId: null },
    ],
  };
  let calls = 0;
  const result = await importLocalModels({
    inventory,
    hfClient: {
      detail: async (id) => {
        calls += 1;
        return {
          id,
          author: 'acme',
          tags: [],
          siblings: [],
          safetensors: { total: 1_000_000, parameters: { BF16: 1_000_000 } },
        };
      },
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    total: 1,
    imported: 1,
    failed: 0,
    items: [{ id: 'acme/demo-GGUF', params: 1_000_000, format: 'Transformers' }],
    errors: [],
  });
  assert.equal(getModel('acme/demo-GGUF').id, 'acme/demo-GGUF');
});