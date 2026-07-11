# 短剧剧作引擎｜Phase 2 工程报告（Grok 4.5）

```yaml
task_id: SDSE-PHASE2-20260711
orca_task_id: task_5ac84e6af56b
orca_dispatch_id: ctx_81555a27a0f8
gate_id: GATE-20260711-005
model_family: grok
model_id: grok-4.5
role: engineering_worker
purpose: engineering_worker
input_class: project_sensitive
external_send: true
allowed_actions: isolated_worktree
output_layer: engineering_report
worktree: /Users/kai/orca/workspaces/短剧剧作引擎/short-drama-phase2-grok45
baseline_commit: c2192d36723d99ea53d206e0ba5ec84fd22ab8be
report_date: 2026-07-11
product_ruling: beginner-first 8-stage cockpit + three read-only interactive graph views; complex infinite canvas deferred to V1.1
commit_status: not committed (isolation candidate only)
```

## 1. Executive Summary

Phase 2 在隔离 worktree（基线 `c2192d36`）实现了**新手优先的完整 V1 创作体验层**：固定 8 阶段驾驶舱（Stage Rail + 单一下一步 + 暂停/恢复展示）与三张只读交互关系图（`character_relationship` / `storyworld` / `series_structure`）。实现完全复用 Phase 1 `creativeWorkflow` 契约与既有 `@xyflow/react` + `dagre` 基础，默认走合成 demo fixture，不依赖真实 LLM / 真实数据库，不写第二套事实库，不做无限自由画布。

**验证结果：** `pnpm verify:phase0` 全门通过（1115 tests / 1103 pass / 12 skip）；Phase 2 聚焦测试 13/13 + mobile 导航回归 3/3 通过；client/server typecheck + build 通过；`git diff --check` 通过；敏感扫描无凭证类命中（仅故事域 `secret` 字段假阳性）；无 >500KB 大文件；`server/dev.db` 不存在且从未写入。未 commit / push / merge，未写主 worktree。

## 2. Design Decisions

| 决策 | 说明 |
| --- | --- |
| 8 阶段用户语言投影 | Phase 1 vertical-slice step key 映射为新手可读阶段，不另起 step runtime |
| 演示路径优先 | `/creative-cockpit` 默认使用 `demoFixtures`，离线可验收 |
| 三图只读投影 | 允许筛选/聚焦/集数切换/自动布局；禁止改关系事实、禁止自由便签画布 |
| view-state 隔离 | layout / filters / focus / episodeSnapshot 只影响视图，不写 story facts |
| 路由独立 production flag | 驾驶舱入口不依赖 `VITE_DRAMA_V1_ENABLED`，避免演示被生产开关误关 |
| 可选 live API 客户端 | `client/src/api/creativeWorkflow.ts` 预留对接 Phase 1 HTTP，演示默认不用 |
| 架构阈值 | 单文件均 <500 行（最大 `demoFixtures.ts` 479），远低于 700 硬阈值 |

设计说明：`docs/engineering/PHASE2.md`  
边界 wiki：`docs/wiki/architecture/creative-workflow-phase2.md`  
产品 wiki：`docs/wiki/product/creative-cockpit-beginner-stages.md`

## 3. Module Boundary

```text
shared/types/creativeCockpit.ts
  - CREATIVE_COCKPIT_STAGES (8 beginner stages)
  - GraphViewType / GraphViewFilters / CreativeCockpitProjection
  - NextAction / RecoveryInfo / StageProgress contracts

client/src/pages/creativeCockpit/
  CreativeCockpitPage.tsx          # page orchestration (demo scenarios)
  domain/
    cockpitProjection.ts           # pure: stage map, next action, recovery, filter, isolation assert
    demoFixtures.ts                # synthetic project + 3 graph DTOs + scenarios
    graphLayout.ts                 # dagre layout (view-state only)
    cockpitProjection.test.mjs     # focused unit tests
  components/
    StageRail.tsx                  # 8-stage rail + locked/current/done
    NextActionPanel.tsx            # single primary CTA + recovery copy
    GraphToolbar.tsx               # view type / keyword / kind / episode / focus / reset
    CreativeGraphCanvas.tsx        # xyflow read-only canvas

client/src/api/creativeWorkflow.ts # optional live Phase 1 client (not used by default demo)

Wiring:
  client/src/router/index.tsx                      # /creative-cockpit (always on)
  client/src/components/layout/Sidebar.tsx         # 「短剧驾驶舱」entry
  client/src/components/layout/mobile/...          # mobile route metadata
  client/src/index.css                             # mobile-route-creative-cockpit / drama
```

