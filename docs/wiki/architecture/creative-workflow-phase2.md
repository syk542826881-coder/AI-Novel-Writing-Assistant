# Creative Cockpit Phase 2 / 2.1 边界

## Background

Phase 1 固定了创作运行时与权威投影。Phase 2 先交付只读体验层与演示 fixture。Phase 2.1 把驾驶舱主路径接到真实 `creative-workflow` HTTP API 与 Task Center，同时保留显式演示回退。

## Current Rule

1. 故事事实仍只来自 Phase 1 权威层（artifact version / drama continuity tables / graph projection service）。
2. **Live 路径**（`/creative-cockpit` 与 `?taskId=`）必须通过 `client/src/api/creativeWorkflow.ts` 读写任务与图谱；不得在 live 路径默认使用 demo fixture 冒充任务状态。
3. **Demo 路径**（`/creative-cockpit/demo` 或 `?mode=demo`）可使用合成 fixture，DTO 形状必须与 Phase 1 graph / view-state 契约一致。
4. `CreativeViewState` 语义（layout / filters / focus / episodeSnapshot）不得写入故事事实；重置布局不得改变 node/edge 事实。
5. 驾驶舱 8 阶段是 Phase 1 vertical-slice step 的用户语言投影，不得另起一套 step runtime。
6. 关系图是只读投影：允许筛选、聚焦、集数切换、自动布局；禁止自由改关系事实、禁止无限画布便签编辑。
7. Graph projection 服务只读 **accepted** artifact；候选版本可出现在确认门 `gate` 元数据中，但不得进入正式图谱节点/边/`sourceVersionIds`。
8. 客户端不得发明接受态：`confirm` 仅在服务端 `waiting_confirmation` 且 `stepKey === currentItemKey` 时携带服务端 gate 的 `versionId` / 候选 id。
9. 主按钮映射：`confirm` → confirm API；`resume`/`recover`/`continue` → resume API；`export` → export API；暂停走 pause API。Task Center `creative_workflow` + `paused` 语义保持不变。
10. `/creative-cockpit` 入口独立于 production `DRAMA_V1_ENABLED` / `VITE_DRAMA_V1_ENABLED`。

## Failure Modes

- 把 layout 坐标或筛选条件写进关系/伏笔事实 → 禁止。
- 为演示再造第二套后端事实库 → 禁止。
- 把驾驶舱做成通用聊天或无限自由画板 → 禁止。
- 客户端在 confirm 失败后仍把候选标为已确认 → 禁止；失败后应刷新权威 task。
- 用 keyword 硬编码路由业务决策替代阶段投影 → 禁止（阶段映射是对既有 step key 的确定性投影，不是意图识别）。
- 将 creative cockpit 路由误挂到 dramaV1 flag 后导致演示不可用 → 禁止。
- Live 路径静默回落到 demo fixture 并呈现为真实任务 → 禁止。

## Related Modules

- `shared/types/creativeCockpit.ts`
- `client/src/pages/creativeCockpit/**`（`liveProjection` / `liveController` / `useLiveCockpit`）
- `client/src/api/creativeWorkflow.ts`
- `server/src/modules/creativeWorkflow/**`（Phase 1 权威源；2.1 增加 gate DTO 附带；2.2 增加 Prompt Registry provider）
- `server/src/services/task/adapters/CreativeWorkflowTaskAdapter.ts`
- `docs/engineering/PHASE2.md`
- `docs/engineering/PHASE2_2.md`
- `docs/wiki/architecture/creative-workflow-phase1.md`
- `docs/wiki/architecture/creative-workflow-phase2-2.md`
