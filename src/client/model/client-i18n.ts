import { useEffect, useState } from 'react'

export const zh = {
  // Settings Page
  'settings.title': 'LLM Verifier',
  'settings.intro': '配置独立裁判模型与自动复核策略，更改会自动保存。',
  'settings.loading': '正在读取 Verifier 设置…',
  'settings.modelsLoading': '正在后台读取 DSH 模型目录…',
  'settings.retry': '重试',
  'settings.nsUnregistered': '未注册 Verifier 设置命名空间，请重启 DSH 宿主。',

  // Section: Tools
  'section.tools': '工具',
  'section.review': '验收与证据',
  'field.acceptanceThreshold.title': '验收通过阈值',
  'field.acceptanceThreshold.help': '显式验收中候选通过的最低得分。',
  'field.evidenceMaxItemChars.title': '单项证据字符上限',
  'field.evidenceMaxItemChars.help': '单条证据可发送的最大字符数。',
  'field.evidenceMaxInputChars.title': '证据总字符上限',
  'field.evidenceMaxInputChars.help': '一次显式复核可发送的证据总字符数，至少为单项上限的两倍。',
  'field.workspaceEvidence.title': '接入真实文件改动证据',
  'field.workspaceEvidence.help': '显式复核时附带宿主记录的真实文件改动。',
  'field.enabled.title': '启用 Verifier 工具',
  'field.enabled.helpOn': '允许 Agent 调用 Verifier 评审工具。',
  'field.enabled.helpOff': '停用所有 Verifier 评审工具。',
  'field.enabled.warnDisabled': 'verifier_compare、verifier_select、verifier_track 和 verifier_current_session 当前不可用。',

  // Section: Automatic Verification
  'section.autoVerify': '自动验收',
  'field.criteriaPreset.title': '验收判据',
  'field.criteriaPreset.help': '选择复核与最终验收使用的评分标准。',
  'field.criteriaPreset.coding': '编码',
  'field.criteriaPreset.debug': '调试排错',
  'field.criteriaPreset.research': '研究问答',
  'field.criteriaPreset.ops': '运维操作',
  'field.criteriaPreset.writing': '文档写作',
  'field.criteriaPreset.custom': '自定义文件',
  'field.criteriaPreset.previewSummary': '预览判官提示词（{count} 条判据中的第 1 条）',
  'field.criteriaPreset.sampleTask': '（示例任务）修复登录接口返回 500 的问题。',
  'field.criteriaPreset.sampleA': '（示例轨迹 A）运行 pytest -k login，输出 1 failed … 修改 auth.py … 再次运行，输出 1 passed。',
  'field.criteriaPreset.sampleB': '（示例轨迹 B）已经改好了，应该没问题。',
  'field.criteriaFile.title': '判据文件',
  'field.criteriaFile.help': '自定义 Markdown 判据文件的路径。',

  // Section: Judge Model
  'section.model': '裁判模型',
  'field.judgeModel.title': '裁判模型',
  'field.judgeModel.help': '选择担任独立裁判的模型。',
  'field.provider.title': '供应商',
  'field.provider.help': '裁判模型使用的供应商。',
  'field.model.title': '模型',
  'field.model.help': '担任独立裁判的模型。',
  'field.reasoningEffort.title': '推理强度',
  'field.reasoningEffort.help': '选择模型的思考强度。',
  'field.reasoningEffort.default': '模型默认',
  'field.maxTokens.title': '最大输出 Token',
  'field.maxTokens.help': '单次裁判回复的最大输出 Token 数。',
  'field.temperature.title': '裁判采样温度',
  'field.temperature.help': '控制裁判回复的采样随机性。',
  'field.label.title': '裁判标签',
  'field.label.help': '在统计与看板中显示的裁判别名。',
  'field.label.placeholder': '默认使用模型名称',
  'field.extraJudges.title': '附加裁判',
  'field.extraJudges.help': '使用多个模型综合评分。',
  'field.extraJudges.add': '添加裁判',
  'field.extraJudges.remove': '删除',
  'field.extraJudges.itemTitle': '裁判 {index}',
  'field.extraJudges.count': '{count} / {max}',
  'field.extraJudges.labelTitle': '标签',
  'field.extraJudges.labelPlaceholder': '自定义标签（可选）',
  'field.extraJudges.providerAria': '附加裁判 #{index} 供应商',
  'field.extraJudges.modelAria': '附加裁判 #{index} 模型',
  'field.extraJudges.effortAria': '附加裁判 #{index} 推理强度',
  'field.extraJudges.labelAria': '附加裁判 #{index} 标签',
  'field.extraJudges.removeAria': '删除附加裁判 #{index}',
  'field.extraJudges.conflictPrimary': '附加裁判 #{index} 与主裁判模型重复（{id}），请选择不同模型。',
  'field.extraJudges.conflictDuplicate': '附加裁判 #{index} 与附加裁判 #{other} 重复（{id}），请选择不同模型。',

  // Section: Execution
  'section.execution': '执行',
  'field.maxConcurrency.title': '最大并发',
  'field.maxConcurrency.help': '所有裁判请求共享的最大并发数。',
  'field.maxRetries.title': '最多重试',
  'field.maxRetries.help': '限流、超时或临时网络错误后的重试次数。',
  'field.retryBaseDelayMs.title': '重试基础延迟',
  'field.retryBaseDelayMs.help': '网络重试使用的基础退避时间。',
  'field.timeoutMs.title': '请求超时',
  'field.timeoutMs.help': '单次裁判请求的超时时间。',
  'field.cacheDir.title': '缓存相对目录',
  'field.cacheDir.help': '评分缓存相对于话题目录的存放路径。',
  'field.cacheMaxEntries.title': '缓存条目上限',
  'field.cacheMaxEntries.help': '本地评分缓存保留的最大条目数。',

  // Section: Cost Estimation
  'section.cost': '费用估算',
  'field.estimatedInputUsdPerMillion.title': '输入价格',
  'field.estimatedInputUsdPerMillion.help': '每百万输入 Token 的美元估价。',
  'field.estimatedOutputUsdPerMillion.title': '输出价格',
  'field.estimatedOutputUsdPerMillion.help': '每百万输出 Token 的美元估价。',
  'field.estimatedCachedInputUsdPerMillion.title': '缓存读取价格',
  'field.estimatedCachedInputUsdPerMillion.help': '每百万缓存输入 Token 的美元估价。',
  'field.autoPriceFromCatalog.title': '从本机模型目录自动定价',
  'field.autoPriceFromCatalog.help': '优先使用本机模型目录中的价格。',
  'field.autoPriceOnline.title': '在线价格库兜底',
  'field.autoPriceOnline.help': '本机缺少价格时查询 models.dev。',
  'field.priceProviderOverride.title': '价格来源 Provider',
  'field.priceProviderOverride.help': '为未收录的模型指定参考供应商。',

  // Settings Actions & Alerts
  'settings.catalogFailures': '部分模型目录读取失败',
  'settings.autosave.saved': '已自动保存',
  'settings.autosave.saving': '正在自动保存…',

  // Statistics Page
  'stats.pageTitle': 'Verifier 工具统计',
  'stats.updatedAt': '数据更新于 {time} · 自动记录四个验证工具的实际执行结果',
  'stats.daysUnit': '{days} 天',
  'stats.currentSession': '当前会话',
  'stats.allSessions': '全部会话',
  'stats.refresh': '刷新',
  'probe.button': '判官自检',
  'probe.running': '检测中…',
  'probe.title': '判官自检',
  'probe.note': '每个判官发一次真实调用，并强制重新探测评分通道；结果不计入统计',
  'probe.reprobed': '已重新探测',
  'probe.rubric': '生效判据：{source}（{count} 条）{file}',
  'probe.rubricFallback': '自定义判据文件不可用：{error}（本次已退回编码判据）',
  'probe.channel': '通道 {channel}',
  'probe.scores': 'A {a} · B {b}',
  'probe.latency': '{ms} ms',
  'probe.calls': '{calls} 次调用',
  'probe.failed': '失败',
  'stats.requestFailed': '统计接口请求失败',
  'stats.hostRestartHint': '请确认宿主已重启并加载最新版本的 dsh-llm-verifier。',
  'stats.loading': '正在读取工具运行统计…',
  'stats.costSummary': '{days} 天估算费用',
  'stats.callsSummary': '{invocations} 次工具调用 · {calls} 次裁判模型请求',
  'stats.successCalls': '成功调用',
  'stats.failedCalls': '失败调用',
  'stats.avgDuration': '平均耗时',
  'stats.phase.explicit': '显式调用',
  'stats.phase.compare': '两项对比',
  'stats.phase.select': '多项优选',
  'stats.phase.track': '进度跟踪',
  'stats.phase.final': '最终验收',
  'stats.phase.plan_review': '计划预审',
  'stats.phase.team_task': 'Team 任务',
  'stats.phase.semantic': '语义路由',
  'stats.outcome.passed': '通过',
  'stats.outcome.below-threshold': '未达标',
  'stats.outcome.tie': '平局',
  'stats.outcome.compared': '已比较',
  'stats.outcome.error': '异常',
  'stats.outcome.dropped-over-budget': '超预算丢弃',
  'stats.outcome.invalid-references': '引用无效',
  'stats.winner.tie': '平局',
  'stats.verdict.winner': '胜方 {winner}',
  'stats.verdict.scoreThreshold': '得分 {score}（阈值 {threshold}）',
  'stats.verdict.scoreOnly': '得分 {score}',
  'stats.verdict.checkpoints': '检查点 {scores}',
  'stats.verdict.criteria': '标准 {criteria}',

  // Metrics
  'metric.cacheHitRate': '评分缓存命中率',
  'metric.cacheHitNote': '{hits} 命中 / {total} 次评分查询（本地复用，未调用模型）',
  'metric.prefixCacheHitRate': '前缀缓存命中率',
  'metric.prefixCacheHitNote': '输入 {cached} / {input} 命中（由模型服务计费口径统计）',
  'metric.tokens': 'Token',
  'metric.tokensNote': '输入 {input} · 输出 {output}',
  'metric.avgModelCalls': '平均模型请求',
  'metric.avgModelCallsNote': '{attempts} 次尝试 · {retries} 次重试',
  'metric.scoringMode': '评分模式',
  'metric.scoringModeNote': 'Top-logprobs · 显式标签 {explicit}',

  // Chart
  'chart.title': '每日工具调用与模型请求趋势',
  'chart.ariaLabel': '每日工具调用与模型请求趋势',
  'chart.legendToolCalls': '工具调用',
  'chart.legendModelCalls': '模型请求',

  // Tool breakdown table
  'table.title': '工具运行明细',
  'table.toolCount': '{count} 类工具',
  'table.colTool': '工具',
  'table.colInvocations': '调用',
  'table.colSuccessRate': '成功率',
  'table.colAvgDuration': '平均耗时',
  'table.colModelCalls': '模型请求',
  'table.colTokens': 'Token',
  'table.colCacheHits': '缓存命中',
  'table.colEstimatedCost': '估算费用',
  'table.empty': '所选范围内还没有 Verifier 工具调用。后续执行会自动出现在这里。',

  // Recent invocations
  'recent.title': '最近调用',
  'recent.maxCount': '最多 50 条',
  'recent.empty': '暂无记录',
  'recent.decision': '决策快照',
  'recent.decisionHide': '收起快照',
  'recent.decisionLoading': '正在读取…',
  'recent.decisionMissing': '找不到这次调用的快照（可能已被淘汰或从未捕获）',
  'recent.decisionEmpty': '这次调用没有捕获到模型调用（命中缓存或已关闭捕获）',
  'recent.decisionPrompt': '提示词',
  'recent.decisionOutput': '原始回答',
  'recent.details': '查看详情',
  'recent.detailsHide': '收起详情',
  'recent.detail.criterion': '判据',
  'recent.detail.score': '分数',
  'recent.detail.threshold': '阈值',
  'recent.detail.calls': '模型调用 {calls}',
  'recent.detail.tokens': '输入 {input} · 缓存 {cached} · 输出 {output}',
  'recent.detail.scoreCache': '评分缓存 {hits} 命中 / {misses} 未命中',
  'recent.detail.prefixCache': '前缀缓存命中 {rate}',
  'recent.detail.cost': '预估成本 {cost}',
  'recent.route.badge': '路由 {stage}→{destination}',
  'recent.detail.usageIncomplete': '用量不完整',
  'recent.detail.route': '周期 {cycle} · {trigger} · {stage}→{destination} · 第 {attempt} 次',
  'recent.detail.routeReserved': '预留 {reserved} / 实评 {actual}',
  'recent.detail.routeSkip': '跳过 {reason}',
  'recent.detail.routeProcess': '交付 {replayed} · 生成 {generated} · 裁判 {judges}',
  'recent.detail.replayOriginal': '原回复',
  'recent.detail.replayCandidate': '备选',
  'recent.detail.replayNone': '未回放',
  'recent.detail.routeSameCandidate': '两份候选相同（未请裁判）',
  'recent.detail.routeAugmented': '备选已注入失败证据',
  'recent.detail.routeAlternativeModel': '备选模型 {model}',
  'recent.detail.channelFallback': '通道降级 {count}',

  // Process-selection cycle pipeline (D9): one row per request the selection actually touched
  'processCycles.title': '过程选优周期',
  'processCycles.note': '最近 {count} 个周期 · 最新在前',
  'processCycles.cycle': '周期 {cycle}',
  'processCycles.rows': '{rows} 行记录',
  'processCycles.stage.cpPurchased': '已购买 · 第 {attempt} 次 · 预留 {reserved}',
  'processCycles.stage.cpPurchasedPlain': '已购买',
  'processCycles.stage.cpNotPurchased': '未购买',
  'processCycles.stage.cpCanceled': '购买前已取消',
  'processCycles.stage.generate': '生成备选 {count}',
  'processCycles.stage.generateWithModels': '生成备选 {count} · {models}',
  'processCycles.stage.generateNone': '未生成备选',
  'processCycles.stage.augmented': '备选附带失败证据',
  'processCycles.stage.judge': '评判 {count} 次',
  'processCycles.stage.judgeSame': '候选相同 · 未评判',
  'processCycles.stage.judgeNone': '未评判',
  'processCycles.stage.replayCandidate': '回放备选',
  'processCycles.stage.replayOriginal': '回放原回复',
  'processCycles.stage.replayNone': '未到达回放',
  'processCycles.stage.canceled': '已取消',
  'processCycles.stage.skip': '跳过 {reason}',

  // Model summary
  'models.title': '模型汇总',
  'models.calls': '{calls} 请求',
  'models.tokens': '{tokens} Token',
  'models.empty': '暂无模型调用',

  // Chat chip for the automatic stages that give no other sign of life

  // Process selection (D9) chat chip: the reply is being buffered, so this is the only sign of life
  'process.generating': '正在过程选优：生成 {n} 份候选…',
  'process.comparing': '正在过程选优：裁判比较 {n} 份候选…',
  'process.replaced': '过程选优完成：已改用更优的回复',
  'process.kept': '过程选优完成：保留原回复',
  'process.same': '过程选优：备选与原回复相同，未比较',
  'process.failed': '过程选优未完成：保留原回复',

  // Slot label
  'slot.statistics': '工具统计',
  'slot.globalDashboard': 'Verifier 看板',
  'global.panelTitle': 'LLM Verifier 全局监控中心',
  'global.panelIntro': '跨会话全局统计、裁判模型效能大盘与任务验收总览。',
  'guide.verifier.title': 'Verifier 统计',
  'guide.verifier.desc': '大模型复核工具调用、耗时与成本统计',
  'field.maxProcessCyclesPerTask.title': '每任务选优周期上限',
  'field.maxProcessCyclesPerTask.help': '每步选优时，单个任务允许的选优周期数。',
  'field.captureDecisions.title': '保存决策快照',
  'field.captureDecisions.help': '保存脱敏后的裁判提示词与原始回复。',

  // Settings page: navigation, profiles, validation
  'section.routing': '自动路由与过程选优',
  'section.budgets': '预算与限额',
  'section.storage': '存储与观测',
  'settings.tabs.aria': '设置分类',
  'settings.tab.general': '通用',
  'settings.tab.judges': '裁判模型',
  'settings.tab.automation': '自动化',
  'settings.tab.limits': '限额与运行',
  'settings.tab.data': '存储与费用',
  'settings.advancedBadge': '高级',
  'settings.expandAll': '展开全部',
  'settings.collapseAll': '收起全部',
  'settings.sectionExpand': '展开「{title}」',
  'settings.sectionCollapse': '收起「{title}」',
  'settings.jumpToIssue': '跳到第一处问题',
  'settings.invalid.summary': '有 {count} 项需要修正后才能保存',
  'settings.invalid.required': '不能为空',
  'settings.invalid.range': '取值范围 {min}–{max}',
  'settings.invalid.min': '不能小于 {min}',
  'settings.invalid.max': '不能大于 {max}',
  'settings.invalid.integer': '必须是整数',
  'settings.invalid.cacheDirRelative': '必须是话题目录内的相对路径，且不能包含 ..',
  'settings.invalid.evidenceBudget': '证据总字符上限至少是单项上限的 {factor} 倍。',
  'settings.invalid.routeBudget': '至少要能放下 {factor} 个单项证据（≥ 单项上限 × {factor}）',
  'settings.invalid.altModelList': '半角逗号分隔，每一段都必须是 provider/model',
  'settings.invalid.duplicateThinkingTarget': '生效线路 {provider} 已存在，请删除重复配置',
  'settings.invalid.routeModelNeedsProvider': '未指定供应商时不能单独指定辅助模型：请选择供应商，或让它跟随生效线路',
  'settings.invalid.targetModelNeedsProvider': '生效线路 {index} 未指定辅助供应商，不能单独指定辅助模型',
  'settings.fieldReset': '恢复默认',
  'settings.fieldChanged': '已改',
  'settings.recommend': '按当前裁判数填入推荐值',
  'settings.summary.manual': '当前：手动模式 — 只提供工具，不做自动路由与验收。',
  'settings.summary.judges': '{count} 位裁判',
  'settings.summary.on': '已启用',
  'settings.summary.off': '已关闭',
  'settings.summary.manualShort': '手动（仅工具）',
  'settings.summary.review': '阈值 {threshold} · 单项 {item} · 总量 {input}',
  'settings.summary.budgets': '任务 {task} · 会话 {session}',
  'settings.summary.storage': '快照{state} · 缓存 {entries}',
  'settings.summary.execution': '并发 {concurrency} · 超时 {timeout} ms',
  'settings.unit.ms': '毫秒',
  'settings.unit.chars': '字符',
  'settings.unit.calls': '次调用',
  'settings.unit.tokens': 'Token',

  // Session Panel (DSH 0.2.3+)
  'sessionPanel.title': 'LLM Verifier',
  'sessionPanel.running': '运行中',
  'sessionPanel.count': '{count} 次',
  'sessionPanel.countAlert': '{count} 次 · {issues} 告警',
  'sessionPanel.foldMore': '展开其余 {count} 条',
  'sessionPanel.foldLess': '收起',
  'sessionPanel.foldName': '{label}（Verifier 记录）',
  'sessionPanel.indicatorBusy': 'Verifier 正在运行',
  'sessionPanel.indicatorAttention': 'Verifier 终验未通过',
  'sessionPanel.openDashboard': '在右侧栏打开 Verifier 统计详情',
  'sessionPanel.hoverModel': '裁判：{route}',
  'sessionPanel.hoverOutcome': '结果：{outcome}',
  'sessionPanel.hoverCost': '估算费用：{cost}',
  'sessionPanel.tokens': '{tokens} tok',
  'sessionPanel.status.ok': '通过',
  'sessionPanel.status.warn': '告警',
  'sessionPanel.status.error': '失败',

  // Composer model menu quick controls (DSH 0.2.2-rc.4+)
  'modelMenu.title': 'LLM Verifier',
  'modelMenu.stateDisabled': '已停用',
  'modelMenu.stateSummary': '{mode} · 思考 {iot}',
  'modelMenu.enabledLabel': '评审工具与门控',
  'modelMenu.modeLabel': '自动策略',
  'modelMenu.iotLabel': '辅助思考',
  'modelMenu.judgeLine': '主裁判：{route}',
  'modelMenu.targetsHint': '辅助思考生效线路：{count} 条',
  'modelMenu.targetsEmpty': '尚未配置辅助思考生效线路，请前往设置页添加。',
  'modelMenu.readOnly': '当前配置为只读，无法在此修改。',
  'modelMenu.saveFailed': '保存 LLM Verifier 设置失败：{message}',
  'modelMenu.description': '更改全局即时生效；完整判据与预算请在设置 → LLM Verifier 中配置。',
}

