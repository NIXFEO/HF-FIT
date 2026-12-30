// Compatibility engine: how much memory is needed, and whether it fits.

import { FALLBACK_LOCALE, serverT } from './i18n.mjs';

export const QUANT_BITS = {
  bf16: 16,
  fp16: 16,
  fp32: 32,
  f16: 16,
  f32: 32,
  q8_0: 8.5,
  q6_k: 6.6,
  q5_k_m: 5.7,
  q5_0: 5.5,
  q4_k_m: 4.85,
  q4_0: 4.5,
  q3_k_m: 3.9,
  q2_k: 3.0,
  'mlx-8bit': 8.6,
  'mlx-4bit': 4.6,
  'awq-4bit': 4.6,
  'gptq-4bit': 4.6,
  int8: 8.5,
};

// Quality order, from the most faithful reference to the most compressed.
// Keys are normalized to lowercase by quantKey().
const QUALITY_ORDER = [
  'fp32', 'bf16', 'fp16', 'mlx-8bit', 'q8_k_l', 'q8_k', 'q8_0', 'int8',
  'q6_k_l', 'q6_k', 'q6_k_m', 'q6_k_s', 'mlx-6bit',
  'q5_k_l', 'q5_k_m', 'q5_k', 'q5_k_s', 'q5_1', 'q5_0', 'mlx-5bit',
  'mlx-4bit', 'awq-4bit', 'gptq-4bit',
  'q4_k_l', 'q4_k_m', 'q4_k', 'q4_k_s', 'q4_1', 'q4_0', 'iq4_xs', 'iq4_nl',
  'q3_k_l', 'q3_k_m', 'q3_k', 'q3_k_s', 'mlx-3bit', 'iq3_m', 'iq3_s', 'iq3_xs', 'iq3_xxs',
  'q2_k_l', 'q2_k', 'q2_k_s', 'q2_0', 'mlx-2bit', 'iq2_m', 'iq2_s', 'iq2_xs', 'iq2_xxs',
  'iq1_m', 'iq1_s',
];

const LABEL = {
  bf16: 'BF16', fp16: 'FP16', fp32: 'FP32',
  q8_0: 'Q8_0', q6_k: 'Q6_K', q5_k_m: 'Q5_K_M', q5_k_s: 'Q5_K_S',
  q5_1: 'Q5_1', q5_0: 'Q5_0', q4_k_m: 'Q4_K_M', q4_k_s: 'Q4_K_S',
  q4_1: 'Q4_1', q4_0: 'Q4_0', q3_k_l: 'Q3_K_L', q3_k_m: 'Q3_K_M',
  q3_k_s: 'Q3_K_S', q2_k: 'Q2_K', 'mlx-4bit': 'MLX 4 bits',
  'mlx-8bit': 'MLX 8 bits', 'awq-4bit': 'AWQ 4 bits',
  'gptq-4bit': 'GPTQ 4 bits', int8: 'INT8',
  iq4_xs: 'IQ4_XS', iq4_nl: 'IQ4_NL', iq3_m: 'IQ3_M', iq3_s: 'IQ3_S',
  iq3_xxs: 'IQ3_XXS', iq2_m: 'IQ2_M', iq2_s: 'IQ2_S', iq2_xs: 'IQ2_XS',
  iq2_xxs: 'IQ2_XXS', iq1_m: 'IQ1_M', iq1_s: 'IQ1_S',
};

// Older catalog records use Q8 / Q4 / Q5 for Q8_0 / Q4_0 / Q5_0.
const QUANT_ALIASES = {
  f16: 'fp16', f32: 'fp32', float16: 'fp16', float32: 'fp32', bfloat16: 'bf16',
  q8: 'q8_0', q5: 'q5_0', q4: 'q4_0',
};

function quantKey(label) {
  const key = String(label || 'gguf').toLowerCase();
  return QUANT_ALIASES[key] || key;
}

