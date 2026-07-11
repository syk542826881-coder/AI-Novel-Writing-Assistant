# 短剧剧作引擎｜工程入口与阶段边界

> 状态：**Phase 0 开发基线（非生产）**
> 上游基线：AI-Novel Writing Assistant `7785b0569bb0e95244238245b75ce3c79a8e028a`（v0.4.2）
> 显示名：短剧剧作引擎
> 包名（保持上游兼容）：`ai-novel-writing-assistant-v2` / `@ai-novel/*`

## 1. 项目身份

本仓库是 **AI-Novel Writing Assistant** 的受控二次开发基线，产品显示名为 **短剧剧作引擎**。

| 项 | 约定 |
| --- | --- |
| 显示名 | 短剧剧作引擎 |
| 上游项目 | AI Novel Writing Assistant / AI-Novel Writing Assistant v2 |
| 上游基线 commit | `7785b0569bb0e95244238245b75ce3c79a8e028a` |
| 许可证 | 继承上游 AGPL-3.0-only 与 NOTICE / CLA；不得删除或改写上游版权声明 |
| 改名策略 | **局部、可审计**。只改显示层与工程文档，不机械全仓重命名 package / 模块路径 |

### Upstream 边界

- 保留完整上游 Git 历史；不得 rewrite 上游提交。
- 上游 Novel / Director / Creative Hub / 既有 Drama production 能力默认保留。
- Phase 1 之后的 Creative Workflow 业务功能不得在 Phase 0 实现。
- 不删除上游 Drama production、Novel、Director 功能。

更细的 fork 说明见 [UPSTREAM.md](./UPSTREAM.md)。

## 2. 当前阶段：Phase 0

**目标**：把上游底座变成可重复安装、可回归、可安全进入 Phase 1 的稳定开发基线。

Phase 0 **包含**：

- 项目显示名与 fork/upstream 说明
- Node 24 + pnpm/Corepack 工具链契约
- 依赖安全审计与可控清债
- Drama V1 入口 feature flag（默认关闭）
- 空白 SQLite / server / client / desktop 启动入口 smoke
- 单一 Phase 0 聚合验证入口
- 迁移前 Drama 测试基线固化

Phase 0 **不包含**：

- CreativeWorkflowTask / Run / Step / Checkpoint / Event
- CreativeArtifact / Version / Dependency / Decision
- 新驾驶舱页面与分集合同/分场/台本新工作流
- 真实模型调用、剧本上传、样本入库、正文/正式稿/canon 写入
- 生产发布与桌面公开上传

## 3. Phase 1 进入条件

满足以下条件后，下一位 worker 可进入 Phase 1（创作运行时与纵向切片）：

1. `pnpm run verify:phase0` 在干净依赖下通过（或报告明确记录可接受的 known limitation）
2. `pnpm run audit:prod` 退出 0（production critical=0 且 high=0）；残余 moderate/low 必须在工程报告登记
3. Drama V1 feature flag 默认关闭，且开/关行为有测试与文档
4. 既有 Drama production 测试基线已固化，未因 Phase 0 被删除
5. 未引入 Phase 1 数据表或 Creative Workflow 业务实现

Phase 1 范围摘要：新建创作运行时表与 Artifact 模型，完成「想法 → 故事方向 → 人物 → 3 集地图 → 第 1 集合同/分场/台本/接受 → 导出」纵向切片。详见产品蓝图（WorkHub 工程规格，不入库）。

## 4. 工具链契约

| 工具 | 契约 |
| --- | --- |
| Node.js | **24.x**（`.nvmrc` = `24`）。兼容 `>=24.0.0`；不支持 20/22 作为本 fork 的开发基线 |
| 包管理器 | **pnpm@10.6.0**（`packageManager` 字段 + Corepack） |
| 安装 | 必须 `pnpm install`（或 `corepack pnpm install`），禁止改用 npm/yarn 安装工作区 |
| 锁文件 | `pnpm-lock.yaml` 为唯一安装真相；无受控依赖变更时不得改写 |

推荐首次启用：

```bash
corepack enable
corepack prepare pnpm@10.6.0 --activate
node -v   # 期望 v24.x
pnpm -v   # 期望 10.6.0
pnpm install
```

## 5. Drama V1 feature flag

| 层 | 变量 | 默认 | 含义 |
| --- | --- | --- | --- |
| Client | `VITE_DRAMA_V1_ENABLED` | **关闭** | 为 `1`/`true`/`on`/`yes` 时启用 `/drama` 路由与导航入口 |
| Server | `DRAMA_V1_ENABLED` | **关闭** | 为 `1`/`true`/`on`/`yes` 时挂载既有 `/api/drama` production API |

开发启用示例：

```bash
# server/.env
DRAMA_V1_ENABLED=true

# client/.env.local
VITE_DRAMA_V1_ENABLED=true
```

说明：

- Flag **关闭**时：侧栏短剧入口保持不可用；访问 `/drama` 重定向首页；`/api/drama/*` 返回明确的 404 业务错误。
- Flag **开启**时：暴露**既有** Drama production 工作台与 API，作为迁移前保护面，**不是** Phase 1 Creative Workflow。
- 不得用本 flag 伪装已完成 Phase 1 业务。

## 6. 验证入口

Phase 0 最终验收为 **两项独立硬门**（不要把需要联网的 registry 审计塞进离线聚合门）：

1. **本地聚合门**（可重复、可离线复跑）：

```bash
pnpm run verify:phase0
```

2. **生产依赖安全门**（当前 registry 审计；critical/high 必须为 0）：

```bash
pnpm run audit:prod
# 等价：pnpm audit --prod --audit-level high
```

`verify:phase0` 会顺序执行 install 契约检查、typecheck、build、owned temp DB 隔离与 cleanup 语义测试、full server fast suite、空白 SQLite smoke、feature flag 开/关 smoke、desktop build smoke，并在任一步失败时非零退出（不掩盖失败）。

`audit:prod` 仅检查 production 依赖的 critical/high。moderate/low 可在工程报告中登记并顺延，但不允许用 `--ignore` 或 report-only 掩盖 critical/high。

分项命令见 [docs/engineering/phase0-verification.md](./phase0-verification.md)。

## 7. 非生产声明

当前树是 **工程开发基线**，不是生产发布候选：

- 不保证桌面公开包、云端部署或正式用户数据迁移
- 不默认开启 Drama V1 入口
- 不调用真实模型完成剧本生产
- 安全审计结果与残余风险以 Phase 0 工程报告为准

## 8. 相关文档

- [UPSTREAM.md](./UPSTREAM.md) — fork / 上游边界
- [phase0-verification.md](./phase0-verification.md) — 验证命令与证据
- [drama-migration-baseline.md](./drama-migration-baseline.md) — 迁移前 Drama 测试基线
- [docs/wiki/architecture/drama-v1-feature-flag.md](../wiki/architecture/drama-v1-feature-flag.md) — flag 规则
