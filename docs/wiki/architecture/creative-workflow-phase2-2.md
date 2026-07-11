# Creative Workflow Phase 2.2：Prompt Registry Provider

## Background

Phase 1/2.1 纵向切片生成硬编码 `DeterministicCreativeProvider`。这让 live 路径无法走受治理的 Prompt + 模型路由，且 deterministic 被当作产品默认，违反 AI-first。

Codex audit R1 进一步澄清：StateDelta 属于外部/AI 输出，必须先候选再经用户确认；commit 只能本地物化已接受 delta。Prompt 必须消费上游制品上下文。

R2 要求 `episode.accept` 对 EpisodeScript + 绑定 StateDelta 的双接受必须原子化。

R3 解决架构阈值：`registry.ts` 超过 700 行后，按 family 拆分 loader entries，保持 public registry facade 不变。

## Decision

- 引入 `CreativeGenerationProvider` 契约。
- Live 默认 `PromptRegistryCreativeProvider`，通过 `runStructuredPrompt` 调用已注册 PromptAsset。
- Deterministic 仅显式 env/test 注入，禁止静默 fallback。
- PromptAsset `taskType` 复用 modelRouter：`planner` / `writer` / `review` / `state_resolution`。
- 失败 fail-closed：保留 task `failed` + resume target；不伪造 accepted / 不泄漏正式事实。
- `episode.extract_state_delta`（AI）在 `episode.accept` 前产出 `StateDelta` 候选。
- `episode.accept` 经 `acceptVersionsAtomically` 双接受：EpisodeScript + 绑定 StateDelta。
- `episode.commit_state` 本地物化已接受 StateDelta，不调用 provider。
- `assembleCreativePromptContext` 为唯一上游上下文装配入口。
- **Registry family loader**：drama 族（管线 + creative）entries 归属
  `server/src/prompting/registry/dramaPromptAssetLoaders.ts`；`registry.ts` 只 import 并展开。

## Current Rule

1. 新产品级 creative 生成 prompt 必须登记在 Prompt Registry（经 `registry.ts` facade）。
2. Drama family 新增 key 时写入 `registry/dramaPromptAssetLoaders.ts`，并同步 `DRAMA_PROMPT_ASSET_KEYS`；不要回填到 facade 大数组。
3. 业务编排只经 `getCreativeGenerationProvider().generate()`，不内联 system/user prompt，不裸调 `getLLM()`。
4. `export.build` 与 `episode.commit_state` 保持本地确定性，不进入 provider。
5. AI 输出写入 artifact version 时状态为候选/`ready_for_review`；正式关系/状态仍需确认门。
6. 测试必须设置 `CREATIVE_WORKFLOW_PROVIDER=deterministic` 或 test override；不得依赖产品 fallback。
7. provider 调用前必须经 `assembleCreativePromptContext`；缺失/stale/错误依赖 fail-closed。
8. 上游绑定（最低要求）：
   - characters ← accepted StoryKernel
   - series ← StoryKernel + CharacterGraph
   - contract ← EpisodeMap
   - scenes ← EpisodeContract
   - script ← EpisodeMap + EpisodeContract + ScenePlan
   - feedback ← EpisodeScript
   - extract_state_delta ← EpisodeScript + CreativeFeedback
9. 驾驶舱保持 8 阶段；`extract_state_delta` 归入「剧本定稿」，不新增用户阶段。
10. 外部模块不得深链 `registry/dramaPromptAssetLoaders.ts`；只经 `registry.ts` 解析资产。
11. `StructuredInvokeResult` 必须携带本次最终执行的 provider/model。Prompt Runner 的结果、质量遥测和 artifact `modelRoute` 优先使用该值；显式 options 只可作为无实际调用元数据时的兼容回退。结构化备用模型被启用时，必须记录备用模型而不是原始主路由。

## Failure Modes

- 模型失败后写入 deterministic 内容伪装成功 → 禁止。
- accept 后由 commit 直接生成并 accepted 写入 StateDelta → 禁止（R1）。
- 未接受 StateDelta 即写 `dramaStateEntry` → 禁止。
- 顺序两次 `acceptVersion` 导致 partial accept → 禁止（R2）。
- 把候选图节点当 accepted 投影 → 禁止。
- 为 export / commit_state 强行调用 LLM → 禁止。
- 用 keyword 路由替代 PromptAsset / modelRouter → 禁止。
- Prompt 只吃 idea 忽略上游制品 → 禁止（R1）。
- 在 facade 外再暴露第二套 registry API 或 generic utils loader → 禁止（R3）。
- 拆 family 时丢失 drama key 或改变 lazy loader/duplicate 检测 → 禁止（R3）。
- 任务路由实际调用成功，但候选写成 `unknown/unknown` 或仍记录 fallback 前的主模型 → 禁止。

## Related Modules

- `server/src/modules/creativeWorkflow/application/providers/**`
- `server/src/modules/creativeWorkflow/application/orchestration/confirmStep.ts`
- `server/src/modules/creativeWorkflow/application/orchestration/commitStateStep.ts`
- `server/src/modules/creativeWorkflow/application/CreativeArtifactService.ts`（`acceptVersionsAtomically`）
- `server/src/prompting/registry.ts`（facade）
- `server/src/prompting/registry/dramaPromptAssetLoaders.ts`（drama family entries）
- `server/src/prompting/prompts/drama/creativeWorkflow.*`
- `server/src/llm/modelRouter.ts`
- `shared/types/creativeCockpit.ts`
- `docs/engineering/PHASE2_2.md`
- `docs/engineering/PHASE2_2_HANDOFF.md`
- `server/src/prompting/README.md`（Registry Family Loader Boundary）
