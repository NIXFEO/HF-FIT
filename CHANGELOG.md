# Changelog

All notable changes to HF Fit are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
