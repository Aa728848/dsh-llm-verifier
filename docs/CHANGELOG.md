# Changelog

## Unreleased

## 0.23.0 - 2026-12-12
- **[破坏性] 删除统计看板、统计 API 与决策快照**
  - 移除客户端统计页、右侧栏「工具统计」入口与 `conversation.view` 注册；设置页保留，插件不再接管空白 composer
  - 移除 host 侧 `StatisticsStore`、`DecisionStore`、`/api/llm-verifier/statistics` 与旧 `/llm-verifier` RPC 通道，删除统计/决策查询和判官探针
  - 移除 `captureDecisions` 设置项及 `runStats` 之外的调用遥测；四个工具的返回值仍带逐判据分数、评分通道、token、费用与 `provider`/`model`

- **新增 Session 活动面板**
  - host 新增 `verifierActivity` session projection，只读折叠 `tool/call` / `tool/result`，最多保留最近 12 次显式评审，不写调用历史文件
  - 客户端在 `sessionPanelActivities` 可用时注册活动；运行中、完成、失败直接来自投影，不轮询统计 API

- **[破坏性] 宿主支持范围升级至 DSH 0.3 系列**
  - **依赖与兼容范围**：19 条 `@deepseek-ai/dsh-*` 开发依赖精确锁定至 `0.3.0-rc.1`，`@deepseek-ai/cordis` 锁定至 `4.2.0`，`@deepseek-ai/schemastery` 锁定至 `3.20.0`；`engines.dsh` 与 8 条 DSH peer 统一为 `>=0.3.0-rc.1 <0.4.0-0`，不再放行 0.2 系列；CI 与发布工作流同步升至 Node 24，`pnpm-workspace.yaml` 的发布年龄豁免与 `pnpm-lock.yaml` 同步更新
  - **适配工具执行主机契约改名**：DSH 0.3 按 `exec-host-rename` 指南将 `ToolDefinition.environment` / `exec.environment` 改为 `host` / `exec.host`。四个显式评审工具改用 `host: 'independent'`，`test/plugin/index.test.ts` 同步断言该字段；执行主机远程调用的语义不变
  - **其余发布差异核验结论**：`agent-creation-registry` / `declarative-agent-config`（本插件只调用 `ctx.agents.currentInitiator()`）、`session-data-service-binding` / `session-projection-*` / `session-state-map`（现有 `ArraySessionData` 快照测试保持通过）、`working-directory-context`、`unrecorded-session-preset` 与 `client-ui-rewind-removed` 均未触及本插件实际消费面；`workspaceChanges`、`settings`、`credentials`、`remote.models` 与客户端插槽的现有读取点保持兼容
  - **回归门禁**：`test/plugin/index.test.ts` 新增 manifest 断言，钉住 `engines.dsh` 与全部 8 条 DSH peer 使用同一支持范围，防止版本线再次漂移

## 0.22.0 - 2026-12-05
- **[DSH 0.2.3-alpha.4 / Cordis 4.2.0-alpha.3 / Schemastery 3.20.0-alpha.3] 同步最新宿主契约、模型目录 Remote 命名空间与远程 Environment 兼容**
  - **依赖与兼容范围**：19 条 `@deepseek-ai/dsh-*` 开发依赖精确锁定至 `0.2.3-alpha.4`（移除已无引用的 `dsh-compaction-basic`，新增开发/测试依赖 `dsh-session-data` 与 `dsh-session-store`，不列入 `peerDependencies` 以保持 0.2.0~0.2.3-alpha.3 兼容）；`@deepseek-ai/cordis` 开发依赖锁定至 `4.2.0-alpha.3` 且 `peerDependencies` 追加 `|| ^4.2.0-alpha.3`；`@deepseek-ai/schemastery` 开发依赖锁定至 `3.20.0-alpha.3`；`engines.dsh` 与 8 条 DSH peer 保持 `>=0.2.0-rc.1 <0.3.0-0`；同步更新 `pnpm-workspace.yaml` 与 `tsconfig.local.json`（清理已移除的 `dsh-client-ui-session-panel` / `dsh-compaction-basic` 映射并补齐 `dsh-session-data`、`dsh-session-store`、`@deepseek-ai/schemastery`）
  - **适配 `models-remote` 命名空间迁移（D12）**：DSH `0.2.3-alpha.4` 将 `remote.session.modelCatalog()` 移至 `remote.models.catalog()`。在 `client-native-model.ts` 新增唯一读取点 `readHostModelCatalog()`，通过 `ctx.get('remote.models')` 优先探测 `remote.models.catalog()`（避免因兼容旧宿主未硬注入 `remote.models` 而触发 Cordis traceable proxy 抛错），旧宿主回退 `remote.session.modelCatalog()`，活跃端点返回错误时按 D3 直接抛出而不误回退旧端点
  - **适配实验性 Environment（SSH 远程主机）插件**：4 个显式评审工具（`verifier_compare`、`verifier_select`、`verifier_track`、`verifier_current_session`）均声明 `environment: 'independent'`，确保 Agent 切至远程主机后仍可调用而不被宿主以 `ENVIRONMENT_UNSUPPORTED` 拒绝；0.2.0~0.2.3-alpha.3 的 `defineTool()` 自动忽略该字段
  - **适配 `@deepseek-ai/dsh-session` 拆包与会话续跑消息源**：`src/` 仅使用 `dsh-session` 类型导入，运行时不受拆包影响；`test/transcript/session.test.ts` 迁移至 `buildSessionHeader` + `checkSessionLog` + `ArraySessionData` + `Session.fromData(..., { mode: 'create' })`，并补充验证 `session-auto-resume` 消息来源会被 `extractSession()` 忽略
  - **其余 0.2.3-alpha.4 宿主变更逐项核验结论**：DeepSeek 账号/API 隐藏 `off` 推理等级（由宿主 `ModelSelect` 内部完成，`HostModelSelect` 自动继承，`captureNativeModelSelect` 与 props 签名不变）、Cordis `4.2.0-alpha.3` `ctx.emit()` 错误隔离与派发期移除监听器快照（仓库未调用 `ctx.emit()`）、`tool-call-parent` / `ptc-state-loss` / PTC 工具展示（未读 `exec.parent`，`tool/ptc-dispatch` 结构未变）、`pi-ai 1.8.0` 目录与价格表格式、`session-panel-indicator-removed`（Session Panel 已于前次提交移除）及 `chat-node-presentation-hook` / `desktop-files-remote` / `directory-picker-composition` / `message-feedback-live-sessions` / `liveshare-plugin-offer-waits-for-bundles` / `session-empty-seed` 均已逐项核验并确认兼容

