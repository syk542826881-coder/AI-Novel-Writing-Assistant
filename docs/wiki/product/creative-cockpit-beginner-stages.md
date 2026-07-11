# 短剧驾驶舱：新手 8 阶段完整体验

## Background

目标用户是完全不会写剧本的新手。Phase 2 不要求用户理解“artifact / step key / view state”，而要用固定阶段与单一“下一步”完成最小可拍切片。

## Current Rule

1. 主路径固定为 8 阶段，默认顺序不可打乱。
2. 任何时刻只强调一个主行动（确认 / 继续 / 恢复 / 导出）。
3. 暂停与失败必须可见、可恢复，并明确“已确认内容不会丢”。
4. 关系图用于理解人物、世界、结构，不作为自由创作画板。
5. 演示入口始终可用，降低“先配模型/数据库才能看懂产品”的门槛。

## Examples

- 用户在“确认人物关系”停住：主按钮是「去确认」，而不是同时给出十个工具入口。
- 用户暂停后回来：看到“已暂停 + 继续创作”，恢复目标步骤可读。
- 用户切换第 1 集视角：后解锁的关系边/地点可隐藏，帮助聚焦当前集。

## Related Modules

- `docs/engineering/PHASE2.md`
- `docs/wiki/architecture/creative-workflow-phase2.md`
- `docs/wiki/product/beginner-first-novel-completion.md`
