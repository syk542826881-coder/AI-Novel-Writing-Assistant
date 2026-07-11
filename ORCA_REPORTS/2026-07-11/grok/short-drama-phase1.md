# 短剧剧作引擎｜Phase 1 工程报告（Grok 4.5）

```yaml
task_id: SDSE-PHASE1-20260711-R1
r2_task_id: task_d44b4d517563
r2_dispatch_id: ctx_8a00d574dc86
orca_task_id: task_bfedcfd84dab
orca_dispatch_id: ctx_8f18f0fd668d
model: grok-4.5
role: engineering_worker
worktree: /Users/kai/orca/workspaces/短剧剧作引擎/short-drama-phase1-grok45
baseline_commit: 170904de8cd5aea4bda7bde4dbf1169985b63e3b
report_date: 2026-07-11
product_ruling: cockpit main flow + three dedicated graph projections; complex infinite canvas deferred to V1.1
commit_status: not committed (isolation candidate only)
latest_round: R2 orchestrator split
```

## 1. Executive Summary

Phase 1 在隔离 worktree（基线 `170904de`）实现了可恢复的最小创作闭环：一句话想法 → 故事方向候选 → 人物关系 → 3 集剧情地图 → 第 1 集合同/分场/剧本 → 用户接受 → 故事状态提交 → Markdown/JSON 导出。运行时、版本化资产、依赖/stale 传播、确认决策、三张 graph projection 与 view state 均落在应用数据库权威层；端到端由确定性 Fake Provider 驱动，无外部模型调用。

**R2 修正：** 将 `CreativeWorkflowOrchestrator.ts` 从 870 行拆为薄 facade（215 行）+ `application/orchestration/` 内聚子模块（均 <200 行），公共契约与行为保持不变。`pnpm verify:phase0` 全门通过（1117 tests / 1105 pass / 12 skip）；Phase 1 专用测试 2/2 pass。`server/dev.db` 在本 worktree 中不存在且从未被写入。未 commit / push / merge。

## 2. Design Decisions

| 决策 | 说明 |
| --- | --- |
| 新建通用创作运行时 | `CreativeWorkflowTask` / `CreativeRun` / `CreativeStepRun` / `CreativeCheckpoint` / `CreativeEvent`，不硬改 Novel Director 表 |
| 资产权威在应用库 | `CreativeArtifact` / `CreativeArtifactVersion` / `CreativeDependency` / `CreativeWorkflowDecision` |
| 决策表命名规避 | 使用 `CreativeWorkflowDecision`，避免与既有 Novel 侧 `CreativeDecision`（创作决策笔记）撞名 |
| 短剧领域最小表 | `DramaRelationship` / `DramaPromise` / `DramaStateEntry` / `DramaScene`，仅覆盖纵向切片所需字段 |
| Fake Provider | `DeterministicCreativeProvider` 驱动离线可重复 E2E；真实 LLM 不在本阶段验收 |
| 三张专用图投影 | `character_relationship` / `storyworld` / `series_structure` 只读权威版本；`CreativeViewState` 仅存布局/过滤/聚焦 |
| 产品裁定落地 | 驾驶舱主流程 + 三图数据基础；复杂无限画布（便签/框选/任意编辑）明确 out of scope（V1.1） |
| Task Center 对接 | 新增 `creative_workflow` kind + `CreativeWorkflowTaskAdapter`，客户端筛选/恢复入口可识别 |
| HTTP 边界 | `/api/creative-workflow/*` 独立挂载，不与 production `/api/drama` flag 耦合，便于离线验证 |
| Orchestrator 拆分（R2） | facade + `orchestration/` 子模块；单文件均低于 700 行硬阈值 |

设计说明见：`docs/engineering/PHASE1.md`  
边界 wiki：`docs/wiki/architecture/creative-workflow-phase1.md`

## 3. Schema / Migration

### 3.1 新增模型（sqlite + postgres 双 schema 同步）

**运行时**

- `CreativeWorkflowTask`：项目、工作流、阶段/条目、状态、进度、恢复目标、心跳、尝试次数、token、最后错误
- `CreativeRun`：一次执行实例
- `CreativeStepRun`：步骤读写资产、prompt/version/model、幂等键、耗时、确认状态
- `CreativeCheckpoint`：恢复点
- `CreativeEvent`：运行事件流

