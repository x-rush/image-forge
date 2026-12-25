#!/usr/bin/env node
/**
 * Replicate 公开页 schema/价格采集（免 token）— 抓取实现见 lib/forge-core.mjs（harvestReplicateSlug）
 *
 * 用法：node harvest-replicate.mjs [--out reference/replicate-schemas.json] [--check] [--slug owner/name] [--overwrite]
 * --out 只接受 skill 目录内相对路径；写已有存档需 --overwrite。
 */
import { readFileSync, writeFileSync, existsSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { harvestReplicateSlug } from '../lib/forge-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SLUGS = [
  'google/nano-banana-2.1',
  'xai/grok-imagine-image',
  'openai/gpt-image-2',
  'openai/gpt-image-2.5-flare',
  'openai/gpt-image-2.5-sunburst',
];
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const OUT = opt('--out', 'reference/replicate-schemas.json');
const OUT_PATH = safeOutPath(OUT);
const ONE = opt('--slug');
const CHECK = argv.includes('--check');
const slugs = ONE ? [ONE] : SLUGS;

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

const models = {};
for (const slug of slugs) {
  models[slug] = await harvestReplicateSlug({ slug });
  const v = models[slug];
  console.log(`${v.error ? '✗' : '✓'} ${slug}${v.error ? ' — ' + v.error : ` (v ${(v.version || '').slice(0, 8)}, ${Object.keys(v.input?.properties ?? {}).length} inputs, ${v.pricing ? v.pricing.length + ' price tiers' : 'no price'})`}`);
}
const payload = { generated_at: new Date().toISOString(), source: 'replicate.com model pages (embedded JSON, no API token)', models };

if (CHECK) {
  const prev = JSON.parse(readFileSync(OUT_PATH, 'utf8'));
  const diffs = [];
  for (const [slug, now] of Object.entries(models)) {
    const before = prev.models?.[slug];
    if (!before) { diffs.push(`${slug}: 新增（存档里没有）`); continue; }
    if (now.error) { diffs.push(`${slug}: 采集失败 ${now.error}`); continue; }
    if (before.version !== now.version) diffs.push(`${slug}: version ${String(before.version).slice(0, 8)} → ${String(now.version).slice(0, 8)}`);
    const a = Object.keys(before.input?.properties ?? {}).join(','), b = Object.keys(now.input?.properties ?? {}).join(',');
    if (a !== b) diffs.push(`${slug}: 参数集变化 [${a}] → [${b}]`);
    if (JSON.stringify(before.pricing) !== JSON.stringify(now.pricing)) diffs.push(`${slug}: 价格档变化`);
  }
  // 只比对本次采集范围（存档可能含本仓未用的 slug，例如 image/video 各存一部分）
  for (const slug of slugs) if (!models[slug] && prev.models?.[slug]) diffs.push(`${slug}: 存档有但采集不到（可能下架）`);
  // 存档中不在本仓清单的 slug（另一仓库写入的条目）不参与漂移判定
  if (argv.includes("-v")) for (const slug of Object.keys(prev.models ?? {})) if (!slugs.includes(slug)) console.log(`ℹ️ ${slug}: 不在本仓采集清单，跳过`);
  console.log(diffs.length ? `⚠️ 漂移 ${diffs.length} 项:\n  ` + diffs.join('\n  ') : '✅ 无漂移');
  process.exit(diffs.length ? 2 : 0);
} else {
  if (existsSync(OUT_PATH) && !OVERWRITE) { console.error(`✗ 存档已存在：${OUT}；确需覆盖请加 --overwrite`); process.exit(2); }
  writeFileSync(OUT_PATH, JSON.stringify(payload, null, 1));
  console.log(`\n写出 ${OUT}（${Object.keys(models).length} 个模型）`);
}