- **[破坏性] 收缩为 manual-only 显式评审**
  - 删除 `smart` / `strict` 自动门控及 `agent/pre-step`、`agent/turn-stopping`、`llm/stream` 生命周期接线；插件不再自动 steering、不再在回合边界调用判官
  - 删除语义自动路由、交付阶段调度、Team 自动门禁、请求级过程选优与 DeepSeek 辅助思考改写；对应 `src/routing/`、`src/process/`、`src/iot/`、Team gate 与活动提示模块一并移除
  - 配置收敛为显式评审面：`acceptanceThreshold`、`evidenceMaxItemChars`、`evidenceMaxInputChars`、`workspaceEvidence`、判据、评审模型、缓存与定价；旧 `auto*` / `iot*` 键不再生效
  - 客户端移除 model-menu、Session Panel、活动 chip 与自动策略/过程/IoT 设置；保留设置页、统计页、模型选择器与判决探针
  - 离线回放收敛为阈值重放与解析器重放；显式工具 `verifier_compare` / `verifier_select` / `verifier_track` / `verifier_current_session` 保留

## 0.21.1 - 2026-11-28
- **[DSH 0.2.3-alpha.3 / Cordis 4.2.0-alpha.2 / React 19] 对齐最新宿主运行时、响应式标准 Hook 与侧栏对话语义**
  - **依赖与兼容范围**：19 条 `@deepseek-ai/dsh-*` 开发依赖精确锁定至 `0.2.3-alpha.3`（新增编译期类型包 `@deepseek-ai/dsh-client-ui-responsive`，不列入启动硬注入），`@deepseek-ai/cordis` 开发依赖锁定至 `4.2.0-alpha.2` 且 `peerDependencies` 扩展 `|| ^4.2.0-alpha.2`；客户端编译与类型依赖随宿主升级至 React 19（`react` / `react-dom` `^19.3.1`、`@types/react` `~19.3.2`、`@types/react-dom` `~19.3.0`）；同步更新 `pnpm-workspace.yaml`、`tsdown.config.ts`、`tsconfig.local.json`（适配 `ui-primitives` / `ui-slots` 迁至 `lib/types/client/index.d.ts`）与 `scripts/check-harness-types.mjs`
  - **修复原生模型选择器在 0.2.3-alpha.3 下的崩溃**：`ModelSelect` 改为调用宿主标准 Hook `useMobile` 与 `useDocumentPortal`。`VerifierSettings` 现向 `HostModelSelect` 透传这两项标准 Hook（并用 `useMediaQuery` / 降级读取替代直接调用 `window.matchMedia`）；`client-native-model.ts` 与 `host-model-select.tsx` 为旧 0.2.x 宿主和独立渲染提供 `isMobileDevice` 与 `createPortal` 安全降级
  - **修复侧栏对话（Side Conversation）误判为子代理**：DSH 0.2.3-alpha.3 的 `origin: 'side'` 侧栏对话开始在 `SessionHeader.parentSession` 记录来源会话 ID。`isSubagentSession()` 调整为 `origin` 存在时严格按 `origin === 'subagent'` 判定，仅在历史无 `origin` 日志上回退检查 `parentSession`，避免用户在侧栏对话工作时自动验收门控被静默跳过
  - **适配 Session Panel 角标自绘契约**：按 `session-panel-indicators` 升级指南，将 `VerifierSessionPanelIndicator` 更新为 `position: absolute; inset: 0; borderRadius: 50%` 并自绘 `1.5px var(--dsw-alias-bg-base)` 对比外圈（同步加入设计令牌白名单），兼容 0.2.3-alpha.3 的 6×6 叠放容器与 `list-item-roots`
  - **工具分类对齐最新宿主目录**：`PASSIVE_TOOLS` 补齐 `document_render`（保留旧名 `office_render`）、IM 只读工具（`im_history`、`im_members`、`im_read`、`im_read_file`、`im_read_image`）及浏览器只读/导航工具（`stagehand_extract`、`stagehand_observe`、`stagehand_screenshot`、`stagehand_navigate`、`stagehand_tabs`）；`CONSEQUENTIAL_TOOLS` 补齐 `document_convert`、`document_recalculate`（保留旧名 `office_*`）、IM 发布工具（`im_reply`、`im_send`、`im_send_file`）与浏览器动作工具 `stagehand_act`
  - **其余 0.2.3-alpha.3 宿主变更逐项核验结论**：`tool-registry-roots`（`defineTool` / `ctx.tools.register` 保持兼容）、`ui-slots` / `ui-primitives` 动态插件化（客户端维持包根导入以覆盖 0.2.0~0.2.3 全系，并受 0.2.3-alpha.3 双侧等价承诺保护）、`list-item-roots` / `hoc-slot-children-outlet` / `factory-content-roots`、`INVALID_TOOL_ARGUMENTS` 错误码、`time-context` `<system-reminder>` 外框、`workspace-changes` 3s 超时默认值、`agent/pre-step` `modelSelection`、SQLite 逐行事件存储、`apply_patch` 默认跟随 `edit` 及 `bundle-row-package-selection` 均已逐项核验并确认兼容