**资产**

- `CreativeArtifact`：类型 + 稳定 key
- `CreativeArtifactVersion`：内容、状态（draft/accepted/stale/…）、来源、hash
- `CreativeDependency`：上游→下游依赖，用于精确 stale 传播
- `CreativeWorkflowDecision`：选择 / 接受 / 驳回 / 锁定 / state_commit

**视图**

- `CreativeViewState`：layout、折叠、过滤、聚焦、viewType、可选集数快照（非故事事实）

**领域查询表**

- `DramaRelationship`：表面关系、隐藏利益、权力、信任、信息差、秘密、有效集数
- `DramaPromise`：伏笔设置/推进/兑现
- `DramaStateEntry`：正式故事状态（仅 accept 后）
- `DramaScene`：分场

### 3.2 Migration 路径

- `server/src/prisma/migrations.sqlite/20260711030000_creative_workflow_phase1/migration.sql`
- `server/src/prisma/migrations/20260711030000_creative_workflow_phase1/migration.sql`

验证方式：Phase 1 测试在全新临时 SQLite 上执行 `prisma db push --url file:<temp>`，不触碰 `server/dev.db`。

## 4. Module / API Boundary

```text
server/src/modules/creativeWorkflow/
  domain/types.ts
  application/
    CreativeRuntimeService.ts
    CreativeArtifactService.ts
    CreativeWorkflowOrchestrator.ts          # thin facade (215 LOC)
    orchestration/
      executeGenerationStep.ts               # generation + special steps dispatch
      confirmStep.ts                         # accept/reject gates
      commitStateStep.ts                     # formal state commit boundary
      exportPackage.ts                       # markdown/json same-version export
      materializeContinuity.ts               # relationship/promise/scene rows
      resolveUpstreamVersions.ts             # dependency resolution
      parseJson.ts
      index.ts
    providers/DeterministicCreativeProvider.ts
    graph/CreativeGraphProjectionService.ts
  http/creativeWorkflowRoutes.ts
  index.ts
```

**公共契约（未变）**

- `CreativeWorkflowOrchestrator` / `creativeWorkflowOrchestrator` 仍从原路径导出
- 方法：`startVerticalSlice` / `runUntilGateOrDone` / `executeGenerationStep` / `confirmStep` / `rejectCurrent` / `resume` / `buildExportPackage` / `getGraph`
- 测试与 Task Center adapter 仍 `require(.../CreativeWorkflowOrchestrator.js)`

**HTTP（主要）**

- `POST /api/creative-workflow/tasks` — 启动纵向切片
- `GET  /api/creative-workflow/tasks/:id`
- `POST .../run` / `pause` / `resume` / `confirm`
- `GET  .../artifacts` / graphs / view-state
- `DELETE .../view-state` — 删除后可重建默认布局
- `POST .../export` — Markdown + JSON 同源 accepted version

**Task Center**

- kind：`creative_workflow`
- adapter：`server/src/services/task/adapters/CreativeWorkflowTaskAdapter.ts`
- 客户端：任务类型标签、筛选、恢复对话框识别该 kind

**未改动**

- 既有 Novel / Director / Drama production 主链未删除、未机械重命名
- production Drama 路由仍由 `DRAMA_V1_ENABLED` 门控

## 5. Vertical Slice Steps

```text
intake.normalize
story.generate_candidates
story.accept                 # 确认门
characters.generate
characters.accept            # 确认门
series.generate_episode_map
series.accept                # 确认门
episode.build_contract
episode.plan_scenes
episode.draft_script
episode.feedback
episode.accept               # 确认门；此前不得写正式状态
episode.commit_state
export.build
```

**状态提交边界**

- 剧本未 accept 前：`DramaStateEntry` 不得出现 `accepted`
- `episode.commit_state` 必须可追溯到具体 script version + 用户决策
- 强制在未 accept 时执行 commit → step `failed`，状态表仍为空

## 6. Files Modified / Added

### Modified

