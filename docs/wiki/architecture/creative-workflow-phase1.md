# Creative Workflow Phase 1 边界

## Background

短剧 V1 采用“驾驶舱主流程 + 三张专用关系图”。Phase 1 先把可恢复运行时与权威数据投影做对，UI 画布留给 Phase 2。

## Current Rule

1. 创作运行状态只写入 `CreativeWorkflowTask` / `CreativeRun` / `CreativeStepRun` / `CreativeCheckpoint` / `CreativeEvent`。
2. 成果版本只写入 `CreativeArtifact` / `CreativeArtifactVersion` / `CreativeDependency` / `CreativeWorkflowDecision`。
3. 连续性查询表：`DramaRelationship` / `DramaPromise` / `DramaStateEntry` / `DramaScene`。
4. 视图状态 `CreativeViewState` 不得写入故事事实；删除后必须可从权威数据重建默认布局。
5. 图谱投影 DTO 必须包含稳定 node/edge id、来源 artifact version、有效集数范围与变化原因。
6. 用户未接受剧本前，不得提交正式故事状态。
7. Markdown 与 JSON 导出来自同一 accepted script version，不得各自重新生成正文。
8. `CreativeWorkflowOrchestrator` 是对外 facade；步骤执行、确认、导出、状态提交、连续性物化落在 `application/orchestration/`，避免单文件超过 700 行硬阈值。
9. **双库迁移**：PostgreSQL `migrations/` 与 SQLite `migrations.sqlite/` 必须各自正确；PG 脚本不得是 SQLite 字节拷贝，不得含 `DATETIME`，应使用 `TIMESTAMP(3)` / `BOOLEAN` / `DOUBLE PRECISION` 与命名 FK 约束。
10. **Task Center `paused`**：创作工作流暂停状态是一等用户可见状态（「已暂停」），不得映射为 `queued`；可筛选、可恢复、不可归档，overview 使用独立 `pausedCount`。不得用字符串硬匹配掩盖错误映射。
11. **确认门是状态机边界**：确认请求必须匹配当前 `waiting_confirmation` task 的 `currentItemKey`，并校验待接受版本属于该步骤的目标 artifact；不能把 API 参数当作流程跳转权限。
12. **候选与正式投影隔离**：候选 artifact 可以生成查询投影，但正式图谱、后续创作上下文和连续性读取只能消费 accepted/locked 来源。若查询表同时承载候选，必须有来源状态并在读取时过滤。
13. **状态转换原子化**：版本/supersede/依赖、确认/决策/步骤推进、状态提交/事件分别以事务收口；并发或异常不能产生半完成事实或重复提交。
14. **候选可复验**：Phase 1 专用测试与 Task Center 回归测试必须进入候选提交；验收报告不能依赖未跟踪文件或工作区外的测试资产。

## Failure Modes

- 把 layout 坐标写进关系字段 → 禁止。
- 用 mock 掩盖未持久化恢复 → 禁止；测试必须走真实临时 SQLite。
- 复用 Novel `CreativeDecision` 表承载短剧工作流决策 → 禁止（命名冲突已用 `CreativeWorkflowDecision` 规避）。
- 把 orchestration 逻辑继续堆回 facade 导致超限 → 禁止；新步骤能力优先加在 `orchestration/` 子模块。
- 把 SQLite `DATETIME` 迁移原样复制到 PostgreSQL → 禁止；合同测试 fail-closed。
- 把 creative `paused` 折叠为 Task Center `queued` → 禁止；会导致概览与过滤不一致、任务“消失”。
- 把 Task Center 的 `paused` 写入 `NovelWorkflowTaskStatus` Prisma 查询 → 禁止（该枚举无 paused）。
- 在非 creative adapter 上为兼容 paused 做运行时行为改写 → 禁止；应在 `TaskCenterService` 路由层收窄，adapter 最多类型层 `Exclude<TaskStatus,"paused">`。
- 接受不属于当前确认步骤的版本，或由请求参数跳过确认顺序 → 禁止；服务端必须按当前 task 状态和 artifact stable key 拒绝。
- 把 candidate 关系、伏笔、分场直接混入正式图谱或后续上下文 → 禁止；这会把弱判断升级为故事事实。
- 将多次数据库写入拆散且无事务 → 禁止；失败或并发会留下无法恢复的中间状态。
- 用未提交测试支撑“候选已验收” → 禁止；测试必须与候选代码一并版本化。

## Related Modules

- `server/src/modules/creativeWorkflow/`
- `server/src/modules/creativeWorkflow/application/orchestration/`
- Task Center adapter `creative_workflow`
- 共享类型 `shared/types/task.ts`（`paused` / `pausedCount`）
- 迁移：`server/src/prisma/migrations/` 与 `migrations.sqlite/` 下 `20260711030000_creative_workflow_phase1`
- 既有 Drama production 仍由 `DRAMA_V1_ENABLED` 门控
