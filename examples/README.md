# examples — 真实运行示例（2026-11-30 实测）

> 素材是同一次真实调用的产物（缩放到 640px、重编码为 jpg，仅供展示；原图未入库）。
> 价格与耗时为当时实测，**现价以控制台为准**（nb21 在 fal 为 token 计费，见 `reference/channels.md`）。

## 1. 文生图 · fal（默认通道）

```bash
node scripts/gen-image.mjs --model nb21 --prompt "一只橘猫坐在窗台上，午后逆光，35mm 纪实摄影，浅景深" \
  --resolution 1K --aspect 1:1 --out base.png
```

| 项 | 实测 |
|---|---|
| 通道 / 操作 | fal · t2i（`google/nano-banana-2.1`） |
| 墙钟 | 22.0s |
| 产物 | 1024×1024 PNG 1.6MB |
| 估价 | $0.08（fal nb21 token 计费，registry 标 low confidence） |

![fal t2i](assets/01-fal-t2i.jpg)

## 2. 编辑 · fal（同一输入图）

```bash
node scripts/gen-image.mjs --model nb21 --prompt "精修这张图：清理背景杂物，统一光线，保留主体特征与构图不变" \
  --image base.png --resolution 1K --out fal-edit.png
```

| 项 | 实测 |
|---|---|
| 通道 / 操作 | fal · edit（`google/nano-banana-2.1/edit`，`image_urls`） |
| 墙钟 | 48.1s |
| 与原图 SSIM | **0.9116**（>0.9 = 原地编辑） |

![fal edit](assets/02-fal-edit.jpg)

## 3. 文生图 · Replicate（同一 prompt）

```bash
node scripts/gen-image.mjs --model nb21 --provider replicate --prompt "一只橘猫坐在窗台上，午后逆光，35mm 纪实摄影，浅景深" \
  --resolution 1K --out rep-t2i.png
```

| 项 | 实测 |
|---|---|
| 通道 | Replicate · `google/nano-banana-2.1`（`Prefer: wait`） |
| 墙钟 | 20.7s |
| 产物 / 估价 | 1024×1024 · $0.0336（1K 档） |

![rep t2i](assets/03-rep-t2i.jpg)

## 4. 编辑 · Replicate（`--upload` 走 Files API）

```bash
# 1.6MB 输入图 >1MB → 自动上传取 URL，而不是塞 data URI
node scripts/gen-image.mjs --model nb21 --provider replicate --prompt "精修…（同一指令）" \
  --image base.png --resolution 1K --upload --out rep-edit.png
```

| 项 | 实测 |
|---|---|
| 通道 / 字段 | Replicate · `image_input`（数组） |
| 墙钟 | 22.3s |
| Files API | ✅ 上传成功（账户下可见 `base.png`） |
| 与原图 SSIM | **0.8704**（低于 fal → 精修别用 Replicate） |

![rep edit](assets/04-rep-edit.jpg)

## 5. 局部重绘（mask，仅 fal 的 gpt 系 edit 端点）

```bash
node scripts/gen-image.mjs --model gpt2 --prompt "把遮罩区域换成落地窗，其余保持不变" \
  --image base.png --mask mask.png --out masked.png
```

`--mask` 接受本地图片（转 data URI）或 URL；不支持 mask 的端点会直接报错（Replicate 无 mask）。

## 6. 零成本操作

```bash
node scripts/gen-image.mjs --resume <prediction_id> --out again.png   # 自动反查通道/操作，est $0
node scripts/gen-image.mjs --cancel <request_id>                      # fal / Replicate 都支持
node scripts/gen-image.mjs --model gpt2 --prompt "带标题的海报" --dry-run   # 不提交、不需要 key
```

## 结论（选通道）

- **精修/编辑 → fal**（SSIM 0.91 vs 0.87，历史极端 case 差距更大）
- **草稿/批量 → Replicate**（同模型 1K 便宜约 58%）
- 需要 14 张参考图 / Google 搜索 → Replicate；需要 mask 局部重绘 / system_prompt / PDF·音频多模态 → fal
