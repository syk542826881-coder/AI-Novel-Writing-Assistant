# Drama 迁移前测试基线

> 固化日期：2026-07-11
> 上游基线：`7785b0569bb0e95244238245b75ce3c79a8e028a`
> 目的：在引入 Drama V1 Creative Workflow 之前，固定既有 production Drama 的回归面

## 现有能力（保留）

- 独立 bounded context：`server/src/services/drama`
- HTTP：`server/src/modules/drama/http/dramaRoutes.ts` → `/api/drama`
- 前端：`/drama`、`/drama/projects/:id`（既有 production 工作台）
- 低耦合守卫：禁止 drama 依赖 novel 业务域

## 基线测试文件

| 文件 | 关注点 |
| --- | --- |
| `server/tests/dramaDecoupling.test.js` | drama 不依赖 novel 领域 import |
| `server/tests/dramaForge.test.js` | 锻造/生产链路合约 |
| `server/tests/dramaPipelineContract.test.js` | pipeline 契约 |
| `server/tests/adaptationDecoupling.test.js` | 改编边界（相关） |
| `server/tests/comicDecoupling.test.js` | 平行衍生工坊边界（对照） |

推荐命令：

```bash
pnpm --filter @ai-novel/shared build
pnpm --filter @ai-novel/server build
pnpm --filter @ai-novel/server exec node --test \
  tests/dramaDecoupling.test.js \
  tests/dramaForge.test.js \
  tests/dramaPipelineContract.test.js
```

## Feature flag 对基线的影响

- Phase 0 增加 `DRAMA_V1_ENABLED` / `VITE_DRAMA_V1_ENABLED`，**默认关闭**产品入口。
- 服务层单测与上述 drama 测试不依赖 HTTP flag；它们直接测 domain / 编译产物。
- HTTP 挂载受 flag 控制：关闭时 `/api/drama/*` 不可用；开启时恢复既有 production API。
- **不删除** production 路由实现；只增加门控。

## 已知限制（迁移前）

1. 现有 Drama 默认 80 集、固定赛道/钩子库与整集一次生成，不满足 V1 创作流水线目标。
2. 侧栏历史上将短剧标为「即将推出」；Phase 0 改为由 feature flag 控制，默认仍对用户关闭。
3. 图片/分镜/视频/TTS 属于 production 扩展，V1 主创作导航默认不作为主线。
4. Phase 0 不引入 CreativeArtifact 表，不实现 cockpit 新路由。

## Phase 1 迁移时不得破坏的断言

- `dramaDecoupling` 继续通过
- 既有 production 路由文件仍可在 flag 开启时挂载
- Novel / Director 测试不被短剧迁移误伤