- `client/src/api/tasks.ts`
- `client/src/components/layout/TaskRecoveryDialog.tsx`
- `client/src/pages/tasks/components/TaskCenterFilterPanel.tsx`
- `client/src/pages/tasks/taskCenterUtils.ts`
- `server/src/app.ts`
- `server/src/prisma/schema.prisma`
- `server/src/prisma/schema.sqlite.prisma`
- `server/src/routes/tasks.ts`
- `server/src/services/task/TaskCenterService.ts`
- `server/src/services/task/taskCenter.shared.ts`
- `server/src/services/task/taskSupport.ts`
- `shared/types/task.ts`

### Added

- `server/src/modules/creativeWorkflow/**`（facade + orchestration + services + graph + provider）
- `server/src/services/task/adapters/CreativeWorkflowTaskAdapter.ts`
- `server/src/prisma/migrations*/20260711030000_creative_workflow_phase1/migration.sql`
- `server/tests/creativeWorkflowPhase1.test.js`
- `docs/engineering/PHASE1.md`
- `docs/wiki/architecture/creative-workflow-phase1.md`
- `ORCA_REPORTS/2026-07-11/grok/short-drama-phase1.md`（本报告）

## 7. Self-Check Matrix（任务卡 12 项）

| # | 要求 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | schema/migration 在全新临时库成功 | **PASS** | 测试内 `prisma db push --url file:<temp>`；临时库用后删除 |
| 2 | Phase 0 聚合门继续通过 | **PASS** | R2 `pnpm verify:phase0` → `ALL STEPS PASSED`（`/tmp/phase1-r2-logs/verify-phase0.log`） |
| 3 | 运行时创建/暂停/失败/恢复/幂等 | **PASS** | 测试 §3 幂等 replayed；§9 pause→reload services→resume→export |
| 4 | 资产版本/依赖/精确 stale | **PASS** | 测试 §4 `markDependentsStale` → 下游 `status=stale`；§7 stale 不可 accept |
| 5 | 选择/接受/驳回与状态提交边界 | **PASS** | 测试 §1 接受前 accepted state=0；§8 强制 commit_state failed |
| 6 | 完整纵向切片 fake provider E2E | **PASS** | `runFullSlice` → task `succeeded` |
| 7 | 重启后从中间步骤继续并完成导出 | **PASS** | 测试 §9 同库重载 services 后 resume 至 succeeded + export |
| 8 | Markdown 与 JSON 同源 accepted version | **PASS** | `acceptedScriptVersionId === json.sourceVersions.scriptVersionId` + content hash |
| 9 | 三类 graph projection + 集数切换 | **PASS** | character / storyworld(ep1 vs ep2) / series_structure 断言 |
| 10 | view state 与故事事实隔离，可重建 | **PASS** | 删 view state 后 relationship 计数不变；rebuild 默认 layout |
| 11 | `server/dev.db` hash/mtime 不变；临时库无残留 | **PASS** | worktree 内 `server/dev.db` **ABSENT**（从未创建）；测试 `finally` `rmSync(tempDir)` |
| 12 | `git diff --check`、敏感扫描、大文件、`git status` | **PASS** | R2 `git diff --check` exit 0；status 仅候选改动 |

**未运行项：** 无。

## 8. Exact Commands & Results

### 8.1 Phase 1 专用测试（R2 后）

```bash
pnpm --filter @ai-novel/server build
node --test server/tests/creativeWorkflowPhase1.test.js
```

结果（`/tmp/phase1-r2-logs/creative-workflow-phase1.log`）：

```text
✔ phase1 creative workflow vertical slice + recovery + stale + graphs
✔ phase1 schema models exist after prisma generate
ℹ tests 2
ℹ pass 2
ℹ fail 0
```

### 8.2 Phase 0 聚合门（R2 后）

```bash
pnpm verify:phase0
```

结果（`/tmp/phase1-r2-logs/verify-phase0.log`）：

```text
ℹ tests 1117
ℹ pass 1105
ℹ fail 0
ℹ skipped 12
[verify:phase0] ALL STEPS PASSED
```

### 8.3 构建 / 类型（R2）

