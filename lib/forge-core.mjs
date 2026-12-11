#!/usr/bin/env node
/**
 * forge-core — forge 家族的零依赖共享层
 *
 * 内容：
 *  - createFal / createReplicate：通道传输（提交/轮询/取消/恢复/上传），错误带 phase/status/retryable
 *  - 价格：目录价文本解析（按秒/按张/促销反推/token/质量×分辨率二维）、档位匹配与估价
 *  - 采集：fal 模型页内嵌 OpenAPI + pricingInfoOverride；Replicate 公开页 schema + billingConfig
 *  - 注册表同步：把采集结果写回 registry（params/required/schema 状态/价格）
 *  - 校验：registry ↔ schema 一致性（含价格档合法性）
 *
 * 设计约束：零依赖、Node >= 18、单文件（便于 vendoring 到各 skill 的 lib/ 下）。
 * 通道返回统一形状：{ task_id, urls, metrics?, raw }，由各 skill 映射成 images[] / video_url。
 */
import { readFileSync } from 'node:fs';

export const VERSION = '1.1.0';
export const HARVESTED_AT = () => new Date().toISOString();

// ============================== utils ==============================
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const safeJson = (t) => { try { return JSON.parse(t); } catch { return null; } };
export function httpError(msg, status, phase) {
  const e = new Error(msg);
  e.status = status; e.phase = phase;
  e.retryable = phase === 'submit' && (status === 0 || status === 401 || status === 402 || status === 403 || status === 404 || status === 429 || status >= 500);
  return e;
}
function readableDetail(j, text, max = 500) {
  const d = j?.detail;
  if (Array.isArray(d)) return d.map((x) => `- [${(x.loc || []).join('.')}] ${x.msg}${x.ctx?.expected ? `（应为 ${x.ctx.expected}）` : ''}`).join('\n');
  if (typeof d === 'string') return d;
  if (d) return JSON.stringify(d);
  return String(text ?? '').slice(0, max);
}

// ============================== fal 传输 ==============================
export function parseFalUrls(out) {
  const urls = [];
  if (Array.isArray(out?.images)) for (const i of out.images) { const u = typeof i === 'string' ? i : i?.url; if (u) urls.push(u); }
  if (typeof out?.video_url === 'string') urls.push(out.video_url);
  if (out?.video?.url) urls.push(out.video.url);
  if (Array.isArray(out?.videos)) for (const v of out.videos) { const u = typeof v === 'string' ? v : v?.url; if (u) urls.push(u); }
  if (typeof out?.url === 'string') urls.push(out.url);
  return [...new Set(urls)];
}

/** fal 部分模型在输出里带 usage.cost（token 计费的真实扣费，USD）；没有则返回 null */
export function falActualCost(out) {
  const c = out?.usage?.cost ?? out?.usage?.total_cost ?? out?.cost;
  return Number.isFinite(Number(c)) ? Number(c) : null;
}

/**
 * 零成本鉴权探测（不提交任务、不产生费用）。
 *   probeFalAuth:    GET <endpoint>/requests/<fake>/status → 401=key 无效；404=key 有效
 *   probeReplicateAuth: GET /v1/account → 200=有效（返回 username）；401=无效
 * 两者都只读，可在批量生成前先跑，避免跑到一半才发现 401（该场景见各仓 live-verified 的 failover 演练）。
 */
