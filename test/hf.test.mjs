import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_VERSION, baseModelId, detailedRecord, extractConfig, extractQuants, normalize, quantLabel } from '../server/hf.mjs';

test('quantLabel keeps the full quantization name', () => {
  assert.equal(quantLabel('LFM3-1.7B-Q8_0.gguf'), 'Q8_0');
  assert.equal(quantLabel('LFM3-1.7B-QAD-Q4_0.gguf'), 'Q4_0');
  assert.equal(quantLabel('model-Q4_K_M.gguf'), 'Q4_K_M');
  assert.equal(quantLabel('model.Q5_K_S.gguf'), 'Q5_K_S');
  assert.equal(quantLabel('model-IQ4_XS.gguf'), 'IQ4_XS');
  assert.equal(quantLabel('Ternary-Bonsai-2.5-27B-PTQ1_0-mtp.gguf'), 'PTQ1_0');
  assert.equal(quantLabel('model-Q6_K-00001-of-00003.gguf'), 'Q6_K');
  assert.equal(quantLabel('model-bf16.gguf'), 'BF16');
  assert.equal(quantLabel('noom-ai-v2.gguf'), 'GGUF');
});

test('extractQuants sums shards only and skips projectors and adapters', () => {
  const { quants, repoBytes, weightBytes } = extractQuants({
    siblings: [
      { rfilename: 'README.md', size: 10 },
      { rfilename: 'm-Q4_K_M-00001-of-00002.gguf', size: 100 },
      { rfilename: 'm-Q4_K_M-00002-of-00002.gguf', size: 50 },
      { rfilename: 'm-Q2_0.gguf', size: 70 },
      { rfilename: 'm-Q2_0-mtp.gguf', size: 80 },
      { rfilename: 'm-mmproj-Q8_0.gguf', size: 999 },
      { rfilename: 'm-Uncensored-LoRA.gguf', size: 999 },
      { rfilename: 'plain-a.gguf', size: 30 },
      { rfilename: 'plain-b.gguf', size: 40 },
      { rfilename: 'model.safetensors', size: 500 },
      { rfilename: 'adapter_model.safetensors', size: 7 },
    ],
  });
  const byFile = Object.fromEntries(quants.map((q) => [q.file, q]));
  assert.equal(quants.length, 5);
  assert.equal(byFile['m-Q4_K_M-00001-of-00002.gguf'].bytes, 150);
  assert.equal(byFile['m-Q2_0.gguf'].bytes, 70);
  assert.equal(byFile['m-Q2_0-mtp.gguf'].bytes, 80);
  assert.equal(byFile['plain-a.gguf'].label, 'GGUF');
  assert.equal(byFile['plain-a.gguf'].bytes, 30);
  assert.equal(weightBytes, 500);
  assert.equal(repoBytes, 10 + 150 + 150 + 999 + 999 + 70 + 500 + 7);
});

test('normalize reads real weight size, dominant dtype and quantization bits', () => {
  const detail = {
    id: 'RivinduT/qwen2.5-1.5b-receipt-extractor-mlx-4bit',
    tags: ['mlx', 'safetensors'],
    config: { model_type: 'qwen2', quantization_config: { bits: 4 } },
    safetensors: { parameters: { F16: 144896, U32: 1543569408 }, total: 1543714304, totalFileSize: 868628547 },
    siblings: [{ rfilename: 'model.safetensors', size: 868628547 }, { rfilename: 'tokenizer.json', size: 11421892 }],
  };
  const m = normalize(detail, detail);
  assert.equal(m.format, 'MLX');
  assert.equal(m.dtype, 'u32');
  assert.equal(m.quantBits, 4);
  assert.equal(m.weightBytes, 868628547);
  assert.equal(m.params, 1543714304);
});

test('normalize takes parameters and context from GGUF metadata', () => {
  const detail = {
    id: 'prism-ml/Ternary-Bonsai-2.5-27B-GGUF',
    tags: ['gguf'],
    config: {},
    gguf: { total: 26895998464, architecture: 'qwen35', context_length: 262144 },
    siblings: [{ rfilename: 'Ternary-Bonsai-2.5-27B-Q2_0.gguf', size: 7673194848 }],
  };
  const m = normalize(detail, detail);
  assert.equal(m.params, 26895998464);
  assert.equal(m.contextLength, 262144);
  assert.equal(m.quants[0].label, 'Q2_0');
});

test('extractConfig merges config.json, including nested text_config', () => {
  const cfg = extractConfig(
    { config: { model_type: 'gemma' } },
    { hidden_size: 1, text_config: { num_hidden_layers: 34, hidden_size: 2560, num_attention_heads: 8, num_key_value_heads: 4, head_dim: 256 } },
  );
  assert.equal(cfg.model_type, 'gemma');
  assert.equal(cfg.num_hidden_layers, 34);
  assert.equal(cfg.hidden_size, 2560);
});

test('extractConfig keeps the MoE keys of every naming scheme', () => {
  const gptOss = extractConfig(null, { model_type: 'gpt_oss', num_local_experts: 32, experts_per_token: 4, num_experts_per_tok: 4, intermediate_size: 2880 });
  assert.equal(gptOss.num_local_experts, 32);
  assert.equal(gptOss.experts_per_token, 4);
  const deepseek = extractConfig(null, { n_routed_experts: 256, moe_intermediate_size: 2048, first_k_dense_replace: 3, rope_scaling: {} });
  assert.deepEqual(deepseek, { n_routed_experts: 256, moe_intermediate_size: 2048, first_k_dense_replace: 3 });
  const llama4 = extractConfig(null, { text_config: { num_local_experts: 128, interleave_moe_layer_step: 2 } });
  assert.equal(llama4.interleave_moe_layer_step, 2);
});

test('baseModelId prefers the quantized base and ignores itself and invalid ids', () => {
  assert.equal(baseModelId(['gguf', 'base_model:org/a', 'base_model:quantized:org/b'], 'x/y'), 'org/b');
  assert.equal(baseModelId(['base_model:x/y'], 'x/y'), null);
  assert.equal(baseModelId(['base_model:../../etc'], 'x/y'), null);
  assert.equal(baseModelId([], 'x/y'), null);
});

test('extractQuants flags a PEFT adapter by its adapter_config.json', () => {
  const adapter = extractQuants({ siblings: [
    { rfilename: 'adapter_config.json', size: 900 },
    { rfilename: 'adapter_model.safetensors', size: 186_000_000 },
  ] });
  assert.equal(adapter.adapter, true);
  assert.equal(adapter.weightBytes, null);
  const model = extractQuants({ siblings: [{ rfilename: 'model.safetensors', size: 16e9 }] });
  assert.equal(model.adapter, false);
});

test('a model read in full clears an old error and records its config version', () => {
  const raw = { id: 'org/m-8B', tags: [], siblings: [{ rfilename: 'model.safetensors', size: 16e9 }] };
  const record = detailedRecord(raw, raw, { num_hidden_layers: 32 }, 'org/m-8B');
  assert.equal(record.configVersion, CONFIG_VERSION);
  assert.equal(record.detailError, null);
  assert.equal(record.configFrom, 'org/m-8B');
  // The store merges with the previous record: an earlier failure must not survive.
  const previous = { id: 'org/m-8B', detailError: 'HTTP 500', configVersion: 1 };
  const merged = { ...previous, ...record };
  assert.equal(merged.detailError, null);
  assert.equal(merged.configVersion, CONFIG_VERSION);
});