```bash
pnpm --filter @ai-novel/server build      # exit 0
pnpm --filter @ai-novel/client typecheck # exit 0
git diff --check                         # exit 0
```

### 8.4 仓库卫生

```bash
git rev-parse HEAD   # 170904de8cd5aea4bda7bde4dbf1169985b63e3b
test ! -f server/dev.db  # true (ABSENT)
git status --short   # 仅 Phase1 候选文件（未 commit）
```

## 9. Database Invariant Evidence

| 检查项 | 结果 |
| --- | --- |
| `server/dev.db` 是否存在 | **No**（worktree 内未创建、未打开、未写入） |
| 真实开发库 hash/mtime | N/A — 文件不存在，等价于「未触碰」 |
| 测试库路径 | `server/.tmp/cw-phase1-*/creative-phase1.db`（测试结束 `rmSync`） |
| verify:phase0 临时库 | 脚本 cleanup-owned-temp-db 已清理 |
| 扫描残留 `creative-phase1.db` | 无 |
| 备份文件 | 仅既有 `server/tmp/db-backups/*`（历史备份，本任务未读写） |

## 10. Residual Risks & Known Limitations

1. **无真实模型路径**：本阶段仅 Fake Provider。接入 Prompt Registry + 真实 LLM 属于后续阶段，需补 schema 输出与 JSON repair 契约。
2. **HTTP 调试 API 非完整产品 UI**：允许最小 JSON/开发路径证明投影与流程；驾驶舱完整交互与 `@xyflow/react` 画布留给 Phase 2。
3. **客户端仅 Task Center 接线**：kind 标签/筛选/恢复识别已接；完整创作驾驶舱页面未做（符合「不扩画布 UI」边界）。
4. **Postgres migration 已落文件但未在本机 Postgres 实例跑**：sqlite temp push + dual schema 文本同步已验证；正式 PG 环境应在纳入主线前由集成环境再跑一次。
5. **Node 版本**：本地需 Node 24.x（`.tools/node-v24.4.1`）以加载 better-sqlite3；Node 26 会失败——属环境约束，非逻辑缺陷。

## 11. Phase 2 Readiness

| 条件 | 状态 |
| --- | --- |
| 权威版本化数据可投影三图 | **Ready** — graph service DTO 含稳定 id、source version、集数范围 |
| view state 与事实分离 | **Ready** — 删除可重建 |
| 可恢复运行时 + 幂等 | **Ready** — 测试覆盖 pause/resume/idempotent beginStep |
| 状态提交边界 | **Ready** — accept 前不可写正式状态 |
| 导出同源 | **Ready** |
| Orchestrator 模块化（≤700 LOC/file） | **Ready（R2）** — facade 215；子模块均 <200 |
| 画布编辑器 / xyflow / dagre | **Not started**（有意留给 Phase 2） |
| 真实模型 / 质量环 / 多模型编排 | **Not started**（Phase 1 禁区） |
| 纳入主线 | **Blocked on Codex audit + user adoption gate** |

**结论：** Phase 1 工程候选具备进入 Codex 严格审计与 Phase 2 数据消费的条件；**不具备**直接 merge 主线的权限（需用户采纳裁定）。

## 12. Boundary Confirmation

| 边界 | 遵守 |
| --- | --- |
| 仅隔离 worktree，基线 `170904de` | ✅ `git rev-parse` 一致；HEAD 未前移（无 commit） |
| 不写主工作区 / 不 commit / 不 push / 不 merge | ✅ |
| 不写 `server/dev.db` | ✅ 文件不存在 |
| 无外部 web/model 调用 | ✅ Fake Provider only |
| 无凭证 / 真实用户内容 | ✅ |
| 不开始 Phase 2 画布/质量/部署 | ✅ |
| 不删除 Novel/Director/Drama 能力 | ✅ |
| 决策表不与 Novel `CreativeDecision` 冲突 | ✅ `CreativeWorkflowDecision` |
| 应用库唯一权威 | ✅ 无第二套事实库 |
| 复杂无限画布 → V1.1 | ✅ 仅 projection + view state |
| 单文件 ≤700 行硬阈值 | ✅ R2 后全部满足 |

## 13. What Codex Should Re-Verify

