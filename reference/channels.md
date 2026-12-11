# 双通道（fal / Replicate）使用说明

> 目标：**fal 默认优先，Replicate 一等通道**（同标准接入：全参数、全价格、可校验、可切换）。
> 参数级细节见 `params.md`（由注册表生成）；本文管"选哪个通道、怎么切、注意事项"。

## 1. 通道能力与价格速查（2026-11-26 采集）

| 模型 | fal 价（每张） | Replicate 价（每张） | 编辑保真 | 实测（2026-11-30） | 建议 |
|---|---|---|---|---|---|
| nb21 | **实测实扣**：1K $0.0511 / 2K $0.0614 / 4K $0.1453（2026-12-11 三次真实调用，读 `usage.cost`） | $0.0336(1K) / $0.0504(2K) / $0.1134(4K) | fal SSIM **0.975** vs Replicate 0.174（历史极端case）；本轮同图实测 0.912 vs 0.870 | ✅ fal t2i 22s / edit 48s；rep t2i 21s / edit 22s；Files API 上传成功 | **精修/编辑→fal；草稿/批量→replicate** |
| grok2 | $0.04/0.06（1K low/medium）· $0.06/0.08（2K low/medium） | $0.02 | fal 0.746 / replicate 0.951 | 未实测 | 快出图→replicate 便宜；要求 fal 参数（quality/resolution/多图）→fal |
| gpt2 | **token 计费**（历史预算 ≈$0.16） | low $0.012 / medium $0.047 / high $0.128 | fal 0.21 / replicate 0.077 | 未实测 | 试错→replicate low 档（省 92%） |
| flare | **token 计费**（历史预算 ≈$0.16） | high $0.128 / xhigh $0.25 / max $0.50 | fal 0.919 / replicate 0.169 | 未实测 | high 及以下→replicate；xhigh/max→fal |
| sunburst | **token 计费**（历史预算 ≈$0.16） | 同 flare | fal 0.969 / replicate 0.183 | 未实测 | 同上 |

**规则（agent 按此选通道）**

1. 默认不传 `--provider`：按模型的 `pick` 选（当前全部默认 fal）。
2. **写实照片编辑/精修 → 必须 fal**（edit SSIM 差距是硬指标，别用 replicate 省这点钱）。
3. **草稿、批量、便宜优先 → 可 --provider replicate**（同图省 50–92%）。
4. **需要 Replicate 独有能力 → replicate**：`google_search`/`image_search`（nb21）、`moderation`/`openai_api_key`/显式像素尺寸/`number_of_images`（gpt 系）。
5. **需要 fal 独有能力 → fal**：`mask_url` 局部重绘（gpt 系）、`system_prompt`/`thinking_level`/`safety_tolerance`/`pdf_url`/`audio_url`/`video_url`（nb21 edit）、`num_images`（nb21）、grok2 的 quality/resolution。

## 2. 同一语义在两通道的字段名（`--param` 用通道字段名）

| 语义 | fal | Replicate |
|---|---|---|
| 编辑输入图 | `image_urls`（数组） | nb21 `image_input`（≤14）；grok2 `image`（单张）；gpt 系 `input_images`（数组） |
| 画幅 | `aspect_ratio`；openai 系 `image_size` | `aspect_ratio`（gpt 系还可传像素尺寸如 `3840x2160`） |
| 分辨率 | `resolution` | `resolution`（grok2 无） |
| 质量 | `quality` | `quality`（grok2 无） |
| 数量 | `num_images` | `number_of_images`（仅 gpt 系） |
| 格式 | `output_format`（jpeg/png/webp） | `output_format`（nb21/grok2: jpg/png；gpt: png/jpeg/webp） |
| 种子 | `seed` | nb21/gpt 系无 `seed` |

## 3. 切换与失败语义

- `--no-fallback`：只打指定/默认通道。
- 默认 `--fallback`：**仅在提交阶段失败**（401/403/404/429/5xx/无 key）时自动切到另一通道；**拿到任务 id 后失败绝不切**（会双扣），按提示 `--resume`。
- 已用通道与实际通道会写进账本（`channel` + `fallback_from`）。
- Replicate 输出 1 小时后失效（`data_removed`）→ CLI 已自动重试 3 次并立即落盘。

