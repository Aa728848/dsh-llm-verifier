# D12 宿主形态差异只有一个读取点

## 背景

本插件声明支持 DSH 0.2 系列（`>=0.2.0-rc.1 <0.3.0-0`）。已支持的版本之间换掉了若干插件消费的接口形态，代码中还保留着更早版本留下的读取分支；同一个差异散落在多个调用点会立刻分叉。

## 决定

每种宿主差异收敛到一个函数，调用点只认收敛后的形状：

| 差异 | 唯一读取点 |
| --- | --- |
| `session.snapshotEvents?.()` 与旧的 `session.events` | `transcript/session.ts` 的 `sessionEvents()` |
| 工具结果的两种形态（旧：`tool-result` 嵌套块；新：`role:'tool'` 消息 + 消息级 `isError`） | `toolResultBlocks()` / `toolResultFailed()` |
| `tool/ptc-dispatch` 与旧的 `tool/code-dispatch` | 同上，事件分发处 |
| 宿主设置 `settings.get(ns)` 与 `SettingsForms.describe()` | `judge/top-logprobs.ts` 的 `settingsNamespace()` |
| 当前模型选择 `agent.model.current()` 与旧请求头 | `transcript/session.ts` 的 `sessionModelTarget()` |
| 已解析设置 `fiber.effectiveConfig` 与旧 `fiber.config` | `config/config.ts` 的 `installVerifierSettings()` |
| 图标导出名（尺寸后缀 → 笔画后缀） | `client/view/client.tsx` 顶部按名探测 |
| `dsh-claude-style` 的可选外部选择器、DSH 原生选择器与旧控件 | `client/view/host-model-select.tsx` 按能力探测，共用同一受控目录 |
| DSH 原生模型选择器未从包入口导出，旧宿主又可能缺少其注册形态；新列表子插槽省略 `options`，keyed 详情子插槽传入 `entryKey`；0.2.3-alpha.3+ 要求标准 Hook `useMobile` / `useDocumentPortal`（设置页亦优先读 `useMediaQuery`） | `client/model/client-native-model.ts` 的 `captureNativeModelSelect()` / `renderNativeModelSlot()` / `resolveNativeModelHooks()` / `fallbackUseMediaQuery()`；缺失时降级兜底或退回旧控件 |
| 模型目录 Remote 命名空间（0.2.3-alpha.4+ `remote.models.catalog()` 与旧 `remote.session.modelCatalog()`；Cordis traceable proxy 对未在 `inject` 声明的 `remote.models` 直接抛错） | `client/model/client-native-model.ts` 的 `readHostModelCatalog()`：优先经 `ctx.get('remote.models')` 读取并调用 `catalog()`，缺失时回退 `remote.session.modelCatalog()`；活跃端点报错按 D3 直接抛出 |
| 子代理会话分类（0.2.3-alpha.3+ 侧栏对话 `origin: 'side'` 亦携带 `parentSession`） | `routing/auto.ts` 的 `isSubagentSession()`：`origin` 存在时仅认 `'subagent'`，无 `origin` 时回退 `parentSession` |
| 子代理委托工具实例名（`subagent` / `subagent_fork` / `subagent_oar` / `subagent_*`） | `routing/router.ts` 的 `isSubagentDelegationTool()` |
| 具名子代理结算（`subagent/catalog` 映射与通知主语）及 `interrupt_agent` 参数（`agent` / `target` / `agent_id`） | `routing/auto.ts` 的 `hasPendingSubagents()` / `interruptAgentTarget()` |
| 免工具 `action-card` 围栏代码块与 `action-cards/decision` 决策事件（0.2.2-rc.5+） | `routing/auto.ts` 的 `hasActionCardFence()` / `inspectUserInteractionPause()` |
| 凭证读取（已挂载 `credentials` 服务优先；无服务时探测 `resolveCredentialRef` 启动环境与 `normalizeApiKey` 校验） | `judge/top-logprobs.ts` 的 `credential()` |
| Session Panel 插槽及可选原语（`HoverCard` / `HoverCardGroup`）、`useSessionStatus`（`Map` / 普通对象）与 0.2.3-alpha.3 自绘 6×6 角标指示点 | `client/view/session-panel.tsx` 按能力探测并自绘圆点与外圈，旧宿主由 `slots.inject` 静默跳过 |
| 主对话模型菜单钻取扩展（`openPane` / `Switch` / `IconChevronRightOutlineRegular` 能力探测） | `client/view/model-menu.tsx`，无 `openPane` 的旧宿主自动隐身 |

## 后果

- 看到 `@deprecated` **不要**把 `snapshotEvents()` 换成 `SessionController.page()`：后者只放行 user/assistant 消息，工具调用与结果全都取不到，本插件没有证据可判。
- 宿主在工具名变化时追加的 `developer/message` 刻意不读：它是宿主侧的登记动作，不是 Agent 的工作证据。
- 0.2.0 起 step 失败时宿主补写的合成失败 `tool/result` 会被 `toolResultFailed()` 原样读成“失败”，不需要为 `error.code` 加特判。
