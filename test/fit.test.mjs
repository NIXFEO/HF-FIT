import test from 'node:test';
import assert from 'node:assert/strict';
import { activeRatio, computeFit, installCommand, isAdapter, isShardedVariant } from '../server/fit.mjs';

const GB = 1024 ** 3;
const mac = { id: 'local', ramGb: 24, vramGb: 16.8, unified: true, bandwidthGbps: 273, diskFreeGb: 260 };
const big = { id: 'big', ramGb: 2048, vramGb: 2048, unified: false, bandwidthGbps: 800, diskFreeGb: 9000 };
const llamaConfig = {
  num_hidden_layers: 32, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8,
  max_position_embeddings: 131072,
};

function variant(fit, key) {
  return fit.variants.find((v) => v.key === key);
}

test('KV cache follows the context when config.json is known', () => {
  const model = { id: 'org/m-8B', params: 8e9, config: llamaConfig, quants: [{ label: 'Q4_K_M', bytes: 4.9 * GB, file: 'm-Q4_K_M.gguf' }] };
  const small = computeFit(model, mac, { contextTokens: 2048 });
  const large = computeFit(model, mac, { contextTokens: 65536 });
  assert.equal(small.kvSource, 'config');
  // 2 x 32 layers x 8 heads x 128 x 2 bytes = 131,072 bytes per token.
  assert.equal(small.kvGb, Math.round(((131072 * 2048) / GB) * 10) / 10);
  assert.ok(large.kvGb > small.kvGb * 20);
  assert.ok(large.best.memGb > small.best.memGb);
});

test('KV fallback also scales with context and stays plausible for large models', () => {
  const model = { id: 'org/m-26B', params: 26e9, quants: [{ label: 'Q4_K_M', bytes: 16 * GB, file: 'm-Q4_K_M.gguf' }] };
  const at8k = computeFit(model, mac, { contextTokens: 8192 });
  const at32k = computeFit(model, mac, { contextTokens: 32768 });
  assert.equal(at8k.kvSource, 'estime');
  assert.ok(at8k.kvGb > 0.5 && at8k.kvGb < 5, `kv ${at8k.kvGb}`);
  assert.ok(at32k.kvGb > at8k.kvGb * 3);
});

test('context is capped by what the model accepts', () => {
  const model = { id: 'org/m-8B', params: 8e9, contextLength: 4096, quants: [{ label: 'Q4_K_M', bytes: 4.9 * GB, file: 'f.gguf' }] };
  const fit = computeFit(model, mac, { contextTokens: 131072 });
  assert.equal(fit.assumptions.contextTokens, 4096);
  assert.equal(fit.assumptions.contextRequested, 131072);
});

test('legacy Q8 label maps to Q8_0 and gives a valid ollama tag', () => {
  const model = { id: 'org/m-GGUF', params: 2e9, quants: [{ label: 'Q8', bytes: 2 * GB, file: 'm-Q8_0.gguf' }] };
  const fit = computeFit(model, mac, {});
  assert.equal(fit.best.key, 'q8_0');
  assert.equal(fit.best.label, 'Q8_0');
  assert.equal(installCommand(model, fit.best), 'ollama run hf.co/org/m-GGUF:Q8_0');
});

test('unnamed GGUF files stay separate and adapters are ignored', () => {
  const model = {
    id: 'org/mix-GGUF',
    params: 7e9,
    quants: [
      { label: 'GGUF', bytes: 12 * GB, file: 'mix-12G.gguf' },
      { label: 'GGUF', bytes: 4 * GB, file: 'mix-4G.gguf' },
      { label: 'GGUF', bytes: 0.2 * GB, file: 'mix-LoRA.gguf' },
    ],
  };
  const fit = computeFit(model, mac, {});
  assert.equal(fit.variants.length, 2);
  assert.deepEqual(fit.variants.map((v) => v.downloadGb).sort((a, b) => a - b), [4, 12]);
  assert.equal(installCommand(model, fit.best), 'ollama run hf.co/org/mix-GGUF');
});

