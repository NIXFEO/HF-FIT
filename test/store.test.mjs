import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fit-store-'));
const DATA_DIR = path.join(TMP, 'data');
const CONFIG_DIR = path.join(TMP, 'config');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const SECRET_FILE = path.join(CONFIG_DIR, 'config.json');

process.env.HFFIT_DATA_DIR = DATA_DIR;
process.env.HFFIT_CONFIG_DIR = CONFIG_DIR;

const store = await import('../server/store.mjs');
const {
  addEvents, addWatch, getSettings, isWatched, load, markEventsRead,
  publicSettings, updateMeta, updateSettings, updateState, upsertModels,
} = store;

function readDisk() {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

after(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('settings persist while the token stays in the secret file', () => {
  const settings = updateSettings({ minLikes: 7, token: 'hf_<test-secret>' });
  assert.equal(settings.token, undefined);
  assert.equal(settings.tokenConfigured, true);
  assert.equal(getSettings().token, 'hf_<test-secret>');
  assert.equal(publicSettings().token, undefined);

  const disk = readDisk();
  assert.equal(disk.settings.minLikes, 7);
  assert.equal(disk.settings.token, null);
  assert.equal(fs.readFileSync(DATA_FILE, 'utf8').includes('hf_<test-secret>'), false);

  const secret = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf8'));
  assert.equal(secret.token, 'hf_<test-secret>');
  // Windows has no POSIX permissions (stat reports 0o666 there):
  // the file is protected by the user profile permissions instead.
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(SECRET_FILE).mode & 0o777, 0o600);
    assert.equal(fs.statSync(DATA_FILE).mode & 0o777, 0o600);
  }

  updateSettings({ token: '' });
  assert.equal(getSettings().token, null);
  assert.equal(publicSettings().tokenConfigured, false);
});

test('model, watch and event mutations are persisted immediately', () => {
  assert.equal(upsertModels([{ id: 'acme/model', author: 'acme', likes: 1 }]), 1);
  assert.equal(addWatch('acme'), true);
  assert.equal(addWatch('acme'), false);
  assert.equal(addWatch('acme/model'), true);
  assert.equal(isWatched('acme'), true);
  assert.equal(isWatched('acme/model'), true);

  const event = { id: 'new:acme/model', kind: 'new-model', modelId: 'acme/model', read: false };
  assert.deepEqual(addEvents([event, event]), [event]);
  assert.equal(markEventsRead({ ids: ['new:acme/model'] }), 0);

  const disk = readDisk();
  assert.ok(disk.models['acme/model']);
  assert.equal(disk.models['acme/model'].local, true);
  assert.equal(disk.watch.length, 2);
  assert.equal(disk.events.length, 1);
  assert.equal(disk.events[0].read, true);
});

test('updateMeta persists metadata and updateState rolls back on error', () => {
  updateMeta({ lastScanAt: '2026-01-02T03:04:05.000Z', lastError: 'test' });
  assert.deepEqual(readDisk().meta.lastScanAt, '2026-01-02T03:04:05.000Z');
  assert.equal(readDisk().meta.lastError, 'test');

  const before = load().settings.minLikes;
  assert.throws(
    () => updateState((draft) => {
      draft.settings.minLikes = 123456;
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(load().settings.minLikes, before);
  assert.equal(readDisk().settings.minLikes, before);
});

test('a lock file being deleted on Windows (EPERM) is waited for, not fatal', () => {
  // Seen on the Windows CI: while another process deletes store.lock, opening it
  // fails with EPERM instead of EEXIST, and the write used to throw.
  const lockFile = path.join(DATA_DIR, 'store.lock');
  const realOpen = fs.openSync;
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
  let refused = 0;
  fs.openSync = (file, ...rest) => {
    if (file === lockFile && refused < 2) {
      refused += 1;
      throw Object.assign(new Error(`EPERM: operation not permitted, open '${file}'`), { code: 'EPERM' });
    }
    return realOpen(file, ...rest);
  };
  Object.defineProperty(process, 'platform', { ...realPlatform, value: 'win32' });
  try {
    updateState((draft) => {
      draft.meta.windowsLock = true;
    });
  } finally {
    fs.openSync = realOpen;
    Object.defineProperty(process, 'platform', realPlatform);
  }
  assert.equal(refused, 2);
  assert.equal(readDisk().meta.windowsLock, true);
  assert.equal(fs.existsSync(lockFile), false);
});

test('concurrent processes do not lose updates and release the lock', async () => {
  updateState((draft) => {
    draft.meta.counter = 0;
  });

  const storeUrl = pathToFileURL(path.join(ROOT, 'server', 'store.mjs')).href;
  const script = `
    import { updateState } from ${JSON.stringify(storeUrl)};
    for (let i = 0; i < 25; i += 1) {
      updateState((draft) => {
        draft.meta.counter = (draft.meta.counter || 0) + 1;
      });
    }
  `;
  await Promise.all(Array.from({ length: 4 }, () => execFileAsync(
    process.execPath,
    ['--input-type=module', '-e', script],
    { env: { ...process.env }, timeout: 30_000 },
  )));

  // load() must pick up the state written by other processes.
  assert.equal(load().meta.counter, 100);
  assert.equal(readDisk().meta.counter, 100);
  assert.equal(fs.existsSync(path.join(DATA_DIR, 'store.lock')), false);
  assert.deepEqual(fs.readdirSync(DATA_DIR).filter((name) => name.endsWith('.tmp')), []);
});