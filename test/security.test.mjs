import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostPolicy, normalizeHostname } from '../server/security.mjs';

test('normalizeHostname accepts hostnames, ports and IPv6 without credentials', () => {
  assert.equal(normalizeHostname(' LocalHost.:8787 '), 'localhost');
  assert.equal(normalizeHostname('127.0.0.1:8787'), '127.0.0.1');
  assert.equal(normalizeHostname('[::1]:8787'), '::1');
  assert.equal(normalizeHostname('evil.example\\@127.0.0.1'), null);
  assert.equal(normalizeHostname('https://evil.example'), null);
  assert.equal(normalizeHostname(''), null);
  assert.equal(normalizeHostname(null), null);
});

test('local bind policy allows loopback and configured hosts only', () => {
  const allowed = createHostPolicy({
    bindHost: '127.0.0.1',
    allowedHosts: ['MacBook.local:8787', 'bad host'],
  });
  assert.equal(allowed('localhost:8787'), true);
  assert.equal(allowed('[::1]:8787'), true);
  assert.equal(allowed('macbook.local.'), true);
  assert.equal(allowed('evil.example'), false);
  assert.equal(allowed('127.0.0.1.evil.example'), false);
  assert.equal(allowed(undefined), true);
});

test('wildcard bind does not implicitly trust LAN hostnames', () => {
  const allowed = createHostPolicy({ bindHost: '0.0.0.0' });
  assert.equal(allowed('127.0.0.1:8787'), true);
  assert.equal(allowed('192.168.1.20:8787'), false);

  const withLan = createHostPolicy({
    bindHost: '0.0.0.0',
    allowedHosts: ['192.168.1.20'],
  });
  assert.equal(withLan('192.168.1.20:8787'), true);
  assert.equal(withLan('192.168.1.21:8787'), false);
});