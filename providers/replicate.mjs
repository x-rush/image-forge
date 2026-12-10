#!/usr/bin/env node
/**
 * Replicate provider（image）— 传输实现见 lib/forge-core.mjs（createReplicate）
 * 契约：generate/resume/cancel/uploadFile；返回 { images:[{url}], prediction_id, metrics }。
 * Token：环境变量 REPLICATE_API_TOKEN，或 providers/token.txt（gitignored）。
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReplicate } from '../lib/forge-core.mjs';

const transport = createReplicate();

export function resolveToken() {
  if (process.env.REPLICATE_API_TOKEN) return process.env.REPLICATE_API_TOKEN;
  const f = join(dirname(fileURLToPath(import.meta.url)), 'token.txt');
  if (existsSync(f)) {
    const t = readFileSync(f, 'utf8').trim().split(/\r?\n/)[0].trim();
    if (t) return t;
  }
  return null;
}
export const authHint = () => 'REPLICATE_API_TOKEN（https://replicate.com/account/api-tokens），或 providers/token.txt';

export async function generate({ slug, official = true, version, input, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  if (!apiKey) throw new Error(`未找到 REPLICATE_API_TOKEN。配置：${authHint()}`);
  const r = await transport.generate({ slug, official, version, input, apiKey, onLog, timeoutMs });
  return { images: r.urls.map((url) => ({ url })), prediction_id: r.task_id, metrics: r.metrics, raw: r.raw };
}

export async function resume({ prediction_id, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  const r = await transport.resume({ prediction_id, apiKey, onLog, timeoutMs });
  return { images: r.urls.map((url) => ({ url })), prediction_id: r.task_id, raw: r.raw };
}

export const cancel = transport.cancel;
export const uploadFile = transport.uploadFile;