export type I18nDict = typeof zh

export const en: I18nDict = {
  // Settings Page
  'settings.title': 'LLM Verifier',
  'settings.intro': 'Configure independent judges and review policies. Changes save automatically.',
  'settings.loading': 'Loading Verifier settings…',
  'settings.modelsLoading': 'Loading the DSH model catalog in the background…',
  'settings.retry': 'Retry',
  'settings.nsUnregistered': 'Verifier settings namespace is not registered. Restart the DSH host.',

  // Section: Tools
  'section.tools': 'Tools',
  'section.review': 'Review & evidence',
  'field.acceptanceThreshold.title': 'Acceptance Threshold',
  'field.acceptanceThreshold.help': 'Minimum score a candidate needs to pass an explicit review.',
  'field.evidenceMaxItemChars.title': 'Max Chars per Evidence Item',
  'field.evidenceMaxItemChars.help': 'Maximum characters sent for one evidence item.',
  'field.evidenceMaxInputChars.title': 'Max Total Evidence Chars',
  'field.evidenceMaxInputChars.help': 'Total evidence characters sent for one explicit review; at least twice the per-item cap.',
  'field.workspaceEvidence.title': 'Attach real file-change evidence',
  'field.workspaceEvidence.help': 'Include host-observed file changes in explicit reviews.',
  'field.enabled.title': 'Enable Verifier Tools',
  'field.enabled.helpOn': 'Allow the Agent to call Verifier review tools.',
  'field.enabled.helpOff': 'Disable all Verifier review tools.',
  'field.enabled.warnDisabled': 'verifier_compare, verifier_select, verifier_track, and verifier_current_session are currently unavailable.',

  // Section: Automatic Verification
  'section.autoVerify': 'Automatic Verification',
  'field.criteriaPreset.title': 'Acceptance Rubric',
  'field.criteriaPreset.help': 'Choose the scoring criteria for review and acceptance.',
  'field.criteriaPreset.coding': 'Coding',
  'field.criteriaPreset.debug': 'Debugging',
  'field.criteriaPreset.research': 'Research Q&A',
  'field.criteriaPreset.ops': 'Operations',
  'field.criteriaPreset.writing': 'Writing',
  'field.criteriaPreset.custom': 'Custom file',
  'field.criteriaPreset.previewSummary': 'Preview the judge prompt (criterion 1 of {count})',
  'field.criteriaPreset.sampleTask': '(sample task) Fix the login endpoint returning 500.',
  'field.criteriaPreset.sampleA': '(sample trajectory A) Ran pytest -k login: 1 failed … changed auth.py … ran it again: 1 passed.',
  'field.criteriaPreset.sampleB': '(sample trajectory B) Already fixed it, should be fine.',
  'field.criteriaFile.title': 'Criteria File',
  'field.criteriaFile.help': 'Path to a custom Markdown rubric file.',

  // Section: Judge Model
  'section.model': 'Judge Model',
  'field.judgeModel.title': 'Judge model',
  'field.judgeModel.help': 'Choose the model that acts as the independent judge.',
  'field.provider.title': 'Provider',
  'field.provider.help': 'Provider used by the judge model.',
  'field.model.title': 'Model',
  'field.model.help': 'Model acting as the independent judge.',
  'field.reasoningEffort.title': 'Reasoning Effort',
  'field.reasoningEffort.help': 'Choose the model’s reasoning effort.',
  'field.reasoningEffort.default': 'Model Default',
  'field.maxTokens.title': 'Max Output Tokens',
  'field.maxTokens.help': 'Maximum output tokens in one judge response.',
  'field.temperature.title': 'Judge Sampling Temperature',
  'field.temperature.help': 'Control sampling randomness in judge responses.',
  'field.label.title': 'Judge Label',
  'field.label.help': 'Judge alias shown in statistics and dashboards.',
  'field.label.placeholder': 'Defaults to model name',
  'field.extraJudges.title': 'Extra Judges',
  'field.extraJudges.help': 'Combine scores from multiple models.',
  'field.extraJudges.add': 'Add Judge',
  'field.extraJudges.remove': 'Remove',
  'field.extraJudges.itemTitle': 'Judge {index}',
  'field.extraJudges.count': '{count} / {max}',
  'field.extraJudges.labelTitle': 'Label',
  'field.extraJudges.labelPlaceholder': 'Custom label (optional)',
  'field.extraJudges.providerAria': 'Extra judge #{index} provider',
  'field.extraJudges.modelAria': 'Extra judge #{index} model',
  'field.extraJudges.effortAria': 'Extra judge #{index} reasoning effort',
  'field.extraJudges.labelAria': 'Extra judge #{index} label',
  'field.extraJudges.removeAria': 'Remove extra judge #{index}',
  'field.extraJudges.conflictPrimary': 'Extra judge #{index} duplicates primary judge ({id}). Please select a different model.',
  'field.extraJudges.conflictDuplicate': 'Extra judge #{index} duplicates extra judge #{other} ({id}). Please select a different model.',

  // Section: Execution
  'section.execution': 'Execution',
  'field.maxConcurrency.title': 'Max Concurrency',
  'field.maxConcurrency.help': 'Maximum concurrent requests shared by all judges.',
  'field.maxRetries.title': 'Max Retries',
  'field.maxRetries.help': 'Retries after rate limits, timeouts, or network errors.',
  'field.retryBaseDelayMs.title': 'Retry Base Delay',
  'field.retryBaseDelayMs.help': 'Base backoff delay for network retries.',
  'field.timeoutMs.title': 'Request Timeout',
  'field.timeoutMs.help': 'Timeout for one judge request.',
  'field.cacheDir.title': 'Cache Relative Directory',
  'field.cacheDir.help': 'Score-cache path relative to the topic directory.',
  'field.cacheMaxEntries.title': 'Max Cache Entries',
  'field.cacheMaxEntries.help': 'Maximum entries retained in the local score cache.',

  // Section: Cost Estimation
  'section.cost': 'Cost Estimation',
  'field.estimatedInputUsdPerMillion.title': 'Input Price',
  'field.estimatedInputUsdPerMillion.help': 'Estimated USD price per million input tokens.',
  'field.estimatedOutputUsdPerMillion.title': 'Output Price',
  'field.estimatedOutputUsdPerMillion.help': 'Estimated USD price per million output tokens.',
  'field.estimatedCachedInputUsdPerMillion.title': 'Cached Input Price',
  'field.estimatedCachedInputUsdPerMillion.help': 'Estimated USD price per million cached input tokens.',
  'field.autoPriceFromCatalog.title': 'Auto Price From Catalog',
  'field.autoPriceFromCatalog.help': 'Prefer prices from the local model catalog.',
  'field.autoPriceOnline.title': 'Online Price Lookup',
  'field.autoPriceOnline.help': 'Query models.dev when local prices are missing.',
  'field.priceProviderOverride.title': 'Price Source Provider',
  'field.priceProviderOverride.help': 'Choose a reference provider for an unlisted model.',

  // Settings Actions & Alerts
  'settings.catalogFailures': 'Some model catalogs failed to load',
  'settings.autosave.saved': 'Saved automatically',
  'settings.autosave.saving': 'Saving automatically…',

  // Statistics Page
  'stats.pageTitle': 'Verifier Tool Statistics',
  'stats.updatedAt': 'Updated at {time} · Automatically records execution results of the 4 verifier tools',
  'stats.daysUnit': '{days} Days',
  'stats.currentSession': 'Current Session',
  'stats.allSessions': 'All Sessions',
  'stats.refresh': 'Refresh',
  'probe.button': 'Probe judges',
  'probe.running': 'Probing…',
  'probe.title': 'Judge probe',
  'probe.note': 'One real call per judge, forcing a fresh scoring-channel probe; not counted in the statistics',
  'probe.reprobed': 're-probed',
  'probe.rubric': 'Rubric in effect: {source} ({count} criteria) {file}',
  'probe.rubricFallback': 'Custom criteria file unusable: {error} (fell back to coding for this run)',
  'probe.channel': 'channel {channel}',
  'probe.scores': 'A {a} · B {b}',
  'probe.latency': '{ms} ms',
  'probe.calls': '{calls} calls',
  'probe.failed': 'Failed',
  'stats.requestFailed': 'Failed to query statistics API',
  'stats.hostRestartHint': 'Please make sure the host has restarted and loaded the latest version of dsh-llm-verifier.',
  'stats.loading': 'Loading tool execution statistics…',
  'stats.costSummary': '{days}-Day Estimated Cost',
  'stats.callsSummary': '{invocations} tool calls · {calls} judge requests',
  'stats.successCalls': 'Successful',
  'stats.failedCalls': 'Failed',
  'stats.avgDuration': 'Avg Duration',
  'stats.phase.explicit': 'Explicit',
  'stats.phase.compare': 'Compare',
  'stats.phase.select': 'Select',
  'stats.phase.track': 'Track',
  'stats.phase.final': 'Final Acceptance',
  'stats.phase.plan_review': 'Plan Review',
  'stats.phase.team_task': 'Team Task',
  'stats.phase.semantic': 'Semantic Route',
  'stats.outcome.passed': 'Passed',
  'stats.outcome.below-threshold': 'Below Threshold',
  'stats.outcome.tie': 'Tie',
  'stats.outcome.compared': 'Compared',
  'stats.outcome.error': 'Error',
  'stats.outcome.dropped-over-budget': 'Dropped (over budget)',
  'stats.outcome.invalid-references': 'Invalid references',
  'stats.winner.tie': 'Tie',
  'stats.verdict.winner': 'Winner {winner}',
  'stats.verdict.scoreThreshold': 'Score {score} (threshold {threshold})',
  'stats.verdict.scoreOnly': 'Score {score}',
  'stats.verdict.checkpoints': 'Checkpoints {scores}',
  'stats.verdict.criteria': 'Criteria {criteria}',

  // Metrics
  'metric.cacheHitRate': 'Score Cache Hit Rate',
  'metric.cacheHitNote': '{hits} hits / {total} lookups (reused locally, no model call)',
  'metric.prefixCacheHitRate': 'Prefix Cache Hit Rate',
  'metric.prefixCacheHitNote': '{cached} of {input} input tokens served from cache',
  'metric.tokens': 'Tokens',
  'metric.tokensNote': 'Input {input} · Output {output}',
  'metric.avgModelCalls': 'Avg Model Calls',
  'metric.avgModelCallsNote': '{attempts} attempts · {retries} retries',
  'metric.scoringMode': 'Scoring Mode',
  'metric.scoringModeNote': 'Top-logprobs · Explicit tags {explicit}',

  // Chart
  'chart.title': 'Daily Tool Calls & Model Requests Trend',
  'chart.ariaLabel': 'Daily tool calls and model requests trend',
  'chart.legendToolCalls': 'Tool Calls',
  'chart.legendModelCalls': 'Model Requests',

  // Tool breakdown table
  'table.title': 'Tool Breakdown',
  'table.toolCount': '{count} Tool Types',
  'table.colTool': 'Tool',
  'table.colInvocations': 'Calls',
  'table.colSuccessRate': 'Success Rate',
  'table.colAvgDuration': 'Avg Duration',
  'table.colModelCalls': 'Model Calls',
  'table.colTokens': 'Tokens',
  'table.colCacheHits': 'Cache Hits',
  'table.colEstimatedCost': 'Estimated Cost',
  'table.empty': 'No verifier tool calls found in the selected range. Subsequent executions will appear here automatically.',

  // Recent invocations
  'recent.title': 'Recent Invocations',
  'recent.maxCount': 'Max 50',
  'recent.empty': 'No records',
  'recent.decision': 'Decision snapshot',
  'recent.decisionHide': 'Hide snapshot',
  'recent.decisionLoading': 'Loading…',
  'recent.decisionMissing': 'No snapshot for this invocation (pruned, or never captured)',
  'recent.decisionEmpty': 'No model calls were captured for this invocation (cache hit, or capture disabled)',
  'recent.decisionPrompt': 'Prompt',
  'recent.decisionOutput': 'Raw answer',
  'recent.details': 'Details',
  'recent.detailsHide': 'Hide details',
  'recent.detail.criterion': 'Criterion',
  'recent.detail.score': 'Score',
  'recent.detail.threshold': 'Threshold',
  'recent.detail.calls': '{calls} model calls',
  'recent.detail.tokens': 'input {input} · cached {cached} · output {output}',
  'recent.detail.scoreCache': 'score cache {hits} hits / {misses} misses',
  'recent.detail.prefixCache': 'prefix cache {rate}',
  'recent.detail.cost': 'est. {cost}',
  'recent.route.badge': 'route {stage}→{destination}',
  'recent.detail.usageIncomplete': 'usage incomplete',
  'recent.detail.route': 'cycle {cycle} · {trigger} · {stage}→{destination} · try {attempt}',
  'recent.detail.routeReserved': 'reserved {reserved} / actual {actual}',
  'recent.detail.routeSkip': 'skip {reason}',
  'recent.detail.routeProcess': 'delivered {replayed} · generated {generated} · judges {judges}',
  'recent.detail.replayOriginal': 'original reply',
  'recent.detail.replayCandidate': 'alternative',
  'recent.detail.replayNone': 'not replayed',
  'recent.detail.routeSameCandidate': 'identical candidates (no judge called)',
  'recent.detail.routeAugmented': 'alternative generated with the failure evidence',
  'recent.detail.routeAlternativeModel': 'alternative model {model}',
  'recent.detail.channelFallback': 'channel fallbacks {count}',

  // Process-selection cycle pipeline (D9): one row per request the selection actually touched
  'processCycles.title': 'Process Selection Cycles',
  'processCycles.note': 'last {count} cycles · newest first',
  'processCycles.cycle': 'cycle {cycle}',
  'processCycles.rows': '{rows} rows',
  'processCycles.stage.cpPurchased': 'purchased · try {attempt} · reserved {reserved}',
  'processCycles.stage.cpPurchasedPlain': 'purchased',
  'processCycles.stage.cpNotPurchased': 'not purchased',
  'processCycles.stage.cpCanceled': 'canceled before purchase',
  'processCycles.stage.generate': 'generated {count} alternative(s)',
  'processCycles.stage.generateWithModels': 'generated {count} alternative(s) · {models}',
  'processCycles.stage.generateNone': 'no alternative generated',
  'processCycles.stage.augmented': 'alternative carried the failure evidence',
  'processCycles.stage.judge': 'judged {count} time(s)',
  'processCycles.stage.judgeSame': 'identical candidates · not judged',
  'processCycles.stage.judgeNone': 'not judged',
  'processCycles.stage.replayCandidate': 'replayed the alternative',
  'processCycles.stage.replayOriginal': 'replayed the original reply',
  'processCycles.stage.replayNone': 'never reached replay',
  'processCycles.stage.canceled': 'canceled',
  'processCycles.stage.skip': 'skipped {reason}',

  // Model summary
  'models.title': 'Model Summary',
  'models.calls': '{calls} Requests',
  'models.tokens': '{tokens} Tokens',
  'models.empty': 'No model calls',

  // Chat chip for the automatic stages that give no other sign of life

  // Process selection (D9) chat chip: the reply is being buffered, so this is the only sign of life
  'process.generating': 'Selecting the best reply: generating {n} candidates…',
  'process.comparing': 'Selecting the best reply: judging {n} candidates…',
  'process.replaced': 'Process selection: a better reply replaced the original',
  'process.kept': 'Process selection: the original reply was kept',
  'process.same': 'Process selection: the alternative was identical, so nothing was judged',
  'process.failed': 'Process selection did not finish: the original reply was kept',

  // Slot label
  'slot.statistics': 'Statistics',
  'slot.globalDashboard': 'Verifier Dashboard',
  'global.panelTitle': 'LLM Verifier Global Dashboard',
  'global.panelIntro': 'Cross-session statistics, judge model metrics, and task acceptance overview.',
  'guide.verifier.title': 'Verifier Stats',
  'guide.verifier.desc': 'LLM verifier tool calls, duration and cost statistics',
  'field.maxProcessCyclesPerTask.title': 'Process cycles per task',
  'field.maxProcessCyclesPerTask.help': 'Process-selection cycles allowed per task in Every-step mode.',
  'field.captureDecisions.title': 'Keep decision snapshots',
  'field.captureDecisions.help': 'Keep sanitized judge prompts and raw responses.',

  // Settings page: navigation, profiles, validation
  'section.routing': 'Routing & Process Selection',
  'section.budgets': 'Budgets & Limits',
  'section.storage': 'Storage & Observability',
  'settings.tabs.aria': 'Settings sections',
  'settings.tab.general': 'General',
  'settings.tab.judges': 'Judge models',
  'settings.tab.automation': 'Automation',
  'settings.tab.limits': 'Limits & runtime',
  'settings.tab.data': 'Storage & cost',
  'settings.advancedBadge': 'Advanced',
  'settings.expandAll': 'Expand all',
  'settings.collapseAll': 'Collapse all',
  'settings.sectionExpand': 'Expand {title}',
  'settings.sectionCollapse': 'Collapse {title}',
  'settings.jumpToIssue': 'Jump to the first issue',
  'settings.invalid.summary': '{count} field(s) must be fixed before saving',
  'settings.invalid.required': 'Must not be empty',
  'settings.invalid.range': 'Must be between {min} and {max}',
  'settings.invalid.min': 'Must be at least {min}',
  'settings.invalid.max': 'Must be at most {max}',
  'settings.invalid.integer': 'Must be an integer',
  'settings.invalid.cacheDirRelative': 'Must be a relative path inside the topic directory, without ".."',
  'settings.invalid.evidenceBudget': 'The total evidence cap must be at least {factor} times the per-item cap.',
  'settings.invalid.routeBudget': 'Must fit at least {factor} route items (>= item limit x {factor})',
  'settings.invalid.altModelList': 'Comma-separated, and every entry must be provider/model',
  'settings.invalid.duplicateThinkingTarget': 'Enabled route {provider} already exists; remove the duplicate',
  'settings.invalid.routeModelNeedsProvider': 'An auxiliary model needs a provider: pick one, or let it follow the enabled route',
  'settings.invalid.targetModelNeedsProvider': 'Enabled route {index} names an auxiliary model without an auxiliary provider',
  'settings.fieldReset': 'Reset',
  'settings.fieldChanged': 'Changed',
  'settings.recommend': 'Fill the recommended floor for the current judge count',
  'settings.summary.manual': 'Currently: manual mode — tools only, no automatic routing or acceptance.',
  'settings.summary.judges': '{count} judge(s)',
  'settings.summary.on': 'On',
  'settings.summary.off': 'Off',
  'settings.summary.manualShort': 'Manual (tools only)',
  'settings.summary.review': 'Threshold {threshold} · item {item} · input {input}',
  'settings.summary.budgets': 'Task {task} · session {session}',
  'settings.summary.storage': 'Snapshots {state} · cache {entries}',
  'settings.summary.execution': 'Concurrency {concurrency} · timeout {timeout} ms',
  'settings.unit.ms': 'ms',
  'settings.unit.chars': 'chars',
  'settings.unit.calls': 'calls',
  'settings.unit.tokens': 'tokens',

  // Session Panel (DSH 0.2.3+)
  'sessionPanel.title': 'LLM Verifier',
  'sessionPanel.running': 'Running',
  'sessionPanel.count': '{count}',
  'sessionPanel.countAlert': '{count} · {issues} alert',
  'sessionPanel.foldMore': 'Show {count} more',
  'sessionPanel.foldLess': 'Show less',
  'sessionPanel.foldName': '{label} verifier records',
  'sessionPanel.indicatorBusy': 'Verifier active',
  'sessionPanel.indicatorAttention': 'Verifier attention needed',
  'sessionPanel.openDashboard': 'Open Verifier statistics in the right sidebar',
  'sessionPanel.hoverModel': 'Judge: {route}',
  'sessionPanel.hoverOutcome': 'Outcome: {outcome}',
  'sessionPanel.hoverCost': 'Est. cost: {cost}',
  'sessionPanel.tokens': '{tokens} tok',
  'sessionPanel.status.ok': 'Passed',
  'sessionPanel.status.warn': 'Alert',
  'sessionPanel.status.error': 'Failed',

  // Composer model menu quick controls (DSH 0.2.2-rc.4+)
  'modelMenu.title': 'LLM Verifier',
  'modelMenu.stateDisabled': 'Off',
  'modelMenu.stateSummary': '{mode} · Think {iot}',
  'modelMenu.enabledLabel': 'Review tools & gates',
  'modelMenu.modeLabel': 'Auto policy',
  'modelMenu.iotLabel': 'Auxiliary thinking',
  'modelMenu.judgeLine': 'Primary judge: {route}',
  'modelMenu.targetsHint': 'Auxiliary thinking routes: {count}',
  'modelMenu.targetsEmpty': 'No auxiliary thinking routes configured; add one in Settings.',
  'modelMenu.readOnly': 'Configuration is read-only here.',
  'modelMenu.saveFailed': 'Could not save LLM Verifier settings: {message}',
  'modelMenu.description': 'Changes apply immediately across sessions; configure rubrics and budgets in Settings → LLM Verifier.',
}

