const SITE = 'https://huggingface.co';
const API = `${SITE}/api`;

import { FALLBACK_LOCALE, localizedError } from './i18n.mjs';

// Order matters: longer forms first, otherwise Q8_0 is read as Q8.
const QUANT_RE = /(?:^|[-_.])(IQ\d+_[A-Z]+|(?:PT|P)?Q\d+_K(?:_[A-Z]+)?|(?:PT|P)?Q\d+_\d+|Q\d+|BF16|FP?16|FP?32)(?=[-_.]|$)/i;
const SHARD_RE = /-\d{5}-of-\d{5}$/i;
const NOT_A_MODEL_RE = /mmproj|lora|adapter|imatrix/i;

function timeoutSignal(ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, done: () => clearTimeout(t) };
}

function nextApiPath(link) {
  if (!link) return null;
  const base = new URL(API);
  for (const part of link.split(/,(?=\s*<)/)) {
    const m = /<([^>]+)>\s*;\s*rel="?next"?/i.exec(part.trim());
    if (!m) continue;
    const url = new URL(m[1], base);
    // Never send the token to another origin.
    if (url.origin !== base.origin || !url.pathname.startsWith('/api/')) return null;
    return `${url.pathname.slice('/api'.length)}${url.search}`;
  }
  return null;
}

export class HFClient {
  constructor(getToken, locale = FALLBACK_LOCALE) {
    this.getToken = getToken || (() => null);
    this.locale = locale;
    this.detailCache = new Map();
  }

  headers() {
    const token = this.getToken();
    const h = { 'user-agent': 'hf-fit/0.1' };
    if (token) h.authorization = `Bearer ${token}`;
    return h;
  }

  async jsonWithHeaders(path, { ttl = 0 } = {}) {
    if (ttl) {
      const hit = this.detailCache.get(path);
      if (hit && Date.now() - hit.at < ttl) return hit.value;
    }
    const { signal, done } = timeoutSignal(20000);
    let res;
    try {
      res = await fetch(`${API}${path}`, { headers: this.headers(), signal });
    } catch (e) {
      throw localizedError(this.locale, 'hf.unreachable', { message: e.message });
    } finally {
      done();
    }
    if (res.status === 401) throw localizedError(this.locale, 'hf.tokenInvalid');
    if (res.status === 403) throw localizedError(this.locale, 'hf.forbidden');
    if (res.status === 429) throw localizedError(this.locale, 'hf.rateLimited');
    if (!res.ok) throw localizedError(this.locale, 'hf.httpStatus', { status: res.status });
    const result = { value: await res.json(), headers: res.headers };
    if (ttl) this.detailCache.set(path, { at: Date.now(), value: result });
    return result;
  }

  async json(path, opts) {
    return (await this.jsonWithHeaders(path, opts)).value;
  }

  listPath({ task, sort = 'createdAt', direction = -1, limit = 100, query, author, full = true } = {}) {
    const p = new URLSearchParams();
    if (query) p.set('search', query);
    if (author) p.set('author', author);
    if (task) p.set('filter', task);
    p.set('sort', sort);
    p.set('direction', String(direction));
    p.set('limit', String(limit));
    if (full) p.set('full', 'true');
    if (task) p.set('pipeline_tag', task);
    return `/models?${p.toString()}`;
  }

  async list(opts) {
    return this.json(this.listPath(opts), { ttl: 60_000 });
  }

  async listAll(opts, { maxPages = 10, maxItems = 1000, stopWhen = null } = {}) {
    let path = this.listPath(opts);
    const items = [];
    let complete = true;
    for (let page = 0; path && page < maxPages && items.length < maxItems; page += 1) {
      const { value, headers } = await this.jsonWithHeaders(path, { ttl: 60_000 });
      const batch = Array.isArray(value) ? value : [];
      items.push(...batch);
      if (stopWhen?.(batch, items)) break;
      path = nextApiPath(headers.get('link'));
      if (path && (page + 1 >= maxPages || items.length >= maxItems)) complete = false;
    }
    return { items: items.slice(0, maxItems), complete };
  }

  async detail(id) {
    return this.json(`/models/${encodeURIComponent(id).replace(/%2F/g, '/')}?blobs=true`, { ttl: 10 * 60_000 });
  }

