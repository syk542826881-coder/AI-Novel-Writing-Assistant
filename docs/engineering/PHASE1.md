# Phase 1 Creative Workflow — 最小设计说明

> 状态：隔离候选（未纳入主线）  
> 基线：`170904de8cd5aea4bda7bde4dbf1169985b63e3b`  
> 产品裁定：驾驶舱主流程 + 三张专用关系图；复杂无限画布保留 V1.1

## Background

Phase 0 已固定上游底座与 Drama V1 入口开关。Phase 1 要打通可恢复的最小创作闭环，而不是一次性聊天生成整集剧本。

## Decision

1. **新建通用创作运行时表**，不硬改 `NovelWorkflowTask` / Director 表，也不整套复制 Novel Director。
2. **应用 SQLite/Postgres 是唯一权威**；artifact 版本、依赖、决策、检查点全部落库。
3. **决策表命名为 `CreativeWorkflowDecision`**，避免与既有 Novel 侧 `CreativeDecision`（小说创作决策笔记）撞名。
4. **确定性 Fake Provider** 驱动纵向切片测试；真实外部模型调用不属于本阶段验收。
5. **三张 graph projection** 只读权威数据；`CreativeViewState` 仅存布局/过滤/聚焦，删除后可重建。
6. **Orchestrator 拆分（R2）**：`CreativeWorkflowOrchestrator` 保留为薄 facade；步骤执行、确认门、导出、状态提交、连续性物化放入 `application/orchestration/` 内聚子模块，单文件不超过 700 行硬阈值。
7. **双库迁移（R3）**：PostgreSQL 与 SQLite 各有独立 `migration.sql`。PG 使用 `TIMESTAMP(3)` / `BOOLEAN` / `DOUBLE PRECISION` 与命名 `CONSTRAINT`/`ALTER TABLE ... ADD CONSTRAINT`；禁止把 SQLite 脚本字节级复制到 PG。
8. **Task Center `paused`（R3）**：创作工作流 `paused` 是一等状态（用户可见「已暂停」），不得映射为 `queued`；可筛选、可恢复、不可归档，并单独计入 overview `pausedCount`。

## Module Boundary

```text
server/src/modules/creativeWorkflow/
  domain/types.ts
  application/
    CreativeRuntimeService.ts
    CreativeArtifactService.ts
    CreativeWorkflowOrchestrator.ts          # thin facade
    orchestration/
      executeGenerationStep.ts
      confirmStep.ts
      commitStateStep.ts
      exportPackage.ts
      materializeContinuity.ts
      resolveUpstreamVersions.ts
      parseJson.ts
      index.ts
    providers/DeterministicCreativeProvider.ts
    graph/CreativeGraphProjectionService.ts
  http/creativeWorkflowRoutes.ts
  index.ts
```

- HTTP：`/api/creative-workflow/*`（独立于 production `/api/drama` flag，便于离线验证）
- Task Center：`creative_workflow` kind + `CreativeWorkflowTaskAdapter`
- 不删除、不改写现有 Drama production 服务主链
- 对外公共契约仍经 `CreativeWorkflowOrchestrator` / `creativeWorkflowOrchestrator` 导出

## Dual-Database Migrations

| 路径 | 方言 | 说明 |
| --- | --- | --- |
| `server/src/prisma/migrations/20260711030000_creative_workflow_phase1/migration.sql` | PostgreSQL | 与 `schema.prisma` 对齐；禁止 `DATETIME` |
| `server/src/prisma/migrations.sqlite/20260711030000_creative_workflow_phase1/migration.sql` | SQLite | 测试与本地 SQLite 路径 |

验证约定：

- 合同测试证明 PG ≠ SQLite 字节拷贝，并覆盖新表 / FK / 索引 / 布尔 / 浮点 / 时间戳约定。
- SQLite 路径必须实际 `exec` `migration.sql`（不仅 `prisma db push`）。
- 本候选**未**对真实/外部 PostgreSQL 做运行时部署执行；若仓库无临时 PG harness，则合同测试对 SQLite 语法 fail-closed，并诚实记录该限制。

