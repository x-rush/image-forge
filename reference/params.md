# 参数总表（由 `scripts/gen-params-doc.mjs` 从 models.json 生成，勿手改）

> 口径：**参数名就是通道字段名**，CLI 用 `--param k=v` 直接传；常用参数另有专用旗标（--size/--aspect/--resolution/--quality/--format/--background/--compression/--seed/--n）。
> 编辑操作默认只发 `prompt + 输入图`（实测多余参数会触发整幅重绘）；要传别的参数就显式给。

约定：`fal` 为默认通道；`replicate` 为一等通道（同标准接入）。价格只作估算，实扣以各控制台为准。

## nb21 — Google Nano Banana 2.1

**适用**：photo retouching / in-place editing (highest identity retention)
**编辑保真**：fal edit SSIM 0.975（best channel: fal）

### fal · t2i → `google/nano-banana-2.1`

| 参数 | 语义 | 规格 |
|---|---|---|
| `seed` | 种子 | anyOf |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `aspect_ratio` | 画幅 | anyOf<br>默认 "auto" |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `resolution` | 分辨率 | string<br>enum: "1K" / "2K" / "4K"<br>默认 "1K" |
| `num_images` | 数量 | integer<br>默认 1 |
| `limit_generations` | 端点参数 | boolean<br>默认 true |
| `thinking_level` | 端点参数 | anyOf<br>默认 "medium" |
| `enable_web_search` | 端点参数 | boolean<br>默认 false |
| `safety_tolerance` | 端点参数 | string<br>enum: "1" / "2" / "3" / "4" / "5" / "6"<br>默认 "4" |
| `system_prompt` | 端点参数 | string<br>默认 "" |

**价格**：resolution=1K $0.0511 · resolution=2K $0.0614 · resolution=4K $0.1453

### fal · edit → `google/nano-banana-2.1/edit`

| 参数 | 语义 | 规格 |
|---|---|---|
| `seed` | 种子 | anyOf |
| `video_url` | 多模态输入 | anyOf |
| `aspect_ratio` | 画幅 | anyOf<br>默认 "auto" |
| `resolution` | 分辨率 | string<br>enum: "1K" / "2K" / "4K"<br>默认 "1K" |
| `num_images` | 数量 | integer<br>默认 1 |
| `pdf_url` | 多模态输入 | anyOf |
| `safety_tolerance` | 端点参数 | string<br>enum: "1" / "2" / "3" / "4" / "5" / "6"<br>默认 "4" |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `enable_web_search` | 端点参数 | boolean<br>默认 false |
| `thinking_level` | 端点参数 | anyOf<br>默认 "medium" |
| `limit_generations` | 端点参数 | boolean<br>默认 true |
| `system_prompt` | 端点参数 | string<br>默认 "" |

**价格**：resolution=1K $0.0511 · resolution=2K $0.0614 · resolution=4K $0.1453

### replicate · t2i → `google/nano-banana-2.1`

| 参数 | 语义 | 规格 |
|---|---|---|
| `resolution` | 分辨率 | string<br>enum: "1K" / "2K" / "4K"<br>默认 "1K" |
| `aspect_ratio` | 画幅 | string<br>enum: "match_input_image" / "1:1" / "1:4" / "1:8" / "2:3" / "3:2" / "3:4" / "4:1" / "4:3" / "4:5" / "5:4" / "8:1" / "9:16" / "16:9" / "21:9"<br>默认 "match_input_image" |
| `image_search` | 端点参数 | boolean<br>默认 false |
| `google_search` | 端点参数 | boolean<br>默认 false |
| `output_format` | 输出格式 | string<br>enum: "jpg" / "png"<br>默认 "jpg" |

**价格**：resolution=1K $0.0336 · resolution=2K $0.0504 · resolution=4K $0.1134

### replicate · edit → `google/nano-banana-2.1`

| 参数 | 语义 | 规格 |
|---|---|---|
| `resolution` | 分辨率 | string<br>enum: "1K" / "2K" / "4K"<br>默认 "1K" |
| `aspect_ratio` | 画幅 | string<br>enum: "match_input_image" / "1:1" / "1:4" / "1:8" / "2:3" / "3:2" / "3:4" / "4:1" / "4:3" / "4:5" / "5:4" / "8:1" / "9:16" / "16:9" / "21:9"<br>默认 "match_input_image" |
| `image_search` | 端点参数 | boolean<br>默认 false |
| `google_search` | 端点参数 | boolean<br>默认 false |
| `output_format` | 输出格式 | string<br>enum: "jpg" / "png"<br>默认 "jpg" |

**价格**：resolution=1K $0.0336 · resolution=2K $0.0504 · resolution=4K $0.1134

