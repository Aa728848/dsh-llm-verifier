# 架构

`dsh-llm-verifier` 是 DeepSeek Harness 的 Cordis 插件：提供四个显式评审工具，用独立判官复核候选、进度与会话交付。宿主加载 `lib/`，源码在 `src/`。

本文是当前代码地图。历史方向与已移除能力见 [adr/](adr/README.md)；算法取舍见 [DESIGN.md](DESIGN.md)。

## 仓库形状

| 位置 | 装什么 |
| --- | --- |
| `src/plugin/` | 插件装配：四个工具注册、设置、Session 活动投影注册、对外导出 |
| `src/activity.ts` | Session 活动投影的共享类型与工具名判定 |
| `src/plugin/activity.ts` | 把 `tool/call` / `tool/result` 折叠成 `verifierActivity` 投影 |
| `src/config/` | 配置 schema 与严格校验；判据预设解析与自定义判据回退 |
| `src/scoring/` | 纯函数：A–T 标尺、分数期望、提示词构造、锦标赛、Bradley–Terry |
| `src/judge/` | 裁判调用面：超时重试、并发限流、logprobs 通道与能力记忆、四层定价、图片 |
| `src/engine/` | compare / select / track 编排、位置交换、多裁判聚合；评分缓存 |
| `src/transcript/` | 会话提取与脱敏、宿主事件访问兼容层、真实文件改动证据、话题侧车目录 |
| `src/replay/` | 离线回放：阈值重放与解析器重放 |
| `src/client/` | React 设置页 |
| `src/client/model/client-activity.ts` | 把 `verifierActivity` 投影注册到 Session 活动面板 |
| `locale/` | 插件管理页与市场读取的本地化显示元数据 |
| `test/<域>/` | 与 `src/<域>/` 同名的单测 |
| `scripts/` | 构建、类型门禁、离线回放、发版 |
| `lib/` | 构建产物，从不手工编辑、从不入库 |

## 一次显式比较的路径

```
工具调用 → explicitEvidence 脱敏限长 → 判据解析 → engine 编排
        → 评分缓存查键（未命中）→ caller 并发调用 → 通道探测
        → 判决解析 → 换算分数 → 逐标准逐轮聚合 → 多裁判中位数 → 工具输出
```

`verifier_current_session` 走同一引擎，只是候选 A 是会话证据，候选 B 是固定的空工作基线，并附带宿主记录的 workspace diff。

插件不再注册 `agent/pre-step`、`agent/turn-stopping` 或 `llm/stream`；唯一生命周期钩子是 `agent/disposed`，用于释放话题缓存。

## 不变量

- **失败即抛出**（[D3](adr/D3-fail-closed.md)）：判决解析不出就报错，不静默给分、不静默放行。
- **证据双层限长**（[D10](adr/D10-evidence-budget.md)）：新增候选或检查点来源必须经 `itemBudget()` 分摊总预算，截断标记计入预算。
- **宿主差异只有一个读取点**（[D12](adr/D12-host-seams.md)）：`session.ts` 的 `toolResultBlocks()` / `toolResultFailed()`、`top-logprobs.ts` 的 `settingsNamespace()`——不要在调用点重写分支。
- **判官提示词是安全边界**（[D11](adr/D11-prompt-boundary.md)）：证据只进确定性分隔块，并声明为只读数据。
- **缓存身份字段变更必须升 `version`**（[D13](adr/D13-cache-identity.md)）。
- **`lib/` 是产物**（[D14](adr/D14-sidecar-and-artifacts.md)）：由构建写出，不入库。
