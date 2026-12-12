# Contributing

Small, verifiable changes are welcome. The one hard rule: **no unverified claims.** If you say a command works, paste its output.

## Ground rules

1. **No secrets, ever.** Keys come from environment variables, a gitignored token file, or `~/.dsh/keys/<channel>`. Never commit them, never paste them in issues, redact them in screenshots.
2. **Verification before a PR.** `node scripts/verify.mjs` must pass. It is offline (no API keys): registry ↔ schema consistency, every operation's `--dry-run`, price sanity, documentation hygiene.
3. **Model or parameter changes are registry edits**, not code. Add the entry to `models.json`, check it against the provider's own schema, then run `node scripts/gen-params-doc.mjs`.
4. **Spending your own money is optional.** `--dry-run` and `--check` cost nothing; a maintainer can run the paid path if needed.

## The usual loop

```bash
git clone https://github.com/x-rush/<repo> && cd <repo>
node scripts/verify.mjs                 # must be green before you start

# registry edit example
node scripts/gen-image.mjs --model <alias> --prompt "test" --dry-run   # or gen-video / gen-music
node scripts/verify.mjs
```

## Adding a model

1. Find the endpoint id and its schema/price page on the provider site.
2. Add `models.json` entry: endpoint path/slug, input slot mapping, parameter specs (`type`/`enum`/`default`/`required`/`desc`), and `price` with a `source` and date.
3. `node scripts/gen-params-doc.mjs` regenerates the parameter doc.
4. `node scripts/verify.mjs` — it will dry-run every operation, including yours.
5. If you have a key and want a real run: one paid call, record the latency, cost and output in `reference/live-verified.md`.

## Reporting a bug

Use the issue template and include the exact command. `--dry-run` output is usually enough to diagnose without anyone spending money.

## Style

- Node ≥ 18, zero dependencies, ESM (`*.mjs`), `node --check` clean.
- Comments and docs may be Chinese or English; the CLI's user-facing strings follow the repo's existing language.
- Keep the registry as the single source of truth — no duplicated model lists in code.
