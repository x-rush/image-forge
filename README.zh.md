# image-forge

> English: [README.md](README.md)

多通道 AI 图像生成与编辑引擎，给 AI coding agent 用。**fal.ai 为默认通道，Replicate 为一等通道**（同一套 registry、同一套参数校验、同一套价格与账本）。模型/端点/参数规格/价格都在 `models.json`——**加模型或加参数是改 JSON，不改代码**。

## 为什么

- **注册表驱动**：`models.json` v2 描述 模型 × 通道 × 操作(t2i/edit) × 参数规格(type/enum/default/required/desc) × 价格；CLI 自动生成 `--param` 通路、校验与文档。
- **两条通道同标准**：fal（队列 API）与 Replicate（predictions API）都支持：提交→轮询→下载→记账、断点 resume、通道失败切换、`--dry-run` 预检。
- **可离线校验**：fal 用 OpenAPI 存档；Replicate 用公开模型页内嵌 schema（`harvest-replicate.mjs`，**免 token**），参数/价格漂移可监控。

## 安装

```bash
git clone --branch v2.1.2 --depth 1 https://github.com/x-rush/image-forge ~/.agents/skills/image-forge
export FAL_KEY=...                 # fal.ai
export REPLICATE_API_TOKEN=r8_...  # replicate.com（可选；但两条通道都配才能 failover）
# Replicate 也可用文件：echo "r8_..." > providers/token.txt（gitignore）
```

Node ≥ 18；`ffmpeg` 可选（抠图/SSIM 用），官方下载 <https://ffmpeg.org/download.html>。

## 用法

```bash
GEN=~/.agents/skills/image-forge/scripts/gen-image.mjs

node $GEN --list                                    # 目录：模型×通道×操作×参数×价格
node $GEN --model grok2 --prompt "..." --size 1024x1024 --out cat.png
node $GEN --model nb21 --prompt "精修指令" --image in.jpg --out out.png
node $GEN --model nb21 --provider replicate --prompt "..." --out cheap.png
node $GEN --model flare --prompt "..." --quality max --param moderation=low --out final.png
node $GEN --model gpt2 --prompt "..." --dry-run      # 只校验+估价，不提交
node $GEN --cancel <request_id/prediction_id>            # 取消任务（fal/Replicate）
node $GEN --resume <request_id/prediction_id>            # 零成本重取（自动反查通道/操作）
node $GEN --report
node ~/.agents/skills/image-forge/scripts/cutout.mjs --in x.png --out y.png
node ~/.agents/skills/image-forge/scripts/budget.mjs --check
```

全部旗标见 `--help`；参数细节见 `reference/params.md`；通道选型见 `reference/channels.md`。

## 通道与价格（2026-11-26）

| 模型 | fal | Replicate | 备注 |
|---|---|---|---|
| nb21 | **实测实扣 $0.0511 / $0.0614 / $0.1453**（1K/2K/4K，读 `usage.cost`） | $0.0336 / $0.0504 / $0.1134 | 编辑保真实测 SSIM **0.9116（fal）vs 0.8704（rep）** → 精修用 fal |
| grok2 | $0.04–0.06 | $0.02 | Replicate 更便宜；缺 quality/resolution/多图时用 fal |
| gpt2 | ≈$0.16 | low $0.012 / medium $0.047 / high $0.128 | 试错走 replicate low |
| flare / sunburst | ≈$0.16（全档同价） | high $0.128 / xhigh $0.25 / max $0.50 | max 档用 fal |

## 结构

```
image-forge/
├── SKILL.md
├── models.json                     # registry v2
├── providers/                      # fal.mjs / replicate.mjs（薄封装，传输实现在 lib/forge-core.mjs）
├── lib/                            # vendored forge-core（sha256 锁；同步用 scripts/sync-core.mjs）
├── reference/
│   ├── channels.md                 # 双通道选型（价格/独有能力/字段名对照）
│   ├── params.md                   # 参数总表（生成物）
│   ├── fal-endpoint-schemas.json   # fal OpenAPI 存档
│   ├── replicate-schemas.json      # Replicate 公开页 schema+价格（免 token 采集）
│   ├── decision-tree.md / prompting.md / lessons.md / quality-and-budget.md
└── scripts/
    ├── gen-image.mjs               # 生图/编辑 CLI
    ├── cutout.mjs / budget.mjs
    ├── harvest-replicate.mjs       # Replicate 采集/漂移检查
    node scripts/harvest-fal.mjs --check                        # fal schema/价格漂移检查（免 token）
    node scripts/sync-registry.mjs                             # 采集结果同步回 registry
    └── gen-params-doc.mjs          # 由 registry 生成 params.md
```

## 示例

`examples/` 是 2026-11-30 的真实运行记录（命令 + 实测墙钟/SSIM/估价 + 缩略图），可直接对照"精修走 fal、草稿走 Replicate"的选型结论。

## 校验与漂移

```bash
node scripts/verify.mjs                                     # registry↔schema + 全操作 dry-run + 文档卫生
node scripts/gen-params-doc.mjs                             # 注册表 -> params.md
node scripts/harvest-replicate.mjs --check                    # 漂移检查（读取默认存档）
```

## 说明

- 价格是估算（fal 按图、Replicate 按 quality/resolution 档），实际以控制台 Billing 为准。
- `background: transparent`：gpt2 两通道均不支持（fal 会静默忽略、replicate 枚举无 transparent）；透明底走白底生成 + `cutout.mjs`。
- 密钥安全：按渠道隔离——fal 只读 `FAL_KEY` 或 `~/.dsh/keys/fal`（余额查询用 `FAL_ADMIN_KEY`）；Replicate 读 `REPLICATE_API_TOKEN`、`providers/token.txt` 或 `~/.dsh/keys/replicate`。泄露请立即轮换。
- 路径安全：所有输入/输出都必须是**当前工作目录内的相对路径**（拒绝绝对路径、`..` 与软链）；已有输出文件默认不覆盖，确需覆盖加 `--overwrite`。请先 `cd` 到放素材的目录再运行。
- License: MIT
