#!/usr/bin/env node
/**
 * fal.ai provider（image）— 传输实现见 lib/forge-core.mjs（createFal）
 * 契约：generate({endpoint,body,...}) / resume({request_id, endpoint,...}) / cancel({request_id, endpoint, apiKey})
 * 返回 { images:[{url}], request_id }；错误带 phase/status/retryable（submit 阶段失败可切换通道）。
 */
import { createFal } from '../lib/forge-core.mjs';

const transport = createFal();

export async function generate({ endpoint, body, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  const r = await transport.generate({ endpoint, body, apiKey, onLog, timeoutMs });
  return { images: r.urls.map((url) => ({ url })), request_id: r.task_id, actual_cost_usd: r.actual_cost_usd ?? null, raw: r.raw };
}

export async function resume({ request_id, endpoint, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  const r = await transport.resume({ request_id, endpoint, apiKey, onLog, timeoutMs });
  return { images: r.urls.map((url) => ({ url })), request_id: r.task_id, actual_cost_usd: r.actual_cost_usd ?? null, raw: r.raw };
}

export const cancel = transport.cancel;
export const authHint = () => '设置环境变量 FAL_KEY（https://fal.ai/dashboard/keys）';
