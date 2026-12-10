#!/usr/bin/env node
/**
 * fal 端点 schema + 目录价采集（免 token）— 抓取实现见 lib/forge-core.mjs（harvestFal）
 *
 * 用法：node harvest-fal.mjs [--out reference/fal-endpoint-schemas.json] [--check] [--only alias] [-v]
 * 端点清单来自 models.json 的 fal ops；--check 对比既有存档的 path/required/参数集/价格文本。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { harvestFal } from '../lib/forge-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const MODELS = REG.models ?? REG.video_models ?? {};
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const DEFAULT_OUT = REG.video_models ? 'reference/endpoint-schemas.json' : 'reference/fal-endpoint-schemas.json';
const OUT = opt('--out', DEFAULT_OUT);
const OUT_PATH = OUT.startsWith('/') ? OUT : join(ROOT, OUT);
const ONLY = opt('--only');
const CHECK = argv.includes('--check');
const VERBOSE = argv.includes('-v');

const targets = [];
for (const [alias, m] of Object.entries(MODELS)) {
  if (ONLY && alias !== ONLY) continue;
  const fal = m.channels?.fal;
  if (!fal?.ops) continue;
  for (const [op, oc] of Object.entries(fal.ops)) if (oc.path) targets.push({ alias, op, path: oc.path, key: `${alias}-${op}` });
}

console.log(`采集 ${targets.length} 个 fal 端点（免 token）…`);
const archive = await harvestFal({
  targets,
  delayMs: 150,
  onProgress: (t, e) => console.log(`${e.error ? '✗' : '✓'} ${t.key}  ${t.path}${e.error ? '  ' + e.error : `  (${Object.keys(e.properties ?? {}).length} params${e.pricing_text ? ', 价格文本' : ''})`}`),
});

if (CHECK) {
  const prevPath = OUT_PATH;
  if (!existsSync(prevPath)) { console.error(`✗ 存档不存在：${OUT}`); process.exit(2); }
  const prevEndpoints = JSON.parse(readFileSync(prevPath, 'utf8'));
  const diffs = [];
  for (const [k, now] of Object.entries(archive)) {
    const before = prevEndpoints[k];
    if (!before) { diffs.push(`${k}: 新增（存档没有）`); continue; }
    if (now.error) { diffs.push(`${k}: 采集失败 ${now.error}`); continue; }
    const a = Object.keys(before.properties ?? {}).sort().join(','), b = Object.keys(now.properties ?? {}).sort().join(',');
    if (a !== b) diffs.push(`${k}: 参数集变化 [${a}] → [${b}]`);
    if (JSON.stringify((before.required ?? []).slice().sort()) !== JSON.stringify((now.required ?? []).slice().sort())) diffs.push(`${k}: required 变化`);
    if ((before.pricing_text ?? '') !== (now.pricing_text ?? '')) diffs.push(`${k}: 价格文本变化`);
  }
  for (const k of Object.keys(prevEndpoints)) if (!archive[k]) diffs.push(`${k}: 存档有但采集不到（端点可能下架）`);
  console.log(diffs.length ? `⚠️ 漂移 ${diffs.length} 项:\n  ` + diffs.join('\n  ') : '✅ 无漂移');
  process.exit(diffs.length ? 2 : 0);
} else {
  writeFileSync(OUT_PATH, JSON.stringify(archive, null, 1));
  console.log(`\n写出 ${OUT}（${Object.keys(archive).length} 端点）`);
}
