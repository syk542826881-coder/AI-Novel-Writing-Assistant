# 后端测试基础设施

本仓库的长期业务逻辑主要在 [`server/tests/`](../../server/tests/) 下，使用 **Node 内置 `node:test`** 与 **`node:assert/strict`**。默认测试入口会先构建 `@ai-novel/shared` 与 `@ai-novel/server`，再运行日常快速测试。

## 运行方式

```bash
# 在仓库根目录（推荐）
pnpm test

# 仅运行后端快速测试
pnpm --filter @ai-novel/server test

# 已经构建过时，只运行后端快速测试文件
pnpm --filter @ai-novel/server test:node

# 运行真实 Prisma / 迁移 / 兼容性等重型集成测试
pnpm --filter @ai-novel/server test:integration

# 完整测试入口：后端快速测试 + 后端集成测试 + 客户端测试
pnpm test:all

# 仅运行客户端 node:test 合约测试
pnpm test:client
```

单次只跑某一文件示例：

```bash
cd server && pnpm run build && node --test --test-force-exit tests/chapterLifecycleState.test.js
```

后端测试由 [`server/scripts/run-tests.cjs`](../../server/scripts/run-tests.cjs) 维护分组。默认 `test` / `test:node` 会排除真实 SQLite 链路、迁移烟测、RAG 兼容导入、提示词治理扫描等重型文件；这些文件仍由 `test:integration` 和 `test:all` 覆盖。客户端测试使用 Node 的 `--experimental-strip-types` 直接运行 TypeScript 源测试，不需要单独构建客户端。

## 退出与超时（Phase 0 硬规则）

历史 fast 模式曾用进程内 `require(testFile)` 加载用例。部分路由/HTTP 测试会留下未关闭的 server 或 timer，导致：

- 用例其实已经跑完；
- 进程却不退出；
- 外层只剩 `pnpm` wrapper，看起来像“卡死”。

当前规则：

1. `run-tests.cjs` **始终**通过子进程执行：
   `node --test --test-force-exit <files...>`
2. 子进程结束后，wrapper **必须** `process.exit(status)`，把真实退出码向上传递。
3. 默认 wall-clock 超时：
   - fast：10 分钟
   - integration：15 分钟
   - all：25 分钟
   可用环境变量 `PHASE0_TEST_TIMEOUT_MS` 或 `TEST_TIMEOUT_MS` 覆盖。
4. 超时退出码为 `124`。
5. 若需要落盘日志，必须用 **pipefail 保留原退出码** 的包装，例如：

```bash
# 正确：保留命令退出码
bash scripts/run-with-timeout-log.sh 600 /tmp/server-fast.log -- \
  pnpm --filter @ai-novel/server test:node
echo $?   # 应等于测试进程状态

# 错误：裸管道 + tail 会掩盖失败
# pnpm --filter @ai-novel/server test:node | tail -80   # 禁止用于验收
```

## 覆盖重点

现有用例已覆盖包括但不限于：结构化 LLM 解析与降级（[`structuredInvoke.test.js`](../../server/tests/structuredInvoke.test.js)）、导演运行时与 Worker（[`directorRuntimeStore.test.js`](../../server/tests/directorRuntimeStore.test.js)、[`directorWorker.test.js`](../../server/tests/directorWorker.test.js)）、小说工作流恢复（[`novelWorkflowRecoveryNormalization.test.js`](../../server/tests/novelWorkflowRecoveryNormalization.test.js)）、提示词治理注册（[`prompting-governance.test.js`](../../server/tests/prompting-governance.test.js)）、Drama V1 feature flag（[`featureFlags.test.js`](../../server/tests/featureFlags.test.js)）。

新增纯函数或状态时，请在 `tests/` 下增加对应 `*.test.js`，保持与既有风格一致：**先 `pnpm run build`**，再 **`require("../dist/...")`** 引用编译产物。

## 与其它质量门禁

根目录 `pnpm typecheck` / `pnpm lint` 与各包脚本互补；Phase 0 聚合门禁为 `pnpm run verify:phase0`（内含聚焦测试、空白 SQLite smoke 与超时保护）。大改动 Director/Prisma 时务必本地跑通 `pnpm test` 后再提交。
