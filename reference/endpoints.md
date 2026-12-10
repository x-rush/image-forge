# 端点与参数（v2 口径）

> **不要在本文件维护参数表**——参数规格的唯一事实源是 `models.json` 的 `channels.<ch>.ops.<op>.params`；
> 参数总表由 `node scripts/gen-params-doc.mjs` 生成到 `reference/params.md`；机器可读目录用 `gen-image.mjs --list`。

## 结构

```
models.<alias>.channels.<fal|replicate>.ops.<t2i|edit> = {
  path / slug           # fal 端点路径 或 Replicate 模型 slug
  official / version    # Replicate：是否官方模型、采集时版本（用于漂移检测）
  inputs                # { prompt: {field}, images: {field, list} } —— CLI 输入到通道字段的映射
  params                # 参数规格：type / enum / default / required / desc
  schema                # 校验来源：fal-openapi / replicate-model-page / registry-fallback
}
models.<alias>.channels.<ch>.price = { kind, tiers:[{criteria,usd}], multipliers }
```

## 采集来源

| 通道 | 来源 | 是否需要 token |
|---|---|---|
| fal | `reference/fal-endpoint-schemas.json`（OpenAPI `openapi.json?endpoint_id=` 存档） | 采集需要 `FAL_KEY`；校验不需要 |
| Replicate | `reference/replicate-schemas.json`（公开模型页内嵌 `dereferenced_openapi_schema` + `billingConfig`） | **不需要** |

## schema 采集（2026-12-07 已闭环）

- 新增 `scripts/harvest-fal.mjs`：匿名 GET `fal.ai/models/<endpoint>/api`，从内嵌 flight 数据提取**完整 OpenAPI**（desc 不截断）与 `pricingInfoOverride` 价格文本；**不需要 FAL_KEY**。抓取实现位于 vendored 共享层 `lib/forge-core.mjs`（`harvestFal`）。
- 10/10 图像端点采集成功，包括此前 404 的 `google/nano-banana-2.1` 与 `openai/gpt-image-2`；`schema.status` 已从 `missing` 变为 `archived`。
- `scripts/sync-registry.mjs` 将存档同步回 registry（参数规格 / required / schema 状态 / 价格档）。
- 定期跑 `node scripts/harvest-fal.mjs --check` 做漂移检查。

## 新模型接入（15 分钟）

1. **取 schema**：fal 用目录页/`openapi.json?endpoint_id=`；Replicate 直接 `node scripts/harvest-replicate.mjs --slug owner/name --out /tmp/x.json`。
2. **写 registry**：在 `models.json` 加 `channels.<ch>.ops` 条目（path/slug、inputs、params 抄 schema、price 抄价格页）。
3. **校验**：`node scripts/gen-image.mjs --model NEW --prompt x --dry-run`（真实参数下 exit 0 即合法）。
4. **冒烟**：文生图 1 张 + 编辑 1 张（编辑用 `--image` 自动路由；ffmpeg SSIM 判断是否原地）。
5. **回填**：`verified` 日期、`edit_ssim_verified`、价格档；`node scripts/gen-params-doc.mjs` 刷新文档。

## 422 探测法（fal）

对端点 POST 一条含**保证非法值**的 body（如 `quality:"bogus"`）+ 候选字段：FastAPI 会一次性回显全部字段的类型错误与枚举，免费拿到参数表。注意 fal 视频/图像队列"提交不校验 body"，探测必须用非法值，且探测完立即 cancel。
