#!/usr/bin/env node
/**
 * fal.ai provider — 队列异步（POST queue.fal.run/<endpoint> → 5s 轮询 → 取结果）
 *
 * 契约（v2，2026-11-26 重构）：
 *   generate({ endpoint, body, apiKey, onLog, timeoutMs }) → { images:[{url|b64_json}], request_id }
 *   resume({ request_id, endpoint, apiKey, onLog, timeoutMs })
 *
 * 要点（勿改回同步长连接）：
 *  - 队列模式：提交即得 request_id，中断后可 --resume 凭 id 重取（服务端托管，不重复扣费）
 *  - 鉴权 Header: Authorization: "Key <FAL_KEY>"（不是 Bearer）
 *  - 422 在 response 阶段回 detail[]（worker 校验拒绝，不扣费）
 *  - 请求体由调用方（CLI）按 registry 参数规格组装；provider 只负责传输
 */
const safeJson = (t) => { try { return JSON.parse(t); } catch { return null; } };

function readableError(head, j, text) {
  const d = j?.detail;
  const detail = Array.isArray(d)
    ? d.map((x) => `- [${(x.loc || []).join('.')}] ${x.msg}${x.ctx?.expected ? `（应为 ${x.ctx.expected}）` : ''}`).join('\n')
    : String(d ?? text.slice(0, 400));
  return `${head}\n${detail}`;
}
const httpError = (msg, status, phase) => { const e = new Error(msg); e.status = status; e.phase = phase; e.retryable = phase === 'submit'; return e; };

async function pollUntilDone({ status_url, response_url, apiKey, timeoutMs, onLog }) {
  const deadline = Date.now() + timeoutMs;
  let st = null;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5000));
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(status_url, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        st = await r.json();
        break;
      } catch (e) {
        if (attempt >= 3) { const ee = httpError(`轮询连续失败 3 次：${e.message}`, 0, 'poll'); throw ee; }
        onLog(`⚠️ 轮询瞬时错误（${attempt}/3）: ${e.message}，5s 后重试`);
        await new Promise((r2) => setTimeout(r2, 5000));
      }
    }
    if (st.status === 'COMPLETED') break;
    onLog(`… ${st.status}${st.queue_position != null ? `（队列第 ${st.queue_position} 位）` : ''}`);
  }
  if (!st || st.status !== 'COMPLETED') throw httpError(`轮询超时（${Math.round(timeoutMs / 1000)}s）`, 0, 'poll');
  const rr = await fetch(response_url, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(30000) });
  const rt = await rr.text();
  if (!rr.ok) {
    const e = httpError(readableError(`fal 任务失败 HTTP ${rr.status}`, safeJson(rt), rt), rr.status, 'poll');
    if (rr.status === 422) { e.validation = true; e.retryable = false; } // worker 校验拒绝（未扣费）
    throw e;
  }
  return safeJson(rt);
}

function parseImages(j) {
  if (!j?.images?.length) throw new Error(`fal 响应无 images 字段: ${JSON.stringify(j).slice(0, 300)}`);
  return j.images;
}

export async function generate({ endpoint, body, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  const res = await fetch(`https://queue.fal.run/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  const submit = safeJson(text);
  if (!res.ok) throw httpError(readableError(`fal 提交 HTTP ${res.status}`, submit, text), res.status, 'submit');
  const { request_id, status_url, response_url } = submit ?? {};
  if (!request_id || !status_url || !response_url) throw new Error(`fal 提交响应缺字段: ${text.slice(0, 300)}`);
  onLog(`request_id=${request_id}，每 5s 轮询…`);

  const j = await pollUntilDone({ status_url, response_url, apiKey, timeoutMs, onLog });
  return { images: parseImages(j), request_id, raw: j };
}

export async function resume({ request_id, endpoint, apiKey, onLog = () => {}, timeoutMs = 600_000 }) {
  const ns = endpoint.split('/').slice(0, 2).join('/');
  const base = `https://queue.fal.run/${ns}/requests/${encodeURIComponent(request_id)}`;
  onLog(`♻️ 重取 fal request ${request_id}`);
  const s = await fetch(`${base}/status`, { headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(15000) });
  if (s.status === 404) throw new Error(`request 不存在：${request_id}`);
  if (!s.ok) throw new Error(`fal 状态查询 HTTP ${s.status}`);
  const out = await pollUntilDone({ status_url: `${base}/status`, response_url: base, apiKey, timeoutMs, onLog });
  return { images: parseImages(out), request_id, raw: out };
}

export function authHint() {
  return '设置环境变量 FAL_KEY（https://fal.ai/dashboard/keys）';
}

// 取消：PUT <ns>/requests/<id>/cancel（完成后回 400 ALREADY_COMPLETED，不算错误）
export async function cancel({ request_id, endpoint, apiKey }) {
  const ns = endpoint.split('/').slice(0, 2).join('/');
  const url = `https://queue.fal.run/${ns}/requests/${encodeURIComponent(request_id)}/cancel`;
  const r = await fetch(url, { method: 'PUT', headers: { Authorization: `Key ${apiKey}` }, signal: AbortSignal.timeout(20000) });
  const text = await r.text();
  if (r.status === 404) throw new Error(`request 不存在：${request_id}`);
  if (r.status === 400 && /ALREADY_COMPLETED/i.test(text)) return { already_completed: true, status: r.status };
  if (!r.ok) throw new Error(`fal 取消失败 HTTP ${r.status}: ${text.slice(0, 300)}`);
  return { already_completed: false, status: r.status, body: safeJson(text) };
}