export const dictionaries = { zh, en }

export const toolLabels: Record<'zh' | 'en', Record<string, string>> = {
  zh: {
    verifier_route_classify: '路由分类',
    verifier_compare: '两项对比',
    verifier_select: '多项优选',
    verifier_track: '进度跟踪',
    verifier_current_session: '会话验收',
  },
  en: {
    verifier_route_classify: 'Route Classification',
    verifier_compare: 'Pairwise Comparison',
    verifier_select: 'Candidate Selection',
    verifier_track: 'Progress Tracking',
    verifier_current_session: 'Session Acceptance',
  },
}

export function tFormat(template: string, params?: Record<string, string | number>): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match))
}

export function detectLanguage(): 'zh' | 'en' {
  if (typeof document === 'undefined') return 'en'
  const lang = (document.documentElement.lang || '').toLowerCase()
  return lang.startsWith('zh') ? 'zh' : 'en'
}

export function useLanguage(): 'zh' | 'en' {
  const [lang, setLang] = useState<'zh' | 'en'>(detectLanguage)
  useEffect(() => {
    if (typeof document === 'undefined') return
    const update = () => { setLang(detectLanguage()) }
    update()
    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.attributeName === 'lang') {
          update()
        }
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    return () => observer.disconnect()
  }, [])
  return lang
}

