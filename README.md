# HF Fit

**Which Hugging Face models run on which machine — and what's new.**

HF Fit reads your hardware (RAM, VRAM, disk, memory bandwidth), imports Hugging Face
models and works out, for each one: does it fit, at which quantization, and how fast it
should run. It also watches for new releases and alerts you.

It is a local web app: a small Node.js server and a React interface. No account, no
telemetry, nothing leaves your machine except calls to the Hugging Face API.

![HF Fit catalog](docs/screenshot.png)

> HF Fit is an independent project by Nixfeo. It is not affiliated with Hugging Face.
> Speeds are **estimates** computed from memory bandwidth, not benchmarks.

[Version française](README.fr.md)

## Quick start

Requires **Node.js 22** or later.

```
git clone https://github.com/NIXFEO/HF-FIT.git
cd HF-FIT
npm install
npm run build
npm start          # http://localhost:8787
```

On first launch HF Fit detects your machine and starts importing the popular catalog
from Hugging Face. A Hugging Face token is optional.

Development, with hot reload:

```
npm run dev        # interface http://localhost:5173 · API http://localhost:8787
```

## Why HF Fit

- **Real file sizes.** GGUF, safetensors and MLX sizes are read from the repository;
  shards (`-00001-of-0000N`) are summed, projectors (`mmproj`) and LoRA adapters are
  ignored. `parameters × bits` is only a fallback, and it is flagged.
- **KV cache from the model's own `config.json`**, including nested `text_config` and,
  for a GGUF repository, the config of its base model.
- **A watch, not a one-shot check.** Follow models or authors, scan new releases on a
  schedule, get a desktop notification.
- **It sees what you already have.** Models installed with Ollama or LM Studio are
  matched to their Hugging Face repositories and marked *installed*.
- **Several machines side by side.** Yours is detected; add other PCs by hand to compare.
- **A real interface** — floating model windows, side-by-side comparison, light and dark
  themes — plus a command line.

## Features

- **Compatibility**: every model is evaluated in BF16, Q8, Q6, Q5, Q4 and Q3.
- **Verdicts**: *Fits in VRAM* · *Tight fit in VRAM* · *Unified memory* (Apple Silicon) ·
  *Hybrid (offload)* · *CPU only* · *Too large*.
- **Speed**: tokens/s estimate from memory bandwidth and active parameters.
- **Disk**: download size compared with the free space on the machine.
- **Watchlist**: follow a model (`Qwen/Qwen3-8B`) or an author (`Qwen`); get an alert
  when a new repository appears or a model is updated.
- **What's new**: scan of recent models, with like and download thresholds to filter
  out noise.
- **Install command**: `ollama run hf.co/...`, `llama-cli -hf ...` for a GGUF split into several files (Ollama cannot pull those), `mlx_lm.generate`, `hf download`.
- **Comparison**: the compare icon on two models opens one window with an aligned table
  (summary and variants side by side); the fastest and the leanest are highlighted.
- **Languages**: English by default; French when your browser is set to French. Switch
  at any time with the EN / FR button.

## Platforms

| | Hardware detection | Desktop notifications |
|---|---|---|
| **macOS** | RAM, Apple Silicon unified memory, CPU | yes |
| **Linux** | RAM, NVIDIA GPUs through `nvidia-smi` (every card), GPU name through `lspci` | yes (`notify-send`) |
| **Windows** (experimental) | RAM, NVIDIA GPUs through `nvidia-smi` (every card) | no |

HF Fit is developed on macOS. Linux is supported; Windows has not been tested on real
hardware yet. When detection is incomplete (VRAM of an AMD GPU on Linux) or for another
PC, describe the machine by hand in **Settings**, from a list of GPU presets or free text.

## Hugging Face token

A token is **recommended** (higher API limits, gated repositories) but never required.
Enter it in **Settings**: HF Fit checks it with Hugging Face before saving it to

```
~/.config/hf-fit/config.json   (mode 600, outside the project)
```

