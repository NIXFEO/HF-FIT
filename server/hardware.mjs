import os from 'node:os';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

// Memory bandwidth (GB/s): used to estimate tokens/s.

// Apple Silicon, from Apple's tech specs (support.apple.com). A Max chip comes in
// two versions that the chip name does not tell apart: the GPU core count does.
// The M6 depends on its memory: 153 GB/s with 16 GB, 170 GB/s with 24 or 32 GB.
const byGpuCores = (cut, full) => ({ gpuCores }) => (gpuCores >= 40 ? full : cut);
const APPLE = {
  m1: { base: 68, pro: 200, max: 400, ultra: 800 },
  m2: { base: 100, pro: 200, max: 400, ultra: 800 },
  m3: { base: 100, pro: 150, max: byGpuCores(300, 400), ultra: 800 },
  m4: { base: 120, pro: 273, max: byGpuCores(410, 546) },
  m5: { base: 153, pro: 307, max: byGpuCores(460, 614) },
  m6: { base: ({ ramGb }) => (ramGb > 16 ? 170 : 153) },
};
// A chip missing from the table gets the lowest value of its tier since the M3:
// better a speed estimated too low than too high.
const APPLE_ASSUMED = { base: 100, pro: 150, max: 300, ultra: 800 };

// Other GPUs. Names are tested in order, so the most precise come first: a laptop
// GPU before the desktop card of the same number, a SUPER before the plain card.
// RTX PRO 6000 and RTX 50 laptop GPUs: nvidia.com spec pages. The other laptop and
// SUPER values come from their memory bus width and speed.
const BANDWIDTH = [
  [/rtx pro 6000.*server/i, 1597], [/rtx pro 6000/i, 1792], [/rtx 6000 ada/i, 960],
  [/h100/i, 3350], [/a100.*80/i, 2039], [/a100/i, 1555],
  [/l40s/i, 864], [/l40/i, 864], [/a6000/i, 768], [/a5000/i, 768],
  [/5090 laptop/i, 896], [/5080 laptop/i, 896], [/5070 ti laptop/i, 672],
  [/5070 laptop/i, 384], [/5060 laptop/i, 384], [/5050 laptop/i, 384],
  [/4090 laptop/i, 576], [/4080 laptop/i, 432], [/4070 laptop/i, 256],
  [/4060 laptop/i, 256], [/4050 laptop/i, 192],
  [/5090/i, 1792], [/5080/i, 960], [/5070 ti/i, 896], [/5070/i, 672],
  [/5060 ti/i, 448], [/5060/i, 448],
  [/4090/i, 1008], [/4080 super/i, 736], [/4080/i, 717],
  [/4070 ti super/i, 672], [/4070 ti/i, 504], [/4070/i, 504],
  [/4060 ti/i, 288], [/4060/i, 272],
  [/3090/i, 936], [/3080 ti/i, 912], [/3080/i, 760], [/3070/i, 448], [/3060/i, 360],
  [/7900 xtx/i, 960], [/7900 xt/i, 800], [/7800 xt/i, 624], [/7700 xt/i, 432],
  [/radeon vii/i, 1024],
];

// A laptop GPU missing from the table has about half the bandwidth of the desktop
// card with the same number (4090: 576 vs 1008, 5090: 896 vs 1792).
const LAPTOP_SHARE = 0.5;

function appleEstimate(gpuName, opts) {
  const m = /\bM(\d{1,2})(?:\s+(Pro|Max|Ultra))?\b/i.exec(gpuName || '');
  if (!m) return null;
  const tier = (m[2] || 'base').toLowerCase();
  const known = APPLE[`m${m[1]}`]?.[tier];
  if (known == null) return { gbps: APPLE_ASSUMED[tier], assumed: true };
  return { gbps: typeof known === 'function' ? known(opts) : known, assumed: false };
}

/**
 * Bandwidth of a machine, and whether it is assumed (chip or card missing from the
 * tables) rather than known. Options: unified (Apple Silicon), ramGb, gpuCores.
 */
export function bandwidthEstimate(gpuName, vramGb, opts = {}) {
  if (gpuName && (opts.unified || /apple/i.test(gpuName))) {
    const apple = appleEstimate(gpuName, opts);
    if (apple) return apple;
  }
  if (gpuName) {
    const laptop = /laptop/i.test(gpuName);
    for (const [re, bw] of BANDWIDTH) {
      if (!re.test(gpuName)) continue;
      const laptopEntry = /laptop/i.test(re.source);
      if (laptop && !laptopEntry) return { gbps: Math.round(bw * LAPTOP_SHARE), assumed: true };
      return { gbps: bw, assumed: false };
    }
  }
  if (vramGb) return { gbps: Math.round(vramGb * 40), assumed: true };
  return { gbps: 60, assumed: true };
}

export function bandwidthFor(gpuName, vramGb, opts = {}) {
  return bandwidthEstimate(gpuName, vramGb, opts).gbps;
}