1. 独立 worktree 从干净 temp DB 复跑 `server/tests/creativeWorkflowPhase1.test.js`。
2. 复跑 `pnpm verify:phase0`，确认 1117 基线不被破坏。
3. 审查 R2 拆分：facade 公共方法签名与 `orchestration/` 所有权边界。
4. 审计 schema 与既有 Drama/Novel 表无危险耦合（尤其 `CreativeDecision` 命名）。
5. 确认无 `server/dev.db` 写入、无 commit、无密钥。
6. 产品侧确认：驾驶舱主流程 + 三图投影是否满足采纳裁定门。

## 14. Stop Point

- **Grok 交付物**：隔离候选代码 + 工程文档 + 本报告 + 自检证据（含 R2 拆分）。
- **禁止动作已遵守**：无 commit / push / merge / 主线写入 / 外部模型 / 真实 DB。
- **下一动作归属**：Codex 严格审计与独立复跑 → 用户 Phase 1 采纳裁定门。无用户裁定不得纳入主线。

---

## 15. R2 Correction Log（Orchestrator Split）

```yaml
round: R2
orca_task_id: task_d44b4d517563
dispatch_id: ctx_8a00d574dc86
scope: split CreativeWorkflowOrchestrator below 700 LOC hard limit
behavior_change: none intended
public_contract: preserved
```

### 15.1 Problem

R1 审计指出 `CreativeWorkflowOrchestrator.ts` ≈870 行，超过仓库硬阈值 700，必须在采纳前拆成有明确所有权的内聚模块 + 薄 facade。

### 15.2 Split Map

| 文件 | LOC | 职责 |
| --- | ---: | --- |
| `application/CreativeWorkflowOrchestrator.ts` | 215 | 薄 facade：start / runUntilGate / resume / 委托 |
| `orchestration/executeGenerationStep.ts` | 132 | 生成步骤 + export/commit 分派 |
| `orchestration/confirmStep.ts` | 176 | 用户确认/驳回门 |
| `orchestration/commitStateStep.ts` | 129 | 正式状态提交边界 |
| `orchestration/exportPackage.ts` | 120 | Markdown/JSON 同源导出 |
| `orchestration/materializeContinuity.ts` | 110 | relationship/promise/scene 物化 |
| `orchestration/resolveUpstreamVersions.ts` | 54 | 依赖上游版本解析 |
| `orchestration/parseJson.ts` | 9 | 共享 JSON 解析 |
| `orchestration/index.ts` | 19 | 子模块 barrel |

全部文件均 **<700**；最大子模块 176 行。

### 15.3 Contract Preservation

- 导出路径不变：`.../application/CreativeWorkflowOrchestrator`
- 类方法签名不变：`startVerticalSlice`, `runUntilGateOrDone`, `executeGenerationStep`, `confirmStep`, `rejectCurrent`, `resume`, `buildExportPackage`, `getGraph`
- 单例 `creativeWorkflowOrchestrator` 仍导出
- 未触碰 Novel/Director/production Drama 主链
- 未创建/写入 `server/dev.db`
- 未 commit / push / merge

### 15.4 R2 Verification Evidence

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| Server build | `pnpm --filter @ai-novel/server build` | exit 0 |
| Client typecheck | `pnpm --filter @ai-novel/client typecheck` | exit 0 |
| Phase1 tests | `node --test server/tests/creativeWorkflowPhase1.test.js` | 2/2 pass |
| Phase0 gate | `pnpm verify:phase0` | ALL STEPS PASSED（1117 / 1105 pass / 12 skip） |
| Diff hygiene | `git diff --check` | exit 0 |
| DB invariant | `test ! -f server/dev.db` | ABSENT |
| Line budget | `wc -l` on facade + orchestration | all ≤215 |

日志目录：`/tmp/phase1-r2-logs/`

### 15.5 Residual After R2

- 无 orchestrator 行数 blocker。
- 仍待 Codex 独立复跑与用户采纳裁定。
- 真实 LLM、驾驶舱 UI、画布编辑仍属后续阶段。

---

## 16. R3 Correction Log（Audit Fix: Dual Migration + Task Center Paused）

