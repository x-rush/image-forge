#!/usr/bin/env node
/**
 * Replicate 公开页 schema/价格采集（免 token）— 抓取实现见 lib/forge-core.mjs（harvestReplicateSlug）
 *
 * 用法：node harvest-replicate.mjs [--out reference/replicate-schemas.json] [--check] [--slug owner/name]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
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
const OUT_PATH = OUT.startsWith('/') ? OUT : join(ROOT, OUT);
const ONE = opt('--slug');
const CHECK = argv.includes('--check');
const slugs = ONE ? [ONE] : SLUGS;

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
  writeFileSync(OUT_PATH, JSON.stringify(payload, null, 1));
  console.log(`\n写出 ${OUT}（${Object.keys(models).length} 个模型）`);
}