function sh(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/**
 * nvidia-smi output, one CSV line per card: name, memory.total, memory.free (MiB).
 * Ollama and llama.cpp split a model across every card, so their VRAM adds up.
 * The layers then run one card after the other: the slowest card sets the speed.
 */
export function parseNvidiaSmi(out) {
  const cards = String(out || '')
    .split(/\r?\n/)
    .map((line) => line.split(',').map((s) => s.trim()))
    .filter(([name, total]) => name && Number(total) > 0)
    .map(([name, total, free]) => ({
      name,
      vramGb: Math.round(Number(total) / 1024),
      vramFreeGb: Math.round((Number(free) || 0) / 1024),
    }));
  if (!cards.length) return null;
  const names = [...new Set(cards.map((c) => c.name))];
  const gpuName = cards.length === 1
    ? cards[0].name
    : names.length === 1 ? `${cards.length} × ${names[0]}` : cards.map((c) => c.name).join(' + ');
  const speeds = cards.map((c) => bandwidthEstimate(c.name, c.vramGb));
  const slowest = speeds.reduce((a, b) => (b.gbps < a.gbps ? b : a));
  return {
    gpuName,
    gpus: cards.map(({ name, vramGb }) => ({ name, vramGb })),
    vramGb: cards.reduce((sum, c) => sum + c.vramGb, 0),
    vramFreeGb: cards.reduce((sum, c) => sum + c.vramFreeGb, 0),
    unified: false,
    bandwidth: { gbps: slowest.gbps, assumed: speeds.some((b) => b.assumed) },
  };
}

function detectNvidia() {
  return parseNvidiaSmi(sh('nvidia-smi', [
    '--query-gpu=name,memory.total,memory.free',
    '--format=csv,noheader,nounits',
  ]));
}

function detectApple() {
  const brand = sh('sysctl', ['-n', 'machdep.cpu.brand_string']) || 'Apple Silicon';
  const memBytes = Number(sh('sysctl', ['-n', 'hw.memsize'])) || os.totalmem();
  const ramGb = Math.round((memBytes / 1024 ** 3) * 10) / 10;
  const isApple = /apple/i.test(brand);
  // GPU core count: it tells the two versions of a Max chip apart (bandwidth).
  const cores = isApple ? /"gpu-core-count"\s*=\s*(\d+)/.exec(sh('ioreg', ['-rd1', '-c', 'AGXAccelerator'])) : null;
  return {
    gpuName: brand,
    gpuCores: cores ? Number(cores[1]) : null,
    ramGb,
    // Cautious assumption: 70 % of unified memory usable by the GPU
    // (macOS allows more, but the system and applications use some of it).
    vramGb: isApple ? Math.round(ramGb * 0.7 * 10) / 10 : null,
    vramFreeGb: isApple ? Math.round(ramGb * 0.7 * 10) / 10 : null,
    unified: isApple,
  };
}

function detectDiscreteLinux() {
  const out = sh('lspci', []);
  const line = out.split('\n').find((l) => /vga|3d controller/i.test(l));
  if (!line) return null;
  const m = line.match(/\[([^\]]+)\]/g);
  return m ? m[m.length - 1].replace(/[[\]]/g, '') : null;
}

function diskFreeGb() {
  try {
    const s = fs.statfsSync(process.cwd());
    return Math.round((s.bavail * s.bsize) / 1024 ** 3);
  } catch {
    return null;
  }
}

export function detectLocal() {
  const platform = process.platform;
  const cpus = os.cpus();
  const cpuName = cpus[0]?.model || 'CPU';
  let info;
  if (platform === 'darwin') {
    info = detectApple();
  } else {
    const nv = detectNvidia();
    info = nv || {
      gpuName: platform === 'linux' ? detectDiscreteLinux() : null,
      unified: false,
      ramGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      vramGb: null,
    };
    info.ramGb = info.ramGb || Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
  }
  const gpuName = info.gpuName || 'CPU';
  const bandwidth = info.bandwidth || bandwidthEstimate(gpuName, info.vramGb, {
    unified: info.unified,
    ramGb: info.ramGb,
    gpuCores: info.gpuCores,
  });
  return {
    id: 'local',
    name: `${os.hostname().replace(/\.local$/, '')}`,
    os: `${platform} ${os.release()}`,
    cpu: cpuName,
    gpuName,
    ...(info.gpus?.length > 1 ? { gpus: info.gpus } : {}),
    ramGb: info.ramGb,
    vramGb: info.vramGb ?? 0,
    unified: Boolean(info.unified),
    bandwidthGbps: bandwidth.gbps,
    bandwidthAssumed: bandwidth.assumed,
    diskFreeGb: diskFreeGb(),
    local: true,
    detectedAt: new Date().toISOString(),
  };
}

export const GPU_PRESETS = [
  { gpuName: 'Apple M1 8 Go', ramGb: 8, vramGb: 5.6, unified: true },
  { gpuName: 'Apple M2 16 Go', ramGb: 16, vramGb: 11.2, unified: true },
  { gpuName: 'Apple M4 Pro 24 Go', ramGb: 24, vramGb: 16.8, unified: true },
  { gpuName: 'Apple M4 Max 64 Go', ramGb: 64, vramGb: 44.8, unified: true },
  { gpuName: 'RTX 3060 12 Go', ramGb: 16, vramGb: 12, unified: false },
  { gpuName: 'RTX 4060 Ti 16 Go', ramGb: 32, vramGb: 16, unified: false },
  { gpuName: 'RTX 4070 12 Go', ramGb: 32, vramGb: 12, unified: false },
  { gpuName: 'RTX 4080 16 Go', ramGb: 32, vramGb: 16, unified: false },
  { gpuName: 'RTX 4090 24 Go', ramGb: 64, vramGb: 24, unified: false },
  { gpuName: 'RTX 3090 24 Go', ramGb: 64, vramGb: 24, unified: false },
  { gpuName: 'A100 80 Go', ramGb: 128, vramGb: 80, unified: false },
  { gpuName: 'RX 7900 XTX 24 Go', ramGb: 32, vramGb: 24, unified: false },
];
