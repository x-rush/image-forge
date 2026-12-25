#!/usr/bin/env node
/**
 * fal 端点 schema + 目录价采集（免 token）— 抓取实现见 lib/forge-core.mjs（harvestFal）
 *
 * 用法：node harvest-fal.mjs [--out reference/fal-endpoint-schemas.json] [--check] [--only alias] [-v] [--overwrite]
 * --out 只接受 skill 目录内相对路径；写已有存档需 --overwrite。
 * 端点清单来自 models.json 的 fal ops；--check 对比既有存档的 path/required/参数集/价格文本。
 */
import { readFileSync, writeFileSync, existsSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { harvestFal } from '../lib/forge-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const MODELS = REG.models ?? REG.video_models ?? {};
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const DEFAULT_OUT = REG.video_models ? 'reference/endpoint-schemas.json' : 'reference/fal-endpoint-schemas.json';
const OUT = opt('--out', DEFAULT_OUT);
const OUT_PATH = safeOutPath(OUT);
const ONLY = opt('--only');
const CHECK = argv.includes('--check');
const VERBOSE = argv.includes('-v');

const OVERWRITE = argv.includes('--overwrite');
// --out 只能落在 skill 目录内（默认就是 reference/...）：拒绝对路径、.. 段与软链；写已有文件需 --overwrite。
function safeOutPath(raw) {
  const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(2); };
  if (typeof raw !== 'string' || !raw.trim()) fail('--out 为空');
  if (isAbsolute(raw)) fail(`--out 必须是 skill 目录内的相对路径（如 reference/...），收到 ${raw}`);
  if (raw.split(/[\\/]+/).includes('..')) fail(`--out 禁止 .. 段（收到 ${raw}）`);
  const abs = resolve(ROOT, raw);
  const rel = relative(ROOT, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) fail(`--out 越出 skill 目录（收到 ${raw}）`);
  let cur = ROOT;
  for (const part of rel.split(sep).filter(Boolean)) {
    cur = join(cur, part);
    let st;
    try { st = lstatSync(cur); } catch (e) { if (e.code === 'ENOENT') break; throw e; }
    if (st.isSymbolicLink()) fail(`--out 不能经过或指向软链（收到 ${raw}）`);
    if (!st.isDirectory() && cur !== abs) fail(`--out 的上级不是目录：${cur}`);
  }
  return abs;
}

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
  if (existsSync(OUT_PATH) && !OVERWRITE) { console.error(`✗ 存档已存在：${OUT}；确需覆盖请加 --overwrite`); process.exit(2); }
  writeFileSync(OUT_PATH, JSON.stringify(archive, null, 1));
  console.log(`\n写出 ${OUT}（${Object.keys(archive).length} 端点）`);
}
