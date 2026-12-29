import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ValidationError, parseLimit, pathId, validateEventsRead, validateMachine,
  validateScan, validateSettingsPatch, validateWatch,
} from '../server/validate.mjs';

test('ValidationError is a client error', () => {
  const error = new ValidationError('invalide');
  assert.equal(error.statusCode, 400);
  assert.equal(error.name, 'ValidationError');
});

test('validateSettingsPatch accepts supported settings', () => {
  const patch = validateSettingsPatch({
    token: '  hf_<secret>  ',
    tasks: ['text-generation', 'text-generation'],
    minLikes: 0,
    minDownloads: 1_000_000,
    showAllNew: true,
    notifyDesktop: false,
    pollHours: 0.25,
    contextTokens: 8192,
    quantPreference: 'quality',
  });
  assert.deepEqual(patch, {
    token: 'hf_<secret>',
    tasks: ['text-generation'],
    minLikes: 0,
    minDownloads: 1_000_000,
    showAllNew: true,
    notifyDesktop: false,
    pollHours: 0.25,
    contextTokens: 8192,
    quantPreference: 'quality',
  });
});

test('validateSettingsPatch rejects unknown or invalid settings', () => {
  assert.throws(() => validateSettingsPatch({ unknown: 1 }), /Unknown setting/);
  assert.throws(() => validateSettingsPatch({ pollHours: 0 }), /out of range/);
  assert.throws(() => validateSettingsPatch({ pollHours: Number.NaN }), /finite number/);
  assert.throws(() => validateSettingsPatch({ minLikes: 1.5 }), /integer/);
  assert.throws(() => validateSettingsPatch({ quantPreference: 'extreme' }), /quantization/);
  assert.throws(() => validateSettingsPatch({ tasks: Array(11).fill('text-generation') }), /Invalid categories/);
  assert.throws(() => validateSettingsPatch({ tasks: ['BAD TASK'] }), /Invalid category/);
  assert.throws(() => validateSettingsPatch(null), /Invalid/);
});

test('validateMachine accepts a full machine and applies defaults', () => {
  const machine = validateMachine({ name: 'PC', ramGb: 32 });
  assert.equal(machine.name, 'PC');
  assert.equal(machine.ramGb, 32);
  assert.equal(machine.vramGb, 0);
  assert.equal(machine.gpuName, null);
  assert.equal(machine.unified, false);
  assert.equal(machine.diskFreeGb, null);
});

test('validateMachine supports partial updates and rejects bad fields', () => {
  assert.deepEqual(validateMachine({ ramGb: 64 }, { partial: true }), { ramGb: 64 });
  assert.throws(() => validateMachine({}, { partial: true }), /No machine changes/);
  assert.throws(() => validateMachine({ admin: true }), /Unknown machine field/);
  assert.throws(() => validateMachine({ ramGb: -1 }), /out of range/);
  assert.throws(() => validateMachine({ unified: 'yes' }), /boolean/);
});

test('validateScan accepts known modes and requires a search query', () => {
  assert.deepEqual(validateScan({}), { mode: 'new', query: null });
  assert.deepEqual(validateScan({ mode: 'search', q: '  qwen  ' }), { mode: 'search', query: 'qwen' });
  assert.throws(() => validateScan({ mode: 'unknown' }), /Unknown scan mode/);
  assert.throws(() => validateScan({ mode: 'search' }), /search query/);
  assert.throws(() => validateScan({ mode: 'new', q: 'x'.repeat(201) }), /too long/);
});

test('validateWatch accepts model and author ids only', () => {
  assert.deepEqual(validateWatch({ id: 'Qwen/Qwen3-8B', remove: true }), {
    id: 'Qwen/Qwen3-8B',
    remove: true,
  });
  assert.deepEqual(validateWatch({ id: 'Qwen' }), { id: 'Qwen', remove: false });
  assert.throws(() => validateWatch({ id: '../../etc/passwd' }), /Invalid Hugging Face identifier/);
  assert.throws(() => validateWatch({ id: 'bad id' }), /Invalid Hugging Face identifier/);
  assert.throws(() => validateWatch({ id: 'Qwen', remove: 'yes' }), /remove/);
});

test('validateEventsRead validates ids and all flag', () => {
  assert.deepEqual(validateEventsRead({}), { all: false, ids: [] });
  assert.deepEqual(validateEventsRead({ all: true, ids: ['a', 'b'] }), { all: true, ids: ['a', 'b'] });
  assert.throws(() => validateEventsRead({ all: 'yes' }), /all/);
  assert.throws(() => validateEventsRead({ ids: 'a' }), /identifier list/);
  assert.throws(() => validateEventsRead({ ids: [''] }), /required/);
});

test('parseLimit and pathId enforce bounds', () => {
  assert.equal(parseLimit(null), 200);
  assert.equal(parseLimit('25'), 25);
  assert.throws(() => parseLimit('0'), /Invalid limit/);
  assert.throws(() => parseLimit('1001'), /Invalid limit/);
  assert.throws(() => parseLimit('1.5'), /Invalid limit/);
  assert.equal(pathId('  Qwen/Qwen3-8B  '), 'Qwen/Qwen3-8B');
  assert.throws(() => pathId(''), /required/);
  assert.throws(() => pathId('x'.repeat(301)), /too long/);
});