## 0.21.0 - 2026-11-24
- **[DSH 0.2.3-alpha.2 / Cordis 4.2.0-alpha.1] 全面对齐最新宿主版本与新时代前端扩展能力**
  - **依赖与兼容范围**：18 条 `@deepseek-ai/dsh-*` 开发依赖精确锁定至 `0.2.3-alpha.2`（含编译期类型包 `@deepseek-ai/dsh-client-ui-session-panel`），`@deepseek-ai/cordis` 开发依赖锁定至 `4.2.0-alpha.1` 且 `peerDependencies` 扩展覆盖 `^4.2.0-alpha.1 || ^4.2.0`；`engines.dsh` 与 8 条 DSH peer 保持 `>=0.2.0-rc.1 <0.3.0-0`，并同步更新 `pnpm-workspace.yaml` 与 `tsconfig.local.json`
  - **插件展示元数据**：新增 `locale/en.json` 与 `locale/zh.json`（`meta.title`、`meta.description`）并在 `package.json` 的 `exports` / `files` 中发布，适配 DSH 0.2.3 Plugins 管理页、详情页与插件市场的多语言卡片展示
  - **接入 DSH Session Panel（会话抽屉面板）**：新增共享引用计数监控器 `VerifierSessionMonitor`（与底部聊天活动提示条复用，零重复轮询），渐进注册 `conversation.session.panel.section`（当前会话实时评审/辅助思考活动与最近决策记录，支持官方 `HoverCard` + `conversation.session.panel.details` 悬浮详情、`conversation.session.panel.fold` 折叠与点击跳转右侧边栏统计页）、`conversation.session.panel.section.actions`（标题右侧计数/告警摘要）与 `conversation.session.panel.indicator`（收起态运行/未通过角标指示点）
  - **接入主对话模型菜单快捷控制与设置页实时同步**：新增共享设置镜像 `VerifierSettingsStore`，通过 `conversation.input.model.options` 与 `conversation.input.model.pane` 在对话框模型菜单内直接切换评审开关、自动策略（手动/智能/严格）与辅助思考档位；为 Settings 导航栏注册专属单色盾牌图标（`settings.section.icon`）；设置页与模型菜单共同订阅 `settings/document-updated` 及模型目录/凭据变更事件实现跨界面实时同步
  - **后端宿主契约与工具面对齐**：
    - `PASSIVE_TOOLS` 补齐 `list_workspace`、`list_session`、`cordis_inspect`；`CONSEQUENTIAL_TOOLS` 补齐 `enter_worktree`、`exit_worktree`、`plugin_manager`、`session_send_message`
    - 适配 DSH `0.2.2-rc.5` 免工具 Action Cards：`inspectUserInteractionPause()` 识别 `assistant/message` 中的合法顶层 `action-card` 围栏代码块，在对应 `action-cards/decision` 记录前暂停自动门控，避免打断用户决策
    - 适配 `@deepseek-ai/dsh-credentials` 新契约：`top-logprobs.ts` 在未挂载 `credentials` 服务时按能力探测 `resolveCredentialRef`，并用 `normalizeApiKey` 校验与修剪 API Key
  - **宿主新能力逐项审查结论**：`vendor/cordis` `4.2.0-alpha.1`（`ctx[Context.root]`）、`dsh-llm` `CONTENT_REFUSED` 错误码、`ImageRequestTarget` 字段改名、`system/message` 增量 section 更新、`list_agents` `{ running, limit, agents }` 结构及 `ctx.sessionQuery.inspectSession` 移除均已核验并天然兼容；客户端配置继续经 `remote.settings` 读写（因需要修订号写回与完整表单验证，不迁至只读 `SyncedConfig`）；辅助思考停留在 `llm/stream` 流式重写层，不侵入 `cot-translation` 的前端展示槽

