# Upstream / Fork 边界

## 上游

- 项目：AI Novel Writing Assistant（AI-Novel Writing Assistant v2）
- 基线 commit：`7785b0569bb0e95244238245b75ce3c79a8e028a`
- 基线产品版本参考：桌面 `0.4.2`
- 许可证：AGPL-3.0-only（见根目录 `LICENSE`）
- 归属与附加说明：`NOTICE`、`CLA.md`、`CONTRIBUTING.md`

## 本 fork

- 显示名：**短剧剧作引擎**
- 目的：在保留上游长篇小说生产底座的前提下，建设本地优先的短剧编剧工作室 V1
- 工程包名：继续使用上游 monorepo 包名（`ai-novel-writing-assistant-v2`、`@ai-novel/*`），避免破坏 workspace 与历史脚本
- 改名策略：只做局部显示层与文档标识；禁止全仓机械替换

## 允许

- 在隔离开发分支 / worktree 上增加短剧创作运行时、feature flag、工程验证与文档
- 对稳定性、安全与可重复安装做最小必要修复
- 保留并回归既有 Drama production 能力，作为迁移前基线

## 禁止（Phase 0）

- 删除上游 LICENSE / NOTICE / CLA / 版权声明
- rewrite 上游 Git 历史
- 删除或大改 Novel、Director、既有 Drama production 主路径
- 以大规模占位代码假装完成 Creative Workflow
- 把 npm/yarn 作为工作区安装方式
- 未受控地大面积升级依赖

## 推荐 remote 约定（正式仓）

正式独立仓库建立后建议：

```text
origin   -> 短剧剧作引擎正式仓
upstream -> AI-Novel Writing Assistant 上游仓
```

当前 Orca 隔离 worktree 只负责 Phase 0 工程落地，不修改远端 remote 配置。
