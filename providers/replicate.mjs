#!/usr/bin/env node
/**
 * Replicate provider — 异步预测式 API（v2，一等通道，2026-11-26 重构）
 *
 * 契约：
 *   generate({ slug, official, input, apiKey, onLog, timeoutMs, preferWait }) → { images:[{url}], prediction_id, raw }
 *   resume({ prediction_id, apiKey, onLog, timeoutMs })
 *   resolveToken() / authHint()
 *
 * 要点（对照官方 HTTP API）：
 *  - 鉴权 Bearer；official 模型用 `POST /v1/models/<owner>/<name>/predictions`，社区模型需 version（走 `/v1/predictions` + version）
 *  - `Prefer: wait=60` 减少轮询；最长等待 60s，超时转 GET 轮询
 *  - 429 限流（创建 600/min）→ Retry-After/detail 退避；5xx 重试 3 次
 *  - 输出 1 小时后被清理（data_removed）→ CLI 必须立即下载
 *  - 文件输入：>256KB 官方建议用 URL；本 provider 在 --upload 时尝试 Files API，失败回退 data URI
 *  - 取消：POST /v1/predictions/{id}/cancel（CLI --cancel 直接调用本模块 cancel()）
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://api.replicate.com/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeJson = (t) => { try { return JSON.parse(t); } catch { return null; } };

export function resolveToken() {
  if (process.env.REPLICATE_API_TOKEN) return process.env.REPLICATE_API_TOKEN;
  const f = join(dirname(fileURLToPath(import.meta.url)), 'token.txt');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim().split(/\r?\n/)[0].trim() || null;
  return null;
}
export function authHint() {
  return 'REPLICATE_API_TOKEN（https://replicate.com/account/api-tokens），或 providers/token.txt';
}

const httpError = (msg, status, phase) => { const e = new Error(msg); e.status = status; e.phase = phase; e.retryable = phase === 'submit' && (status === 0 || status === 401 || status === 402 || status === 403 || status === 404 || status === 429 || status >= 500); return e; };

async function createPrediction({ slug, official, version, input, apiKey }) {
  const url = official ? `${BASE}/models/${slug}/predictions` : `${BASE}/predictions`;
  const body = official ? { input } : { version, input };
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Prefer: 'wait=60' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });
  const text = await r.text();
  const j = safeJson(text);
  if (!r.ok) {
    const detail = j?.detail ? (typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)) : text.slice(0, 500);
    const hint = r.status === 413 ? '（payload too large：大文件改用 --upload 或公网 URL；413 不会重试/切通道）' : '';
    throw httpError(`Replicate 创建预测 HTTP ${r.status}${hint}: ${detail}`, r.status, 'submit');
  }
  return j;
}

async function getPrediction(id, apiKey) {
  const r = await fetch(`${BASE}/predictions/${id}`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw httpError(`Replicate 轮询 HTTP ${r.status}`, r.status, 'poll');
  return r.json();
}

async function pollUntilDone(pred, apiKey, timeoutMs, onLog) {
  const deadline = Date.now() + timeoutMs;
  let tries = 0;
  while (!['succeeded', 'failed', 'canceled'].includes(pred.status)) {
    if (Date.now() > deadline) throw httpError(`Replicate 轮询超时（${timeoutMs / 1000}s），prediction ${pred.id}（可用 --resume 重取）`, 0, 'poll');
    await sleep(Math.min(3000, 1000 + tries * 500));
    try {
      pred = await getPrediction(pred.id, apiKey);
    } catch (e) {
      if (++tries >= 3) throw e; // 429/5xx 让上层重试或 resume
      onLog(`⚠️ 轮询瞬时错误（${tries}/3）: ${e.message}`);
    }
  }
  return pred;
}

export function parseOutput(out) {
  const urls = typeof out === 'string' ? [out]
    : Array.isArray(out) ? out.map((x) => (typeof x === 'string' ? x : x?.url)).filter(Boolean)
    : out?.url ? [out.url] : out?.images ? out.images.map((x) => (typeof x === 'string' ? x : x?.url)).filter(Boolean) : [];
  return urls;
}

export async function generate({ slug, official = true, version, input, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  if (!apiKey) throw new Error(`未找到 REPLICATE_API_TOKEN。配置：${authHint()}`);
  let pred = await createPrediction({ slug, official, version, input, apiKey });
  onLog(`prediction_id=${pred.id}（${pred.status}）`);
  pred = await pollUntilDone(pred, apiKey, timeoutMs, onLog);
  if (pred.status !== 'succeeded') throw new Error(`Replicate 预测 ${pred.status}: ${(pred.error || '无错误详情').toString().slice(0, 400)}`);
  const urls = parseOutput(pred.output);
  if (!urls.length) throw new Error(`Replicate output 无可用文件 URL: ${JSON.stringify(pred.output).slice(0, 300)}`);
  return { images: urls.map((u) => ({ url: u })), prediction_id: pred.id, metrics: pred.metrics, raw: pred };
}

export async function resume({ prediction_id, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  let pred = await getPrediction(prediction_id, apiKey);
  if (!['succeeded', 'failed', 'canceled'].includes(pred.status)) pred = await pollUntilDone(pred, apiKey, timeoutMs, onLog);
  if (pred.status !== 'succeeded') throw new Error(`Replicate 预测 ${pred.status}: ${(pred.error || '无错误详情').toString().slice(0, 400)}`);
  const urls = parseOutput(pred.output);
  if (!urls.length) throw new Error(`Replicate output 无可用文件 URL（可能已过期 1h）`);
  return { images: urls.map((u) => ({ url: u })), prediction_id: pred.id, raw: pred };
}

export async function cancel(prediction_id, apiKey) {
  const r = await fetch(`${BASE}/predictions/${encodeURIComponent(prediction_id)}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` } });
  const text = await r.text();
  if (r.status === 404) throw new Error(`prediction 不存在：${prediction_id}`);
  if (r.status === 400 && /already (canceled|completed|finished)/i.test(text)) return { already_completed: true, status: r.status };
  if (!r.ok) throw new Error(`Replicate 取消失败 HTTP ${r.status}: ${text.slice(0, 300)}`);
  return { already_completed: false, status: r.status, body: safeJson(text) };
}

/** 大文件上传（官方 Files API；响应形态按 url/ urls.get 防御式解析，失败返回 null 由调用方回退 data URI） */
export async function uploadFile({ path, mime, apiKey }) {
  try {
    const buf = readFileSync(path);
    const form = new FormData();
    form.append('content', new Blob([buf], { type: mime }), encodeURIComponent(path.split('/').pop()));
    const meta = new Blob([JSON.stringify({})], { type: 'application/json' });
    form.append('metadata', meta);
    const r = await fetch(`${BASE}/files`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.timeout(120000) });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.urls?.get ?? j?.url ?? null;
  } catch { return null; }
}
