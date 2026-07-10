# Phase 0 验证手册

## 单一入口

```bash
pnpm run verify:phase0
```

实现脚本：`scripts/verify-phase0.cjs`

## 生产依赖安全门（独立于本地聚合门）

```bash
pnpm run audit:prod
# 精确命令：pnpm audit --prod --audit-level high
```

- **硬门**：exit 0，且 production **critical=0 / high=0**。
- **不**并入 `verify:phase0`，以免离线/无 registry 环境失去可重复聚合门。
- 最终 Phase 0 验收 = `verify:phase0` **且** `audit:prod`。
- moderate/low 可保留，但必须在 `ORCA_REPORTS/.../short-drama-phase0.md` 登记数量、主要包与后续计划；禁止用 audit ignore 掩盖 critical/high。

受控 overrides 见根 `pnpm-workspace.yaml` `overrides`（仅 patched 版本地板，说明写在工程报告）。


- **Fail-closed**：任一步失败即非零退出；不得加 `--force` 或吞掉错误。
- **默认包含 full server fast suite**（`pnpm --filter @ai-novel/server test:node`）。禁止降级为 report-only。
- 每一步都有 wall-clock 超时；超时退出码 `124`。
- 使用 `spawnSync` + `stdio: inherit`，**禁止** `| tail` / `| head` 掩盖退出码。
- 需要落盘日志时用：

```bash
bash scripts/run-with-timeout-log.sh 900 /tmp/verify-phase0.log -- pnpm run verify:phase0
echo $?   # 必须是命令本身退出码（pipefail + PIPESTATUS[0]）
```

## 分项命令

| 步骤 | 命令 | 说明 |
| --- | --- | --- |
| 工具链 | `node scripts/check-toolchain.cjs` | Node >=24、pnpm 10.6、corepack 契约 |
| 依赖完整性 | `node scripts/check-deps.cjs` | 工作区直接依赖存在 |
| Typecheck | `pnpm typecheck` | shared build + server/client/desktop |
| Build | `pnpm build` | client/server/shared |
| 测试库 schema | `node scripts/ensure-test-sqlite-schema.cjs` | 在 `os.tmpdir()/ai-novel-phase0-test-db/` 创建 **owned** `phase0-*.db` 并 push Prisma schema；**永不**使用 `server/dev.db` |
| DB 隔离安全测 | `node --test scripts/ensure-test-sqlite-schema.safety.test.cjs` | fail-closed 拒绝 dev.db；schema 失败后自清理 |
| Cleanup 语义测 | `node --test scripts/verify-phase0.cleanup-semantics.test.cjs` | 步骤失败必清理；cleanup 失败 hard fail |
| Cleanup 真实失败 | safety 套件中 directory-at-owned-path 用例 | `unlinkSync` 真实失败时 `--cleanup` 必须非零 |
| 聚焦 Drama | `pnpm --filter @ai-novel/server exec node --test --test-force-exit tests/dramaDecoupling.test.js tests/dramaForge.test.js tests/dramaPipelineContract.test.js` | 迁移前基线 |
| Feature flag 单测 | server/client `tests/featureFlags.test.js` | 默认关 / 显式开 |
| **Full server fast** | `pnpm --filter @ai-novel/server test:node`（由 `verify:phase0` 注入 owned `DATABASE_URL`） | **硬门禁**；使用本轮 temp DB，非 `server/dev.db` |
| 空白 SQLite smoke | `node scripts/smoke/server-blank-sqlite.cjs` | 临时目录 DB，不依赖开发者本机 dev.db |
| Drama flag smoke | `node scripts/smoke/drama-flag-smoke.cjs` | 关=404；开=API 可达 |
| Client route smoke | `node scripts/smoke/client-drama-route-smoke.cjs` | 源码契约 + 构建产物提示 |
| Desktop smoke | `node scripts/smoke/desktop-build-smoke.cjs` | 可自动化的 typecheck/build；不伪称 GUI |

## 测试库与隔离约定（硬边界）

- **聚合验证与 full server suite 使用 owned temp SQLite**：路径形如
  `os.tmpdir()/ai-novel-phase0-test-db/phase0-<id>.db`
  由 `scripts/ensure-test-sqlite-schema.cjs` 创建，并由 `verify-phase0` 注入 `DATABASE_URL` / `PHASE0_OWNED_DB_PATH`。
- **`server/dev.db` 永不作为 Phase 0 验证库**。指向该路径的 `DATABASE_URL`、`--check-path`、`--cleanup` 一律 fail-closed（非零退出，且不删除开发者库）。
- **成功与失败均清理本轮 owned DB**（含 `-journal` / `-wal` / `-shm`）：
  - `verify-phase0`：owned DB 创建后，任意步骤失败 / 超时 / 信号 / 异常都先走 `finally` 清理，再以真实失败码退出（helper 不得 `process.exit` 绕过 `finally`）。
  - `ensure-test-sqlite-schema`：文件 touch 之后、成功 marker 打印之前的任何失败（含 schema push / 注入失败）必须自行删除该 owned 路径，再保留真实非零码，避免父进程拿不到 path 时留下空库。
- **cleanup 失败 = hard fail**：所有验证步骤通过但 cleanup 失败时，聚合验证器必须非零退出；不得只打日志仍报成功。若步骤失败且 cleanup 也失败，保留原验证失败码为主结果，并明确记录 cleanup 失败。
- Smoke 使用系统临时目录创建独立 SQLite 文件，例如 `file:/tmp/.../phase0-smoke.db`
- 不读取 `.env` 中的密钥；smoke 只设置非敏感运行变量
- 不发起真实模型调用

## 桌面 GUI 限制

若当前环境无法启动真实 Electron GUI，`desktop-build-smoke` 只验证 typecheck/build 产物，并在报告中标记 **GUI smoke = skipped / known limitation**，不得写成 pass。

## 测试退出与超时

`run-tests.cjs` 硬规则（Codex hang 证据修复）：

1. 始终子进程 `node --test --test-force-exit`（不再 `require` 进程内加载）
2. wrapper `process.exit(status)` 传递真实退出码
3. 默认超时 fast 10m / integration 15m / all 25m；超时码 124
4. 默认 `--test-concurrency=1`（串行，避免 SQLite 并发锁放大）

```bash
bash scripts/run-with-timeout-log.sh 600 /tmp/server-fast.log -- \
  pnpm --filter @ai-novel/server test:node
echo $?
```

手动跑 full suite 时也应先创建 owned temp DB 并注入 `DATABASE_URL`，结束后 `--cleanup`；不要依赖或修改 `server/dev.db`。

若 full server suite 非零，**Phase 0 未通过**。必须列出精确失败数量与用例名，不得隐藏或降级门禁。