## 0.20.0 - 2026-11-19
- **[新增] 辅助思考改为分段流式最小改写**
  - 普通思考片段按原文流式回放；只有达到最小长度且高度重复的候选片段才提前触发辅助压缩，不再仅按整块长度触发，也不再因整块超过 24,000 字符就直接跳过
  - 辅助增量在内部流式组装，完整校验后按段提交；未选中的原文前后缀逐字保留，候选后的原文使用有界队列，失败、超时或缓冲超限回放候选原文
  - 每个思考块至多一次辅助调用、每个会话至多一个进行中的辅助调用；新增提前调用、分段数量、最大缓冲与保留前缀字符数指标
  - 主请求及用户选择的 `reasoningEffort` 保持不变；真实 V4.1 Flash 的签名、缓存命中、质量与净收益留待后续独立实测，不宣称已有线上收益
- **[测试] 覆盖分段流式提交与回退边界**
  - 新增浪费检测、原文偏移、提前调用、辅助分片隔离、块结束文本一致性、队列超限、会话并发上限及主请求思考深度不变的回归测试
  - 新增 D16 记录段级流式与最小差量设计，同步 README、ARCHITECTURE 与 D15 后续说明

## 0.19.2 - 2026-11-14
- **[DSH 0.2.2-rc.3 / 本机 master] 对齐最新宿主候选线与 Timeline 等工具面**
  - 17 条 `@deepseek-ai/dsh-*` 开发依赖升级锁定至 npm 已发布的 `0.2.2-rc.3`（`engines.dsh` 与 8 条 DSH peer 保持 `>=0.2.0-rc.1 <0.3.0-0`），并针对本机重建后的 `39163dd30f7` 声明产物完成全量类型核验
  - 客户端 `renderNativeModelSlot` 兼容 `dsh-client-ui-model-selection` 新增的 `conversation.input.model.pane` keyed 子插槽（`{ entryKey }`）
  - 工具分类与证据过滤对齐最新宿主面：将 `@deepseek-ai/dsh-timeline` 的 `timeline_tree`、`timeline_tasks`、`timeline_pull`、`timeline_read`、`timeline_reply` 及动作卡片 `propose_action` 纳入 `PASSIVE_TOOLS` 与 `BOOKKEEPING_TOOLS`，将只读检索 `cordis_inspect_list`、`cordis_inspect_query`、`plugin_market` 纳入 `PASSIVE_TOOLS`，将跨轮次共享工作区执行工具 `ralph` 纳入 `CONSEQUENTIAL_TOOLS`
  - 审查 `vendor/cordis` `4.0.0-rc.12` 元数据收敛、`@deepseek-ai/cordis-plugin-include` 补丁 YAML 解析切换及客户端包导出子路径清理，均与现有实现兼容

## 0.19.1 - 2026-11-11
- **[DSH 0.2.2-rc.2 / 本机 master] 对齐最新宿主正式线与新增工具分类**
  - `engines.dsh` 与 8 条 DSH peer（`>=0.2.0-rc.1 <0.3.0-0`）原生覆盖 `0.2.2-rc.2`，`@deepseek-ai/cordis` 保持 `4.1.0`；开发依赖继续锁定 npm 已发布的 `0.2.2-rc.1`，并针对本机重建后的 `0.2.2-rc.2` / `e8f7b93a344` 声明产物完成全量类型核验
  - 修复 `tsconfig.local.json` 中 `@deepseek-ai/dsh-settings` 映射路径（随宿主目录迁移从 `packages/core/settings` 更新至 `packages/settings/settings`），防止本地宿主类型门禁静默回退到 `node_modules`
  - 自动验收工具分类对齐 `0.2.2` 新增及实验工具面：将 `office_render`、`load_workspace_dependencies`、`lsp`、`schedule_list`、`schedule_view`、`terminal_read`、`terminal_list`、`user_terminal_list`、`user_terminal_read`、`session_*` 只读检索与 `cua_run_code` 外层容器纳入 `PASSIVE_TOOLS`；将 `office_convert`、`office_recalculate`、`cua`、`terminal_open`、`terminal_send`、`terminal_signal`、`terminal_close`、`schedule_create`、`schedule_edit`、`create_worktree`、`apply_patch`、`str_replace_editor` 纳入 `CONSEQUENTIAL_TOOLS`，确保文档转换/重算、持久化终端命令执行与桌面操控均能触发自动门控并在复核后再次改动时正确使旧结论失效
  - 审查 `0.2.2-rc.1..0.2.2-rc.2` 宿主契约变更：`LlmError` 内置错误码收紧、`Session.append` 批量重载、`<system-reminder>` 运行时上下文包装、子代理 `interrupt_agent` 默认关闭及 PTC `inspect` 显式输出均与本插件现有实现兼容

