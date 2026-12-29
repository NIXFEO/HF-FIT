#!/usr/bin/env node
// Measures the quality of the compatibility engine on the local catalog.
// Read-only: touches neither data/store.json nor the network.
//
//   node scripts/calibrate.mjs            readable summary
//   node scripts/calibrate.mjs --json     same content as JSON

import { load, getModels } from '../server/store.mjs';
import { computeFit } from '../server/fit.mjs';

const GB = 1024 ** 3;
const asJson = process.argv.includes('--json');

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function pct(n, total) {
  return total ? Math.round((n / total) * 1000) / 10 : 0;
}

const st = load();
const machine = st.machines.find((m) => m.id === 'local') || st.machines[0];
if (!machine) {
  console.error('No known machine: start the server once (npm run dev:api).');
  process.exit(1);
}
const models = getModels().filter((m) => !m.detailError);

const verdicts = {};
const kv = { config: 0, fallback: 0 };
const sizes = { measured: 0, estimated: 0 };
const unknownQuant = new Map();
const gaps = { MLX: [], Transformers: [] };
const under = { MLX: 0, Transformers: 0 };
let withParams = 0;
let moe = 0;
let moeSpeed = 0;

for (const model of models) {
  const fit = computeFit(model, machine, st.settings);
  verdicts[fit.verdict] = (verdicts[fit.verdict] || 0) + 1;
  if (fit.params) withParams += 1;
  if (!fit.best) continue;

  if (model.config?.num_hidden_layers) kv.config += 1;
  else kv.fallback += 1;

  if (fit.best.exact) sizes.measured += 1;
  else sizes.estimated += 1;

  for (const v of fit.variants) {
    if (v.format === 'GGUF' && v.label === String(v.key).toUpperCase() && !/^(I?Q\d|BF16|FP?16|FP?32)/i.test(v.label)) {
      unknownQuant.set(v.label, (unknownQuant.get(v.label) || 0) + 1);
    }
  }

  // Gap between the announced size of the native weights and the real size in the repository.
  const format = model.format;
  const real = model.weightBytes ?? (format === 'MLX' ? model.repoBytes : null);
  if (real && gaps[format]) {
    const native = fit.variants.find((v) => v.exact && (v.format === 'MLX' || v.format === format));
    if (native) {
      const ratio = native.bytes / real;
      gaps[format].push(Math.abs(ratio - 1));
      if (ratio < 0.9) under[format] += 1;
    }
  }

  if (model.config?.num_experts || /[-_]A\d+(?:\.\d+)?B(?![a-z])/i.test(model.id)) {
    moe += 1;
    if (fit.best.activeRatio && fit.best.activeRatio < 1) moeSpeed += 1;
  }
}

const result = {
  date: new Date().toISOString(),
  machine: `${machine.name} · ${machine.ramGb} GB RAM · ${machine.vramGb} GB VRAM`,
  models: models.length,
  withParams: { n: withParams, pct: pct(withParams, models.length) },
  verdicts,
  kvCache: kv,
  sizeUsed: sizes,
  nativeWeightsGap: Object.fromEntries(Object.entries(gaps).map(([format, list]) => [format, {
    compared: list.length,
    medianGapPct: list.length ? Math.round(median(list) * 1000) / 10 : null,
    underestimatedByMoreThan10Pct: under[format],
  }])),
  moe: { detected: moe, speedFromActiveParams: moeSpeed },
  unknownGgufLabels: Object.fromEntries([...unknownQuant].sort((a, b) => b[1] - a[1]).slice(0, 15)),
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`\n  HF Fit calibration — ${result.machine}`);
  console.log(`  ${result.models} models, ${result.withParams.n} with a parameter count (${result.withParams.pct} %)\n`);
  console.log('  Verdicts');
  for (const [k, n] of Object.entries(verdicts).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${k.padEnd(9)} ${String(n).padStart(5)}  ${pct(n, models.length)} %`);
  }
  console.log(`\n  KV cache  : ${kv.config} from config.json, ${kv.fallback} from the fallback`);
  console.log(`  Size used : ${sizes.measured} measured, ${sizes.estimated} estimated`);
  console.log('\n  Announced native weights versus real repository size');
  for (const [format, g] of Object.entries(result.nativeWeightsGap)) {
    console.log(`    ${format.padEnd(13)} ${String(g.compared).padStart(5)} compared · median gap ${g.medianGapPct ?? '—'} % · ${g.underestimatedByMoreThan10Pct} underestimated by more than 10 %`);
  }
  console.log(`\n  MoE: ${moe} detected, ${moeSpeed} with speed from active parameters`);
  const unknown = Object.entries(result.unknownGgufLabels);
  if (unknown.length) console.log(`  Unknown GGUF labels: ${unknown.map(([k, n]) => `${k} (${n})`).join(', ')}`);
  console.log('');
}
