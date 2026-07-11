# Phase 2.2：真实模型路由与 Prompt Registry

> 状态：隔离 worktree 候选实现（含 Codex audit R1 修正）
> 交接：`docs/engineering/PHASE2_2_HANDOFF.md`
> 任务：GT-20260711-016 / GATE-20260711-010 + R1 audit correction

## Background

Phase 2.1 已把驾驶舱 live 路径接到 creative-workflow API，但生成仍直接调用 `DeterministicCreativeProvider`。Phase 2.2 将纵向切片生成收敛到 Prompt Registry + 现有 `modelRouter`，同时保留 deterministic 作为显式测试适配器。

Codex audit R1 发现两处 P0：

1. `episode.commit_state` 在 accept 之后仍调用 provider 生成 StateDelta 并直接 accepted 写 `dramaStateEntry`，违反 external-output candidate-only。
2. `PromptRegistryCreativeProvider` 只传 idea/projectId，未消费上游 artifact 内容。

## Decision

1. **AI-first 默认**：`getCreativeGenerationProvider()` 默认 `prompt_registry`。
2. **Deterministic 仅显式**：`CREATIVE_WORKFLOW_PROVIDER=deterministic|fake|test|local`，或 `setCreativeGenerationProviderForTests`；`NODE_ENV=test` alone 不会切换。
3. **不造第二套路由**：PromptAsset 的 `taskType` 使用 `planner` / `writer` / `review` / `state_resolution`，由 `runStructuredPrompt` → `resolveModel` 复用现有 modelRouter。
4. **fail-closed**：模型/schema/route/缺失上游 失败时 step/task 记为 `failed`，不写伪造成功候选，不静默回落 deterministic。
5. **候选隔离不变**：外部/AI 输出先写 `ready_for_review` 候选；确认门与 accepted-only 图谱边界保持。
6. **StateDelta 候选在 accept 前生成**：
   - 新 AI 步骤 `episode.extract_state_delta`（在 `episode.accept` 前）
   - 输出 `StateDelta` 为 `ready_for_review`，**不写** `dramaStateEntry`
   - `episode.accept` 同一用户确认同时接受 EpisodeScript + 绑定的 StateDelta（校验存在、非 stale、依赖正确）
   - `episode.commit_state` **纯本地物化**：只读已 accepted/locked StateDelta，**不调用 provider**
7. **上游上下文装配**：`assembleCreativePromptContext` 在 provider 调用前读取 `resolveUpstreamVersionIds` 对应版本，组装受控 `upstreamContext`（artifactType/stableKey/version/status/content）传入 PromptAsset；各 prompt 明确消费 context。
8. **驾驶舱仍为 8 阶段**：`extract_state_delta` 归入「剧本定稿」阶段 stepKeys，不新增用户认知阶段。
9. **本地确定性步骤**：`export.build` + `episode.commit_state` 纯本地，不走 LLM。

## Module Boundary

```text
server/src/modules/creativeWorkflow/application/providers/
  types.ts
  DeterministicCreativeProvider.ts          # explicit fake/test
  PromptRegistryCreativeProvider.ts         # live default + upstreamContext
  resolveCreativeGenerationProvider.ts      # AI-first resolver
  assembleCreativePromptContext.ts          # owned upstream context assembler

server/src/prompting/prompts/drama/
  creativeWorkflow.promptSchemas.ts
  creativeWorkflow.prompts.ts               # 9 PromptAssets (extract_state_delta, not commit_state)

server/src/prompting/registry.ts            # drama.creative.*@v1 including extract_state_delta
orchestration/executeGenerationStep.ts      # assemble context → provider.generate()
orchestration/confirmStep.ts                # episode.accept dual-accept script+delta
orchestration/commitStateStep.ts            # local materialize only
orchestration/resolveUpstreamVersions.ts    # step→upstream keys including extract_state_delta
shared/types/creativeCockpit.ts             # script stage includes extract_state_delta
```

## Out of Scope

- 真实云端模型连通性验收 / 凭证写入
- 真实产品 DB / migration 扩展
- Phase 3 质量环、多模型编排、镜头/视频/配音
- commit / push / merge