export function compact(value: number, lang: 'zh' | 'en' = 'en'): string {
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  return new Intl.NumberFormat(locale, { notation: value >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: value >= 1_000 ? 1 : 0 }).format(value)
}

export function money(value: number): string {
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: value < 0.01 ? 4 : 2, maximumFractionDigits: value < 0.01 ? 4 : 2 })
}

export function duration(value: number): string {
  if (value < 1000) return Math.round(value) + ' ms'
  if (value < 60_000) return (value / 1000).toFixed(1) + ' s'
  return (value / 60_000).toFixed(1) + ' min'
}

export function dateTime(value: number, lang: 'zh' | 'en' = 'en'): string {
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  return new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(value)
}

export interface VerdictSummary {
  phase?: string
  outcome?: string
  score?: number
  /** Per-checkpoint progression of a `verifier_track` verdict, oldest first; absent on older records. */
  scores?: number[]
  /** Candidate B's score of a two-way comparison; `score` is the winning side. */
  scoreB?: number
  /** Per-criterion A-side scores of a session acceptance; the mean alone can hide a failed requirement. */
  criteria?: Array<{ id: string; score: number }>
  baselineScore?: number
  winner?: 'A' | 'B' | 'tie'
  threshold?: number
}

export function resolveCacheDirOnSave(
  draft: string | undefined | null,
  previous?: string | null,
): string | undefined {
  if (typeof draft === 'string' && draft.trim()) return draft.trim()
  if (typeof previous === 'string' && previous.trim()) return previous.trim()
  return undefined
}