It is never written to `data/store.json`, never returned by the API and never logged.
A read-only token is enough.

## How the fit is computed

For each variant:

```
memory = weights + KV cache(config, context) + 0.6 GB runtime
```

- **Weights**: the size of the repository files when they exist (GGUF, safetensors, MLX);
  `parameters × bits` only for a variant the repository does not have, marked `*`.
  A file far too small for the parameter count (under 0.8 bits per parameter: a draft
  head, one layer, one part of a split file) is ignored. A LoRA adapter gets no verdict:
  it runs on top of its base model, which the model window names.
- **KV cache**: `2 × layers × kv_heads × head_dim × context × 2 bytes`, read from the
  repository's `config.json`. Without a `config.json`, a fallback proportional to the
  context is used and the interface says *(estimated)*.
- The context is capped at what the model accepts.
- Usable VRAM: 92 % of dedicated VRAM; on Apple Silicon, 70 % of RAM is treated as VRAM
  (unified memory), and a model can use up to 85 % of RAM. There is no hybrid offload on
  Apple Silicon: VRAM and RAM are the same memory. With several NVIDIA cards, their VRAM
  adds up, since Ollama and llama.cpp split the model across them; the slowest card sets
  the speed.
- **Speed**: `bandwidth / bytes read per token × efficiency` (different efficiency for
  GPU, unified, hybrid and CPU). For a MoE only the active parameters count: taken from
  the name (`30B-A3B`), otherwise computed from `config.json` (experts per token, expert
  size, dense layers) for gpt-oss, Mixtral, DeepSeek, Llama 4 and the like. A MoE whose
  active size cannot be found shows no speed. This is an **estimate** of generation
  speed, not a benchmark.
- **Bandwidth**: from a table of Apple chips (M1 to M6; the GPU core count tells the two
  versions of a Max chip apart) and GPUs. For a chip or card missing from it, the value
  is assumed (a cautious one for an Apple chip) and shown as `≈` in the sidebar. For a machine you add in Settings,
  you can type its real bandwidth.

### Measuring the engine

```
node scripts/calibrate.mjs     # read-only: verdicts, source of sizes and KV cache
npm run scan -- backfill       # re-reads 300 older records per pass (config.json, sizes)
```

Records imported by an older version (before `config.json` was read, or before the MoE
keys were kept) keep their old estimate until they are backfilled; run `backfill` until it
reports `remaining: 0`. The most downloaded models come first.

## Automatic watch

The server scans every `pollHours` (6 h by default):

1. models created since the last scan;
2. updates of the models and authors in the watchlist.

New models above the thresholds create an event and a desktop notification. Manual
scans: the **Scan** button or `npm run scan -- new`.

To keep watching without the interface open:

```
npm run daemon            # scan, then loop, notifications included
```

Start it at login on macOS with `~/Library/LaunchAgents/com.example.hffit.plist`
(choose your own label):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.example.hffit</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/env</string><string>node</string>
    <string>/ABSOLUTE/PATH/HF-FIT/cli.mjs</string><string>daemon</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>WorkingDirectory</key><string>/ABSOLUTE/PATH/HF-FIT</string>
  <key>StandardOutPath</key><string>/tmp/hffit.log</string>
  <key>StandardErrorPath</key><string>/tmp/hffit.err.log</string>
</dict></plist>
```

## Command line

```
npm run status            # machine, catalog size, last scan
npm run scan -- new       # new releases
npm run scan -- seed      # import the popular catalog
npm run scan -- watch     # refresh the watchlist
npm run scan -- backfill  # backfill older records (300 per pass)
node cli.mjs list 30      # top compatible models on this machine
node cli.mjs watch add Qwen
```

## Local models (Ollama, LM Studio)

The **Local import** view detects the models already present in Ollama and LM Studio:

- Ollama API: `http://127.0.0.1:11434` (override with `HFFIT_OLLAMA_URL` or `OLLAMA_HOST`);
- LM Studio API: `http://127.0.0.1:1234` (override with `HFFIT_LMSTUDIO_URL`);
- when an API is down, HF Fit reads the Ollama manifests and the GGUF/MLX files in the
  usual locations.

