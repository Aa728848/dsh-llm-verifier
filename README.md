<div align="center">

# DSH LLM Verifier

**给 DeepSeek Harness 的独立评审插件。**

主 Agent 干活，另一个模型只在你明确调用时复核：比较候选、检查进度、验收会话。

[![license](https://img.shields.io/badge/license-MIT-2EA44F.svg)](LICENSE)
[![dsh](https://img.shields.io/badge/dsh-0.3.0--rc.1-blue.svg)](docs/HOST-COMPAT.md)

</div>

## 它做什么

- **裁判不是主模型**。判官在设置里任选 Provider 与模型，只看观测到的 stdout/stderr、真实文件 diff 与会话证据，不看 Agent 的自我陈述。
- **四个显式工具**：两个候选做比较、多个候选择优、长任务看进度、整个会话判交付。
- **不自动接管回合**。没有 `smart` / `strict`，没有自动 steering，也没有生命周期边界上的隐式评审；是否调用、评审什么，由调用方明确决定。
- **判决可解释**。每次调用都有逐判据分数、实际走的评分通道、token 与费用，工具结果本身能回答“这次为什么没通过”。
- **Session 活动面板**。显式评审的运行中、完成、失败与取消状态显示在 Session 面板，不轮询统计 API，也不保留调用历史。
- **数据不出你选定的判官边界**。证据先脱敏、限长，只发给你选定的判官。

## 安装

```bash
dsh plugin --profile web add dsh-llm-verifier
dsh web
```

打开 **设置 → LLM Verifier**，选判官模型即可。旧的 `smart` / `strict` 配置会被忽略，行为等价于 manual；升级后不会自动开始评审。

## 四个工具

| 工具 | 什么时候用 |
| --- | --- |
| `verifier_compare` | 恰好两个候选，需要一个独立判断 |
| `verifier_select` | 三个以上候选，需要排名 |
| `verifier_track` | 多步任务，想在显式检查点看进度 |
| `verifier_current_session` | 显式验收当前会话 |

四个工具都只在已有材料上判断，没有一个会替调用方起草候选。

## 保留的工程边界

- 判官证据来自宿主：会话事件、workspace diff、stdout/stderr，而不是 Agent 的总结。
- 证据先脱敏、按单项与总量限长；提示词使用确定性分隔块。
- 判决解析失败即报错，不静默给分、不静默放行。
- 评审调用有显式调用上限、超时、重试、缓存与费用记录。

## 已移除

`smart` / `strict` 自动门控、语义自动路由、交付阶段调度、Team 自动门禁、请求级过程选优、DeepSeek 辅助思考改写、统计看板与决策快照，以及旧的 Session Panel / 模型菜单快捷控制。保留显式评审、真实证据链、Session 活动面板、离线回放与设置页。

## 文档

| 文档 | 说什么 |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 仓库形状、显式评审数据流、跨模块不变量 |
| [docs/DESIGN.md](docs/DESIGN.md) | 评分、赛制与显式运行策略的取舍 |
| [docs/HOST-COMPAT.md](docs/HOST-COMPAT.md) | 支持的 DSH 版本线、兼容读取点、升级流程 |
| [docs/adr/](docs/adr/README.md) | 一条决策一页；已移除能力的 ADR 保留为历史 |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | 版本历史 |

## 开发

```bash
pnpm install
pnpm run build      # 生成 lib/，宿主加载的就是这份产物
pnpm test           # vitest，测试在 test/<域>/
pnpm run verify:release
```

提交前跑 `pnpm run verify:release`。其余约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可

MIT。算法移植自 [llm-as-a-verifier](https://github.com/llm-as-a-verifier/llm-as-a-verifier)，见 [docs/NOTICE.md](docs/NOTICE.md)。