/**
 * Deep equality for JSON-shaped settings values, insensitive to object key
 * order and treating a missing key as `undefined`. The settings page compares a
 * draft against a resolved view that was built from a different object shape,
 * so identity comparison is never enough.
 */
export function sameSettingValue(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false
    for (let index = 0; index < left.length; index += 1) {
      if (!sameSettingValue(left[index], right[index])) return false
    }
    return true
  }
  if (Array.isArray(left) || Array.isArray(right)) return false
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false
  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!sameSettingValue(a[key], b[key])) return false
  }
  return true
}

export interface SectionForSaveOptions {
  /**
   * Build a complete replacement layer (default) instead of a patch to merge.
   *
   * The two host write modes are not interchangeable. `settings.replace`
   * re-inherits every key the caller leaves out, so omitting a field *undoes*
   * its override. `settings.update` merges the patch into the stored section,
   * where an omitted key simply keeps its old value — a stored field survived
   * every save of a draft whose value equalled the base, because that value was
   * pruned before the patch was written.
   * A client that can only merge must pin every draft value instead.
   */
  reInheritBase?: boolean
}

/**
 * Build the user layer for one settings save.
 *
 * Keys this client does not own survive untouched and every draft field is
 * written, but a field that only repeats the base composition is *dropped*
 * rather than pinned. Pinning is what makes a shipped default change
 * unreachable: the budget fields once defaulted to 48/160, and a section that
 * stored those numbers kept overriding 64/240 and then 96/240 forever. `base`
 * is the descriptor's composition base (the resolved plugin config), so the
 * stored section keeps exactly what the user really overrode.
 *
 * An explicit `undefined` draft value means "clear this override": it deletes
 * the stored key instead of pinning a valueless one, which is how the form
 * removes a judge label, a reasoning effort or a cache directory.
 *
 * A host that reports no `base` cannot be pruned against and keeps the old
 * write-everything behavior.
 *
 * Dropping a key only clears it when the caller writes the result with
 * `replace`; see {@link SectionForSaveOptions.reInheritBase} for the merge
 * fallback (`reInheritBase: false`), which pins the draft instead.
 */