## 0.19.0 - 2026-11-07
- **[变更] 宿主兼容范围限定为 DSH 0.2 系列**
  - `engines.dsh` 与 8 条 DSH peer 统一为 `>=0.2.0-rc.1 <0.3.0-0`，不再放行 0.1 系列，继续支持既有 0.2 预发布与正式线并拒绝 0.3
  - 运行时代码与旧形态读取分支不变；本次仅收窄已声明并受宿主门控执行的支持范围

## 0.18.0 - 2026-11-05
- **[移除] 计划预审与 `verifier_best_of_n`**
  - 删除 `tools/pre-execute` 钩子、`src/gates/plan-gate.ts` 与 `src/gates/tool-decision.ts`；计划模式的角色回到「挂起全部自动门控」，不再在 `exit_plan_mode` 前拦截人类审批
  - 删除 `verifier_best_of_n` 工具及其生成侧实现（`generateCandidate` / `generationClient` / `buildGenerationPrompt`），工具面由五个收敛为四个；`EMPTY_WORK_BASELINE` 与 `GENERATION_TEMPERATURE` 因仍被终验与 P06 使用而保留
  - 配置删除 `autoVerifyPlanMode`（schema / resolveConfig / 设置页字段 / 中英文案一并清理），已保存配置中的该键按未知键忽略
  - `parseVerdictLetter` 迁至 `src/gates/verdict.ts`，继续供 Team 任务闸使用
  - 清掉重构残留：删除已无调用方的 `renderReferenceContext`（参考上下文仍由 `buildPairwisePrompt` 内的同一 nonce 块渲染）与纯文本通道上的 `tolerateTruncation`/`truncated`（截断仍是硬失败，D3）；`RoutePhase` 去掉 `plan_review` 相位及其两条回归用例；同步看板工具配色、`HOST-COMPAT` 宿主事件表，以及统计/活动视图/决策快照中仍在描述已删除特性的注释

## 0.17.0 - 2026-11-05
- **[新增] 辅助思考期间对话区显示「辅助思考中…」**
  - 扣住思考块的整段静默期（含最长 60s 的辅助调用）经 `kind:'process'` 的 `thinking` 字段交给已有的聊天活动提示条，不写会话、不进模型上下文、不新增端点与插槽
  - 新增 `src/iot/flight.ts`（有界 + LRU + 泄漏 TTL 的持有窗表），控制器在首个被扣增量开窗、文本发出即关窗，异常/中止/消费者停读均在 `finally` 兜底
  - 回归覆盖开窗/关窗边界、溢出块不设窗、失败路径关窗、`mode:'off'` 与线路未命中全程不设窗、提示条优先级（周期 > 扣块 > 已结束）

## 0.16.0 - 2026-11-04
- **[DSH 0.2.2-rc.1 / Cordis 4.1.0 / 本机 master] 对齐最新宿主候选正式线与具名子代理协议**
  - `engines.dsh` 与 8 条 DSH peer 同步追加 `|| ^0.2.2-rc.1`，`@deepseek-ai/cordis` peer 追加 `|| ^4.1.0`；开发依赖精确锁定 `0.2.2-rc.1` 与 `4.1.0`，pnpm 发布年龄豁免同步更新
  - 原生模型选择器子插槽适配 `renderNativeModelSlot()` 支持省略 `options` 的列表插槽调用（`conversation.input.model.options`），修复在最新宿主点开主裁判选择器时的空引用异常
  - 子代理委托工具统一通过 `isSubagentDelegationTool()` 识别 `subagent` 与各实例变体（`subagent_fork`、`subagent_oar`、`subagent_*`）；`wait_agent` 与 `team_task_*` 纳入记账/被动工具表，避免挤占检查点真实工作证据
  - `hasPendingSubagents()` 结合父会话 `subagent/catalog` 的 `childId -> name` 映射与结算通知主语精确核销在途子任务，避免前缀重叠名字误删或无关兄弟通知驱逐活跃子任务；`interrupt_agent` 统一兼容新版 `{ agent }` 与旧版 `{ target }` / `{ agent_id }` 且仅在未失败时核销

## 0.15.0 - 2026-11-03
- **[DSH 0.2.1-rc.4 / rc.5 / 0.2.2-alpha.2 / alpha.3] 对齐最新宿主功能线**
  - `engines.dsh` 与 8 条 DSH peer 补齐四条发布线，开发门禁精确锁定 `0.2.2-alpha.3`，Cordis 锁定 `4.0.6-alpha.2` 并扩展 peer；pnpm 发布年龄豁免同步更新
  - `verifier_best_of_n` 优先通过 `agent.model.current()` 读取当前模型，旧宿主回退到最近请求头；设置读取优先采用 Cordis 已解析的 `fiber.effectiveConfig`
  - 辅助思考按上游指南通过 `dsh-compaction-basic` 加载 `compaction` 请求用途声明，保留端点 compact 元数据；原生模型选择器补齐新版 `resolveText`，支持供应商模型角标及英文回退
  - 能力对照结论：上游 `auto-review` 是逐工具权限审批 preset，Goal Round 没有独立评估器，Plan Mode 只负责人工评审，均不能替代候选评分、过程选优、进度与终验；继续复用 Workspace Changes 作为证据源，不把实验 Auto preset 隐式加入本插件 patch