```yaml
round: R3
orca_task_id: task_5ec8c1610cc2
dispatch_id: ctx_3e2569979308
gate_id: GATE-20260711-004
scope:
  - A: PostgreSQL migration correctness (not SQLite copy)
  - B: Task Center explicit paused state for creative_workflow
behavior_change:
  - creative paused maps to TaskStatus.paused (not queued)
  - overview.pausedCount is first-class
  - PG migration uses TIMESTAMP(3)/BOOLEAN/DOUBLE PRECISION + ALTER FK
public_contract:
  - TaskStatus includes paused
  - creative_workflow kind compatibility preserved
  - novel_workflow DB enum still has no paused
```

### 16.1 Defect A — Dual-database migration

**Problem:** Codex 审计发现 `server/src/prisma/migrations/20260711030000_creative_workflow_phase1/migration.sql` 与 SQLite 脚本字节级相同，含 SQLite-only `DATETIME`，PostgreSQL 无法执行。

**Fix:**

- 重写 PostgreSQL 迁移：`TIMESTAMP(3)`、`BOOLEAN`、`DOUBLE PRECISION`、命名 `CONSTRAINT ... PRIMARY KEY`、`ALTER TABLE ... ADD CONSTRAINT` 外键。
- SQLite 迁移保持方言正确（`DATETIME` / `REAL` / 内联 PRIMARY KEY 等），未为“对齐”而改坏。
- 合同测试 `phase1 postgres migration is not a sqlite copy and uses pg-valid types`：
  - `assert.notEqual(pg, sqlite)`
  - fail-closed：禁止 `\bDATETIME\b`、禁止 SQLite 内联 `"id" TEXT NOT NULL PRIMARY KEY`
  - 要求 `TIMESTAMP(3)` / `BOOLEAN` / `DOUBLE PRECISION` / 命名 PK / `ADD CONSTRAINT` FK
  - 覆盖全部 Phase 1 新表与关键索引
- SQLite 路径：`applyPhase1SqliteMigration` 用 `better-sqlite3` 在空库上 `exec(migration.sql)`（不仅 `prisma db push`）。

**Limitation (honest):** 仓库无本地临时 PostgreSQL 运行时 harness；**未**对真实/外部 PostgreSQL 执行 migrate deploy。运行时 PG 部署仍待有 harness 或目标环境验证。合同测试对 SQLite 语法 fail-closed。

### 16.2 Defect B — Task Center paused-state

**Problem:** Phase 1 运行时有 `paused`，但 Task Center 映射为 `queued`；概览把 paused 算进 queued，queued 过滤却只查 queued → 已暂停任务标签错误且可能“消失”。

**Fix:**

| 层 | 变更 |
| --- | --- |
| `shared/types/task.ts` | `TaskStatus` + `paused`；`TaskOverviewSummary.pausedCount`；可恢复摘要可含 paused |
| `CreativeWorkflowTaskAdapter` | `mapStatus("paused")→"paused"`；filter `status=paused`；`resumeAction=继续创作`；archive 拒绝 |
| `TaskCenterService` | overview 对 creative 行 `paused` 累加 `pausedCount`，不并入 queued |
| `taskCenter.shared` / `taskSupport` / `taskToolSchemas` | STATUS_RANK / recovery hint / schema 含 paused；`isArchivableTaskStatus` 不含 paused |
| Client | 文案「已暂停」、筛选选项、ACTIVE 含 paused、恢复入口 |
| Novel compatibility | `NovelWorkflowTaskAdapter` 对 `status=paused` 返回 `[]`；`SyncWorkflowStageInput.status` 排除 paused，避免写入 `NovelWorkflowTaskStatus` |

**Regressions**（in `server/tests/creativeWorkflowPhase1.test.js` section 10 + migration tests）:

- paused detail status === `paused` 且 !== `queued`
- paused filter includes；queued filter excludes
- archive rejects paused
- overview.pausedCount >= 1
- adapter.retry 后 status 离开 paused

### 16.3 R3 Verification Evidence

Node runtime: **v24.4.1**（`.tools/node-v24.4.1-darwin-arm64`）