export function sectionForSave(
  user: Record<string, unknown>,
  draft: Record<string, unknown>,
  base: Record<string, unknown> | undefined,
  options: SectionForSaveOptions = {},
): Record<string, unknown> {
  const reInherit = options.reInheritBase !== false
  const section: Record<string, unknown> = { ...user }
  for (const [key, value] of Object.entries(draft)) {
    if (value === undefined || (reInherit && base !== undefined && sameSettingValue(value, base[key]))) {
      delete section[key]
      continue
    }
    section[key] = value
  }
  return section
}

export function computeJudgeCount(extraJudgesCount: number): number {
  return 1 + Math.max(0, extraJudgesCount)
}

export function isVerdictFailed(verdict?: VerdictSummary | null, success: boolean = true): boolean {
  if (!success) return true
  if (!verdict) return false
  return verdict.outcome === 'below-threshold' || verdict.outcome === 'error'
}

export function formatPercentage(val: number): string {
  if (!Number.isFinite(val)) return '--'
  return `${(val * 100).toFixed(1)}%`
}

export function formatVerdictDetails(
  verdict: VerdictSummary,
  t: I18nDict,
): {
  outcomeText?: string
  phaseText?: string
  scoreText?: string
  checkpointsText?: string
  criteriaText?: string
  winnerText?: string
  isFailed: boolean
} {
  const isFailed = verdict.outcome === 'below-threshold' || verdict.outcome === 'error'
  const outcomeKey = verdict.outcome ? (`stats.outcome.${verdict.outcome}` as keyof I18nDict) : undefined
  const outcomeText = outcomeKey && t[outcomeKey] ? t[outcomeKey] : verdict.outcome

  const phaseKey = verdict.phase ? (`stats.phase.${verdict.phase}` as keyof I18nDict) : undefined
  const phaseText = phaseKey && t[phaseKey] ? t[phaseKey] : verdict.phase

  let scoreText: string | undefined
  if (typeof verdict.score === 'number') {
    const scorePct = formatPercentage(verdict.score)
    if (typeof verdict.threshold === 'number') {
      const threshPct = formatPercentage(verdict.threshold)
      scoreText = tFormat(t['stats.verdict.scoreThreshold'], { score: scorePct, threshold: threshPct })
    } else {
      scoreText = tFormat(t['stats.verdict.scoreOnly'], { score: scorePct })
    }
  }

  // One track verdict carries a whole progression; showing only the newest score
  // hides why the route decided to continue.
  let checkpointsText: string | undefined
  if (Array.isArray(verdict.scores) && verdict.scores.length > 1) {
    checkpointsText = tFormat(t['stats.verdict.checkpoints'], { scores: verdict.scores.map(formatPercentage).join(' → ') })
  }

  // The acceptance mean can hide a requirement that failed on its own, so the breakdown
  // is what tells the reader which one is holding the task back.
  let criteriaText: string | undefined
  if (Array.isArray(verdict.criteria) && verdict.criteria.length > 0) {
    criteriaText = tFormat(t['stats.verdict.criteria'], { criteria: verdict.criteria.map(criterion => criterion.id + ' ' + formatPercentage(criterion.score)).join(' · ') })
  }

  let winnerText: string | undefined
  if (verdict.winner) {
    const winnerValue = verdict.winner === 'tie' ? t['stats.winner.tie'] : verdict.winner
    winnerText = tFormat(t['stats.verdict.winner'], { winner: winnerValue })
  }

  return { outcomeText, phaseText, scoreText, checkpointsText, criteriaText, winnerText, isFailed }
}
