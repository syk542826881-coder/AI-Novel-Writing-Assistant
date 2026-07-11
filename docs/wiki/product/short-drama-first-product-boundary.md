# 短剧优先、小说辅助的产品边界

## Background

本仓库继承了完整的长篇小说能力，同时正在形成独立的短剧剧本创作主流程。如果只是保留原有小说页面并新增一个短剧入口，用户会看到两套并列产品，也会误以为题材、知识、世界、写法和角色资产已经自动参与短剧生成。

产品的长期定位是：短剧生成是默认主任务；小说能力作为素材来源、改编来源和辅助创作能力保留，而不是继续占据默认主流程。

## Decision

1. 默认入口、首页推荐、任务筛选和资产解释都以短剧剧本创作为主。
2. 小说列表和小说生产链继续保留，但应作为“长篇素材 / 改编来源 / 辅助创作”呈现。
3. 创作中枢在功能边界完善前不作为默认入口；新手上路在完成短剧化重写前不作为可见入口。兼容路由可以保留，避免破坏历史链接。
4. 现有资产模块不能只改名称。只有建立短剧领域字段、短剧 Prompt/Context 接口和可验证的消费链路后，才能宣称已经短剧化。
5. 模块改造通过 adapter 或 Context Resolver 接入短剧工作流，不能让短剧核心直接依赖小说业务服务。

## Current Rule

- 短剧驾驶舱、任务中心、知识库、模型路由和系统设置是短剧主链的优先基础能力。
- 拆书、题材、推进模式、标题、世界、写法、反 AI 和角色库继续保留；在完成短剧适配前，应被视为可用的通用或小说资产工具，而不是短剧生成的已接入能力。
- 小说列表和导演跟进继续保留。默认文案与排序不得让用户误以为必须先创建小说才能创作短剧。
- Prompt 管理属于高级能力，但短剧产品 Prompt 必须继续受 Prompt Registry 治理。
- 入口关闭只影响默认可见导航，不删除数据、业务服务和兼容路由。

## Stability Rules

- 不做一次性全量改名和全量数据模型迁移；按“产品外壳 → 知识库 → 核心资产 → 辅助资产 → 联合回归”逐段落地。
- 每个模块在短剧化前必须回答三个问题：短剧领域数据是什么、在哪个生成阶段消费、如何证明生成确实使用了它。
- 小说能力通过稳定 facade/adapter 被短剧读取，不把小说表结构或运行状态直接暴露给短剧 Prompt。
- 任何新增短剧上下文必须显示来源、版本和截断情况，并受上下文预算控制。
- 任何数据库枚举、绑定关系或迁移调整都必须先完成备份和迁移验证，再进入真实数据环境。

## Related Modules

- `client/src/pages/creativeCockpit/`
- `server/src/modules/creativeWorkflow/`
- `server/src/prompting/prompts/drama/`
- `server/src/services/knowledge/`
- `server/src/services/rag/`
- `client/src/pages/knowledge/`

## Source Documents

- [Creative Workflow Phase 2](../../engineering/PHASE2.md)
- [短剧创作模块边界](../architecture/drama-forge-module-boundary.md)
- [知识库与上下文组装](../rag/knowledge-and-context-assembly.md)

