# Phase 2 Creative Cockpit — V1 完整体验

> 状态：已采纳至 `beta`（`67435f76`）；未晋升 `main`
> 基线：`c2192d36723d99ea53d206e0ba5ec84fd22ab8be`  
> 产品裁定：驾驶舱主流程 + 三张专用关系图；复杂无限画布保留 V1.1

## Background

Phase 1 已提供可恢复运行时、权威资产版本与三张 graph projection DTO。  
Phase 2 把这些契约投影成**新手可完成**的 8 阶段驾驶舱 UI；Phase 2.1 再把 live 路径接到真实 creative-workflow API。

## Decision

1. **8 阶段固定主流程**（beginner-first）：说清想法 → 选定故事方向 → 确认人物关系 → 确认三集地图 → 锁定第1集合同 → 分场规划 → 剧本定稿 → 提交并导出。
2. **Live 默认 / Demo 显式**：`/creative-cockpit` 走 API；`/creative-cockpit/demo`（或 `?mode=demo`）才使用合成 fixture。
3. **三张关系图只读**：`character_relationship` / `storyworld` / `series_structure`；布局与筛选只写 view-state 语义，不写故事事实；正式图只读 accepted。
4. **复用 Phase 1 契约**：graph DTO、view-state 字段、任务状态（含 `paused`）与 Task Center kind 不变。
5. **技术栈**：`@xyflow/react` + `dagre` 做只读投影布局；不引入无限自由画布编辑。
6. **路由独立于 production drama flag**：驾驶舱入口不依赖 `VITE_DRAMA_V1_ENABLED`。
7. **单主操作**：下一步按钮按任务状态映射 confirm / resume / recover / export；确认门与 version 校验全部在服务端。

## Module Boundary

```text
shared/types/creativeCockpit.ts
client/src/pages/creativeCockpit/
  CreativeCockpitPage.tsx                # 页面编排（demo vs live）
  domain/
    cockpitProjection.ts                 # 纯函数：阶段/下一步/恢复/过滤
    liveProjection.ts                    # live task → cockpit projection
    liveController.ts                    # API action orchestration
    useLiveCockpit.ts                    # live React state hook
    demoFixtures.ts                      # 合成演示数据（显式 demo 路径）
    graphLayout.ts
  components/
    StageRail.tsx
    NextActionPanel.tsx
    GraphToolbar.tsx
    CreativeGraphCanvas.tsx
client/src/api/creativeWorkflow.ts       # live API 客户端
server/.../orchestration/resolveConfirmationGate.ts  # gate DTO for cockpit
```

## Out of Scope (Phase 2 / 2.1)

- 真实 LLM / Prompt Registry 新资产（仍可用 deterministic provider）
- 真实生产数据库写入与 migration 扩展
- 自由无限画布编辑（便签、框选、任意节点改事实）
- Phase 3 质量环 / 多模型编排
- commit / push / merge / 主 worktree 写入

## Phase 2.2 Entry Ruling

用户已在 2026-07-11 明确裁定：Phase 2.1 的 beta 验收和运行时模拟通过后，**允许进入 Phase 2.2**。

Phase 2.2 的目标是把短剧创作纵向切片从当前的 deterministic provider 接入受 Prompt Registry 治理的真实模型路由；它不是成片、镜头、视频、配音或其他生产链路扩展。

进入 Phase 2.2 不等于直接调用云端模型：任何外部模型上传、凭证写入、真实数据库写入、正式剧本或事实层升级，仍分别受现有确认门约束。开始实现前应先完成范围任务卡、Provider/Prompt contract 与临时数据库测试策略的审计。

### Phase 2.2 Implementation Status (isolated candidate)

隔离 worktree 已实现 AI-first Prompt Registry provider、显式 deterministic 测试适配器，以及 R1 修正：`episode.extract_state_delta` 候选 + `episode.accept` 双接受 + `episode.commit_state` 本地物化 + 上游 prompt context 装配。详见 `docs/engineering/PHASE2_2.md` 与 `docs/wiki/architecture/creative-workflow-phase2-2.md`。仍未晋升 main，真实云端连通性不在本阶段验收。


## Verification Focus

- Live 启动/加载任务与真实状态
- 确认失败不发明接受态；暂停/失败可恢复
- 图谱刷新仅 accepted 事实
- Demo 仅显式路径可用
- `pnpm verify:phase0` 回归
