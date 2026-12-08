#!/usr/bin/env node
/**
 * fal 端点 schema + 目录价采集器（免 token）
 *
 * 原理：fal 模型页 `/models/<endpoint>/api` 内嵌 Next.js flight 数据，包含
 *   - appData.metadata.openapi：完整 OpenAPI（Input/Output schema，desc 不截断）
 *   - modes[]：同族端点列表（id / modelId / pricingInfoOverride 价格文本）
 * 仅需匿名 GET；不需要 FAL_KEY。生成/校验/记账才需要 token。
 *
 * 用法：
 *   node harvest-fal.mjs                     # 按 models.json 的 fal 端点全量采集 → reference/fal-endpoint-schemas.json
 *   node harvest-fal.mjs --check             # 漂移检查（path/required/params/价格文本变化）
 *   node harvest-fal.mjs --only nb21         # 只采一个模型别名
 *   node harvest-fal.mjs --out /tmp/x.json
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const MODELS = REG.models ?? REG.video_models ?? {};
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const DEFAULT_OUT = REG.video_models ? 'reference/endpoint-schemas.json' : 'reference/fal-endpoint-schemas.json';
const OUT = opt('--out', DEFAULT_OUT);
const ONLY = opt('--only');
const CHECK = argv.includes('--check');
const VERBOSE = argv.includes('-v');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function endpointsFromRegistry() {
  const out = [];
  for (const [alias, m] of Object.entries(MODELS)) {
    if (ONLY && alias !== ONLY) continue;
    const fal = m.channels?.fal ?? m.availability?.fal;
    if (!fal) continue;
    if (fal.ops) for (const [op, oc] of Object.entries(fal.ops)) if (oc.path) out.push({ alias, op, path: oc.path, key: `${alias}-${op}` });
    else {
      if (fal.endpoint) out.push({ alias, op: 't2i', path: fal.endpoint, key: `${alias}-t2i` });
      if (fal.edit_endpoint) out.push({ alias, op: 'edit', path: fal.edit_endpoint, key: `${alias}-edit` });
    }
  }
  return out;
}

function flightText(html) {
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m; const parts = [];
  while ((m = re.exec(html))) { try { parts.push(JSON.parse(m[1])); } catch {} }
  return parts.join('');
}
function balanced(text, startIdx, open = '{', close = '}') {
  let depth = 0;
  for (let i = startIdx; i < text.length; i++) {
    const c = text[i];
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return i; }
  }
  return -1;
}
function extractAppData(text) {
  const i = text.indexOf('"appData"');
  if (i < 0) return null;
  const start = text.indexOf('{', i);
  const end = balanced(text, start);
  if (end < 0) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}
function extractMode(text, path) {
  const i = text.indexOf('"modes":');
  if (i < 0) return null;
  const start = text.indexOf('[', i);
  const end = balanced(text, start, '[', ']');
  if (end < 0) return null;
  try {
    const modes = JSON.parse(text.slice(start, end + 1));
    return modes.find((x) => x.id === path) ?? null;
  } catch { return null; }
}
function normalizeOpenapi(openapi) {
  if (!openapi?.paths || !openapi.components?.schemas) return null;
  const post = openapi.paths['/']?.post ?? Object.values(openapi.paths)[0]?.post;
  const ref = post?.requestBody?.content?.['application/json']?.schema?.$ref;
  const inputName = ref ? ref.split('/').pop() : Object.keys(openapi.components.schemas).find((k) => /Input/.test(k));
  const input = openapi.components.schemas[inputName];
  if (!input) return null;
  const props = {};
  for (const [k, p] of Object.entries(input.properties ?? {})) {
    props[k] = {
      type: p.type ?? (p.anyOf ? 'anyOf' : undefined) ?? undefined,
      ...(p.enum ? { enum: p.enum } : {}),
      ...(p.default !== undefined ? { default: p.default } : {}),
      ...(p.format ? { format: p.format } : {}),
      ...(p.description || p.desc ? { desc: p.description ?? p.desc } : {}),
      ...(p.items?.format ? { item_format: p.items.format } : {}),
      ...(p['x-fal-order-properties'] ? { order: p['x-fal-order-properties'] } : {}),
    };
  }
  const outName = Object.keys(openapi.components.schemas).find((k) => /Output/.test(k));
  return { inputSchema: inputName, required: input.required ?? [], properties: props, output_schema: outName ?? null };
}

async function fetchPage(path) {
  const url = `https://fal.ai/models/${path}/api`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'forge-harvest/1.0' } });
      if (r.status === 404) return { error: 'HTTP 404', page_url: url };
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const text = flightText(html);
      const app = extractAppData(text);
      const mode = extractMode(text, path);
      const norm = app ? normalizeOpenapi(app.metadata?.openapi) : null;
      if (!norm) return { error: 'no embedded openapi', page_url: url };
      return {
        ...norm,
        pricing_text: mode?.pricingInfoOverride ?? null,
        model_id: mode?.modelId ?? null,
        reviewed_at: app?.metadata?.reviewedAt ?? mode?.date ?? null,
        page_url: url,
      };
    } catch (e) {
      if (attempt === 2) return { error: e.message, page_url: url };
      await sleep(1000);
    }
  }
}

const targets = endpointsFromRegistry();
console.log(`采集 ${targets.length} 个 fal 端点（免 token）…`);
const archive = {};
for (const t of targets) {
  archive[t.key] = { path: t.path, alias: t.alias, op: t.op, ...(await fetchPage(t.path)), harvested_at: new Date().toISOString() };
  const e = archive[t.key];
  console.log(`${e.error ? '✗' : '✓'} ${t.key}  ${t.path}${e.error ? '  ' + e.error : `  (${Object.keys(e.properties).length} params${e.pricing_text ? ', 价格文本' : ''})`}`);
  await sleep(150);
}
const payload = archive; // 保持与既有存档同构（扁平 key → entry）

if (CHECK) {
  const prevPath = join(ROOT, OUT);
  if (!existsSync(prevPath)) { console.error(`✗ 存档不存在：${OUT}`); process.exit(2); }
  const prev = JSON.parse(readFileSync(prevPath, 'utf8'));
  const prevEndpoints = prev.endpoints ?? prev;
  const diffs = [];
  for (const [k, now] of Object.entries(archive)) {
    const before = prevEndpoints[k];
    if (!before) { diffs.push(`${k}: 新增（存档没有）`); continue; }
    if (now.error) { diffs.push(`${k}: 采集失败 ${now.error}`); continue; }
    const a = Object.keys(before.properties ?? {}).join(','), b = Object.keys(now.properties).join(',');
    if (a !== b) diffs.push(`${k}: 参数集变化 [${a}] → [${b}]`);
    if (JSON.stringify(before.required) !== JSON.stringify(now.required)) diffs.push(`${k}: required 变化 ${JSON.stringify(before.required)} → ${JSON.stringify(now.required)}`);
    if ((before.pricing_text ?? '') !== (now.pricing_text ?? '')) diffs.push(`${k}: 价格文本变化`);
  }
  for (const k of Object.keys(prevEndpoints)) if (!archive[k]) diffs.push(`${k}: 存档有但采集不到（端点可能下架）`);
  console.log(diffs.length ? `⚠️ 漂移 ${diffs.length} 项:\n  ` + diffs.join('\n  ') : '✅ 无漂移');
  process.exit(diffs.length ? 2 : 0);
} else {
  writeFileSync(join(ROOT, OUT), JSON.stringify(payload, null, 1));
  console.log(`\n写出 ${OUT}（${Object.keys(archive).length} 端点）`);
}