test('sidecar files saved by an older version are not variants', () => {
  // Real case: unsloth/Qwen4-35B-A3B-GGUF, 56 B parameters. The 3.8 GB mtp- head
  // was kept as the BF16 variant and the model was shown as fitting in VRAM.
  const model = {
    id: 'org/moe-GGUF',
    params: 56e9,
    quants: [
      { label: 'BF16', bytes: 112.8 * GB, file: 'moe-BF16-00001-of-00003.gguf' },
      { label: 'BF16', bytes: 3.8 * GB, file: 'mtp-moe-BF16.gguf' },
      { label: 'Q4_K_M', bytes: 0.2 * GB, file: 'dflash-moe-Q4_K_M.gguf' },
      { label: 'Q4_K_M', bytes: 35.2 * GB, file: 'moe-UD-Q4_K_M-00001-of-00002.gguf' },
    ],
  };
  const fit = computeFit(model, mac, {});
  assert.deepEqual(fit.variants.map((v) => v.file).sort(), ['moe-BF16-00001-of-00003.gguf', 'moe-UD-Q4_K_M-00001-of-00002.gguf']);
  assert.equal(fit.verdict, 'no');
});

test('a prefixed or MTP-named file that holds the weights stays a variant', () => {
  // Some repositories name the full model with MTP layers mtp-... or ...-MTP-...
  const model = {
    id: 'org/e2b-GGUF',
    params: 4.6e9,
    quants: [
      { label: 'BF16', bytes: 8.8 * GB, file: 'mtp-e2b-it-BF16.gguf' },
      { label: 'Q4_K_M', bytes: 2.9 * GB, file: 'e2b-it-MTP-Q4_K_M.gguf' },
      { label: 'Q8_0', bytes: 0.3 * GB, file: 'dflash-e2b-it-Q8_0.gguf' },
    ],
  };
  const fit = computeFit(model, mac, {});
  assert.deepEqual(fit.variants.map((v) => v.file).sort(), ['e2b-it-MTP-Q4_K_M.gguf', 'mtp-e2b-it-BF16.gguf']);
});

test('unified memory is not counted twice: no hybrid offload on a Mac', () => {
  // Real case: a 33 GB variant was shown as hybrid on a 24 GB Mac, whose 16.8 GB
  // of VRAM are part of the same 24 GB.
  const model = { id: 'org/moe-GGUF', params: 35e9, quants: [{ label: 'Q4_K_S', bytes: 30 * GB, file: 'moe-Q4_K_S.gguf' }] };
  assert.equal(computeFit(model, mac, {}).verdict, 'no');
  const pc = { id: 'pc', ramGb: 64, vramGb: 24, unified: false, bandwidthGbps: 1000, diskFreeGb: 500 };
  assert.equal(computeFit(model, pc, {}).verdict, 'hybrid');
});

test('a GGUF split into several files gets a llama.cpp command, not Ollama', () => {
  const model = {
    id: 'org/big-GGUF',
    params: 30e9,
    quants: [
      { label: 'Q4_K_M', bytes: 18 * GB, file: 'big-Q4_K_M-00001-of-00002.gguf' },
      { label: 'IQ2_XXS', bytes: 9 * GB, file: 'big-IQ2_XXS.gguf' },
    ],
  };
  const fit = computeFit(model, mac, {});
  const byKey = Object.fromEntries(fit.variants.map((v) => [v.key, v]));
  assert.equal(isShardedVariant(byKey.q4_k_m), true);
  assert.equal(installCommand(model, byKey.q4_k_m), 'llama-cli -hf org/big-GGUF:Q4_K_M');
  assert.equal(isShardedVariant(byKey.iq2_xxs), false);
  assert.equal(installCommand(model, byKey.iq2_xxs), 'ollama run hf.co/org/big-GGUF:IQ2_XXS');
});

test('a tiny GGUF file with an unknown name does not stand for the whole model', () => {
  // synthetic0x/Qwen4-35B-A3B-Heretic-GGUF: a 1.3 MB "DenseOnly" file was taken for the 55.5B model.
  const model = {
    id: 'org/Qwen4-35B-A3B-Heretic-GGUF',
    params: 55518065792,
    quants: [
      { label: 'IQ1_M', bytes: 20672425696, file: 'Qwen4-35B-A3B-Heretic-IQ1_M.gguf' },
      { label: 'GGUF', bytes: 1365504, file: 'Qwen4-35B-A3B-Heretic-V2-DenseOnly.gguf' },
    ],
  };
  const fit = computeFit(model, mac);
  assert.notEqual(fit.verdict, 'gpu');
  assert.ok(!fit.variants.some((v) => v.file?.includes('DenseOnly')), 'the 1.3 MB file is not a variant');
  assert.equal(variant(fit, 'iq1_m').bytes, 20672425696);
  // A real 1-bit model (about 1.1 bits per parameter) keeps its file.
  const oneBit = { id: 'org/m-8B-GGUF', params: 8.19e9, quants: [{ label: 'Q1_0', bytes: 1.16e9, file: 'm-Q1_0.gguf' }] };
  assert.equal(computeFit(oneBit, mac).best.bytes, 1.16e9);
});