## 4. 数据来源与漂移

- Replicate 参数/价格来自 `scripts/harvest-replicate.mjs` 采集的公开模型页内嵌 schema（`reference/replicate-schemas.json`），**不需要 token**。
- fal 参数来自 `reference/fal-endpoint-schemas.json`（OpenAPI 存档）；其中 nb21 t2i、gpt2 的存档仍是 404 状态，参数为旧注册表回退，需有 `FAL_KEY` 时重新 harvest。
- 定期跑 `node scripts/harvest-replicate.mjs --check reference/replicate-schemas.json`，有漂移（版本/参数/价格变化）即告警。

## 6. 实测结论（2026-11-30，见 `live-verified.md`）

- 两条通道的 t2i/edit 均跑通；Replicate `image_input` 映射与 `--upload`（Files API）真实生效。
- 同一输入图编辑：fal SSIM 0.912 vs Replicate SSIM 0.870 → 精修仍走 fal。
- 价格为估算，`models.json` 的 fal 价格档采集于 2026-10-09（待控制台校准），Replicate 采集于 2026-11-26。

## 7. 价格与 schema 校准（2026-12-07）

- **fal schema 已重新采集**（`scripts/harvest-fal.mjs`，免 token）：10/10 端点成功，含此前 404 的 `google/nano-banana-2.1`（t2i/edit）与 `openai/gpt-image-2`；参数描述不再被截断到 90 字符。
- **fal 价格口径修正**：
  - `nb21`/`gpt2`/`flare`/`sunburst`：目录为 **token 计费**（文本/图像 token），无法离线折算按张价 → 保留历史预算值并标 `confidence=low`，CLI 估价会打 ⚠️ 提示；精确成本以控制台账单为准。
  - `grok2`：目录为 **质量×分辨率二维定价**（1K low $0.04 / medium $0.06；2K low $0.06 / medium $0.08），已按档写入 registry。
  - Replicate 价来自公开页 `billingConfig`（2026-11-26），confidence=high。
- **CI/漂移**：`node scripts/harvest-fal.mjs --check` 可检测 path/required/参数集/价格文本变化；`sync-registry.mjs` 把存档同步回 registry（参数、schema 状态、价格档）。
- **Replicate 错误码（已核对公开 OpenAPI）**：文档化响应为 400/404/413/500；429 见限流文档；**402 未文档化但按余额不足处理**。CLI 的 failover 对 401/402/403/404/429/5xx/网络超时（submit 阶段）切换；**413（payload too large）不切换**，用 `--upload` 或公网 URL 规避。
- **failover 真实演练已通过（2026-12-07）**：无效 FAL_KEY + 有效 Replicate → fal 401 自动切 Replicate 成功，账本 `fallback_from=fal`，仅扣 $0.02。

## 8. 任务控制与文件上传（2026-12-10）

- **取消**：`--cancel <id>` 支持 fal `PUT <ns>/requests/<id>/cancel` 与 Replicate `POST /v1/predictions/<id>/cancel`；已完成任务返回"已完成/不可取消"（不报错）。
- **恢复**：`--resume <id>` 会先查 `gen-log.jsonl` 的 `task_id`，自动推断 model/通道/操作，零成本重取。
- **上传**：`--upload` 仅对 Replicate 生效（>1MB 输入图走 Files API）；fal 忽略并提示；`--dry-run` 下不联网。
- **超时**：`--timeout <秒>`（默认 600）。

## 9. 局部重绘遮罩（--mask）

```bash
node scripts/gen-image.mjs --model gpt2 --prompt "把遮罩区域换成落地窗" \
  --image photo.jpg --mask mask.png --out out.png      # 本地 PNG → data URI
node scripts/gen-image.mjs --model flare --prompt "…" --image photo.jpg --mask https://…/m.png   # URL 原样透传
```

- 仅**支持 `mask_url` 参数的端点**可用（当前：`gpt2` / `flare` / `sunburst` 的 **fal edit**）；其它模型/通道会明确报"不支持 --mask"，不会静默丢弃。
- Replicate 侧没有 mask 参数 → 需要局部重绘时请走 fal。
