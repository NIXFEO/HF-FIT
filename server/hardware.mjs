import os from 'node:os';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

// Bande passante memoire (GB/s) : sert a estimer les tokens/s.
const BANDWIDTH = [
  [/m4 max/i, 546], [/m4 pro/i, 273], [/m4/i, 120],
  [/m3 ultra/i, 800], [/m3 max/i, 400], [/m3 pro/i, 150], [/m3/i, 100],
  [/m2 ultra/i, 800], [/m2 max/i, 400], [/m2 pro/i, 200], [/m2/i, 100],
  [/m1 ultra/i, 800], [/m1 max/i, 400], [/m1 pro/i, 200], [/m1/i, 68],
  [/h100/i, 3350], [/a100.*80/i, 2039], [/a100/i, 1555],
  [/l40s/i, 864], [/l40/i, 864], [/a6000/i, 768], [/a5000/i, 768],
  [/5090/i, 1792], [/5080/i, 960], [/5070 ti/i, 896], [/5070/i, 672],
  [/5060 ti/i, 448], [/5060/i, 448],
  [/4090/i, 1008], [/4080/i, 717], [/4070 ti/i, 504], [/4070/i, 504],
  [/4060 ti/i, 288], [/4060/i, 272],
  [/3090/i, 936], [/3080 ti/i, 912], [/3080/i, 760], [/3070/i, 448], [/3060/i, 360],
  [/7900 xtx/i, 960], [/7900 xt/i, 800], [/7800 xt/i, 624], [/7700 xt/i, 432],
  [/radeon vii/i, 1024],
];

export function bandwidthFor(gpuName, vramGb) {
  if (gpuName) {
    for (const [re, bw] of BANDWIDTH) if (re.test(gpuName)) return bw;
  }
  if (vramGb) return Math.round(vramGb * 40);
  return 60;
}

function sh(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function detectNvidia() {
  const out = sh('nvidia-smi', [
    '--query-gpu=name,memory.total,memory.free',
    '--format=csv,noheader,nounits',
  ]);
  if (!out) return null;
  const line = out.split('\n')[0];
  const [name, total, free] = line.split(',').map((s) => s.trim());
  return {
    gpuName: name,
    vramGb: Math.round(Number(total) / 1024),
    vramFreeGb: Math.round(Number(free) / 1024),
    unified: false,
  };
}

function detectApple() {
  const brand = sh('sysctl', ['-n', 'machdep.cpu.brand_string']) || 'Apple Silicon';
  const memBytes = Number(sh('sysctl', ['-n', 'hw.memsize'])) || os.totalmem();
  const ramGb = Math.round((memBytes / 1024 ** 3) * 10) / 10;
  const isApple = /apple/i.test(brand);
  return {
    gpuName: brand,
    ramGb,
    // Hypothese prudente : 70 % de la memoire unifiee utilisable par le GPU
    // (macOS en autorise davantage, mais le systeme et les applications en occupent).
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
  return {
    id: 'local',
    name: `${os.hostname().replace(/\.local$/, '')}`,
    os: `${platform} ${os.release()}`,
    cpu: cpuName,
    gpuName,
    ramGb: info.ramGb,
    vramGb: info.vramGb ?? 0,
    unified: Boolean(info.unified),
    bandwidthGbps: bandwidthFor(gpuName, info.vramGb),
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
