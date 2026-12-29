import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FALLBACK_LOCALE, SERVER_LOCALES, localeFromHeader, localizedError,
  normalizeLocale, serverMessageKeys, serverT,
} from '../server/i18n.mjs';
import {
  computeFit, formatParams, installCommand, localizedTiers,
} from '../server/fit.mjs';
import {
  ValidationError, parseLimit, pathId, validateEventsRead, validateLocalImport,
  validateMachine, validateScan, validateSettingsPatch, validateWatch,
} from '../server/validate.mjs';
import { frNum } from '../src/api.js';

const GB = 1024 ** 3;
const mac = { id: 'local', ramGb: 24, vramGb: 16.8, unified: true, bandwidthGbps: 273, diskFreeGb: 260 };

function thrown(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('Expected function to throw');
}

test('frontend number formatting keeps the legacy locale call signature', () => {
  assert.equal(frNum(12.5, 'en'), '12.5');
  assert.equal(frNum(12.5, 'fr'), '12,5');
  assert.equal(frNum(12.5, 0, 'en'), '13');
  assert.equal(frNum(12.5, 1, 'en'), '12.5');
  assert.equal(frNum(null, 'en'), '?');
  // English unless the locale is French, like the rest of the app.
  assert.equal(frNum(12.5, 'de'), '12.5');
  assert.equal(frNum(12.5), '12.5');
});

test('locale helpers default to English and negotiate supported languages', () => {
  assert.deepEqual(SERVER_LOCALES, ['en', 'fr']);
  assert.equal(FALLBACK_LOCALE, 'en');
  assert.equal(normalizeLocale(''), 'en');
  assert.equal(normalizeLocale('fr-CA'), 'fr');
  assert.equal(normalizeLocale('en-US'), 'en');
  assert.equal(normalizeLocale('de-DE'), 'en');
  assert.equal(localeFromHeader(''), 'en');
  assert.equal(localeFromHeader('en-US,en;q=0.9'), 'en');
  assert.equal(localeFromHeader('fr-FR,fr;q=0.9,en;q=0.8'), 'fr');
  assert.equal(localeFromHeader('en;q=0.4, fr;q=0.9'), 'fr');
  assert.equal(localeFromHeader('de-DE,de;q=0.9'), 'en');
  assert.equal(localeFromHeader('de-DE,fr;q=0.5'), 'fr');
  assert.equal(localeFromHeader(['en-GB']), 'en');
});

test('server dictionaries stay in parity and interpolate values', () => {
  assert.deepEqual(
    [...serverMessageKeys('en')].sort(),
    [...serverMessageKeys('fr')].sort(),
  );
  for (const key of serverMessageKeys('fr')) {
    assert.notEqual(serverT('fr', key), '', key);
    assert.notEqual(serverT('en', key), '', key);
  }
  assert.equal(serverT('fr', 'scan.search', { query: 'qwen' }), 'Recherche « qwen »');
  assert.equal(serverT('en', 'scan.search', { query: 'qwen' }), 'Searching for “qwen”');
  assert.equal(serverT('en', 'error.internal'), 'Internal error');
  assert.equal(serverT('en', 'missing.key'), 'missing.key');
});

test('localizedError keeps a stable key and localized message', () => {
  const en = localizedError('en', 'error.tokenRejected', { status: 401 });
  assert.equal(en.message, 'Token rejected by Hugging Face (401)');
  assert.equal(en.messageKey, 'error.tokenRejected');
  assert.deepEqual(en.messageVars, { status: 401 });

  const fr = localizedError('fr', 'error.tokenRejected', { status: 401 });
  assert.equal(fr.message, 'Token refuse par Hugging Face (401)');
});

test('parameter and tier labels are localized without changing technical keys', () => {
  assert.equal(formatParams(8e9, 'fr'), '8.0 Md');
  assert.equal(formatParams(8e9, 'en'), '8.0 B');
  assert.equal(formatParams(0, 'fr'), 'taille ?');
  assert.equal(formatParams(0, 'en'), 'size ?');

  const frTiers = localizedTiers('fr');
  const enTiers = localizedTiers('en');
  assert.deepEqual(Object.keys(enTiers), Object.keys(frTiers));
  assert.equal(frTiers.gpu, 'Tient en VRAM');
  assert.equal(enTiers.gpu, 'Fits in VRAM');
  assert.equal(enTiers.no, 'Too large');
});

test('fit display labels follow the locale while verdicts and variants stay stable', () => {
  const model = {
    id: 'org/m-8B',
    params: 8e9,
    quants: [{ label: 'Q4_K_M', bytes: 4.9 * GB, file: 'm-Q4_K_M.gguf' }],
  };
  const fr = computeFit(model, mac, { contextTokens: 8192 }, 'fr');
  const en = computeFit(model, mac, { contextTokens: 8192 }, 'en');

  assert.equal(fr.paramsLabel, '8.0 Md');
  assert.equal(en.paramsLabel, '8.0 B');
  assert.equal(fr.verdictLabel, localizedTiers('fr')[fr.verdict]);
  assert.equal(en.verdictLabel, localizedTiers('en')[en.verdict]);
  assert.equal(en.verdict, fr.verdict);
  assert.equal(en.kvSource, fr.kvSource);
  assert.deepEqual(en.variants.map((v) => v.key), fr.variants.map((v) => v.key));

  const tiny = { id: 'tiny', ramGb: 4, vramGb: 0, unified: false };
  const noFr = computeFit(model, tiny, {}, 'fr');
  const noEn = computeFit(model, tiny, {}, 'en');
  assert.equal(noFr.verdict, 'no');
  assert.equal(noEn.verdict, 'no');
  assert.equal(noFr.note, 'Ne rentre ni en VRAM ni en RAM avec ce contexte.');
  assert.equal(noEn.note, 'Fits in neither VRAM nor RAM with this context.');
});