const NOT_A_MODEL_RE = /mmproj|lora|adapter|imatrix/i;
// Speculative-decoding sidecars (mtp-, dflash-, eagle3-, dspark-, the prefixes
// llama.cpp knows) are small heads that do not run alone. Some repositories use
// the same prefix for a full model with MTP layers, so a prefixed file is only
// a sidecar when it is far too small to hold the weights at its quantization.
const SIDECAR_PREFIX_RE = /^(?:mtp|dflash|eagle3|dspark)-/i;
const SIDECAR_MAX_SHARE = 0.35;

function labelBits(label) {
  const key = quantKey(label);
  if (QUANT_BITS[key]) return QUANT_BITS[key];
  const digits = /(\d+)/.exec(key);
  return digits ? Number(digits[1]) : null;
}

function isSidecar(quant, params) {
  if (!SIDECAR_PREFIX_RE.test(quant.file || '')) return false;
  const bits = labelBits(quant.label);
  if (!params || !bits) return false;
  return quant.bytes < params * (bits / 8) * SIDECAR_MAX_SHARE;
}

// No real model weighs less than about 1.1 bits per parameter (1-bit formats with
// their scales; IQ1_S is ~1.6). A file far below that holds only part of the
// weights, whatever its name: a draft or speculative head, one layer, one shard
// of a split file, a LoRA adapter. On a catalog of 13,326 models, every file under
// 0.8 bits per parameter was one of those.
const MIN_BITS_PER_PARAM = 0.8;

function tooSmallForParams(bytes, params) {
  return Boolean(params) && (bytes * 8) / params < MIN_BITS_PER_PARAM;
}

const ADAPTER_TAG = 'base_model:adapter:';

/**
 * A LoRA / PEFT adapter without merged weights: it only runs on top of its base
 * model. The "lora" tag alone is not enough: full models merged from a LoRA carry
 * it too, so the signals are the peft library, the base_model:adapter: tag that
 * Hugging Face derives from the card, or an adapter_config.json in the repository.
 */
export function isAdapter(model) {
  if (Array.isArray(model.quants) && model.quants.length) return false;
  if (Number(model.weightBytes) > 0) return false;
  const tags = Array.isArray(model.tags) ? model.tags : [];
  return model.adapter === true
    || model.library === 'peft'
    || tags.includes('peft')
    || tags.some((tag) => typeof tag === 'string' && tag.startsWith(ADAPTER_TAG));
}

function adapterBase(model) {
  const tag = (model.tags || []).find((t) => typeof t === 'string' && t.startsWith(ADAPTER_TAG));
  return tag ? tag.slice(ADAPTER_TAG.length) : null;
}

const SHARD_FILE_RE = /-\d{5}-of-\d{5}\.gguf$/i;

/** A GGUF variant split into several files (-00001-of-00003.gguf...). */
export function isShardedVariant(variant) {
  return variant?.format === 'GGUF' && SHARD_FILE_RE.test(variant.file || '');
}

const GB = 1024 ** 3;

function isMlxModel(model) {
  return /mlx/i.test(model.id || '') || (model.tags || []).includes('mlx');
}

/** Bits per parameter of an MLX repository: name, then config, then real size. */
function mlxBits(model, bytes, params) {
  const named = /(?:^|[-_])(\d{1,2})[-_]?bits?(?![a-z])/i.exec(model.id || '');
  if (named && Number(named[1]) >= 2 && Number(named[1]) <= 16) return Number(named[1]);
  if (Number(model.quantBits) > 0) return Number(model.quantBits);
  if (bytes && params) {
    const measured = (bytes * 8) / params;
    if (measured >= 12) return 16;
    return Math.max(2, Math.round(measured - 0.5));
  }
  return 16;
}

/**
 * Size of the weights in their original format. File sizes always win over a
 * parameters x bits calculation: a repository can mix precisions.
 */