test('a LoRA adapter is not shown as a model that fits', () => {
  // The repository size of an adapter (186 MB) is not the weights of an 8B model.
  const untagged = computeFit({ id: 'x/y-8b-lora', repoBytes: 186094099 }, mac);
  assert.ok(!untagged.variants.some((v) => v.exact && v.bytes === 186094099), 'repoBytes not taken as exact weights');
  // Tagged by Hugging Face as an adapter: no verdict, and a pointer to the base model.
  const adapter = {
    id: 'Lx39/pa-epi-qwen3-8b-lora',
    library: 'peft',
    tags: ['peft', 'safetensors', 'lora', 'base_model:Qwen/Qwen3-8B', 'base_model:adapter:Qwen/Qwen3-8B'],
    repoBytes: 186094099,
    weightBytes: null,
  };
  assert.equal(isAdapter(adapter), true);
  const fit = computeFit(adapter, mac);
  assert.equal(fit.verdict, 'unknown');
  assert.equal(fit.adapter, true);
  assert.equal(fit.baseModel, 'Qwen/Qwen3-8B');
  assert.equal(fit.best, null);
  assert.match(fit.note, /Qwen\/Qwen3-8B/);
  // adapter_config.json in the repository, recorded by extractQuants.
  assert.equal(isAdapter({ id: 'a/b', adapter: true, repoBytes: 5e7 }), true);
  // The "lora" tag alone does not make an adapter: a full GGUF model can carry it.
  assert.equal(isAdapter({ id: 'a/b-GGUF', tags: ['gguf', 'lora'], quants: [{ label: 'Q4_K_M', bytes: 5e9, file: 'b-Q4_K_M.gguf' }] }), false);
  // A repository with merged weights stays a model, even when its card names an adapter base.
  assert.equal(isAdapter({ id: 'a/merged-3b', tags: ['base_model:adapter:Qwen/Qwen2.5-3B'], weightBytes: 6.17e9 }), false);
});

test('MLX size comes from the files, not from the dtype', () => {
  // Real case: ...-MLX-8bit stored as u32, 1.88 GB in the repository.
  const eight = { id: 'Thox-ai/ThoxQwen-Field-Mobile-MLX-8bit', tags: ['mlx'], format: 'MLX', params: 1881825088, dtype: 'u32', storedBits: 4, repoBytes: 1.88 * GB };
  const fit = computeFit(eight, mac, {});
  assert.equal(fit.best.key, 'mlx-8bit');
  assert.equal(fit.best.downloadGb, 1.9);
  assert.equal(fit.best.exact, true);

  const measured = { id: 'org/model-mlx', tags: ['mlx'], format: 'MLX', params: 1543714304, weightBytes: 868628547, quantBits: 4 };
  assert.equal(computeFit(measured, mac, {}).best.key, 'mlx-4bit');
});

test('native weights use the real size when the declared dtype disagrees', () => {
  // Real case: 1,105B parameters announced as f32, 583 GB in the repository.
  const model = { id: 'Amazon-FMR/Ergo', format: 'Transformers', params: 1105550933760, dtype: 'f32', repoBytes: 583.1 * GB };
  const fit = computeFit(model, big, { quantPreference: 'quality' });
  const native = variant(fit, 'native');
  assert.ok(native, 'native variant expected');
  assert.equal(native.downloadGb, 583.1);
  assert.equal(variant(fit, 'fp32'), undefined);
  // No estimated quantization heavier than the original.
  assert.ok(fit.variants.every((v) => v.bytes <= native.bytes));
});

