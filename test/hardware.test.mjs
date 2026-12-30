import test from 'node:test';
import assert from 'node:assert/strict';
import { bandwidthEstimate, bandwidthFor, parseNvidiaSmi } from '../server/hardware.mjs';

const apple = (ramGb, gpuCores) => ({ unified: true, ramGb, gpuCores });

test('Apple chips after the M4 get Apple\'s bandwidth, not VRAM x 40', () => {
  // A 24 GB M5 used to get 16.8 x 40 = 672 GB/s.
  assert.deepEqual(bandwidthEstimate('Apple M5', 16.8, apple(24)), { gbps: 153, assumed: false });
  assert.equal(bandwidthFor('Apple M5 Pro', 33.6, apple(48)), 307);
  // M6: the memory size sets the bandwidth.
  assert.equal(bandwidthFor('Apple M6', 11.2, apple(16)), 153);
  assert.equal(bandwidthFor('Apple M6', 16.8, apple(24)), 170);
  // Max chips: the GPU core count tells the two versions apart; unknown = the lower one.
  assert.equal(bandwidthFor('Apple M5 Max', 25, apple(36, 32)), 460);
  assert.equal(bandwidthFor('Apple M5 Max', 90, apple(128, 40)), 614);
  assert.equal(bandwidthFor('Apple M5 Max', 25, apple(36)), 460);
  assert.equal(bandwidthFor('Apple M4 Max', 25, apple(36, 32)), 410);
  assert.equal(bandwidthFor('Apple M4 Max', 90, apple(128, 40)), 546);
  assert.equal(bandwidthFor('Apple M4 Pro', 16.8, apple(24, 16)), 273);
});

test('an Apple chip missing from the table gets a cautious value, marked as assumed', () => {
  assert.deepEqual(bandwidthEstimate('Apple M7', 16.8, apple(24)), { gbps: 100, assumed: true });
  assert.deepEqual(bandwidthEstimate('Apple M7 Pro', 33.6, apple(48)), { gbps: 150, assumed: true });
  // A non-Apple name with "M" and digits is not taken for an Apple chip.
  assert.notEqual(bandwidthFor('Quadro M4000', 8), 100);
});

test('NVIDIA cards: the most precise name wins, laptop GPUs are not desktop cards', () => {
  assert.equal(bandwidthFor('NVIDIA RTX PRO 6000 Blackwell Workstation Edition', 96), 1792);
  assert.equal(bandwidthFor('NVIDIA RTX PRO 6000 Blackwell Server Edition', 96), 1597);
  assert.equal(bandwidthFor('NVIDIA RTX 6000 Ada Generation', 48), 960);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 4080 SUPER', 16), 736);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 4080', 16), 717);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 4070 Ti SUPER', 16), 672);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 4070 Ti', 12), 504);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 4090 Laptop GPU', 16), 576);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 5090 Laptop GPU', 24), 896);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 5070 Ti Laptop GPU', 12), 672);
  assert.equal(bandwidthFor('NVIDIA GeForce RTX 5090', 32), 1792);
  // A laptop GPU missing from the table: half the desktop card, marked as assumed.
  assert.deepEqual(bandwidthEstimate('NVIDIA GeForce RTX 3080 Laptop GPU', 16), { gbps: 380, assumed: true });
  // An unknown card keeps the VRAM-based guess, marked as assumed.
  assert.deepEqual(bandwidthEstimate('Some Future GPU', 32), { gbps: 1280, assumed: true });
  assert.equal(bandwidthEstimate('NVIDIA GeForce RTX 4090', 24).assumed, false);
});

test('every NVIDIA card is detected: VRAM adds up, the slowest card sets the speed', () => {
  // Two cards: only the first one used to count (24 GB instead of 48).
  const two = parseNvidiaSmi('NVIDIA GeForce RTX 3090, 24576, 23000\nNVIDIA GeForce RTX 3090, 24576, 24000\n');
  assert.equal(two.gpuName, '2 × NVIDIA GeForce RTX 3090');
  assert.equal(two.vramGb, 48);
  assert.equal(two.gpus.length, 2);
  assert.deepEqual(two.bandwidth, { gbps: 936, assumed: false });
  // Two different cards: both named, bandwidth of the slower one (3090: 936 < 4090: 1008).
  const mixed = parseNvidiaSmi('NVIDIA GeForce RTX 4090, 24564, 20000\r\nNVIDIA GeForce RTX 3090, 24576, 24000');
  assert.equal(mixed.gpuName, 'NVIDIA GeForce RTX 4090 + NVIDIA GeForce RTX 3090');
  assert.equal(mixed.vramGb, 48);
  assert.equal(mixed.bandwidth.gbps, 936);
  // One card: unchanged.
  const one = parseNvidiaSmi('NVIDIA GeForce RTX 4090, 24564, 20000');
  assert.equal(one.gpuName, 'NVIDIA GeForce RTX 4090');
  assert.equal(one.vramGb, 24);
  assert.equal(parseNvidiaSmi(''), null);
});