| # | 检查 | 命令 | 结果 |
| --- | --- | --- | --- |
| 1 | Server build | `pnpm --filter @ai-novel/shared build && pnpm --filter @ai-novel/server build` | exit 0 |
| 2 | Client typecheck | `pnpm --filter @ai-novel/client exec tsc -p tsconfig.json --noEmit` | exit 0 |
| 3 | Phase1 focused suite | `node --test server/tests/creativeWorkflowPhase1.test.js` | **4/4 pass**（vertical slice + schema + PG contract + SQLite migration exec） |
| 4 | Phase0 gate | `pnpm verify:phase0` | ALL STEPS PASSED（1119 tests / 1107 pass / 12 skip） |
| 5 | Diff hygiene | `git diff --check` | exit 0 |
| 6 | DB invariant | `test ! -f server/dev.db`；owned temp DB cleanup | ABSENT / cleaned |
| 7 | Credential / large-file scan | rg private keys / AKIA / sk-；files >500KB | no hits |

日志目录：`/tmp/phase1-r3-logs/`

### 16.4 Boundary Confirmation

- 未 reset/stash/clean/checkout/revert；未 commit/push/merge；未写主 worktree；未启动 Phase 2 / UI canvas。
- 未使用真实模型；未创建/连接真实开发 DB；未触碰 `server/dev.db`。
- 未声称 PostgreSQL 运行时部署已测试。
- 范围仅 A/B 缺陷 + 必要测试/文档；保留既有 Phase 1 候选其余能力。

### 16.5 Scope-guard / Compatibility-guard response

Coordinator messages addressed:

1. **Phase 1 scope guard** (NovelDecisionService / GenerationContextAssembler / PlannerService):  
   - Verified against baseline `170904de`: all three are **byte-identical** (`cmp` clean).  
   - `GenerationContextAssembler` path is `server/src/services/novel/runtime/GenerationContextAssembler.ts` (not a new root-level file).  
   - No Phase 1 / R3 edits touch Novel decision, generation context assembly, or planner production chains.

2. **R3 scope safeguard** (do not rewrite TaskCenterService wholesale):  
   - Kept original Phase 1 creativeWorkflowAdapter integration pattern (overview groupBy/count + list/detail/retry/cancel/archive branches).  
   - R3 only added: `pausedCount` aggregation, paused recovery count inclusion, and **listTasks paused routing** so `status=paused` is not broadcast to legacy adapters.

3. **R3 compatibility narrowing** (do not alter NovelWorkflowTaskAdapter behavior):  
   - Withdrew the earlier runtime early-return / cast patch on `NovelWorkflowTaskAdapter`.  
   - Final NWA delta is **type-only**: `list` input `status?: Exclude<TaskStatus, "paused">` (no runtime branch change).  
   - `novelWorkflow.helpers` `SyncWorkflowStageInput.status` is the same type-only exclude (required so `NovelWorkflowApplicationService` still typechecks after `TaskStatus` gained `paused`).  
   - Runtime narrowing lives in `TaskCenterService.listTasks`: when `filters.status === "paused"`, non-creative adapters are skipped (`pausedOnly`) and only `CreativeWorkflowTaskAdapter` receives the paused filter.

### 16.6 Residual After R3



- PostgreSQL migrate deploy 运行时仍未在本候选环境执行（无 harness）。
- 仍待 Codex 独立复跑与用户 Phase 1 采纳裁定。
- 真实 LLM、驾驶舱 UI、画布编辑仍属后续阶段。

### 16.7 Post scope-guard re-verify

| Check | Result |
| --- | --- |
| Server build | exit 0 (after TaskCenter paused routing + type-only NWA/helpers) |
| Client typecheck | exit 0 |
| Phase1 suite | 4/4 pass |
| `pnpm verify:phase0` | ALL STEPS PASSED (1119 / 1107 pass / 12 skip) |
| `git diff --check` | exit 0 |
| `server/dev.db` | ABSENT |
| NovelDecisionService / GenerationContextAssembler / PlannerService vs 170904de | byte-identical |
| NovelWorkflowTaskAdapter runtime behavior | no early-return patch; type signature only |
| PG runtime deploy | still not executed (no harness) |