- **[设置页] 首屏与模型目录解耦**
  - 设置读取完成后立即渲染，模型目录在后台独立加载；目录慢或失败不再阻塞其他设置项，并可在选择器内重试
- **[设置页] 主裁判复用宿主模型选择器**
  - 供应商、模型与推理强度合并为一个选择器，仍写回原有配置键；安装支持通用控件挂载的 `dsh-claude-style` 时通过 `model-picker` 控件 ID 使用其选择器，否则使用 DSH 原生组件，旧宿主保留旧控件降级
- **[测试] 新增异步加载与宿主选择器适配回归**
  - 覆盖目录延迟、失败隔离、注册捕获和外部 store 订阅
- **[修复] 补全辅助思考设置说明**
  - 中英帮助文案重新说明生效供应商/模型、主 Agent 推理块、默认 low 强度及不参与裁判评分，与当前逐线路 opt-in 行为一致

## 0.14.0 - 2026-11-03
- **[修复] 辅助思考不再受「启用 Verifier 工具」总开关影响**
  - `IoTSettings` 删除 `enabled`：档位 `off` 是它唯一的开关，`eligible()` 与 `mode()` 都不再读插件总开关，关掉评审工具不会再让辅助思考静默失效
  - 新增插件级回归：总开关关闭、档位与生效线路就绪时仍会改写思考块（旧实现下此断言失败）
  - 面板帮助文案、README、ARCHITECTURE 与 D15 写明：两个开关互相独立，关裁判工具只关裁判工具

## 0.13.0 - 2026-11-03
- **[变更] 辅助思考改为「档位只管强度，生效线路决定范围」**
  - 删除 `deepseek-official` 的内建默认豁免：档位只决定压缩强度，是否生效只由 `iotThinkingTargets` 决定，列表为空则任何请求都不改写（`findIoTTarget` 成为唯一判定）
  - 辅助线路未显式配置时**跟随生效线路自身**：辅助调用使用主请求的供应商与模型，强度仍默认 `low`；全局「辅助思考模型」保留，供应商留空即跟随线路
  - 全局 `iotThinkingProvider` 默认值改为空串；「指定辅助模型但未指定供应商」（全局或逐条）由 `resolveConfig` 抛错、设置面板保存前拦截，不再静默落空
  - 设置面板：供应商下拉新增「跟随生效线路」，跟随态下模型选择禁用；档位非关闭且线路为空时给出一行提示
  - 升级行为收紧：既有"只靠默认豁免生效"的配置升级后不再改写思考块，需自行添加生效线路，不提供迁移

## 0.12.0 - 2026-11-03
- **[文档] 记录 DeepSeek 思考重写旁路（D15）**
  - 新增 ADR D15：独立可选模块、默认关闭、只作用于 `deepseek-official` 主循环、`compact` / `balanced` / `full` 三档固定强度；每块一次低投入辅助调用（不携带主会话 `sessionId`、不挂工具、60 秒超时），失败即原样回放原始流
  - 全局设置经既有设置系统持久化；已删除 `/iot` 及会话覆盖。全局辅助模型默认 `deepseek-official + 主模型 low`，`iotThinkingTargets` 支持增加其他主供应商/模型并逐条覆盖辅助供应商、模型和推理档位；指标是进程内内存态，重载即重置
  - 复用既有的唯一 `llm/stream` 钩子，顺序为重写 → 过程选优；不介入评分、门控与缓存身份（`cache.ts` 的 `version` 不变）
  - 边界如实写出：签名沿用既有回放形状、端点接受，属用户提供的端点事实，本仓库不复验线上签名；无自定义预设、不归档原始 CoT、无真实网络测试、不承诺节省缓存
  - README 补「辅助思考」、全局辅助模型与生效线路配置，ARCHITECTURE 补 `src/iot/` 模块表行与 `test/iot/` 归属、旁路数据流与两条不变量，ADR 索引补 D15；UI 不出现 IoT 字样，无版本号变更

## 0.11.1 - 2026-11-02
- **[修复] 兼容不支持 `temperature` 参数的模型路由（如 `sub2api/gpt-6-astra` 等固定采样/推理模型）**
  - `top_logprobs` 直连通道：新增 `isTemperatureUnsupportedMessage()` 精确识别上游对 `temperature` 参数的 HTTP 400/422 拒绝，当场省略 `temperature` 重发请求，不再被通用 `unsupported` 规则误判为不支持 `top_logprobs` 而错误降级通道
  - `llm.stream` 显式标签与 `best-of-N` 草稿生成通道：当模型拒绝 `temperature` 时自动省略该参数重试，并将 `temperatureUnsupported` 状态持久化至 `capabilities-v1.json`（共享 24h TTL 与判官自检 `forget()` 重置），后续调用直接省略 `temperature`
  - 过程选优（`ProcessSelector`）备选生成：流式备选生成遇到 `temperature` 拒绝时自动剥离该字段重发并在实例内记忆路由

