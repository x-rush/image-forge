#!/usr/bin/env node
/**
 * Replicate 公开页面 schema/价格采集器（零依赖、无需 API token）
 *
 * 原理：replicate.com/<owner>/<name> 页面内嵌两个 <script type="application/json"> 数据块：
 *   1) version._extras.dereferenced_openapi_schema  → 完整 Input/Output schema（含 enum/default/required/desc/format）
 *   2) billingConfig.current_tiers                  → 计费档（criteria → price，按 output image / second of output video）
 * 这两块是官方 API（GET /v1/models/{owner}/{name}）返回内容的超集，因此可以离线构建并校验 registry，
 * 不需要 REPLICATE_API_TOKEN；token 只在真正跑生成时需要。
 *
 * 用法：
 *   node harvest-replicate.mjs                     # 采集下方 MODELS，写 replicate-schemas.json
 *   node harvest-replicate.mjs --out other.json
 *   node harvest-replicate.mjs --slug google/nano-banana-2.1   # 单模型
 *   node harvest-replicate.mjs --check registry.json           # 漂移检查：schema/价格/版本是否变了
 *
 * 输出结构：
 *   { generated_at, models: { "<slug>": {
 *       official, version, input: {required, properties}, output: {...},
 *       pricing: [{criteria:[{title,value}], prices:[{title,metric,price}]}],
 *       page_url } } }
 */
import { writeFileSync, readFileSync } from 'node:fs';

const MODELS = {
  image: [
    'google/nano-banana-2.1',
    'xai/grok-imagine-image',
    'openai/gpt-image-2',
    'openai/gpt-image-2.5-flare',
    'openai/gpt-image-2.5-sunburst',
  ],
};

function jsonBlobs(html) {
  const out = [];
  const re = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) {
    const t = m[1].trim();
    if (!t.startsWith('{')) continue;
    try { out.push(JSON.parse(t)); } catch { /* 非 JSON 的块忽略 */ }
  }
  return out;
}

function pickModelVersion(blobs) {
  for (const b of blobs) {
    if (b && typeof b === 'object' && b.version && (b.version._extras?.dereferenced_openapi_schema || b.version.openapi_schema)) return b.version;
  }
  for (const b of blobs) {
    if (b && typeof b === 'object' && b.openapi_schema) return b;
  }
  return null;
}

function pickPricing(blobs) {
  for (const b of blobs) if (b && b.billingConfig) return b.billingConfig.current_tiers ?? null;
  return null;
}

function normalizeSchema(schema) {
  const inp = schema?.components?.schemas?.Input ?? schema?.paths?.['/predictions']?.post?.requests?.['application/json']?.schema?.properties?.input;
  const outSchema = schema?.components?.schemas?.Output;
  return {
    required: inp?.required ?? [],
    properties: Object.fromEntries(Object.entries(inp?.properties ?? {}).map(([k, p]) => [k, {
      type: p.type ?? (p.anyOf ? 'anyOf' : undefined),
      format: p.format,
      enum: p.enum,
      default: p.default,
      title: p.title,
      desc: p.description,
      x_order: p['x-order'],
    }])),
    output: outSchema ? { type: outSchema.type, properties: outSchema.properties ?? null, anyOf: outSchema.anyOf ?? null } : null,
  };
}

async function fetchModel(slug) {
  const url = `https://replicate.com/${slug}`;
  const r = await fetch(url, { headers: { 'user-agent': 'replicate-parity-harvest/1.0' } });
  if (!r.ok) return { error: `HTTP ${r.status}`, page_url: url };
  const html = await r.text();
  const blobs = jsonBlobs(html);
  const version = pickModelVersion(blobs);
  if (!version) return { error: 'no embedded schema', page_url: url };
  const schema = version._extras?.dereferenced_openapi_schema ?? version.openapi_schema;
  return {
    official: /Official models are always on/.test(html),
    version: version.id ?? null,
    version_created_at: version.created_at ?? null,
    input: normalizeSchema(schema),
    pricing: pickPricing(blobs),
    page_url: url,
  };
}

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : undefined; };
const outFile = opt('--out') ?? 'replicate-schemas.json';
const oneSlug = opt('--slug');
const checkFile = opt('--check');

const slugs = oneSlug ? [oneSlug] : [...MODELS.image, ...MODELS.video];
const models = {};
for (const slug of slugs) {
  models[slug] = await fetchModel(slug);
  const v = models[slug];
  console.log(`${v.error ? '✗' : '✓'} ${slug}${v.error ? ' — ' + v.error : ` (v ${(v.version || '').slice(0, 8)}, ${Object.keys(v.input.properties).length} inputs, ${v.pricing ? v.pricing.length + ' price tiers' : 'no price'})`}`);
}

const payload = { generated_at: new Date().toISOString(), source: 'replicate.com model pages (embedded JSON, no API token)', models };

if (checkFile) {
  const prev = JSON.parse(readFileSync(checkFile, 'utf8'));
  const diffs = [];
  for (const [slug, now] of Object.entries(models)) {
    const before = prev.models?.[slug];
    if (!before) { diffs.push(`${slug}: 新增（存档里没有）`); continue; }
    if (now.error) { diffs.push(`${slug}: 采集失败 ${now.error}`); continue; }
    if (before.version !== now.version) diffs.push(`${slug}: version ${String(before.version).slice(0, 8)} → ${String(now.version).slice(0, 8)}`);
    const a = Object.keys(before.input?.properties ?? {}).join(',');
    const b = Object.keys(now.input.properties ?? {}).join(',');
    if (a !== b) diffs.push(`${slug}: 参数集变化 [${a}] → [${b}]`);
    const pa = JSON.stringify(before.pricing), pb = JSON.stringify(now.pricing);
    if (pa !== pb) diffs.push(`${slug}: 价格档变化`);
    for (const st of ['succeeded', 'failed']) { /* noop */ }
  }
  for (const slug of Object.keys(prev.models ?? {})) if (!models[slug]) diffs.push(`${slug}: 存档有但采集不到（可能下架）`);
  console.log(diffs.length ? `⚠️ 漂移 ${diffs.length} 项:\n  ` + diffs.join('\n  ') : '✅ 无漂移');
  process.exitCode = diffs.length ? 2 : 0;
} else {
  writeFileSync(outFile, JSON.stringify(payload, null, 1));
  console.log(`\n写出 ${outFile}（${Object.keys(models).length} 个模型）`);
}
