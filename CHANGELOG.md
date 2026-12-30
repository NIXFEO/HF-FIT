# Changelog

All notable changes to HF Fit are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.7] - 2026-12-30

### Fixed

- A tiny GGUF file could stand for the whole model. In synthetic0x/Qwen4-35B-A3B-Heretic-GGUF, a 1.3 MB `DenseOnly` file was taken for the 55.5B model, which ranked first and was shown as fitting in VRAM at about 174 tok/s. Only files named `mtp-`, `dflash-`, `eagle3-` or `dspark-` were checked. Any file under 0.8 bits per parameter is now ignored, whatever its name: on a catalog of 13,480 models, every such file was a draft head, one layer, one part of a split file or a similar piece, while real models start at about 1.1 bits per parameter (1-bit formats) and IQ1_S files at about 1.6.
- LoRA adapters were shown as complete models: Lx39/pa-epi-qwen3-8b-lora (186 MB) appeared as an 8B model at "Native ~0.2 bits" that fits in VRAM. The repository size was taken as the weights whenever it was smaller than the parameter count implied. An adapter (peft library, `base_model:adapter:` tag or `adapter_config.json`) now gets a *LoRA adapter* label and no verdict, with a note naming its base model. A repository far too small for its parameter count is no longer taken as its weights. On the same catalog, 1,381 repositories are adapters; 995 of them were shown as *Fits in VRAM*.
- Bandwidth was wrong for chips missing from the table: a 24 GB M5 or M6 got 672 GB/s (VRAM × 40), so speeds were about four times too high. The table now has Apple's values for the M5 (153 GB/s), M5 Pro (307), M5 Max (460 or 614) and M6 (153 with 16 GB, 170 with 24 or 32 GB). The GPU core count tells the two versions of a Max chip apart, which also corrects the M4 Max (410 or 546) and M3 Max (300 or 400). The RTX PRO 6000 Blackwell, RTX 6000 Ada, RTX 4070 Ti SUPER and 4080 SUPER are added, and laptop GPUs no longer get the value of the desktop card. A chip or card missing from the table gets an assumed value, shown as `≈` in the sidebar (a cautious one for an Apple chip).
- Only the first NVIDIA card was detected. Every card is now listed (for example "2 × NVIDIA GeForce RTX 3090"), their VRAM adds up, since Ollama and llama.cpp split a model across them, and the slowest card sets the speed.
- Refreshing a model did not record its config version nor clear an earlier error: a model that had failed once stayed hidden from the catalog after a successful refresh, and `backfill` read it again. Local import did not clear the error either. All three paths now build the record the same way.

## [0.1.6] - 2026-12-30

### Fixed

- Windows: a write could fail with `EPERM` when two HF Fit processes (the server and the daemon, for instance) used the catalog at the same time. Windows reports a lock file that another process is deleting as `EPERM` instead of "already exists", and the store gave up instead of waiting. It now waits for the lock, as on macOS and Linux. The error shown after 15 seconds of waiting is now in English.

## [0.1.5] - 2026-12-29

### Fixed

- On Apple Silicon, models larger than the memory were shown as *Hybrid (offload)*. The hybrid check added the VRAM to the RAM, but on a Mac that VRAM is part of the same RAM: on a 24 GB Mac, a 33 GB model was given a hybrid verdict. Beyond 85 % of RAM a model is now *Too large* on unified memory; hybrid offload stays for machines with a dedicated GPU, whose verdicts do not change. On a 24 GB Mac with a catalog of 12,373 models, 668 verdicts go from hybrid to too large.

## [0.1.4] - 2026-12-29

### Fixed

- Speculative-decoding sidecars (`mtp-`, `dflash-`, `eagle3-`, `dspark-` files) were counted as variants of the model. They are small heads that do not run alone, and since the smallest file of a quantization was kept, a 3.8 GB `mtp-` file stood for the 113 GB BF16 model: unsloth/Qwen4-35B-A3B-GGUF was shown as fitting in VRAM on a 24 GB Mac. A prefixed file is now ignored when it is far too small to hold the weights at its quantization; a full model named that way still counts. On a catalog of 12,373 models, 66 verdicts change, all of them too optimistic before.
- A GGUF variant split into several files (`-00001-of-00002.gguf`) was given `ollama run hf.co/...`, which Ollama refuses for split files. Its command is now `llama-cli -hf <repo>:<quant>`, which downloads every part, with a note under it.

### Changed

- The repository moved to [github.com/NIXFEO/HF-FIT](https://github.com/NIXFEO/HF-FIT): the README, `package.json` and the Source code button in Settings point there. GitHub redirects the old address.
- The header shows the Nixfeo wing instead of a yellow "HF" square, which could be mistaken for the Hugging Face logo.
- The README screenshot shows the v0.1.3 estimates (gpt-oss-20b at about 64 tok/s on an M4 Pro with 24 GB, instead of 17) and the new header.

## [0.1.3] - 2026-12-29

### Fixed

- Speed of MoE models whose name does not give the active size (gpt-oss, Mixtral, DeepSeek, Llama 4...). Only `num_experts` was read from `config.json`, so these models were estimated as dense ones: on an M4 Pro with 24 GB, gpt-oss-20b was estimated at about 17 tok/s; it is now about 64. The active share is now computed from the expert count, experts per token, expert size and dense layers. A MoE whose `config.json` is incomplete still shows no speed rather than a wrong one.
- `npm test` failed on a machine with LM Studio installed: an LM Studio folder set in `HFFIT_LMSTUDIO_MODELS_DIR` or `LM_STUDIO_MODELS_DIR` that did not exist fell back to `~/.lmstudio/models`. A folder set in the environment now replaces the usual locations, as documented.

### Changed

- `npm run scan -- backfill` also re-reads records saved by an older version, so existing catalogs get the MoE keys. Run it until it reports `remaining: 0`.

## [0.1.2] - 2026-12-29

### Changed

- The header badge shows the full version, read from `package.json` (it was hard-coded as `v0.1`).

## [0.1.1] - 2026-12-29

### Changed

- All code comments are now in English (server, CLI, scripts, interface, styles, tests). No behavior change.
- Number and date formatting helpers default to English unless the locale is French, like the rest of the app. The interface always passes its language, so nothing changes on screen.
- Internal `useI18n` error message in English.

## [0.1.0] - 2026-12-29

First public release.

- Compatibility engine: BF16, Q8, Q6, Q5, Q4 and Q3 variants, real GGUF / safetensors / MLX file sizes when the repository has them, KV cache read from `config.json` (including nested `text_config`).
- Verdicts: fits in VRAM, tight, unified memory (Apple Silicon), hybrid offload, CPU only, too large.
- Generation speed estimate from memory bandwidth and active parameters (MoE aware).
- Local hardware detection (macOS, Linux; Windows through `nvidia-smi`) and manually added machines for comparison.
- Watchlist of models and authors, scheduled scans of new releases, desktop notifications (macOS, Linux).
- Detection and import of models already installed with Ollama and LM Studio.
- Floating model windows, side-by-side comparison, light and dark themes.
- English interface by default, French when the browser is set to French (API messages follow `Accept-Language`); command line and server console output in English.
- Nixfeo signature: "by Nixfeo" in the sidebar, About card in Settings, Nixfeo favicon.
- Command line: status, scans, list, watchlist, daemon.
- Local-only by default: server bound to 127.0.0.1, DNS-rebinding protection, strict CSP, Hugging Face token stored outside the project (`~/.config/hf-fit`, mode 600). Fonts are bundled: no request to a third-party CDN.
