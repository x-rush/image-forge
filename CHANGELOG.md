# Changelog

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
