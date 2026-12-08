#!/usr/bin/env node
/**
 * Provider 契约 v2（image-forge 内部文档）
 *
 * 传输层只负责"把调用方组好的请求发出去、把结果收回来"；端点/参数/价格/输入映射全部在 models.json。
 *
 * fal:
 *   generate({ endpoint, body, apiKey, timeoutMs, onLog }) → { images:[{url|b64_json}], request_id }
 *   resume({ request_id, endpoint, apiKey, timeoutMs, onLog })
 *   authHint()
 *
 * replicate:
 *   generate({ slug, official, version, input, apiKey, timeoutMs, onLog }) → { images:[{url}], prediction_id, metrics }
 *   resume({ prediction_id, apiKey, timeoutMs, onLog })
 *   cancel(prediction_id, apiKey)
 *   uploadFile({ path, mime, apiKey }) → url|null   （>256KB 文件可选；失败由调用方回退 data URI）
 *   resolveToken() / authHint()
 *
 * 错误约定（CLI 的 failover 依赖它）：
 *   e.phase = 'submit' | 'poll'
 *   e.status = HTTP 状态（0 表示超时/网络）
 *   e.retryable = true 仅当 phase==='submit'（此时未扣费，可切通道）
 *   拿到任务 id 之后的失败必须 retryable=false，只能 --resume
 *
 * 新增 provider：实现 generate/resume，并在 models.json providers 段登记 kind/auth_env/auth_file/priority。
 */
export const PROVIDER_CONTRACT_VERSION = 2;