### Out of Scope (enforced)

- 真实 LLM / 新 Prompt Registry 资产
- 真实 DB 写入 / migration
- 自由无限画布编辑
- Phase 3 质量环 / 多模型编排
- commit / push / merge / 主 worktree 写入
- 第二套 facts store

## 4. Beginner 8-Stage Cockpit

| # | Stage id | 用户文案 | Phase 1 step keys |
| --- | --- | --- | --- |
| 1 | intent | 说清想法 | `intake.normalize` |
| 2 | story | 选定故事方向 | `story.generate_candidates`, `story.accept` |
| 3 | characters | 确认人物关系 | `characters.generate`, `characters.accept` |
| 4 | series | 确认三集地图 | `series.generate_episode_map`, `series.accept` |
| 5 | contract | 锁定第1集合同 | `episode.build_contract` |
| 6 | scenes | 分场规划 | `episode.plan_scenes` |
| 7 | script | 剧本定稿 | `episode.draft_script`, `episode.feedback`, `episode.accept` |
| 8 | export | 提交并导出 | `episode.commit_state`, `export.build` |

**交互规则**

- 当前阶段 = current；更早 = done；更晚 = locked（默认不可跳）
- 任意时刻单一主行动：确认 / 继续 / 恢复 / 导出
- 演示场景切换：`waiting_confirmation` / `running` / `paused` / `failed` / `succeeded`
- `paused` 与 `failed` 均展示可恢复文案与恢复目标步骤（不把 paused 折叠成 queued）

## 5. Graph Views (read-only)

| View type | 用途 | 交互 |
| --- | --- | --- |
| `character_relationship` | 人物表面关系 / 隐藏利益 / 秘密 | 关键词、kind、聚焦邻域 |
| `storyworld` | 地点 / 势力 / 规则实体 | 集数快照过滤后解锁实体 |
| `series_structure` | 三集目标 / 钩子 / 伏笔结构 | 集数选择聚焦 |

布局：`layoutGraphWithDagre` 写坐标到 view-state 语义；`rebuildDefaultViewState` / 重置布局 **不改写** nodes/edges 事实（由 `assertViewStateIsolatedFromFacts` 锁定）。

## 6. Files Changed (working tree only)

**Modified**

- `client/src/components/layout/Sidebar.tsx`
- `client/src/components/layout/mobile/mobileSiteNavigation.ts`
- `client/src/index.css`
- `client/src/router/index.tsx`
- `client/tests/mobileSiteNavigation.test.js`
- `shared/index.ts`

**Added**

- `shared/types/creativeCockpit.ts`
- `client/src/api/creativeWorkflow.ts`
- `client/src/pages/creativeCockpit/**`（page / domain / components / tests）
- `client/tests/creativeCockpitRoute.test.js`
- `docs/engineering/PHASE2.md`
- `docs/wiki/architecture/creative-workflow-phase2.md`
- `docs/wiki/product/creative-cockpit-beginner-stages.md`

HEAD 仍为 `c2192d36723d99ea53d206e0ba5ec84fd22ab8be`（无 commit）。

## 7. Verification Evidence

| Check | Result |
| --- | --- |
| Portable toolchain | Node **v24.4.1** (`.tools/node-v24.4.1`) for native modules |
| Focused Phase 2 domain tests | **11/11 pass** (`cockpitProjection.test.mjs`) |
| Route / sidebar tests | **2/2 pass** (`creativeCockpitRoute.test.js`) |
| Mobile nav regression | **3/3 pass** (`mobileSiteNavigation.test.js`) |
| Client typecheck | pass |
| Server typecheck | pass |
| Client build (vite) | pass (`CreativeCockpitPage-*.js` chunk emitted) |
| Server build | pass |
| `pnpm verify:phase0` | **ALL STEPS PASSED** — 1115 tests / 1103 pass / 0 fail / 12 skip |
| verify:phase0 substeps | typecheck, build, server-fast-tests, smoke-server-blank-sqlite, smoke-drama-flag, smoke-client-drama-route, smoke-desktop-build, diff-check |
| `git diff --check` | pass |
| Sensitive scan | no credentials; only story-domain `secret` fields in demo graph nodes |
| Large-file scan (>500KB) | none in candidates |
| `server/dev.db` | **ABSENT** (never written) |