  /**
   * The repository's config.json (layers, heads, context): the /models API does not return them.
   * Returns null when the file is missing or inaccessible.
   */
  async config(id) {
    const key = `config:${id}`;
    const hit = this.detailCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
    const path = encodeURIComponent(id).replace(/%2F/g, '/');
    const { signal, done } = timeoutSignal(15000);
    let value = null;
    try {
      const res = await fetch(`${SITE}/${path}/resolve/main/config.json`, { headers: this.headers(), signal });
      if (res.status === 429) throw localizedError(this.locale, 'hf.rateLimited');
      if (res.ok) {
        const parsed = await res.json();
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed;
      }
    } catch (e) {
      if (/429/.test(e.message)) throw e;
      value = null;
    } finally {
      done();
    }
    this.detailCache.set(key, { at: Date.now(), value });
    return value;
  }

  /**
   * The repository's config, otherwise the base model's (GGUF repositories without config.json).
   */
  async configFor(id, tags = []) {
    const own = await this.config(id);
    if (own) return { config: own, from: id };
    const base = baseModelId(tags, id);
    if (!base) return { config: null, from: null };
    const parent = await this.config(base);
    return { config: parent, from: parent ? base : null };
  }

  async author(name) {
    const { items } = await this.listAll(
      { author: name, sort: 'lastModified', direction: -1, limit: 100, full: true },
      { maxPages: 3, maxItems: 250 },
    );
    return items;
  }
}

export function autoTagged(raw) {
  const tags = raw.tags || [];
  const gated = raw.gated === true || raw.gated === 'auto' || raw.gated === 'manual';
  const licenseTag = tags.find((t) => t.startsWith('license:'));
  const isGguf = /gguf/i.test(raw.id) || tags.includes('gguf');
  const isMlx = /mlx/i.test(raw.id) || tags.includes('mlx');
  return {
    license: licenseTag ? licenseTag.split(':')[1] : null,
    gated,
    isGguf,
    isMlx,
  };
}

function baseModel(raw) {
  const t = autoTagged(raw);
  return {
    id: raw.id,
    author: raw.author || raw.id.split('/')[0],
    createdAt: raw.createdAt,
    lastModified: raw.lastModified,
    downloads: raw.downloads || 0,
    likes: raw.likes || 0,
    pipeline_tag: raw.pipeline_tag || null,
    tags: raw.tags || [],
    gated: t.gated,
    license: t.license,
    library: raw.library_name || null,
    source: 'hf',
    url: `https://huggingface.co/${raw.id}`,
  };
}

const MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,95}\/[a-z0-9][a-z0-9._-]{0,95}$/i;

export function baseModelId(tags = [], selfId = null) {
  const pick = (prefix) => tags
    .filter((t) => typeof t === 'string' && t.startsWith(prefix))
    .map((t) => t.slice(prefix.length))
    .find((id) => MODEL_ID_RE.test(id) && id !== selfId);
  return pick('base_model:quantized:') || pick('base_model:finetune:') || pick('base_model:') || null;
}

const CONFIG_KEYS = [
  'model_type', 'architectures', 'hidden_size', 'num_hidden_layers',
  'num_attention_heads', 'num_key_value_heads', 'head_dim',
  'intermediate_size', 'max_position_embeddings',
  'vocab_size', 'torch_dtype',
  // MoE: expert count (Qwen / Mixtral, gpt-oss, Llama 4 / DeepSeek), experts per
  // token, expert size and the layers that stay dense.
  'num_experts', 'num_local_experts', 'n_routed_experts',
  'num_experts_per_tok', 'experts_per_token', 'moe_intermediate_size',
  'first_k_dense_replace', 'interleave_moe_layer_step', 'decoder_sparse_step',
];

/**
 * Version of the keys above. Bump it when a key is added: `backfill` re-reads the
 * records saved with an older version.
 */
export const CONFIG_VERSION = 2;

export function extractConfig(detail, configJson = null) {
  const root = { ...(detail?.config || {}), ...(configJson || {}) };
  // Some models nest the LLM config (Gemma, multimodal, MoE).
  const nested = root.text_config || root.llm_config || root.language_config || {};
  const c = { ...root, ...nested };
  const keep = {};
  for (const k of CONFIG_KEYS) {
    if (c[k] !== undefined && c[k] !== null) keep[k] = c[k];
  }
  return keep;
}