export async function probeFalAuth({ apiKey, endpoint = 'google/nano-banana-2.1', base = 'https://queue.fal.run', timeoutMs = 15_000 } = {}) {
  if (!apiKey) return { ok: false, provider: 'fal', reason: 'missing_key', detail: '未配置 FAL_KEY' };
  const fake = '00000000-0000-0000-0000-000000000000';
  const res = await fetch(`${base.replace(/\/$/, '')}/${endpoint}/requests/${fake}/status`, {
    headers: { Authorization: `Key ${apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401 || res.status === 403) return { ok: false, provider: 'fal', status: res.status, reason: 'invalid_key', detail: safeJson(await res.text().catch(() => ''))?.detail ?? '' };
  // 404 / 422 / 200 都说明鉴权通过（只是 id 不存在）
  return { ok: true, provider: 'fal', status: res.status, detail: 'key 有效（探测未提交任务）' };
}

export async function probeReplicateAuth({ apiKey, timeoutMs = 15_000 } = {}) {
  if (!apiKey) return { ok: false, provider: 'replicate', reason: 'missing_key', detail: '未配置 REPLICATE_API_TOKEN' };
  const res = await fetch('https://api.replicate.com/v1/account', {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = safeJson(await res.text().catch(() => ''));
  if (res.status !== 200) return { ok: false, provider: 'replicate', status: res.status, reason: res.status === 401 ? 'invalid_key' : 'error', detail: body?.detail ?? '' };
  return { ok: true, provider: 'replicate', status: 200, username: body?.username ?? null, detail: `账号 ${body?.username ?? '?'}` };
}

export function createFal({ base = 'https://queue.fal.run', pollIntervalMs = 5000 } = {}) {
  async function pollUntilDone({ status_url, response_url, apiKey, timeoutMs, onLog }) {
    const deadline = Date.now() + timeoutMs;
    let st = null;
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs);
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await fetch(status_url, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(15000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          st = await r.json();
          break;
        } catch (e) {
          if (attempt >= 3) { const ee = httpError(`轮询连续失败 3 次：${e.message}`, 0, 'poll'); ee.retryable = false; throw ee; }
          onLog(`⚠️ 轮询瞬时错误（${attempt}/3）: ${e.message}，${pollIntervalMs / 1000}s 后重试`);
          await sleep(pollIntervalMs);
        }
      }
      if (st.status === 'COMPLETED') break;
      onLog(`… ${st.status}${st.queue_position != null ? `（队列第 ${st.queue_position} 位）` : ''}`);
    }
    if (!st || st.status !== 'COMPLETED') { const e = httpError(`轮询超时（${Math.round(timeoutMs / 1000)}s）`, 0, 'poll'); e.retryable = false; throw e; }
    const rr = await fetch(response_url, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(30000) });
    const rt = await rr.text();
    if (!rr.ok) {
      const e = httpError(`fal 任务失败 HTTP ${rr.status}\n${readableDetail(safeJson(rt), rt)}`, rr.status, 'poll');
      e.retryable = false;
      if (rr.status === 422) e.validation = true;
      throw e;
    }
    return safeJson(rt);
  }

  async function generate({ endpoint, body, apiKey, timeoutMs = 600_000, onLog = () => {} }) {
    const res = await fetch(`${base}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    const submit = safeJson(text);
    if (!res.ok) throw httpError(`fal 提交 HTTP ${res.status}\n${readableDetail(submit, text)}`, res.status, 'submit');
    const { request_id, status_url, response_url } = submit ?? {};
    if (!request_id || !status_url || !response_url) throw new Error(`fal 提交响应缺字段: ${text.slice(0, 300)}`);
    onLog(`request_id=${request_id}，每 ${pollIntervalMs / 1000}s 轮询…`);
    const out = await pollUntilDone({ status_url, response_url, apiKey, timeoutMs, onLog });
    const urls = parseFalUrls(out);
    if (!urls.length) throw new Error(`fal 响应无可用文件 URL: ${JSON.stringify(out).slice(0, 300)}`);
    return { task_id: request_id, urls, actual_cost_usd: falActualCost(out), raw: out };
  }

  async function resume({ request_id, endpoint, apiKey, timeoutMs = 600_000, onLog = () => {} }) {
    const ns = endpoint.split('/').slice(0, 2).join('/');
    const b = `${base}/${ns}/requests/${encodeURIComponent(request_id)}`;
    onLog(`♻️ 重取 fal request ${request_id}`);
    const s = await fetch(`${b}/status`, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(15000) });
    if (s.status === 404) throw new Error(`request 不存在：${request_id}`);
    if (!s.ok) throw new Error(`fal 状态查询 HTTP ${s.status}`);
    const out = await pollUntilDone({ status_url: `${b}/status`, response_url: b, apiKey, timeoutMs, onLog });
    const urls = parseFalUrls(out);
    if (!urls.length) throw new Error(`fal 响应无可用文件 URL: ${JSON.stringify(out).slice(0, 300)}`);
    return { task_id: request_id, urls, actual_cost_usd: falActualCost(out), raw: out };
  }

  async function cancel({ request_id, endpoint, apiKey }) {
    const ns = endpoint.split('/').slice(0, 2).join('/');
    const r = await fetch(`${base}/${ns}/requests/${encodeURIComponent(request_id)}/cancel`, { method: 'PUT', headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    if (r.status === 404) throw new Error(`request 不存在：${request_id}`);
    if (r.status === 400 && /ALREADY_COMPLETED/i.test(text)) return { already_completed: true, status: r.status };
    if (!r.ok) throw new Error(`fal 取消失败 HTTP ${r.status}: ${text.slice(0, 300)}`);
    return { already_completed: false, status: r.status, body: safeJson(text) };
  }

  return { generate, resume, cancel };
}

// ============================== Replicate 传输 ==============================
export function parseReplicateOutput(out) {
  const urls = [];
  if (typeof out === 'string') urls.push(out);
  else if (Array.isArray(out)) for (const x of out) { const u = typeof x === 'string' ? x : x?.url; if (u) urls.push(u); }
  else if (out?.url) urls.push(out.url);
  else if (Array.isArray(out?.images)) for (const i of out.images) { const u = typeof i === 'string' ? i : i?.url; if (u) urls.push(u); }
  else if (out?.video?.url) urls.push(out.video.url);
  return [...new Set(urls)];
}

export function createReplicate({ base = 'https://api.replicate.com/v1' } = {}) {
  async function getPrediction(id, apiKey) {
    const r = await fetch(`${base}/predictions/${id}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw httpError(`Replicate 轮询 HTTP ${r.status}`, r.status, 'poll');
    return r.json();
  }

  async function pollUntilDone(pred, apiKey, timeoutMs, onLog) {
    const deadline = Date.now() + timeoutMs;
    let tries = 0;
    while (!['succeeded', 'failed', 'canceled'].includes(pred.status)) {
      if (Date.now() > deadline) { const e = httpError(`Replicate 轮询超时（${timeoutMs / 1000}s），prediction ${pred.id}（可用 --resume 重取）`, 0, 'poll'); e.retryable = false; throw e; }
      await sleep(Math.min(3000, 1000 + tries * 500));
      try { pred = await getPrediction(pred.id, apiKey); }
      catch (e) { if (++tries >= 3) throw e; onLog(`⚠️ 轮询瞬时错误（${tries}/3）: ${e.message}`); }
    }
    return pred;
  }

  function finalize(pred) {
    if (pred.status !== 'succeeded') throw new Error(`Replicate 预测 ${pred.status}: ${(pred.error || '无错误详情').toString().slice(0, 400)}`);
    const urls = parseReplicateOutput(pred.output);
    if (!urls.length) throw new Error(`Replicate output 无可用文件 URL（可能已过期 1h）: ${JSON.stringify(pred.output).slice(0, 300)}`);
    return { task_id: pred.id, urls, metrics: pred.metrics, raw: pred };
  }

  async function generate({ slug, official = true, version, input, apiKey, timeoutMs = 600_000, onLog = () => {} }) {
    if (!apiKey) throw new Error('未找到 REPLICATE_API_TOKEN');
    const url = official ? `${base}/models/${slug}/predictions` : `${base}/predictions`;
    const body = official ? { input } : { version, input };
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Prefer: 'wait=60' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
    });
    const text = await r.text();
    const j = safeJson(text);
    if (!r.ok) {
      const hint = r.status === 413 ? '（payload too large：大文件改用 --upload 或公网 URL；413 不重试/不切通道）' : '';
      throw httpError(`Replicate 创建预测 HTTP ${r.status}${hint}: ${readableDetail(j, text)}`, r.status, 'submit');
    }
    let pred = j;
    onLog(`prediction_id=${pred.id}（${pred.status}）`);
    pred = await pollUntilDone(pred, apiKey, timeoutMs, onLog);
    return finalize(pred);
  }

  async function resume({ prediction_id, apiKey, timeoutMs = 600_000, onLog = () => {} }) {
    let pred = await getPrediction(prediction_id, apiKey);
    if (!['succeeded', 'failed', 'canceled'].includes(pred.status)) pred = await pollUntilDone(pred, apiKey, timeoutMs, onLog);
    return finalize(pred);
  }

  async function cancel(prediction_id, apiKey) {
    const r = await fetch(`${base}/predictions/${encodeURIComponent(prediction_id)}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` } });
    const text = await r.text();
    if (r.status === 404) throw new Error(`prediction 不存在：${prediction_id}`);
    if (r.status === 400 && /already (canceled|completed|finished)/i.test(text)) return { already_completed: true, status: r.status };
    if (!r.ok) throw new Error(`Replicate 取消失败 HTTP ${r.status}: ${text.slice(0, 300)}`);
    return { already_completed: false, status: r.status, body: safeJson(text) };
  }

  /** 上传本地文件到 Files API（响应形态防御式解析；失败返回 null，由调用方回退 data URI） */
  async function uploadFile({ path, buffer, mime = 'application/octet-stream', filename, apiKey }) {
    try {
      const buf = buffer ?? readFileSync(path);
      const name = filename ?? String(path ?? 'file').split('/').pop();
      const form = new FormData();
      form.append('content', new Blob([buf], { type: mime }), name);
      form.append('metadata', new Blob([JSON.stringify({})], { type: 'application/json' }));
      const r = await fetch(`${base}/files`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.timeout(120000) });
      if (!r.ok) return null;
      const j = await r.json();
      return j?.urls?.get ?? j?.url ?? null;
    } catch { return null; }
  }

  return { generate, resume, cancel, uploadFile };
}

// ============================== 价格解析 ==============================
export function canonicalRes(r) { return String(r).toLowerCase(); }

export function parsePerSecond(text) {
  let clean = String(text).replace(/\*\*/g, '').replace(/\n/g, ' ').replace(/\s+/g, ' ');
  const RES = '(360p|480p|480P|720p|768p|768P|1080p|1080P|2K|4K)';
  const first = new Map();
  const fwd = new RegExp(`\\$([0-9]+(?:\\.[0-9]+)?)[^$;]{0,3}(?:per second (?:of (?:generated )?video )?)?(?:at|for)?\\s*${RES}`, 'gi');
  for (const m of clean.matchAll(fwd)) { const res = canonicalRes(m[2]); const usd = Number(m[1]); if (usd > 0 && !first.has(res)) first.set(res, usd); }
  const back = new RegExp(`${RES}[^$;.]{0,60}\\$([0-9]+(?:\\.[0-9]+)?)`, 'gi');
  for (const m of clean.matchAll(back)) { const res = canonicalRes(m[1]); const usd = Number(m[2]); if (usd > 0 && !first.has(res)) first.set(res, usd); }
  const out = [...first.entries()].filter(([res, usd]) => !clean.includes(`$${usd} per 1,000`) && !clean.includes(`$${usd} per 1000`));
  return out.length >= 1 ? out.map(([res, usd]) => ({ res, usd })) : null;
}

export function parseImageGrid(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\n/g, ' ');
  const resRe = /(?:for|at)\s*(1K|2K|4K)\b/gi;
  const marks = []; let m;
  while ((m = resRe.exec(clean))) marks.push({ idx: m.index, end: resRe.lastIndex, res: m[1] });
  if (!marks.length) return null;
  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const seg = clean.slice(i === 0 ? 0 : marks[i - 1].end, marks[i].idx);
    for (const q of seg.matchAll(/\$([0-9]+(?:\.[0-9]+)?) ?\(([a-z]+)\)/gi)) out.push({ criteria: { quality: q[2].toLowerCase(), resolution: marks[i].res }, usd: Number(q[1]) });
  }
  return out.length >= 2 ? out : null;
}

export function parsePerImage(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\s+/g, ' ');
  const m = clean.match(/\$([0-9]+(?:\.[0-9]+)?)\s*(?:per|\/) (?:output )?image/i);
  if (m) return { usd: Number(m[1]) };
  const q = [...clean.matchAll(/\$([0-9.]+) ?\(([a-z]+)\)/gi)].map((x) => ({ usd: Number(x[1]), quality: x[2] }));
  if (q.length >= 2) return { tiers: q };
  return null;
}

export function promoInfo(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\s+/g, ' ');
  const through = clean.match(/Through ([A-Z][a-z]+ [0-9]{1,2}, [0-9]{4})/i);
  const pct = clean.match(/([0-9]{1,2})% (?:off|promotional discount)/i) ?? clean.match(/the ([0-9]{1,2})% promotional/i);
  if (!through || !pct) return null;
  return { endsAt: new Date(through[1]), pct: Number(pct[1]) };
}
export const isTokenPricing = (text) => /tokens? ?\(per 1M\)|token consumption|per 1M tokens|input tokens|output tokens/i.test(String(text));

/** 依据目录价文本 + 旧价格，得到新的 price 对象（kind/tiers/notes/confidence） */
export function calibrateModelPrice(texts, oldPrice) {
  const tokenText = texts.find(isTokenPricing);
  if (tokenText) return { price: { ...oldPrice, pricing_text: tokenText, confidence: 'low', note: 'token 计费：目录未给按张/按秒价，估价仅作历史参考，实扣以账单为准' }, source: 'token' };
  const gridText = texts.find((t) => { const c = String(t).replace(/\*\*/g, ''); return /\$[0-9.]+ ?\((?:low|medium|high|xhigh|max)\)/i.test(c) && /(1K|2K|4K)/i.test(c); });
  if (gridText) { const grid = parseImageGrid(gridText); if (grid) return { price: { kind: 'per_image', tiers: grid, pricing_text: gridText, confidence: 'high' }, source: 'catalog' }; }
  const cleanTexts = texts.filter((t) => !promoInfo(t));
  const candidate = cleanTexts.find((t) => parsePerSecond(t)) ?? texts.find((t) => parsePerSecond(t));
  const promo = candidate ? promoInfo(candidate) : null;
  let pairs = candidate ? parsePerSecond(candidate) : null;
  if (pairs) {
    let promoApplied = false;
    if (promo && promo.endsAt.getTime() < Date.now()) {
      pairs = pairs.map((p) => ({ res: p.res, usd: Math.round((p.usd / (1 - promo.pct / 100)) * 10000) / 10000 }));
      promoApplied = true;
    }
    return { price: { kind: 'per_second', tiers: pairs.map((p) => ({ criteria: { resolution: p.res }, usd: p.usd })), pricing_text: candidate, confidence: promoApplied ? 'medium' : 'high', ...(promoApplied ? { note: `目录促销（${promo.pct}% off）已于 ${promo.endsAt.toISOString().slice(0, 10)} 到期，已反推全价` } : {}) }, source: 'catalog' };
  }
  const img = texts.map(parsePerImage).find(Boolean);
  if (img) return { price: { kind: 'per_image', tiers: img.tiers ? img.tiers.map((q) => ({ criteria: { quality: q.quality }, usd: q.usd })) : [{ criteria: {}, usd: img.usd }], pricing_text: texts.find(parsePerImage), confidence: 'high' }, source: 'catalog' };
  return { price: { ...oldPrice, pricing_text: texts[0] ?? oldPrice?.pricing_text, confidence: 'low', note: '目录价文本无法自动解析，需人工校准' }, source: 'unparsed' };
}

const matchVal = (crit, v) => String(crit).toLowerCase() === String(v ?? '').toLowerCase();
/** 估算：per_image 支持 criteria/multipliers；per_second 支持 duration/videoIn */
export function estimateUsd(price, params, spec = {}, { n = 1, duration = null, videoIn = false } = {}) {
  if (!price) return null;
  const eff = (k) => (k === 'video_in' ? videoIn : (params[k] ?? spec[k]?.default));
  let usd = null, best = -1;
  for (const tier of price.tiers ?? []) {
    const crit = tier.criteria ?? {}; const ks = Object.keys(crit);
    if (ks.every((k) => matchVal(crit[k], eff(k)))) { if (ks.length > best) { usd = tier.usd; best = ks.length; } }
  }
  if (usd == null) usd = price.base ?? Math.min(...(price.tiers ?? []).map((t) => t.usd ?? 0));
  for (const [k, map] of Object.entries(price.multipliers ?? {})) {
    const v = String(eff(k) ?? '').toLowerCase();
    const hit = Object.entries(map).find(([kk]) => kk.toLowerCase() === v);
    if (hit) usd *= hit[1];
  }
  if (!Number.isFinite(usd)) return null;
  let d = duration;
  if (price.kind === 'per_second') { const raw = Number(duration ?? params.duration ?? 5); d = Number.isFinite(raw) && raw > 0 ? raw : 5; }
  return Math.round(usd * n * (price.kind === 'per_second' ? d : 1) * 1000) / 1000;
}

// ============================== fal 采集（公开页，免 token） ==============================
function flightText(html) {
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m; const parts = [];
  while ((m = re.exec(html))) { try { parts.push(JSON.parse(m[1])); } catch {} }
  return parts.join('');
}
function balanced(text, startIdx, open = '{', close = '}') {
  let depth = 0;
  for (let i = startIdx; i < text.length; i++) { const c = text[i]; if (c === open) depth++; else if (c === close) { depth--; if (depth === 0) return i; } }
  return -1;
}
function extractAppData(text) {
  const i = text.indexOf('"appData"'); if (i < 0) return null;
  const start = text.indexOf('{', i); const end = balanced(text, start); if (end < 0) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}
function extractMode(text, path) {
  const i = text.indexOf('"modes":'); if (i < 0) return null;
  const start = text.indexOf('[', i); const end = balanced(text, start, '[', ']'); if (end < 0) return null;
  try { return JSON.parse(text.slice(start, end + 1)).find((x) => x.id === path) ?? null; } catch { return null; }
}
export function normalizeOpenapi(openapi) {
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
  return { inputSchema: inputName, required: input.required ?? [], properties: props };
}
export async function harvestFalEndpoint({ path, fetchImpl = fetch } = {}) {
  const url = `https://fal.ai/models/${path}/api`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetchImpl(url, { headers: { 'user-agent': 'forge-core-harvest/1.0' } });
      if (r.status === 404) return { error: 'HTTP 404', page_url: url };
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = flightText(await r.text());
      const app = extractAppData(text);
      const mode = extractMode(text, path);
      const norm = app ? normalizeOpenapi(app.metadata?.openapi) : null;
      if (!norm) return { error: 'no embedded openapi', page_url: url };
      return { ...norm, pricing_text: mode?.pricingInfoOverride ?? null, model_id: mode?.modelId ?? null, reviewed_at: app?.metadata?.reviewedAt ?? mode?.date ?? null, page_url: url };
    } catch (e) {
      if (attempt === 2) return { error: e.message, page_url: url };
      await sleep(1000);
    }
  }
}
export async function harvestFal({ targets, delayMs = 150, fetchImpl = fetch, onProgress = () => {} }) {
  const archive = {};
  for (const t of targets) {
    archive[t.key] = { path: t.path, alias: t.alias, op: t.op, ...(await harvestFalEndpoint({ path: t.path, fetchImpl })), harvested_at: HARVESTED_AT() };
    onProgress(t, archive[t.key]);
    if (delayMs) await sleep(delayMs);
  }
  return archive;
}

// ============================== Replicate 采集（公开页，免 token） ==============================
function repJsonBlobs(html) {
  const out = []; const re = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) { const t = m[1].trim(); if (!t.startsWith('{')) continue; try { out.push(JSON.parse(t)); } catch {} }
  return out;
}
function repPickVersion(blobs) {
  for (const b of blobs) if (b?.version && (b.version._extras?.dereferenced_openapi_schema || b.version.openapi_schema)) return b.version;
  for (const b of blobs) if (b?.openapi_schema) return b;
  return null;
}
export function normalizeReplicateSchema(schema) {
  const inp = schema?.components?.schemas?.Input ?? schema?.paths?.['/predictions']?.post?.requests?.['application/json']?.schema?.properties?.input;
  const outSchema = schema?.components?.schemas?.Output;
  return {
    required: inp?.required ?? [],
    properties: Object.fromEntries(Object.entries(inp?.properties ?? {}).map(([k, p]) => [k, {
      type: p.type ?? (p.anyOf ? 'anyOf' : undefined),
      format: p.format, enum: p.enum, default: p.default, title: p.title, desc: p.description, x_order: p['x-order'],
    }])),
    output: outSchema ? { type: outSchema.type, properties: outSchema.properties ?? null, anyOf: outSchema.anyOf ?? null } : null,
  };
}
export async function harvestReplicateSlug({ slug, fetchImpl = fetch } = {}) {
  const url = `https://replicate.com/${slug}`;
  const r = await fetchImpl(url, { headers: { 'user-agent': 'forge-core-harvest/1.0' } });
  if (!r.ok) return { error: `HTTP ${r.status}`, page_url: url };
  const html = await r.text();
  const blobs = repJsonBlobs(html);
  const version = repPickVersion(blobs);
  if (!version) return { error: 'no embedded schema', page_url: url };
  const schema = version._extras?.dereferenced_openapi_schema ?? version.openapi_schema;
  const pricing = (() => { for (const b of blobs) if (b?.billingConfig) return b.billingConfig.current_tiers ?? null; return null; })();
  return { official: /Official models are always on/.test(html), version: version.id ?? null, version_created_at: version.created_at ?? null, input: normalizeReplicateSchema(schema), pricing, page_url: url };
}

// ============================== registry 同步 ==============================
export function syncFalRegistry(REG, ARCHIVE, { modelsKey = null } = {}) {
  const key = modelsKey ?? (REG.models ? 'models' : 'video_models');
  const MODELS = REG[key];
  const findEntry = (path) => Object.values(ARCHIVE).find((e) => e.path === path);
  let ops = 0;
  for (const m of Object.values(MODELS)) {
    const fal = m.channels?.fal; if (!fal?.ops) continue;
    const texts = [];
    for (const [, oc] of Object.entries(fal.ops)) {
      const e = findEntry(oc.path);
      if (!e || e.error) { oc.schema = { status: 'missing', source: 'fal-model-api', note: e?.error ?? '未采集到' }; continue; }
      const inputFields = Object.values(oc.inputs ?? {}).map((x) => x.field);
      const params = {};
      for (const [k, p] of Object.entries(e.properties ?? {})) {
        if (inputFields.includes(k)) continue;
        params[k] = { ...p, ...(e.required?.includes(k) ? { required: true } : {}) };
      }
      oc.params = params;
      oc.schema = { status: 'archived', source: 'fal-model-api', path: e.path, required: e.required ?? [], harvested_at: e.harvested_at };
      if (e.pricing_text) texts.push(e.pricing_text);
      ops++;
    }
    const calibration = calibrateModelPrice(texts, fal.price);
    const resEnums = new Set();
    for (const oc of Object.values(fal.ops)) { const en = oc.params?.resolution?.enum; if (Array.isArray(en)) en.forEach((v) => resEnums.add(canonicalRes(v))); }
    if (resEnums.size && calibration.price.tiers) {
      const pruned = calibration.price.tiers.filter((t) => t.criteria?.resolution == null || resEnums.has(canonicalRes(t.criteria.resolution)));
      if (pruned.length) calibration.price.tiers = pruned;
    }
    fal.price = { ...calibration.price, verified_at: HARVESTED_AT().slice(0, 10), source: calibration.source };
  }
  REG._fal_harvested_at = HARVESTED_AT();
  return { reg: REG, ops };
}

// ============================== 校验助手 ==============================
export function checkRegistryAgainstSchemas({ REG, FAL, REP, modelsKey = null, label = '' }) {
  const key = modelsKey ?? (REG.models ? 'models' : 'video_models');
  const fails = [], notes = [];
  let checked = 0;
  for (const [alias, m] of Object.entries(REG[key])) {
    for (const [ch, cfg] of Object.entries(m.channels ?? {})) {
      if (!cfg.ops) continue;
      for (const [op, oc] of Object.entries(cfg.ops)) {
        const inputFields = Object.values(oc.inputs ?? {}).map((x) => x.field);
        checked++;
        if (ch === 'fal') {
          if (oc.schema?.status !== 'archived') continue;
          const e = Object.values(FAL).find((x) => x.path === (oc.schema.path ?? oc.path));
          if (!e) { fails.push(`${alias}/fal/${op}: 存档找不到 ${oc.schema.path ?? oc.path}`); continue; }
          for (const k of Object.keys(oc.params ?? {})) if (!(k in (e.properties ?? {}))) fails.push(`${alias}/fal/${op}: 参数 ${k} 不在 schema`);
          for (const k of e.required ?? []) if (!inputFields.includes(k) && !(k in (oc.params ?? {}))) fails.push(`${alias}/fal/${op}: 必填 ${k} 未覆盖`);
        } else if (ch === 'replicate' && oc.slug) {
          const rm = REP[oc.slug];
          if (!rm || rm.error) { fails.push(`${alias}/replicate/${op}: 采集缺失 ${oc.slug}`); continue; }
          for (const k of Object.keys(oc.params ?? {})) if (!(k in rm.input.properties)) fails.push(`${alias}/replicate/${op}: 参数 ${k} 不在采集 schema`);
          for (const k of rm.input.required ?? []) if (!inputFields.includes(k) && !(k in (oc.params ?? {}))) fails.push(`${alias}/replicate/${op}: 必填 ${k} 未覆盖`);
        }
        for (const t of cfg.price?.tiers ?? []) if (!Number.isFinite(t.usd)) fails.push(`${alias}/${ch}/${op}: 价格档非法 ${JSON.stringify(t)}`);
      }
    }
  }
  if (label) notes.unshift(`[${label}]`);
  return { fails, notes, checked };
}