## grok2 — xAI Grok Imagine Image

**适用**：fast iteration, T2I workhorse
**编辑保真**：fal edit SSIM 0.746（best channel: replicate）

### fal · t2i → `xai/grok-imagine-image/v2.0/text-to-image`

| 参数 | 语义 | 规格 |
|---|---|---|
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `resolution` | 分辨率 | string<br>enum: "1k" / "1.5k" / "2k"<br>默认 "1k" |
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "auto"<br>默认 "medium" |
| `aspect_ratio` | 画幅 | string<br>enum: "2:1" / "20:9" / "19.5:9" / "16:9" / "4:3" / "3:2" / "1:1" / "2:3" / "3:4" / "9:16" / "9:19.5" / "9:20" / "1:2" / "auto" / "21:9" / "5:2"<br>默认 "1:1" |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "jpeg" |
| `num_images` | 数量 | integer<br>默认 1 |

**价格**：quality=low&resolution=1K $0.04 · quality=medium&resolution=1K $0.06 · quality=low&resolution=2K $0.06 · quality=medium&resolution=2K $0.08

### fal · edit → `xai/grok-imagine-image/v2.0/edit`

| 参数 | 语义 | 规格 |
|---|---|---|
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `resolution` | 分辨率 | string<br>enum: "1k" / "1.5k" / "2k"<br>默认 "1k" |
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "auto"<br>默认 "medium" |
| `aspect_ratio` | 画幅 | string<br>enum: "2:1" / "20:9" / "19.5:9" / "16:9" / "4:3" / "3:2" / "1:1" / "2:3" / "3:4" / "9:16" / "9:19.5" / "9:20" / "1:2" / "auto" / "21:9" / "5:2"<br>默认 "auto" |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "jpeg" |
| `num_images` | 数量 | integer<br>默认 1 |

**价格**：quality=low&resolution=1K $0.04 · quality=medium&resolution=1K $0.06 · quality=low&resolution=2K $0.06 · quality=medium&resolution=2K $0.08

### replicate · t2i → `xai/grok-imagine-image`

| 参数 | 语义 | 规格 |
|---|---|---|
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "16:9" / "9:16" / "4:3" / "3:4" / "3:2" / "2:3" / "2:1" / "1:2" / "19.5:9" / "9:19.5" / "20:9" / "9:20" / "auto"<br>默认 "1:1" |

**价格**：基础 $0.02

### replicate · edit → `xai/grok-imagine-image`

| 参数 | 语义 | 规格 |
|---|---|---|
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "16:9" / "9:16" / "4:3" / "3:4" / "3:2" / "2:3" / "2:1" / "1:2" / "19.5:9" / "9:19.5" / "20:9" / "9:20" / "auto"<br>默认 "1:1" |

**价格**：基础 $0.02

## gpt2 — OpenAI GPT Image 2

**适用**：images containing heavy text; transparent background
**编辑保真**：fal edit SSIM 0.21（best channel: fal）

### fal · t2i → `openai/gpt-image-2`

| 参数 | 语义 | 规格 |
|---|---|---|
| `num_images` | 数量 | integer<br>默认 1 |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `image_size` | 尺寸 | anyOf<br>默认 "landscape_4_3" |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high"<br>默认 "high" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `output_compression` | 压缩 | anyOf |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |

**价格**：基础 $0.16

### fal · edit → `openai/gpt-image-2/edit`

| 参数 | 语义 | 规格 |
|---|---|---|
| `num_images` | 数量 | integer<br>默认 1 |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `mask_url` | 端点参数 | anyOf |
| `image_size` | 尺寸 | anyOf<br>默认 "auto" |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high"<br>默认 "high" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `output_compression` | 压缩 | anyOf |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |

**价格**：基础 $0.16

### replicate · t2i → `openai/gpt-image-2`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.128 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128

### replicate · edit → `openai/gpt-image-2`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.128 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128

## flare — OpenAI GPT Image 2.5 Flare

**适用**：premium quality edits (SSIM 0.95 high)
**编辑保真**：fal edit SSIM 0.919（best channel: fal）

### fal · t2i → `openai/gpt-image-2.5/flare/text-to-image`

| 参数 | 语义 | 规格 |
|---|---|---|
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `output_compression` | 压缩 | anyOf |
| `num_images` | 数量 | integer<br>默认 1 |
| `image_size` | 尺寸 | anyOf<br>默认 "landscape_4_3" |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high" / "xhigh" / "max"<br>默认 "high" |

**价格**：基础 $0.16

### fal · edit → `openai/gpt-image-2.5/flare/edit`