## 0.11.0 - 2026-10-24
- **[DSH 0.2.1-rc.3 / 本机 master] 对齐宿主版本与新增会话边界**
  - `engines.dsh` 与 8 条 DSH peer 同步追加 `|| ^0.2.1-rc.3`，全部 DSH 开发依赖精确锁定至 `0.2.1-rc.3`，pnpm 发布年龄豁免同步更新；Cordis 保持 `4.0.5`
  - 审查本机 `22ddee37924`（rc.3 后 1533 个提交）：工具执行器拆包、条件工具、会话写入收紧与图标 sprite 化未移除本插件消费的接口；新增 `model/selection` 不进入裁判证据
  - 普通 fork 不再携带 `parentSession`，`isSubagentSession()` 明确以 `origin: 'subagent'` 为现行标识、仅为历史记录保留 parent 兼容读取；回归测试钉住无 parent/origin 的独立 fork 不会被误分类
  - `verify:release`、peer 检查、宿主 engines/peer 回退兼容调用与构建产物加载均通过；本机 HEAD 的 Host/Client 调用面通过独立声明镜像类型检查

## 0.10.1 - 2026-10-17
- **[DSH 0.2.1-rc.1 / 0.2.1-rc.2] 对齐宿主预发布候选线与 vendor `cordis 4.0.5`**
  - `engines.dsh` 与 8 条 `@deepseek-ai/dsh-*` peerDependencies 同步追加 `|| ^0.2.1-rc.1 || ^0.2.1-rc.2`，`@deepseek-ai/cordis` peer 追加 `|| ^4.0.5`
  - 全部 DSH 开发依赖精确锁定至 `0.2.1-rc.1`（与 `0.2.1-rc.2` 在消费的 16 个包上源码与类型逐字节一致，且已在 npm 全量就绪），`@deepseek-ai/cordis` 同步锁定至 `4.0.5`，`pnpm peers check` 全绿
  - `alpha.5 → rc.1` 宿主仅晋升包版本号；`rc.1 → rc.2` 新增 `ui-deepseek-model-label-1017` 与设置开关后的 DeepSeek Search / Fetch API（`web/web-deepseek-api`、`ui-settings-web-search`），本插件消费的 16 个宿主包源码零改动

## 0.10.0 - 2026-10-17
- **[DSH 0.2.1-alpha.5] 对齐宿主并采用新版兼容声明**
  - 新增顶层 `engines.dsh`，供 0.2.1-alpha.3+ 宿主与插件市场优先读取；8 条 `@deepseek-ai/dsh-*` peer 保留为旧宿主回退，两套范围均覆盖 `0.2.1-alpha.1`–`alpha.5` 且由回归测试强制一致
  - DSH 开发依赖精确锁定 `0.2.1-alpha.5`，避免 npm `next` 的 `0.2.1-rc.1` 被未审查地纳入类型门禁；`@deepseek-ai/cordis` 同步到 `4.0.5-alpha.2`，`pnpm peers check` 全绿
- **[修复] 子 Agent 动态在途探针改用真实执行状态**
  - 不再把 `subagents.listChildren()` 的持久目录项误读为 `kind/activity` 活动记录；改用 `AgentRegistry.list()` 按父子关系发现运行中的后代，并以 visited 集合防环
  - 旧 Job-backed 回退按宿主契约修正为 `jobs.list(agent.id)`；新版 managed activation 继续复用既有启动回执与 `subagent-settled` 日志判定，不把所有后台 Job 纳入门控
- **[新能力评估] 不为换新而替换稳定路径**
  - 话题侧车不迁到实验性的 `appendPluginRecord()`；裁判传输不改写为 `prepareCall()`；PTC 展示 `meta` 不作为模型证据；`working-directory/change` 不改变侧车归属
  - `index.test.ts` 新增清单一致性与 Agent/Job 动态探针回归

## 0.9.5 - 2026-10-15
- **[UI / 打包] 补上插件包图标**
  - 新增根目录 `icon.svg`：与侧栏徽章同一套紫→蓝→青渐变，白色护盾与对勾，48×48 viewBox 覆盖卡片 36px 与列表行 30px 两种渲染尺寸
  - `package.json` 新增 `icon` 字段并把 `icon.svg` 加入 `files`；宿主插件管理器按该字段为插件卡片、列表行与详情页渲染封面，缺省时仍回落宿主缺省图
- **[对齐上游 v0.3.0] 判官默认输出预算 32768 → 65536**
  - 上游 `llm-as-a-verifier` 自 `8db8a114`（v0.2.0）推进到 `90e8fc21`（v0.3.0），**算法零改动**（评分、锦标赛与进度模块逐文件未变），只改了接入层三处：判官模型 id 改用滚动别名端点、输出预算翻倍、以及"没有答案 logprobs"时的错误分类
  - 本插件据此把判官默认 `maxTokens` 对齐到 **65536**（`config.ts` 的 schema 默认值与 `resolveConfig` 兜底、`client-fields.ts` 的 `CONFIG_DEFAULTS` 三处同步）：`deepseek-flash` 推理开销比上一代更高，旧预算会让百分之几的比较拿不到分数
  - 评分缓存身份版本随之 **6 → 7**（`engine.ts` 的 `identity`），避免旧预算写入的评分被新默认值命中
  - `GENERATION_MAX_TOKENS`（草稿上限，16384）**不受影响**：它受"实测单份推理用量约 2 倍"与"两份草稿仍留在 24 万字符证据上限内"两个独立约束，与判官预算无关