function nativeWeights(model, params) {
  if (Number(model.weightBytes) > 0) return { bytes: Number(model.weightBytes), exact: true };
  const dtype = quantKey(model.dtype);
  const bits = model.dtype && QUANT_BITS[dtype] ? QUANT_BITS[dtype] : 16;
  const estimate = params ? Math.round(params * (bits / 8)) : null;
  const repo = Number(model.repoBytes) || 0;
  // Older record without weightBytes: the whole repository is an upper bound for the weights.
  // Without a parameter count, it is only trusted for an MLX repository of credible size
  // (a LoRA adapter or a repository without weights must not pass for a model).
  // With a parameter count, a repository far too small for it holds no full weights.
  const trustRepo = estimate
    ? (isMlxModel(model) || repo < estimate) && !tooSmallForParams(repo, params)
    : (isMlxModel(model) && repo >= 100 * 1024 ** 2);
  if (repo > 0 && trustRepo) return { bytes: repo, exact: true };
  if (estimate) return { bytes: estimate, exact: false };
  return null;
}

const EXPERT_COUNT_KEYS = ['num_experts', 'num_local_experts', 'n_routed_experts'];
const EXPERTS_PER_TOKEN_KEYS = ['num_experts_per_tok', 'experts_per_token'];

function firstPositive(config, keys) {
  for (const key of keys) {
    const value = Number(config?.[key]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

/**
 * Active share of a MoE from its config.json: the experts left idle at each token
 * (gate, up and down projections of every MoE layer) are subtracted from the total.
 * Layers that stay dense are not counted: the first ones on DeepSeek
 * (first_k_dense_replace), one in two on Llama 4 Maverick (interleave_moe_layer_step).
 */
function configActiveRatio(config, params) {
  const experts = firstPositive(config, EXPERT_COUNT_KEYS);
  const perToken = firstPositive(config, EXPERTS_PER_TOKEN_KEYS);
  const hidden = Number(config?.hidden_size);
  const expertSize = Number(config?.moe_intermediate_size) || Number(config?.intermediate_size);
  const layers = Number(config?.num_hidden_layers);
  if (!params || !experts || !perToken || perToken >= experts || !hidden || !expertSize || !layers) return null;
  const step = Number(config.interleave_moe_layer_step) || Number(config.decoder_sparse_step) || 1;
  const denseFirst = Number(config.first_k_dense_replace) || 0;
  const moeLayers = Math.floor(Math.max(layers - denseFirst, 0) / step);
  const idle = (experts - perToken) * 3 * hidden * expertSize * moeLayers;
  const ratio = (params - idle) / params;
  return ratio > 0.01 && ratio < 1 ? ratio : null;
}

/**
 * Share of parameters read at each token. A MoE named "37B-A4B" gives it in its
 * name; otherwise it is computed from config.json (gpt-oss, Mixtral, DeepSeek...).
 * Returns null for a MoE whose active size stays unknown.
 */
export function activeRatio(model, params) {
  const m = /(?:^|[-_])A(\d+(?:\.\d+)?)B(?![a-z])/i.exec(model.id || '');
  if (m && params) {
    const ratio = (Number(m[1]) * 1e9) / params;
    if (ratio > 0 && ratio < 1) return ratio;
    return 1;
  }
  // A MoE whose config.json is incomplete gets null: no speed rather than a wrong one.
  if ((firstPositive(model.config, EXPERT_COUNT_KEYS) || 0) > 1) return configActiveRatio(model.config, params);
  return 1;
}

function qualityIndex(key) {
  const i = QUALITY_ORDER.indexOf(key);
  return i === -1 ? QUALITY_ORDER.length : i;
}

function compareQuality(a, b) {
  const ai = QUALITY_ORDER.indexOf(a.key);
  const bi = QUALITY_ORDER.indexOf(b.key);
  // For an unknown key, a larger file is usually more faithful.
  if (ai === -1 && bi === -1) return b.bytes - a.bytes;
  if (ai === -1) return 1;
  if (bi === -1) return -1;
  return ai - bi || a.bytes - b.bytes;
}

function kvCacheBytes(config, contextTokens) {
  const layers = Number(config?.num_hidden_layers);
  const hidden = Number(config?.hidden_size);
  const heads = Number(config?.num_attention_heads);
  if (!layers || !hidden || !heads) return null;
  const kvHeads = Number(config?.num_key_value_heads) || heads;
  const headDim = Number(config?.head_dim) || hidden / heads;
  // K + V, bf16 (2 bytes)
  return 2 * layers * kvHeads * headDim * contextTokens * 2;
}

/**
 * Fallback without config.json: KV cache bytes per token, calibrated on
 * common architectures (1B ~45 KB, 8B ~130 KB, 70B ~380 KB).
 */
function kvFallbackBytes(params, contextTokens) {
  const billions = Math.max((params || 7e9) / 1e9, 0.05);
  return 45_000 * Math.sqrt(billions) * contextTokens;
}

export function paramCount(model) {
  if (Number(model.params) > 0) return Number(model.params);
  const m = /(?:^|[-_/])(\d+(?:\.\d+)?)\s*[bB](?![a-zA-Z])/.exec(model.id || '');
  if (m) return Number(m[1]) * 1e9;
  const m2 = /(\d+(?:\.\d+)?)\s*[bB](?![a-zA-Z])/.exec(model.id || '');
  if (m2) return Number(m2[1]) * 1e9;
  return null;
}

export function formatParams(n, locale = FALLBACK_LOCALE) {
  if (!n) return serverT(locale, 'params.unknown');
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} T`;
  if (n >= 1e9) {
    const v = n / 1e9;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1)} ${serverT(locale, 'params.billion')}`;
  }
  return `${Math.round(n / 1e6)} M`;
}

function variantsFor(model, locale) {
  const params = paramCount(model);
  const out = [];
  const quants = Array.isArray(model.quants)
    ? model.quants.filter((q) => q?.bytes > 0
      && !NOT_A_MODEL_RE.test(q.file || '')
      && !isSidecar(q, params)
      && !tooSmallForParams(q.bytes, params))
    : [];
  const hasRealGguf = quants.length > 0;

  // 1. Real GGUF files: the file size is the truth.
  for (const q of quants) {
    const named = q.label && q.label !== 'GGUF';
    const key = named ? quantKey(q.label) : `gguf:${q.file || 'file'}`;
    out.push({
      key,
      label: named ? (LABEL[key] || key.toUpperCase()) : 'GGUF',
      bytes: q.bytes,
      exact: true,
      file: q.file,
      format: 'GGUF',
    });
  }

  // 2. Original weights (safetensors) when the repository is not a GGUF repository.
  const isMlx = isMlxModel(model);
  const native = hasRealGguf ? null : nativeWeights(model, params);
  if (native && isMlx) {
    const bits = mlxBits(model, native.bytes, params);
    const key = bits >= 16 ? 'bf16' : `mlx-${bits}bit`;
    out.push({
      key,
      label: bits >= 16 ? 'BF16' : `MLX ${bits} bits`,
      bytes: native.bytes,
      exact: native.exact,
      format: 'MLX',
    });
    if (bits >= 16 && params) {
      out.push({ key: 'mlx-8bit', label: LABEL['mlx-8bit'], bytes: Math.round(params * 1.08), exact: false, format: serverT(locale, 'fit.format.mlxEstimated') });
      out.push({ key: 'mlx-4bit', label: LABEL['mlx-4bit'], bytes: Math.round(params * 0.58), exact: false, format: serverT(locale, 'fit.format.mlxEstimated') });
    }
  } else if (native) {
    const dtype = quantKey(model.dtype);
    const declared = model.dtype && QUANT_BITS[dtype] ? dtype : null;
    const measuredBits = params ? (native.bytes * 8) / params : null;
    // The announced dtype only counts if it matches the real size (within 15 %).
    const matches = declared && (!measuredBits || Math.abs(measuredBits / QUANT_BITS[declared] - 1) <= 0.15);
    const key = matches ? declared : measuredBits ? 'native' : 'bf16';
    out.push({
      key,
      label: matches
        ? (LABEL[key] || key.toUpperCase())
        : measuredBits
          ? serverT(locale, 'fit.native', { bits: measuredBits.toFixed(1) })
          : 'BF16',
      bytes: native.bytes,
      exact: native.exact,
      format: model.format || 'Transformers',
    });
    // 3. Estimated quantized versions, only if they are lighter than the original.
    if (params) {
      for (const q of ['q8_0', 'q6_k', 'q5_k_m', 'q4_k_m', 'q3_k_m']) {
        const bytes = Math.round(params * (QUANT_BITS[q] / 8));
        if (bytes >= native.bytes * 0.95) continue;
        out.push({ key: q, label: LABEL[q], bytes, exact: false, format: serverT(locale, 'fit.format.ggufEstimated') });
      }
    }
  }

  // Dedupe by key: a real measurement wins over an estimate.
  const seen = new Map();
  for (const v of out) {
    const prev = seen.get(v.key);
    const better = !prev
      || (v.exact && !prev.exact)
      || (v.exact === prev.exact && v.bytes < prev.bytes);
    if (better) seen.set(v.key, v);
  }
  return [...seen.values()].sort((a, b) => a.bytes - b.bytes);
}

function tierFor(memGb, machine) {
  const vram = Number(machine.vramGb) || 0;
  const ram = Number(machine.ramGb) || 0;
  const unified = Boolean(machine.unified);
  const usable = vram * 0.92;
  if (vram > 0 && memGb <= usable) return 'gpu';
  if (vram > 0 && memGb <= vram * 1.03) return 'tight';
  if (unified && vram > 0) {
    // Unified memory: the GPU can spill into RAM without copying. Its "VRAM" is
    // part of that same RAM, so there is no second pool to offload to.
    return memGb <= ram * 0.85 ? 'shared' : 'no';
  }
  if (vram > 0 && ram > 0 && memGb <= vram + ram * 0.7) return 'hybrid';
  if (ram > 0 && memGb <= ram * 0.78) return 'cpu';
  return 'no';
}

const TIER_LABEL = {
  gpu: 'Tient en VRAM',
  tight: 'Juste en VRAM',
  shared: 'Memoire unifiee',
  hybrid: 'Hybride (offload)',
  cpu: 'CPU seulement',
  no: 'Trop gros',
};

export function localizedTiers(locale = FALLBACK_LOCALE) {
  return Object.fromEntries(
    Object.keys(TIER_LABEL).map((tier) => [tier, serverT(locale, `fit.tier.${tier}`)]),
  );
}

// Throughput ~ bandwidth / bytes read per token. For a MoE, only the active
// experts are read: readGb excludes the idle weights.
function estimateSpeed(readGb, machine, tier) {
  if (readGb == null) return null;
  const memGb = readGb;
  const bw = Number(machine.bandwidthGbps) || 60;
  const eff = tier === 'gpu' ? 0.78 : tier === 'tight' ? 0.7 : tier === 'shared' ? 0.62 : tier === 'hybrid' ? 0.3 : 0.16;
  const tps = (bw / Math.max(memGb, 0.5)) * eff;
  return Math.round(Math.min(tps, 400) * 10) / 10;
}

export function computeFit(model, machine, settings = {}, locale = FALLBACK_LOCALE) {
  const contextTokens = Number(settings.contextTokens) || 8192;
  const params = paramCount(model);
  if (isAdapter(model)) {
    const base = adapterBase(model);
    return {
      verdict: 'unknown',
      verdictLabel: serverT(locale, 'fit.adapter'),
      adapter: true,
      baseModel: base,
      params,
      paramsLabel: formatParams(params, locale),
      variants: [],
      best: null,
      note: base ? serverT(locale, 'fit.adapterNoteBase', { base }) : serverT(locale, 'fit.adapterNote'),
    };
  }
  const variants = variantsFor(model, locale);
  if (!variants.length) {
    return {
      verdict: 'unknown',
      verdictLabel: serverT(locale, 'fit.unknownSize'),
      params,
      paramsLabel: formatParams(params, locale),
      variants: [],
      best: null,
      note: serverT(locale, 'fit.unknownNote'),
    };
  }

  // No point reserving more context than the model accepts.
  const maxContext = Number(model.contextLength) || Number(model.config?.max_position_embeddings) || 0;
  const usedContext = maxContext >= 512 ? Math.min(contextTokens, maxContext) : contextTokens;
  const kv = kvCacheBytes(model.config, usedContext);
  const kvSource = kv ? 'config' : 'estime';
  const kvGb = Math.max(0.05, (kv || kvFallbackBytes(params, usedContext)) / GB);
  const ram = Number(machine.ramGb) || 16;
  const vram = Number(machine.vramGb) || 0;
  const active = activeRatio(model, params);

  const evaluated = variants.map((v) => {
    const weightsGb = v.bytes / GB;
    const memGb = weightsGb + kvGb + 0.6; // + runtime/activations
    const tier = tierFor(memGb, machine);
    const readGb = active == null ? null : weightsGb * active + kvGb + 0.6;
    return {
      ...v,
      memGb: Math.round(memGb * 10) / 10,
      downloadGb: Math.round((v.bytes / 1024 ** 3) * 10) / 10,
      tier,
      tierLabel: serverT(locale, `fit.tier.${tier}`),
      tokensPerSec: estimateSpeed(readGb, machine, tier),
      activeRatio: active,
      diskOk: machine.diskFreeGb == null ? null : v.bytes / 1024 ** 3 < machine.diskFreeGb * 0.9,
    };
  });

  const fitTiers = new Set(['gpu', 'tight', 'shared']);
  const pref = settings.quantPreference || 'balanced';
  const byQuality = [...evaluated].sort(compareQuality);

  let best = null;
  if (pref === 'speed') {
    best = [...evaluated]
      .filter((v) => fitTiers.has(v.tier))
      .sort((a, b) => a.bytes - b.bytes)[0];
  }
  if (!best) best = byQuality.find((v) => fitTiers.has(v.tier));
  if (!best && pref !== 'quality') {
    best = byQuality.find((v) => v.tier === 'hybrid' || v.tier === 'cpu');
  }
  if (!best) best = byQuality[byQuality.length - 1];

  const verdict = best.tier;
  const order = { gpu: 5, tight: 4, shared: 3, hybrid: 2, cpu: 1, no: 0 };
  const score =
    (order[verdict] || 0) * 20 +
    (best.tier === 'gpu' ? Math.min(best.tokensPerSec ?? 0, 100) / 4 : 0) -
    (best.diskOk === false ? 10 : 0);

  return {
    verdict,
    verdictLabel: serverT(locale, `fit.tier.${verdict}`),
    params,
    paramsLabel: formatParams(params, locale),
    variants: evaluated.sort((a, b) => qualityIndex(a.key) - qualityIndex(b.key)),
    best,
    kvGb: Math.round(kvGb * 10) / 10,
    kvSource,
    score,
    fitsCount: evaluated.filter((v) => fitTiers.has(v.tier)).length,
    speedNote: active == null ? serverT(locale, 'fit.speedNote') : null,
    note:
      verdict === 'hybrid'
        ? serverT(locale, 'fit.note.hybrid')
        : verdict === 'cpu'
          ? serverT(locale, 'fit.note.cpu')
          : verdict === 'no'
            ? serverT(locale, 'fit.note.no')
            : null,
    assumptions: {
      vramGb: vram,
      ramGb: ram,
      diskFreeGb: machine.diskFreeGb ?? null,
      contextTokens: usedContext,
      contextRequested: contextTokens,
      unified: Boolean(machine.unified),
      activeRatio: active,
    },
  };
}

export function installCommand(model, variant, locale = FALLBACK_LOCALE) {
  if (!variant) return null;
  const isGguf = Boolean(model.quants?.length) || /gguf/i.test(model.id || '');
  if (isGguf) {
    const named = variant.format === 'GGUF' && variant.key && !variant.key.startsWith('gguf');
    const tag = named ? `:${variant.key.toUpperCase()}` : '';
    // Ollama cannot pull a GGUF split into several files from Hugging Face;
    // llama.cpp resolves the same tag and downloads every part.
    if (isShardedVariant(variant)) return `llama-cli -hf ${model.id}${tag}`;
    return `ollama run hf.co/${model.id}${tag}`;
  }
  if (/mlx/i.test(model.id || '') || /mlx/i.test(model.tags?.join(' ') || '')) {
    return `pip install mlx-lm && mlx_lm.generate --model ${model.id} --prompt "${serverT(locale, 'fit.installPrompt')}"`;
  }
  return `hf download ${model.id}`;
}

export const TIERS = TIER_LABEL;