## Task Center Paused Semantics

- 共享类型：`TaskStatus` 含 `paused`；`TaskOverviewSummary.pausedCount` 单独计数。
- 适配器：`CreativeWorkflowTaskAdapter.mapStatus("paused") → "paused"`（禁止折叠为 `queued`）。
- 过滤：`status=paused` 返回已暂停任务；`status=queued` 不包含它们。
- 恢复：沿用既有 retry/recovery 路由（「继续创作」）。
- 归档：`paused` 不可归档。
- 前端：筛选器与状态文案为「已暂停」；`ACTIVE_STATUSES` 包含 `paused`。
- 兼容：`NovelWorkflowTask` 等既有 kind 的 DB 枚举不含 `paused`。`TaskCenterService.listTasks` 在 `status=paused` 时只查询 `creative_workflow`，不把 paused 传入其他 adapter；`NovelWorkflowTaskAdapter.list` 类型签名排除 paused（类型层，行为与 baseline 一致）。

## Vertical Slice Steps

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

## State Commit Boundary

- 剧本未 `accept`/`lock` 前，`DramaStateEntry` 不得出现 `accepted` 正式状态。
- `episode.commit_state` 必须能追溯到具体 `EpisodeScript` 版本与用户 accept 决策。

## Graph Projections

| viewType | 数据来源 |
| --- | --- |
| `character_relationship` | 接受的人物关系 artifact + `DramaRelationship` |
| `storyworld` | 接受的地图/人物 + world entities |
| `series_structure` | 分集地图 + Promise 设置/推进/兑现边 |

## 采纳前审计收口（2026-07-11）

以下事项是 Phase 1 候选纳入 beta/main 前的**阻断性验收项**，不得以“候选已跑通”或后续 Phase 3 再处理为由跳过。

1. **验收资产必须随候选提交**：`creativeWorkflowPhase1.test.js`、Task Center paused 回归测试及其必要夹具必须进入待采纳提交；报告中的通过结果必须能在该提交、干净临时 SQLite 与 Node 24 上独立复现。
2. **确认门必须绑定当前状态与目标产物**：`confirm` 只能在 task 处于 `waiting_confirmation`、且请求 `stepKey` 等于 `currentItemKey` 时执行。提供 `versionId` 时，服务端必须确认它属于当前项目、当前确认步骤对应的 artifact stable key，且仍可接受；不得允许提前确认、跨步骤确认或接受同项目的错误产物类型。
3. **候选层不得污染正式事实投影**：人物关系、伏笔、分场等在用户接受前可以作为候选 artifact 或候选投影存在，但正式图谱、后续创作上下文与连续性查询不得把它们当作已确认事实。若保留查询行，必须带可筛选的候选/已确认来源状态，并仅向正式读取路径暴露 accepted/locked 来源。
4. **多表状态转换必须原子化**：版本创建与 supersede、依赖写入、确认决策与步骤推进、以及正式状态提交与事件记录，必须按各自业务边界使用事务；失败或并发请求不得留下半完成版本、孤立依赖、重复正式状态或错误的任务游标。
5. **迁移和集成验证**：保留 SQLite 空库实际执行；纳入主线前在临时 PostgreSQL 实例执行迁移。完成上述修复后，使用 Node 24 复跑 Phase 1 聚焦测试、client/server typecheck/build、`pnpm verify:phase0` 与 `git diff --check`。

建议新增的回归场景：提前/跨步骤 confirm 拒绝、同项目错误 artifact 的 confirm 拒绝、重复 confirm 幂等、候选关系/伏笔/分场不进入正式读取路径、事务中断回滚、并发确认与并发版本创建。

## Out of Scope (Phase 1)

- 复杂无限画布编辑（便签、框选、任意节点编辑）
- 真实模型调用与 Prompt Registry 全量新资产（可用 fake provider）
- 质量评审多模型编排、正式样本入库
- 写入 `server/dev.db`
- PostgreSQL 运行时部署执行（无临时 harness；仅合同测试 + 诚实限制说明）
