# image-forge

**A multi-channel AI image generation and editing engine for coding agents.**
fal.ai is the default channel, Replicate is a first-class one — same registry, same parameter validation, same price model, same ledger. Models, endpoints, parameter specs and prices live in `models.json`: **adding a model or a parameter is a JSON edit, not a code change**.

[![check](https://github.com/x-rush/image-forge/actions/workflows/check.yml/badge.svg)](https://github.com/x-rush/image-forge/actions/workflows/check.yml)
[![license](https://img.shields.io/badge/license-MIT-5DEFFF)](LICENSE) [![node](https://img.shields.io/badge/node-%3E%3D18-5DEFFF)](package.json)

<p align="center">
  <img src="docs/assets/01-same-prompt-two-channels.jpg" alt="Same prompt, two channels: fal vs Replicate" width="820" />
</p>

<p align="center"><sub>The same prompt through both channels. Left: fal, 22.0s, $0.0511 measured. Right: Replicate, 20.7s, $0.0336 — 34% cheaper on this model. Numbers from a real run, not a datasheet.</sub></p>

## Install

Install from SkillHub, or pin the GitHub source to a release tag:

```bash
git clone --branch v2.1.2 --depth 1 https://github.com/x-rush/image-forge ~/.agents/skills/image-forge
```

Verify the CLI is installed and find the entry points before spending anything:

```bash
node ~/.agents/skills/image-forge/scripts/verify.mjs   # offline, no API keys
node ~/.agents/skills/image-forge/scripts/gen-image.mjs --check    # zero-cost credential probe
```


## Why this exists

Most "AI image CLI" tools are a thin wrapper around one provider. The interesting decisions in real use are not *which model* but **which channel, at what price, with what failure behaviour** — and that is what this engine models:

- **One registry, two transports.** `models.json` (v2) describes model × channel × operation (`t2i`/`edit`) × parameter specs × price tiers. The CLI derives `--param` handling, validation, `--list` and generated docs from it.
- **Both channels held to the same standard.** fal (queue API) and Replicate (predictions API) both get: submit → poll → download → ledger, resumable tasks, channel failover, `--dry-run`, `--cancel`.
- **Real cost, not a guessed cost.** Token-metered fal endpoints return `usage.cost`; this engine records the **actual charge** in the ledger and only falls back to an estimate when the provider reports nothing.
- **No surprise spend.** `--dry-run` assembles and prices a request without a key or network call; a monthly budget gate hard-blocks (`[BLOCKED:BUDGET]`, exit 2); `--check` verifies credentials with a zero-cost read-only probe before a batch.
- **Offline-auditable.** fal is captured from its OpenAPI schema archive, Replicate from its public model-page schema (`harvest-replicate.mjs`, **no token required**), so parameter and price drift is detectable and CI-checkable.

<p align="center">
  <img src="docs/assets/03-terminal.jpg" alt="One command, real numbers" width="820" />
</p>

## Credentials

```bash
export FAL_KEY=...                 # fal.ai — the only fal sources are FAL_KEY, or ~/.dsh/keys/fal
export REPLICATE_API_TOKEN=r8_...  # replicate.com (optional, but needed for failover)
# or a gitignored file (Replicate only): echo "r8_..." > providers/token.txt
# or ~/.dsh/keys/replicate
```

Credentials are per-channel and never cross over: the Replicate token file is never used for fal requests (including the fal balance query).

Node ≥ 18, zero dependencies. `ffmpeg` optional (cutout / SSIM) — official builds: <https://ffmpeg.org/download.html>.

## 60-second tour

```bash
GEN=~/.agents/skills/image-forge/scripts/gen-image.mjs

node $GEN --check                                   # credential probe: no task, no charge
node $GEN --list                                    # model × channel × op × params × price
node $GEN --model grok2  --prompt "orange cat on a windowsill, backlit, 35mm" --size 1024x1024 --out cat.png
node $GEN --model nb21   --prompt "clean up the background, keep the subject" --image cat.png --out cat-edit.png
node $GEN --model nb21   --provider replicate --prompt "…" --out cheap.png          # cheaper draft
node $GEN --model gpt2   --prompt "poster with a title" --dry-run                   # validate + price, no key
node $GEN --resume <request_id|prediction_id>                                       # re-fetch, $0
node $GEN --cancel <request_id|prediction_id>                                       # both channels
node $GEN --report                                                                  # ledger, actual vs estimated
node ~/.agents/skills/image-forge/scripts/budget.mjs --check
```

Full flags: `--help`. Per-parameter detail: `reference/params.md`. Channel choice: `reference/channels.md`.

## Channel comparison (measured, 2026-11-30 / 2026-12-11)

| Model | fal (default) | Replicate | Practical rule |
|---|---|---|---|
| `nb21` (Nano Banana 2.1) | **$0.0511 / $0.0614 / $0.1453** at 1K/2K/4K — read from `usage.cost` | $0.0336 / $0.0504 / $0.1134 | **drafts → Replicate** (34–58% cheaper), **edits → fal** |
| `grok2` | $0.04–0.06 | $0.02 | Replicate for drafts; fal when you need `quality`/`resolution`/multi-image |
| `gpt2` (GPT-Image-2) | ≈$0.16 | low $0.012 / medium $0.047 / high $0.128 | iterate at Replicate `low`, finish at fal |
| `flare` / `sunburst` | ≈$0.16 (all tiers) | high $0.128 / xhigh $0.25 / max $0.50 | fal for `xhigh`/`max` |

**Edit fidelity, same instruction, same input** — fal 48.1s at SSIM **0.9116**, Replicate 22.3s at SSIM **0.8704**. That gap is why portrait retouching pairs with `nb21` on fal ([photo-retouch](https://github.com/x-rush/photo-retouch) is built around that).

<p align="center">
  <img src="docs/assets/02-edit-fidelity.jpg" alt="Instruction edit: fal preserves the original better" width="820" />
</p>

Per-channel capabilities that decide more cases than price:

| Need | Use |
|---|---|
| mask-based inpainting (`--mask`) | fal only (gpt2/flare/sunburst expose `mask_url`) |
| up to 14 reference images, Google search grounding | Replicate (nb21 edit) |
| `system_prompt`, PDF/audio input, mask | fal (nb21 edit) |
| fewer than 1MB inputs | either; above 1MB pass `--upload` to send the image through the Replicate Files API (opt-in; default stays data URI) |

## How the pieces fit

```
image-forge/
├── models.json                  # registry v2 — the only place models/params/prices live
├── providers/                   # fal.mjs / replicate.mjs — thin wrappers
├── lib/                         # vendored forge-core (sha256-locked, synced by scripts/sync-core.mjs)
├── reference/                   # channels.md, params.md, endpoint schemas, decision trees, lessons
├── examples/                    # real runs with commands, timings, SSIM and prices
└── scripts/
    ├── gen-image.mjs            # the CLI
    ├── cutout.mjs, budget.mjs
    ├── harvest-fal.mjs, harvest-replicate.mjs   # token-free schema/price harvesting + drift checks
    ├── sync-registry.mjs, gen-params-doc.mjs
    └── verify.mjs               # offline verification matrix
```

## Verification

```bash
node scripts/verify.mjs                                # 45 checks: registry↔schema, every op's dry-run, core hash, docs hygiene
node scripts/gen-params-doc.mjs                        # regenerate params.md
node scripts/harvest-fal.mjs --check                   # fal schema/price drift (no token)
node scripts/harvest-replicate.mjs --check             # Replicate schema/price drift (no token)
```

CI runs `verify.mjs` on every push and PR with **no API keys** ([workflow](.github/workflows/check.yml)), plus a weekly advisory drift check.

## Part of a family

| Repo | What it does |
|---|---|
| [video-forge](https://github.com/x-rush/video-forge) | video generation, TTS, ASR, ffmpeg assembly — 41 fal ops + 16 Replicate ops |
| [music-forge](https://github.com/x-rush/music-forge) | songs / BGM / stems / ASR timing (Suno + Mureka) |
| [forge-core](https://github.com/x-rush/forge-core) | shared zero-dependency core: transports, price parsing, token-free harvesting |
| [photo-retouch](https://github.com/x-rush/photo-retouch) | password-free portrait retouching methodology on top of this engine |
| [feature-pipeline](https://github.com/x-rush/app-dev-workflow) | how the agent workflow that produced all of the above is gated |

By [@xrushai](https://x.com/xrushai) · [x-rush.ai](https://x-rush.ai) · [中文 README](README.zh.md)

## Security and trust

Skills run with the permissions of your agent, so here is exactly what this skill does and does not do:

- **Network**: only the generation providers (fal, Replicate, and the music/ASR providers), over HTTPS. No analytics, no telemetry, no third-party endpoints.
- **Files**: every user path must be relative to the current working directory — absolute paths, `..` segments and symlinks are rejected; an existing output is never overwritten unless you pass `--overwrite`. It writes only to the output you pass with `--out`, plus the ledger `scripts/gen-log.jsonl` and budget file `scripts/budget.json`.
- **Credentials**: per-channel and never cross-used — fal reads only `FAL_KEY` (or `~/.dsh/keys/fal`, and `FAL_ADMIN_KEY` for the balance query); Replicate reads `REPLICATE_API_TOKEN`, `providers/token.txt`, or `~/.dsh/keys/replicate`. They are never logged, never written into artifacts, and never sent anywhere except the provider they belong to.
- **Money**: every paid call is preceded by an estimate; `--dry-run` and `--check` are free and offline; a monthly budget can hard-block (exit 2).
- **No shell-out beyond `ffmpeg`/`ffprobe`** for local media work, invoked with argument arrays (never string concatenation).

Audit the code before installing: it is a few hundred lines of plain ESM per script, no dependencies, no build step.


## Notes

- Prices are estimates unless the provider reports `usage.cost`; the console is authoritative.
- `background: transparent` is unsupported by both channels for gpt2 (fal silently ignores it) — generate on white and use `cutout.mjs`.
- Secrets go in env vars or a gitignored token file; rotate immediately if leaked. Run from the directory that holds your inputs (e.g. `cd ~/my-images && node ~/.agents/skills/image-forge/scripts/gen-image.mjs --image in.png --out out.png`).
- License: MIT
