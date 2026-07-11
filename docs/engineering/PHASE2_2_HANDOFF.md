# Phase 2.2 交接：真实模型路由与 Prompt Registry

> 交接日期：2026-07-11  
> 用户裁定：允许进入 Phase 2.2  
> 起点：`beta` 已包含 `67435f76`；`main` 未晋升

## 已完成

- Phase 1 创作运行时、确认门、候选/正式事实隔离与 Task Center 投影已通过验证。
- Phase 2.1 驾驶舱 live 路径已接入 `creative-workflow` HTTP API；demo 仅在显式 demo 路径使用。
- Node 24 下完成 `pnpm verify:phase0`；额外完成临时 SQLite 的 Phase 2.1 运行时模拟及 8 项前端 live 投影回归。
- 浏览器已由用户完成 beta UI 直观验收，未见 UI 阻塞问题。

## 下一阶段目标

使短剧创作的纵向切片可以通过 Prompt Registry 与受配置的真实模型路由生成候选内容，同时保留现有确认门、可恢复任务语义，以及候选和 accepted 事实的严格隔离。

## 不变边界

- 范围仅限短剧剧本创作；不扩展到成片、镜头、视频、配音或生产交付链路。
- 外部模型输出是候选层；不得直接写入正式事实、continuity DB、正式稿或 Git 状态。
- 真正调用外部模型、写入凭证、写入真实数据库或升级正式剧本前，必须取得各自明确确认。
- 继续使用 Node 24；系统 Node 26 可能导致 `better-sqlite3` ABI 误报。
- 新产品级 Prompt 只能经 `server/src/prompting/` 注册，不在业务服务中新增内联 prompt。

## 建议的接棒顺序

1. 只读审计现有 `DeterministicCreativeProvider` 的调用点、Prompt Registry 和模型路由契约，写出最小替换方案与临时 SQLite 测试计划。
2. 建立独立 Phase 2.2 任务卡与外部模型上传确认门；指定实现模型前不向外发送项目资料。
3. 在隔离分支实现 provider/Prompt 接入，先跑 fake 或本地 provider 的契约测试。
4. 仅在用户明确选择可用 provider、确认资料外发范围并完成连通性测试后，执行最小真实模型候选生成；随后由 Codex 独立审计。

## 已知运行时状态

- 当前本地设置仅 Ollama 标为启用（默认 `llama3.2`）；云端供应商均未配置。
- `model-routes` 当前为空。
- 因此 Phase 2.1 的通过结论来自真实服务运行时 + deterministic provider，不应表述为已验证真实 LLM 内容质量。
