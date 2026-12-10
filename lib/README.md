# lib/ — vendored 共享层

`forge-core.mjs` 来自 [x-rush/forge-core](https://github.com/x-rush/forge-core)，**不要手改**。
更新方式：在本地同时检出两个仓库后运行 `node scripts/sync-core.mjs`（读取 `../forge-core/forge-core.mjs`），
然后把 `lib/forge-core.mjs`、`lib/forge-core.sha256`、`lib/FORGE_CORE_COMMIT` 一起提交。

`scripts/verify.mjs` 会校验 vendored 副本与 sha256 锁一致。
