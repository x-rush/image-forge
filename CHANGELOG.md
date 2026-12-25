# Changelog

## v2.1.2 — 2026-12-25

- **路径边界（审核 S2）**：`gen-image.mjs` / `cutout.mjs` 的用户输入输出只接受当前工作目录内的相对路径——拒绝绝对路径、`..` 段与软链。
- **防覆盖**：输出文件已存在时默认拒绝，确需覆盖加 `--overwrite`；`cutout --crop` 增加范围/类型校验（拒越界、非整数）；`cutout --preview` 同受边界保护。
- **修掉跨渠道密钥**：`budget.mjs --balance` 查 fal 余额时不再读 `providers/token.txt`（那是 Replicate 的令牌），只用 `FAL_ADMIN_KEY` / `FAL_KEY` 或 `~/.dsh/keys/fal`。
- **安装说明**：clone 固定 tag `v2.1.2`（`--depth 1`），补 ffmpeg 官方下载渠道；`--upload` 明确为显式开关（>1MB 输入图走 Replicate Files API）。
- `harvest-fal.mjs` / `harvest-replicate.mjs` 的 `--out` 限定在 skill 目录内并需 `--overwrite` 才覆盖存档。

## v2.1.1 — 2026-12-11

- `--check` 体检：零成本密钥探测（fal 只读 status / Replicate /v1/account），生成渠道不可用 exit 2
- 密钥目录回退：`~/.dsh/keys/<channel>`（私有，不进仓库）
- `--report` 分开统计实扣（usage.cost）与估算；`budget --balance` 读密钥文件
- vendored forge-core 与全家对齐（probe + falActualCost）

## v2.1.0 — 2026-12-11

- **`--mask` 局部重绘**：本地图转 data URI 注入 `mask_url`（或 URL 透传），仅 mask_url 端点生效，其它端点报错不静默丢弃
- **实扣记账**：读取 fal 响应 `usage.cost`，账本写 `actual_usd`，报表/预算优先实扣（缺失回退估算）
- **nb21 价格实测校准**：1K $0.0511 / 2K $0.0614 / 4K $0.1453（旧倍率 1.5×/2× 是错的，2K 实际 1.20×）
- **examples/**：2026-11-30 真实四连跑（fal t2i 22s、fal edit 48s SSIM 0.9116、Replicate t2i 21s、Replicate edit 22s+Files API SSIM 0.8704）
- 任务控制：fal/Replicate 双通道 `--cancel`；`--resume`/`--cancel` 按账本 `task_id` 反推通道与操作


## v2.0.0 — 2026-12

**破坏性升级：registry v2 + Replicate 一等通道。**

- `models.json` → `schema_version: 2`：`channels.<fal|replicate>.ops.<t2i|edit>`（path/slug + inputs 映射 + 参数规格 + 价格档）
- CLI 通用参数管线：`--param` / `--advanced-json` / `--op` / `--dry-run` / `--list` / `--provider` / `--fallback` / `--upload` / `--resume` / `--cancel` / `--timeout` / `--force`
- 任务控制：fal 与 Replicate 都支持取消；`--resume`/`--cancel` 可从账本 `task_id` 反推通道与操作
- Replicate 高标接入：`Prefer: wait`、429/5xx 退避、Files API 上传、`image_input`/`input_images`/`image` 按模型映射、输出 1h 时效保护
- 价格：按通道档位估价（token 计费模型标 `confidence=low` 并在 CLI 提示）；月预算硬拦 `[BLOCKED:BUDGET]`
- 免 token 工具：`harvest-fal.mjs` / `harvest-replicate.mjs` / `sync-registry.mjs` / `gen-params-doc.mjs` / `verify.mjs`
- 共享层：[forge-core](https://github.com/x-rush/forge-core) vendored（sha256 锁）

### 修复
`--intent` 崩溃、`--help` 被当未知参数、只配 Replicate key 无法启动、记账价格层级错误、`--n` 只交付 1 张、无进程内预算门、缺 schema 静默跳过。

## v1.x — 2026-10
初版（fal 单通道 + Replicate 备胎）。