| 参数 | 语义 | 规格 |
|---|---|---|
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `image_size` | 尺寸 | anyOf<br>默认 "auto" |
| `num_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | anyOf |
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `mask_url` | 端点参数 | anyOf |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high" / "xhigh" / "max"<br>默认 "high" |

**价格**：基础 $0.16

### replicate · t2i → `openai/gpt-image-2.5-flare`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "xhigh" / "max" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.25 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128 · quality=xhigh $0.25 · quality=max $0.5

### replicate · edit → `openai/gpt-image-2.5-flare`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "xhigh" / "max" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.25 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128 · quality=xhigh $0.25 · quality=max $0.5

## sunburst — OpenAI GPT Image 2.5 Sunburst

**适用**：2.5 quality tier
**编辑保真**：fal edit SSIM 0.969（best channel: fal）

### fal · t2i → `openai/gpt-image-2.5/sunburst/text-to-image`

| 参数 | 语义 | 规格 |
|---|---|---|
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high" / "xhigh" / "max"<br>默认 "high" |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `output_compression` | 压缩 | anyOf |
| `image_size` | 尺寸 | anyOf<br>默认 "landscape_4_3" |
| `num_images` | 数量 | integer<br>默认 1 |

**价格**：基础 $0.16

### fal · edit → `openai/gpt-image-2.5/sunburst/edit`

| 参数 | 语义 | 规格 |
|---|---|---|
| `sync_mode` | 端点参数 | boolean<br>默认 false |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `output_format` | 输出格式 | string<br>enum: "jpeg" / "png" / "webp"<br>默认 "png" |
| `quality` | 质量档 | string<br>enum: "auto" / "low" / "medium" / "high" / "xhigh" / "max"<br>默认 "high" |
| `enable_safety_checker` | 端点参数 | boolean<br>默认 true |
| `mask_url` | 端点参数 | anyOf |
| `output_compression` | 压缩 | anyOf |
| `image_size` | 尺寸 | anyOf<br>默认 "auto" |
| `num_images` | 数量 | integer<br>默认 1 |

**价格**：基础 $0.16

### replicate · t2i → `openai/gpt-image-2.5-sunburst`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "xhigh" / "max" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.25 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128 · quality=xhigh $0.25 · quality=max $0.5

### replicate · edit → `openai/gpt-image-2.5-sunburst`

| 参数 | 语义 | 规格 |
|---|---|---|
| `quality` | 质量档 | string<br>enum: "low" / "medium" / "high" / "xhigh" / "max" / "auto"<br>默认 "auto" |
| `background` | 背景 | string<br>enum: "auto" / "transparent" / "opaque"<br>默认 "auto" |
| `moderation` | 端点参数 | string<br>enum: "auto" / "low"<br>默认 "auto" |
| `aspect_ratio` | 画幅 | string<br>enum: "1:1" / "3:2" / "2:3" / "4:3" / "3:4" / "16:9" / "9:16" / "auto" / "1024x1024" / "1536x1024" / "1024x1536" / "1536x1152" / "1152x1536" / "2048x2048" / "2048x1152" / "1152x2048" / "3840x2160" / "2160x3840"<br>默认 "1:1" |
| `output_format` | 输出格式 | string<br>enum: "png" / "jpeg" / "webp"<br>默认 "webp" |
| `openai_api_key` | 端点参数 | string |
| `number_of_images` | 数量 | integer<br>默认 1 |
| `output_compression` | 压缩 | integer<br>默认 90 |

**价格**：quality=auto $0.25 · quality=low $0.012 · quality=medium $0.047 · quality=high $0.128 · quality=xhigh $0.25 · quality=max $0.5

## 输入映射

| 操作 | 通道 | 输入图字段 | 多图 |
|---|---|---|---|
| nb21/t2i | fal | `—` | — |
| nb21/edit | fal | `image_urls` | 是 |
| nb21/t2i | replicate | `—` | — |
| nb21/edit | replicate | `image_input` | 是 |
| grok2/t2i | fal | `—` | — |
| grok2/edit | fal | `image_urls` | 是 |
| grok2/t2i | replicate | `—` | — |
| grok2/edit | replicate | `image` | 否 |
| gpt2/t2i | fal | `—` | — |
| gpt2/edit | fal | `image_urls` | 是 |
| gpt2/t2i | replicate | `—` | — |
| gpt2/edit | replicate | `input_images` | 是 |
| flare/t2i | fal | `—` | — |
| flare/edit | fal | `image_urls` | 是 |
| flare/t2i | replicate | `—` | — |
| flare/edit | replicate | `input_images` | 是 |
| sunburst/t2i | fal | `—` | — |
| sunburst/edit | fal | `image_urls` | 是 |
| sunburst/t2i | replicate | `—` | — |
| sunburst/edit | replicate | `input_images` | 是 |
