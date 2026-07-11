# Drama V1 Feature Flag

## Background

短剧剧作引擎将在 AI-Novel 上游底座上重建创作流水线。为避免迁移期误用未完成入口，并保护既有 Drama production 能力，Phase 0 引入明确的 Drama V1 入口开关。

## Decision

- Client：`VITE_DRAMA_V1_ENABLED`
- Server：`DRAMA_V1_ENABLED`
- 解析规则：未设置或空 → **false**；`1` / `true` / `on` / `yes`（大小写不敏感）→ true；`0` / `false` / `off` / `no` → false
- 默认关闭，开发环境需显式打开

## Current Rule

1. Flag 关闭时：
   - 侧栏「短剧工作台」不可进入
   - `/drama` 与 `/drama/projects/:id` 重定向到首页
   - `/api/drama/*` 返回 404 业务错误（不挂载 production router）
2. Flag 开启时：
   - 暴露既有 production 短剧工作台与 API
   - **不代表** Phase 1 Creative Workflow 已完成
3. 既有 `services/drama` 实现保留；flag 只控制入口挂载，不删除能力

## Examples

```env
# 开发启用
DRAMA_V1_ENABLED=true
VITE_DRAMA_V1_ENABLED=true
```

```env
# 默认 / 生产迁移前
# DRAMA_V1_ENABLED=
# VITE_DRAMA_V1_ENABLED=
```

## Failure Modes

- 只开前端不开后端：页面可进但 API 404 → 开发配置不完整
- 只开后端不开前端：API 可用但导航仍关闭 → 适合接口级调试
- 误以为 flag=on 即 V1 完成 → 文档与 UI 需保持「既有 production / 非 Creative Workflow」语义

## Related Modules

- `client/src/config/featureFlags.ts`
- `server/src/config/featureFlags.ts`
- `client/src/router/index.tsx`
- `client/src/components/layout/Sidebar.tsx`
- `server/src/app.ts`
- `docs/engineering/PHASE0.md`
