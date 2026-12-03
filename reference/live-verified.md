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
