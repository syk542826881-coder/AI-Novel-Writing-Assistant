# Phase 2 Creative Cockpit — V1 完整体验

> 状态：隔离候选（未纳入主线）  
> 基线：`c2192d36723d99ea53d206e0ba5ec84fd22ab8be`  
> 产品裁定：驾驶舱主流程 + 三张专用关系图；复杂无限画布保留 V1.1

## Background

Phase 1 已提供可恢复运行时、权威资产版本与三张 graph projection DTO。  
Phase 2 把这些契约投影成**新手可完成**的 8 阶段驾驶舱 UI，而不是第二套事实库或自由画布编辑器。

## Decision

1. **8 阶段固定主流程**（beginner-first）：说清想法 → 选定故事方向 → 确认人物关系 → 确认三集地图 → 锁定第1集合同 → 分场规划 → 剧本定稿 → 提交并导出。
2. **演示路径优先**：`/creative-cockpit` 使用合成 fixture，不依赖真实 LLM / 真实 DB，保证离线可验收。
3. **三张关系图只读**：`character_relationship` / `storyworld` / `series_structure`；布局与筛选只写 view-state 语义，不写故事事实。
4. **复用 Phase 1 契约**：graph DTO、view-state 字段、任务状态（含 `paused`）与 Task Center kind 不变。
5. **技术栈**：`@xyflow/react` + `dagre` 做只读投影布局；不引入无限自由画布编辑。
6. **路由独立于 production drama flag**：驾驶舱入口不依赖 `VITE_DRAMA_V1_ENABLED`，避免演示被生产开关误关。

## Module Boundary

```text
shared/types/creativeCockpit.ts          # 共享阶段/投影契约
client/src/pages/creativeCockpit/
  CreativeCockpitPage.tsx                # 页面编排
  domain/
    cockpitProjection.ts                 # 纯函数：阶段/下一步/恢复/过滤
    demoFixtures.ts                      # 合成演示数据
    graphLayout.ts                       # dagre 布局（view-state only）
    cockpitProjection.test.mjs
  components/
    StageRail.tsx
    NextActionPanel.tsx
    GraphToolbar.tsx
    CreativeGraphCanvas.tsx              # xyflow 只读画布
client/src/api/creativeWorkflow.ts       # 可选 live API 客户端（演示默认不用）
```

## Out of Scope (Phase 2)

- 真实 LLM / Prompt Registry 新资产
- 真实数据库写入与 migration 扩展
- 自由无限画布编辑（便签、框选、任意节点改事实）
- Phase 3 质量环 / 多模型编排
- commit / push / merge / 主 worktree 写入

## Verification Focus

- 阶段导航与锁定规则
- 下一步 / 暂停 / 恢复展示
- 图谱筛选、聚焦、集数切换
- view-state 与事实隔离
- 路由与侧栏入口
- `pnpm verify:phase0` 回归
