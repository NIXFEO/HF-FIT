# Changelog

All notable changes to HF Fit are listed here. Versions follow [Semantic Versioning](https://semver.org/).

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
