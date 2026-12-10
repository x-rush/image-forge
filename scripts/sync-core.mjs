#!/usr/bin/env node
// 从同级 forge-core 仓库同步共享层到 lib/（维护者用；普通用户克隆即用，无需运行）
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = process.env.FORGE_CORE_DIR ?? join(HERE, '..', '..', 'forge-core');
const src = join(SRC, 'forge-core.mjs');
const buf = readFileSync(src);
const sha = createHash('sha256').update(buf).digest('hex');
const commit = (() => { try { return execFileSync('git', ['-C', SRC, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
const lib = join(HERE, '..', 'lib');
writeFileSync(join(lib, 'forge-core.mjs'), buf);
writeFileSync(join(lib, 'forge-core.sha256'), sha + '\n');
writeFileSync(join(lib, 'FORGE_CORE_COMMIT'), commit + '\n');
console.log(`✅ lib/forge-core.mjs ← ${src}\n   sha256=${sha}\n   commit=${commit}`);