test('a declared dtype that matches the files keeps its label', () => {
  const model = { id: 'org/m', format: 'Transformers', params: 8e9, dtype: 'bf16', weightBytes: 16e9 };
  const fit = computeFit(model, big, { quantPreference: 'quality' });
  assert.equal(fit.best.key, 'bf16');
  assert.equal(fit.best.exact, true);
  assert.ok(variant(fit, 'q4_k_m'));
});

test('a repository without weights or parameters stays unknown', () => {
  assert.equal(computeFit({ id: 'org/some-lora', format: 'Transformers', repoBytes: 40e6 }, mac, {}).verdict, 'unknown');
  assert.equal(computeFit({ id: 'org/tiny-mlx', tags: ['mlx'], format: 'MLX', repoBytes: 40e6 }, mac, {}).verdict, 'unknown');
});

test('MoE speed uses active parameters, or stays unestimated', () => {
  const dense = { id: 'org/Dense-37B', params: 37e9, quants: [{ label: 'Q4_K_M', bytes: 22 * GB, file: 'a.gguf' }] };
  const moe = { ...dense, id: 'ai-sage/GigaChat4-37B-A4B' };
  assert.ok(Math.abs(activeRatio(moe, 37e9) - 4 / 37) < 1e-9);
  const fd = computeFit(dense, big, {});
  const fm = computeFit(moe, big, {});
  assert.equal(fd.best.memGb, fm.best.memGb);
  assert.ok(fm.best.tokensPerSec > fd.best.tokensPerSec * 3);

  const unknown = { ...dense, id: 'org/Mystery', config: { num_experts: 256 } };
  const fu = computeFit(unknown, big, {});
  assert.equal(fu.best.tokensPerSec, null);
  assert.ok(fu.speedNote);
  assert.ok(Number.isFinite(fu.score));
});

test('MoE active share comes from config.json when the name does not give it', () => {
  // config.json and safetensors totals of the real repositories; [min, max] around the published active size.
  const cases = [
    ['openai/gpt-oss-20b', 20914757184, { hidden_size: 2880, num_hidden_layers: 24, num_local_experts: 32, experts_per_token: 4, intermediate_size: 2880 }, [3.6e9, 4.5e9]],
    ['mistralai/Mixtral-8x7B-Instruct-v0.1', 46702792704, { hidden_size: 4096, num_hidden_layers: 32, num_local_experts: 8, num_experts_per_tok: 2, intermediate_size: 14336 }, [12.5e9, 13.5e9]],
    ['deepseek-ai/DeepSeek-V3', 684489845504, { hidden_size: 7168, num_hidden_layers: 61, n_routed_experts: 256, num_experts_per_tok: 8, moe_intermediate_size: 2048, intermediate_size: 18432, first_k_dense_replace: 3 }, [37e9, 55e9]],
    ['unsloth/Llama-4-Maverick-17B-128E-Instruct', 401583781376, { hidden_size: 5120, num_hidden_layers: 48, num_local_experts: 128, num_experts_per_tok: 1, intermediate_size: 8192, interleave_moe_layer_step: 2 }, [16e9, 19e9]],
  ];
  for (const [id, params, config, [min, max]] of cases) {
    const active = activeRatio({ id, config }, params) * params;
    assert.ok(active >= min && active <= max, `${id}: ${(active / 1e9).toFixed(1)} B active`);
  }

  // Incomplete MoE config: no speed rather than the speed of a dense model.
  assert.equal(activeRatio({ id: 'org/m', config: { num_local_experts: 8, num_experts_per_tok: 2 } }, 47e9), null);
  // A dense model keeps a ratio of 1, even with an expert count of 1.
  assert.equal(activeRatio({ id: 'org/m', config: { num_experts: 1 } }, 8e9), 1);

  const gptOss = {
    id: 'openai/gpt-oss-20b',
    params: 20914757184,
    config: cases[0][2],
    quants: [{ label: 'Q4_K_M', bytes: 11.8 * GB, file: 'gpt-oss-20b-Q4_K_M.gguf' }],
  };
  const dense = { ...gptOss, id: 'org/Dense-21B', config: { hidden_size: 2880, num_hidden_layers: 24 } };
  const fm = computeFit(gptOss, mac, {});
  const fd = computeFit(dense, mac, {});
  assert.ok(fm.best.tokensPerSec > fd.best.tokensPerSec * 3);
  assert.equal(fm.speedNote, null);
});
