# 真实链路实测（2026-11-30）

> 账号：Replicate `x-rush`；fal 普通 key（非 Admin，故余额查询 403，不影响生成）。
> 目的：验证 registry v2 + 双通道参数映射在真实 API 上成立。产物与日志在验收时的工作区 `replicate-parity/live-out/`（不入库）。

| 操作 | 通道 | 端点/模型 | 墙钟 | 输出 | 估算 |
|---|---|---|---|---|---|
| nb21 t2i 1K | fal | `google/nano-banana-2.1` | 22.0s | 1024×1024 PNG 1.6MB | $0.08 |
| nb21 t2i 1K | Replicate | `google/nano-banana-2.1` | 20.7s | 1024×1024 JPG 121KB | $0.0336 |
| nb21 edit（同输入图） | fal | `google/nano-banana-2.1/edit` | 48.1s | 1024×1024 PNG 1.5MB | $0.08 |
| nb21 edit（同输入图，`--upload`） | Replicate | `google/nano-banana-2.1` + `image_input` | 22.3s | 1024×1024 JPG 151KB | $0.0336 |

## 结论

- **两条通道的 t2i/edit 全部跑通**：字段映射（`image_urls` ↔ `image_input`）与参数（`resolution`/`aspect_ratio`）真实生效。
- **`--upload` 走 Replicate Files API 成功**：账户下出现上传文件 `base.png`，预测成功；>1MB 输入图不再强制 data URI。
- **编辑保真方向符合选型**：同一输入图、同一 prompt，
  - fal edit SSIM = **0.9116**
  - Replicate edit SSIM = **0.8704**
  - 与 `channels.md` 的"精修走 fal"一致（本次 prompt 温和，绝对差距小于历史极端 case）。
- **`--resume` 零成本**：fal 图片 request 重取成功（9.8s，记账 $0）。
- 离线矩阵同步全绿（`scripts/verify.mjs` 39 项）。

## 成本口径

图像 4 次调用估算合计 **$0.23**；实际以 fal/Replicate 控制台 Billing 为准。

## 追加：schema / 价格校准（2026-12-07，无新增调用）

- 新增 `scripts/harvest-fal.mjs`（免 token）：从 fal 模型页内嵌 OpenAPI 重新采集，10/10 图像端点成功——包括此前 404 的 `google/nano-banana-2.1` 与 `openai/gpt-image-2`；参数描述完整（不再 90 字符截断）。
- `scripts/sync-registry.mjs` 已把参数规格/required/schema 状态/价格同步回 registry；`harvest-fal --check` 实测"无漂移"。
- 价格口径修正：nb21/gpt2/flare/sunburst 的 fal 目录为 **token 计费**（保留历史预算值 + `confidence=low` + CLI ⚠️ 提示）；grok2 为质量×分辨率二维价（1K low $0.04 / medium $0.06；2K low $0.06 / medium $0.08）已精确写入。
- Replicate 错误码核对（公开 OpenAPI）：400/404/413/500，429 见限流文档，402 未文档化；413 不触发通道切换（改用 `--upload`/URL）。

## 追加：failover 真实演练（2026-12-07，$0.02）

- 条件：`FAL_KEY` 置为无效值、`REPLICATE_API_TOKEN` 有效，走默认 fal 优先。
- 结果：fal 提交 401 → 自动切换 Replicate（`xai/grok-imagine-image`）→ 11.1s 出图成功；账本记录 `channel=replicate`、`fallback_from=fal`，估算 $0.02。
- 结论：**提交阶段失败的通道切换在真实 API 上成立且只扣一次费**；已拿到任务 id 后失败仍不切换（只 `--resume`）。

## 追加：P1 任务控制 + dry-run 安全（2026-12-10）

- **`--cancel` 双通道**：fal 已完成 request 返回 404（按"不存在"处理）；Replicate 已完成 prediction 取消请求被接受。取消 URL 构造已用真实 request id 验证（404 证明 URL 形状正确）。
- **`--resume` 账本推断**：新生成的 Replicate 图片（`task_id` 已写入账本）在**不传 `--model/--provider/--op`** 时自动反查并按 `replicate:t2i` 重取成功（1.5s，est $0）。
- **`--upload` + `--dry-run` 不再联网**：1.6MB 输入图 dry-run 打印"跳过上传"。
- **`--timeout` 暴露到 help**；`--cancel` 帮助文案更新。

## 追加：token 计费闭环——用 provider `usage.cost` 记账（2026-12-11）

此前 nb21/gpt2/flare/sunburst 的 fal 价只能标 `confidence=low`（fal 目录只给 token 单价）。实测发现
**fal 这些端点在响应里返回 `usage.cost`（真实 USD 扣费）**，于是改为"读真实成本记账"：

- `forge-core` 新增 `falActualCost()`（读 `usage.cost` / `usage.total_cost` / `cost`），`createFal` 的 generate/resume 返回 `actual_cost_usd`
- image-forge provider/CLI 透传并写账本 `actual_usd`；报表与预算优先用实扣（缺失才回退 est）
- 实测 3 次 nb21（同一 prompt，仅分辨率不同）：

| 分辨率 | 实扣（usage.cost） | 旧估算 |
|---|---|---|
| 1K | **$0.0511** | $0.08 |
| 2K | **$0.0614** | $0.12（旧倍率 1.5） |
| 4K | **$0.1453** | $0.16（旧倍率 2） |

**结论**：旧倍率明显高估（2K 实际只有 1.20×，不是 1.5×）。registry 已改成实测档位（`confidence: medium`，注明 token 计费随 prompt 长度略浮动）。
实扣总计 $0.2578，全部可从账本 `actual_usd` 复核。