- **[修复] 判官拿不到 logprobs 时区分"预算耗尽"与"能力不足"**
  - 此前两者都抛 `TopLogprobsUnsupportedError`，而该类型正是降级判据：命中即 `markUnsupported(provider, model)` 把路由**记进通道能力记忆**（24h）并回退到显式标签通道。因此一次"推理吃满输出预算"的配置失误，会被误记成"该模型不支持 logprobs"，让该路由在 TTL 内持续以单字母采样（A–T 每档约 5.3%）的精度出分
  - 现按响应自身的 `finish_reason` 分流：`'length'` 抛新增的 `TopLogprobsBudgetError`（**直接继承 `Error`，不是 `TopLogprobsUnsupportedError` 子类**，故不触发降级、不写能力记忆），消息带出实际预算与两条可操作建议；其余成因（含字段缺失回落 `unknown`）保持原能力探测语义与降级行为
- **[修复] 重试判据的数字边界与确定性失败排除**
  - `RETRYABLE_MESSAGE` 的 `5\d\d` 无数字边界，任何"以 5 开头的三位数字"都被读成 HTTP 5xx；判官预算升到 65536 后，`65536` 的子串 `553` 命中该规则，使这条**确定性**失败被判成可重试，在默认 `maxRetries: 3` 下白跑 4 次满额推理调用
  - 现按类型排除预算错误，并把 5xx 规则锚定到数字边界（`"HTTP 503"` 仍命中，`"65536"` 不再命中）；两条修改相互独立
- **[改进] Ground Truth Note 补强**
  - 融合上游 v0.3.0 新增的反奖励黑客指引：漂亮的总结、整齐的表格与"已完全验证"的声称在失败的运行里同样常见；缺少自认问题**不是**证据，但自认的问题**就是**证据并须据此计权；含糊其辞、表达不确定与轨迹长度均属中性；判实质与如何被检查，不判语气
- **[文档] 上游核对基准更新为 v0.3.0**
  - README 的核对基准注释由 `8db8a114`（v0.2.0）更新为 `90e8fc21`（v0.3.0），并补一段本次对齐说明；「最大输出 Token」条目补默认值与预算吃满时的行为；「自适应降级」条目区分"供应商未回传概率"与"推理吃满预算"；备选模型池示例由 `deepseek-v4-flash` 更新为滚动别名 `deepseek-flash`
- **[测试] 新增 7 条回归断言**
  - `top-logprobs.test.ts`：三种成因分流（`length` 走预算错误、`stop` 走能力探测、字段缺失回落 `unknown`）
  - `caller.test.ts`：预算错误不重试且**不污染能力记忆**、纯消息边界（引用大额数字的普通失败仍只跑一次）、`HTTP 503` 仍可重试
  - `core.test.ts`：Ground Truth Note 的金丝雀断言，防止后续被裁回旧版单句

## 0.9.4 - 2026-10-10
- **[构建 / 发布] `lib/` 转为构建产物，不再入库**
  - `lib/` 加入 `.gitignore` 并解除跟踪；发布时由 `prepublishOnly`（`verify:release`）重建，再经 `files` 字段打进 tarball
  - `files` 新增 `CHANGELOG.md`，并固定 `publishConfig.access` 为 `public`
- **[自动化] 接入 GitHub Actions 自动发版工作流与发版技能**
  - `v*` tag 触发：typecheck → build → test → 从 CHANGELOG 提取 release notes → `pnpm pack` 打包 → 发布 npm 与 GitHub Release
  - 附带 CI 工作流，在 Ubuntu 与 Windows 双平台验证
- **[修复] 发版工作流的三处失败点**
  - 锁定 pnpm 11：pnpm 9 无法解析 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude`，会把每条命令都误报成 `packages field missing or empty`
  - 移除会在任何测试运行前就失败的 pnpm 缓存步骤
  - `pnpm pack` 的完整清单曾被整体写入 `$GITHUB_OUTPUT`，导致 Release 收到多行 blob；现只取 `.tgz` 那一行，并在 `NPM_TOKEN` 缺失时直接给出补救提示，而非只抛裸 `ENEEDAUTH`
- **[测试] 两处断言改为平台无关表达**：缓存路径断言与 topic-storage fixture 改用平台辅助函数构造，不再依赖 POSIX 形式路径
- **[杂项] 清理失效的 `.claude/skills` 指针与临时截图**，`AGENTS.md` 硬性规矩 1 同步更正为「`lib/` 不入库」

## 0.9.3 - 2026-10-05
- **[UI / Client] 新增 LLM Verifier Web 界面组件与源码映射**
