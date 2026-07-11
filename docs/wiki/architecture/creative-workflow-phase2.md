# Creative Cockpit Phase 2 边界

## Background

Phase 1 固定了创作运行时与权威投影。Phase 2 只做**只读体验层**：把 8 阶段驾驶舱与三张关系图变成新手可理解、可演示的产品路径。

## Current Rule

1. 故事事实仍只来自 Phase 1 权威层（artifact version / drama continuity tables / graph projection service）。
2. 前端演示路径可使用合成 fixture，但 DTO 形状必须与 Phase 1 graph / view-state 契约一致。
3. `CreativeViewState` 语义（layout / filters / focus / episodeSnapshot）不得写入故事事实；重置布局不得改变 node/edge 事实。
4. 驾驶舱 8 阶段是 Phase 1 vertical-slice step 的用户语言投影，不得另起一套 step runtime。
5. 关系图是只读投影：允许筛选、聚焦、集数切换、自动布局；禁止自由改关系事实、禁止无限画布便签编辑。
6. `/creative-cockpit` 入口独立于 production `DRAMA_V1_ENABLED` / `VITE_DRAMA_V1_ENABLED`。
7. 暂停 / 失败展示必须可恢复，且与 Task Center `creative_workflow` + `paused` 语义一致（不把 paused 折叠成 queued）。

## Failure Modes

- 把 layout 坐标或筛选条件写进关系/伏笔事实 → 禁止。
- 为演示再造第二套后端事实库 → 禁止。
- 把驾驶舱做成通用聊天或无限自由画板 → 禁止。
- 用 keyword 硬编码路由业务决策替代阶段投影 → 禁止（阶段映射是对既有 step key 的确定性投影，不是意图识别）。
- 将 creative cockpit 路由误挂到 dramaV1 flag 后导致演示不可用 → 禁止。

## Related Modules

- `shared/types/creativeCockpit.ts`
- `client/src/pages/creativeCockpit/**`
- `server/src/modules/creativeWorkflow/**`（Phase 1 权威源，Phase 2 只消费）
- `docs/engineering/PHASE2.md`
- `docs/wiki/architecture/creative-workflow-phase1.md`