### Focused test coverage map

| Requirement | Test |
| --- | --- |
| Stage navigation + lock rules | `stage progress…`, `stage navigation refuses locked…` |
| Next action | `next action reflects confirm / pause / fail / success…` |
| Paused / recovery display | `paused and failed recovery info…`, `paused demo scenario…` |
| Graph filter / focus / episode | `graph filtering supports…`, `storyworld episode selection…` |
| View-state isolation | `view state rebuild does not rewrite graph facts` |
| Dagre layout purity | `dagre layout returns coordinates… without mutating edges` |
| Route independence from drama flag | `creative cockpit routes are registered independently…` |
| Beginner nav entry | `sidebar exposes beginner-facing creative cockpit entry` |
| Step→stage mapping | `maps vertical-slice step keys onto the 8 beginner stages` |
| Demo projection completeness | `demo cockpit projection exposes 8 stages and three graph views` |

## 8. Architecture / LOC Compliance

| File | LOC | Threshold |
| --- | --- | --- |
| `demoFixtures.ts` | 479 | <700 OK |
| `cockpitProjection.ts` | 369 | OK |
| `CreativeCockpitPage.tsx` | 309 | OK |
| `cockpitProjection.test.mjs` | 214 | OK |
| `creativeCockpit.ts` (shared) | 197 | OK |
| `CreativeGraphCanvas.tsx` | 183 | OK |
| others | ≤123 | OK |

No new server module expansion; Phase 1 `server/src/modules/creativeWorkflow/**` remains the authority source and is **consumed, not forked**.

## 9. Residual Risks / Follow-ups (not Phase 2 scope)

1. Demo UI 主按钮为本地模拟消息，未真实调用 Phase 1 `confirm/resume` HTTP（live client 已预留，接真机需后续联调）。
2. UI 浏览器手测留给验收方（本任务按规则不做 Playwright/截图验收）。
3. 未 commit：隔离候选需协调方决定是否合入 `beta` 路径。
4. 复杂无限画布 / 便签 / 框选编辑仍明确延后至 V1.1。
5. Phase 3 质量环 / 多模型编排未启动。

## 10. Wiki / Docs

| Doc | Purpose |
| --- | --- |
| `docs/engineering/PHASE2.md` | 工程决策、模块边界、验收焦点 |
| `docs/wiki/architecture/creative-workflow-phase2.md` | 只读体验层 vs 权威层边界、失败模式 |
| `docs/wiki/product/creative-cockpit-beginner-stages.md` | 新手 8 阶段产品规则与示例 |

变更具有长期边界价值，已写入 wiki；本报告不替代 wiki。

## 11. Constraint Compliance Checklist

- [x] Work only in isolated worktree `short-drama-phase2-grok45`
- [x] Baseline `c2192d36` preserved as HEAD
- [x] Reuse Phase 1 creativeWorkflow contracts
- [x] Reuse `@xyflow/react` + `dagre` foundations
- [x] Read-only projections only
- [x] No freeform infinite canvas
- [x] No second facts store
- [x] No real LLM
- [x] No real database writes (`server/dev.db` absent)
- [x] No Phase 3
- [x] No commit / push / merge
- [x] No main worktree writes
- [x] Synthetic/local demo path
- [x] Tests for stage nav, next action, paused/recovery, graph filter/focus/episode, view-state isolation
- [x] Focused tests + typecheck/build + `pnpm verify:phase0` + diff + scans
- [x] Report path: `ORCA_REPORTS/2026-07-11/grok/short-drama-phase2.md`

## 12. Conclusion

Phase 2 完成隔离候选交付：新手可走完 8 阶段驾驶舱主路径，并在三张只读关系图上完成筛选/聚焦/集数切换，同时严格保持 view-state 与故事事实隔离。硬门 `verify:phase0` 与聚焦测试全部通过，可作为协调方验收与后续联调 live creative-workflow API 的基础。