A local name is matched to a Hugging Face repository only when it carries an explicit
identifier or matches the catalog without ambiguity. An uncertain match stays local: it
creates neither an import nor a badge. **Import into catalog** fetches the Hugging Face
records (50 repositories per pass at most), without downloading weights and without
touching the Ollama / LM Studio installations.

Imported models then show an **installed** badge, with the source, local name,
quantization and load state. The variant the engine recommends may differ from the one
on disk.

```
GET  /api/local/models            # inventory (short cache)
GET  /api/local/models?refresh=1  # forced detection
POST /api/local/import            # JSON body: { "refresh": true }
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address |
| `HFFIT_ALLOWED_HOSTS` | — | Extra accepted `Host` names, comma separated (needed for LAN access when bound to `0.0.0.0`) |
| `HFFIT_DATA_DIR` | `./data` | Catalog, events and settings (`store.json`) |
| `HFFIT_CONFIG_DIR` | `~/.config/hf-fit` | Hugging Face token |
| `HFFIT_AUTO_SCAN` | on | `0` disables scheduled scans |
| `HFFIT_BACKFILL_BATCH` | `300` | Records per `backfill` pass |
| `HFFIT_OLLAMA_URL`, `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama API |
| `OLLAMA_MODELS` | `~/.ollama/models` | Ollama models folder |
| `HFFIT_LMSTUDIO_URL` | `http://127.0.0.1:1234` | LM Studio API |
| `HFFIT_LMSTUDIO_MODELS_DIR`, `LM_STUDIO_MODELS_DIR` | usual locations | LM Studio models folder (replaces the usual locations) |

## Architecture

```
server.mjs            HTTP API + static files (dist/)
server/store.mjs      JSON state (data/store.json) + secret (~/.config/hf-fit)
server/hardware.mjs   hardware detection + GPU presets
server/fit.mjs        compatibility engine and estimates
server/hf.mjs         Hugging Face API client (list, details, GGUF)
server/scan.mjs       scans, events, notifications, scheduling
server/local.mjs      Ollama / LM Studio inventory and local import
server/security.mjs   Host policy (DNS-rebinding protection)
server/validate.mjs   input validation
server/i18n.mjs       server messages (en, fr)
cli.mjs               status, scans, list, watchlist, daemon
scripts/calibrate.mjs engine measurement on the local catalog
src/                  React interface (Vite)
public/fonts/         bundled fonts (SIL OFL 1.1)
public/brand/         Nixfeo logo (not under the Apache License)
```

`data/` is ignored by git: the catalog and the events stay on your machine.

## Tests

```
npm test
```

The tests use `node:test`, temporary folders and a simulated Hugging Face client: no
network call and no write to your real catalog. They cover input validation,
persistence and the inter-process lock, scans (complete, partial, failed, backfill), the
local inventory, the API protections, Hugging Face record parsing and the compatibility
engine (cases taken from a real catalog).

## Roadmap

- Telegram or e-mail alerts in addition to desktop notifications.
- Measured benchmarks (tok/s) to replace the estimates.
- API costs (Bedrock, Together, Groq) next to hardware cost.
- Popularity history and deprecation tracking.
- One-command install (`npx hf-fit`).

## Contributing

Issues and pull requests are welcome. Please run `npm test` before opening a pull
request. Security problems: see [SECURITY.md](SECURITY.md).

## License

[Apache License 2.0](LICENSE) — Copyright 2026 NIXFEO OÜ. See [NOTICE](NOTICE).
The Nixfeo name and logo (`public/brand/`, `public/favicon.svg`) are not covered by the
license: forks must remove or replace them. The bundled fonts (Archivo Black, Inter,
Space Mono) are under the SIL Open Font License 1.1, see `public/fonts/`.

Made by [Nixfeo](https://nixfeo.com).