test('unknown fit and install prompts are localized', () => {
  const fr = computeFit({ id: 'org/unknown' }, mac, {}, 'fr');
  const en = computeFit({ id: 'org/unknown' }, mac, {}, 'en');
  assert.equal(fr.verdict, 'unknown');
  assert.equal(en.verdict, 'unknown');
  assert.equal(fr.verdictLabel, 'Taille inconnue');
  assert.equal(en.verdictLabel, 'Unknown size');
  assert.equal(fr.paramsLabel, 'taille ?');
  assert.equal(en.paramsLabel, 'size ?');
  assert.equal(en.note, 'The parameter count is not known yet.');

  const mlx = { id: 'org/model-mlx', tags: ['mlx'] };
  const variant = { key: 'mlx-4bit', format: 'MLX' };
  assert.match(installCommand(mlx, variant, 'fr'), /--prompt "Bonjour"$/);
  assert.match(installCommand(mlx, variant, 'en'), /--prompt "Hello"$/);
});

test('estimated formats are localized while variant keys stay unchanged', () => {
  const model = {
    id: 'org/m',
    format: 'Transformers',
    params: 8e9,
    dtype: 'bf16',
    weightBytes: 16e9,
  };
  const machine = { id: 'big', ramGb: 256, vramGb: 80, unified: false, diskFreeGb: 1000 };
  const fr = computeFit(model, machine, { quantPreference: 'quality' }, 'fr');
  const en = computeFit(model, machine, { quantPreference: 'quality' }, 'en');
  const frQuant = fr.variants.find((v) => v.key === 'q4_k_m');
  const enQuant = en.variants.find((v) => v.key === 'q4_k_m');
  assert.ok(frQuant);
  assert.ok(enQuant);
  assert.equal(frQuant.format, 'GGUF estime');
  assert.equal(enQuant.format, 'Estimated GGUF');
  assert.equal(enQuant.key, frQuant.key);
  assert.equal(enQuant.bytes, frQuant.bytes);
});

test('validation messages follow the locale and keep stable message keys', () => {
  const range = thrown(() => validateSettingsPatch({ pollHours: 0 }, 'en'));
  assert.ok(range instanceof ValidationError);
  assert.equal(range.statusCode, 400);
  assert.equal(range.messageKey, 'validate.range');
  assert.deepEqual(range.messageVars, { label: 'Frequency' });
  assert.equal(range.message, 'Frequency is out of range');
  assert.match(thrown(() => validateSettingsPatch({ pollHours: 0 }, 'fr')).message, /hors limites/);

  const machine = thrown(() => validateMachine({ ramGb: -1 }, { locale: 'en' }));
  assert.equal(machine.messageKey, 'validate.range');
  assert.equal(machine.message, 'RAM is out of range');

  const unknown = thrown(() => validateSettingsPatch({ unknown: 1 }, 'en'));
  assert.equal(unknown.messageKey, 'validate.unknownSetting');
  assert.equal(unknown.message, 'Unknown setting: unknown');

  assert.equal(thrown(() => validateScan({ mode: 'bogus' }, 'en')).message, 'Unknown scan mode');
  assert.equal(thrown(() => validateScan({ mode: 'search' }, 'en')).message, 'Empty search query');
  assert.equal(
    thrown(() => validateWatch({ id: '../../etc/passwd' }, 'en')).message,
    'Invalid Hugging Face identifier',
  );
  assert.equal(thrown(() => validateEventsRead({ all: 'yes' }, 'en')).message, 'Invalid all field');
  assert.equal(
    thrown(() => validateLocalImport({ refresh: 'yes' }, 'en')).message,
    'Invalid refresh field',
  );
  assert.equal(thrown(() => parseLimit('0', 'en')).message, 'Invalid limit');
  assert.equal(thrown(() => pathId('', 'en')).message, 'Identifier is required');
  assert.equal(thrown(() => pathId('', 'fr')).message, 'Identifiant est requis');
});

test('scan status relocalizes its phase, error and persisted last error', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fit-i18n-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  process.env.HFFIT_DATA_DIR = path.join(tmp, 'data');
  process.env.HFFIT_CONFIG_DIR = path.join(tmp, 'config');

  const { runScan, scanStatus } = await import('../server/scan.mjs');
  const { updateMeta } = await import('../server/store.mjs');

  const result = await runScan({ mode: 'search', query: '', locale: 'en' });
  assert.equal(result.error, 'Empty query');
  assert.equal(scanStatus('en').running, false);
  assert.equal(scanStatus('en').phase, 'Connecting to Hugging Face');
  assert.equal(scanStatus('fr').phase, 'Connexion a Hugging Face');
  assert.equal(scanStatus('en').error, 'Empty query');
  assert.equal(scanStatus('fr').error, 'Requete vide');

  updateMeta({ lastError: 'Limite de requetes Hugging Face (429). Reessaie dans une minute.', lastErrorKey: 'hf.rateLimited', lastErrorVars: {} });
  assert.match(scanStatus('fr').lastError, /Limite de requetes/);
  assert.match(scanStatus('en').lastError, /Hugging Face rate limit/);
});