export function quantLabel(filename) {
  const stem = String(filename || '').split('/').pop().replace(/\.gguf$/i, '').replace(SHARD_RE, '');
  const m = QUANT_RE.exec(stem);
  return m ? m[1].toUpperCase() : 'GGUF';
}

export function extractQuants(detail) {
  const files = detail?.siblings || [];
  const groups = new Map();
  let total = 0;
  let weightBytes = 0;
  let adapter = false;
  for (const f of files) {
    const name = f.rfilename || f.filename || '';
    const size = typeof f.size === 'number' ? f.size : 0;
    total += size;
    if (name === 'adapter_config.json') adapter = true;
    if (/\.safetensors$/i.test(name) && !NOT_A_MODEL_RE.test(name)) weightBytes += size;
    if (!/\.gguf$/i.test(name) || NOT_A_MODEL_RE.test(name)) continue;
    // Only the -00001-of-00003 shards of one file add up:
    // two distinct files with the same quantization stay two variants.
    const stem = name.replace(/\.gguf$/i, '').replace(SHARD_RE, '');
    const prev = groups.get(stem) || { label: quantLabel(name), bytes: 0, file: name.split('/').pop() };
    prev.bytes += size;
    groups.set(stem, prev);
  }
  return {
    quants: [...groups.values()].filter((q) => q.bytes > 0),
    repoBytes: total || null,
    weightBytes: weightBytes || null,
    // A PEFT adapter (LoRA...): it only runs on top of its base model.
    adapter,
  };
}

function dominantDtype(parameters) {
  let best = null;
  let max = -1;
  for (const [dtype, count] of Object.entries(parameters || {})) {
    if (typeof count === 'number' && count > max) {
      max = count;
      best = dtype;
    }
  }
  return best ? best.toLowerCase() : null;
}

function quantBitsOf(detail) {
  const q = detail?.config?.quantization_config || detail?.config?.quantization;
  const bits = Number(q?.bits);
  return Number.isFinite(bits) && bits > 0 && bits <= 32 ? bits : null;
}

export function normalize(raw, detail, configJson = null) {
  const m = baseModel(raw);
  if (!detail) return m;

  const cfg = extractConfig(detail, configJson);
  const st = detail.safetensors;
  let params = null;
  let dtype = null;
  if (st && typeof st.total === 'number') {
    params = st.total;
    dtype = dominantDtype(st.parameters);
  }
  const gguf = detail.gguf && typeof detail.gguf === 'object' ? detail.gguf : null;
  if (!params && typeof gguf?.total === 'number' && gguf.total > 0) params = gguf.total;
  const { quants, repoBytes, weightBytes: summed, adapter } = extractQuants(detail);
  const weightBytes = typeof st?.totalFileSize === 'number' && st.totalFileSize > 0 ? st.totalFileSize : summed;
  const t = autoTagged(detail);
  const isMlx = /mlx/i.test(detail.id || '') || (detail.tags || []).includes('mlx');
  const contextLength = Number(gguf?.context_length) || Number(cfg.max_position_embeddings) || null;

  return {
    ...m,
    tags: detail.tags || m.tags,
    gated: t.gated,
    license: t.license,
    downloads: detail.downloads ?? m.downloads,
    likes: detail.likes ?? m.likes,
    lastModified: detail.lastModified || m.lastModified,
    config: cfg,
    params,
    dtype,
    quantBits: quantBitsOf(detail),
    contextLength,
    format: quants.length ? 'GGUF' : isMlx ? 'MLX' : 'Transformers',
    quants,
    repoBytes,
    weightBytes,
    adapter,
    detailAt: new Date().toISOString(),
  };
}

/**
 * A model record read in full from Hugging Face. Every reader (scan, refresh of one
 * model, local import) writes these fields: the store merges a record with the
 * previous one, so a missing detailError would keep an old error, and a missing
 * configVersion would make backfill read the model again.
 */
export function detailedRecord(listing, detail, config, from) {
  return {
    ...normalize(listing, detail, config),
    configFrom: from,
    configAt: new Date().toISOString(),
    configVersion: CONFIG_VERSION,
    detailError: null,
  };
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i], i);
      } catch (e) {
        out[i] = { __error: e.message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
