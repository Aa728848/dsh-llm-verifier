import type { SessionEvent } from '@deepseek-ai/dsh-session'
// Shared with the router so both agree on what opens a task; imported (type-only in the
// other direction) rather than duplicated, because a drift here silently disables gating.
import { inspectDeliveryPhase, isSubagentDelegationTool, latestDirectUserSeq } from './router.ts'
import { renderDiagnostics, type Diagnostic, type ReviewStage } from '../scoring/core.ts'
import { sanitizeVerifierText, toolResultFailed } from '../transcript/session.ts'

export type AutoVerifyMode = 'manual' | 'smart' | 'strict'

export interface AutoVerifyPolicy {
  mode: AutoVerifyMode
  minToolCalls: number
  /**
   * Attempt caps. {@link analyzeAutoTask} deliberately ignores them: it only
   * answers "is this task eligible", while the caps are enforced by
   * {@link AutoVerificationBudget} and by the router's reservation state.
   */
  maxPerTask: number
  maxPerSession: number
  /** Acceptance threshold a manual `verifier_current_session` result must reach to count. */
  threshold: number
}

export interface AutoTaskEvidence {
  taskStartSeq: number
  toolCalls: number
  completedToolResults: number
  consequentialToolCalls: number
  /** A completed `verifier_current_session` call exists (whatever its verdict). */
  hasManualSessionVerification: boolean
  /** That verification passed the threshold and no consequential work happened since. */
  manualVerificationAccepted: boolean
  /** Whether background subagents started during the task remain in flight. */
  pendingSubagents: boolean
  pendingUserInteraction: boolean
  /** Plan mode is active: the agent may only research and propose, never be pushed to execute. */
  planMode: boolean
  eligible: boolean
  reason: string
}

const PASSIVE_TOOLS = new Set([
  'read', 'read_image', 'glob', 'grep', 'lsp', 'web_search', 'web_fetch', 'ssh_list', 'job_list',
  'job_output', 'list_agents', 'wait_agent', 'list_subagent_models', 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource',
  'get_goal', 'skill', 'load_workspace_dependencies', 'office_render', 'document_render', 'mcp__codegraph__codegraph_explore', 'ask_user_question',
  'todo_write', 'team_task_list', 'team_task_get', 'schedule_list', 'schedule_view',
  'timeline_tree', 'timeline_tasks', 'timeline_pull', 'timeline_read', 'timeline_reply',
  'cordis_inspect', 'cordis_inspect_list', 'cordis_inspect_query', 'plugin_market', 'propose_action',
  'terminal_read', 'terminal_list', 'user_terminal_list', 'user_terminal_read',
  'list_workspace', 'list_session',
  'session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read',
  'im_history', 'im_members', 'im_read', 'im_read_file', 'im_read_image',
  'stagehand_extract', 'stagehand_observe', 'stagehand_screenshot', 'stagehand_navigate', 'stagehand_tabs',
  'present', 'run_code', 'cua_run_code',
])
const VERIFIER_TOOLS = new Set([
  'verifier_compare', 'verifier_select', 'verifier_track', 'verifier_current_session',
])
const CONSEQUENTIAL_TOOLS = new Set([
  'edit', 'write', 'apply_patch', 'str_replace_editor', 'pwsh', 'bash', 'codex_image_generate',
  'office_convert', 'office_recalculate', 'document_convert', 'document_recalculate', 'cua',
  'terminal_open', 'terminal_send', 'terminal_signal', 'terminal_close',
  'ssh_exec', 'ssh_upload', 'ssh_download', 'ssh_tunnel', 'ssh_cluster',
  'job_kill', 'workbench_session_delete', 'create_goal', 'update_goal',
  'schedule_create', 'schedule_edit', 'create_worktree', 'enter_worktree', 'exit_worktree',
  'plugin_manager', 'session_send_message', 'ralph',
  'im_reply', 'im_send', 'im_send_file', 'stagehand_act',
])

/**
 * Whether an agent session inherits delegated-child gating rather than being
 * treated as the operator's own topic. Current hosts classify non-top-level
 * sessions via `origin` (`'subagent'` vs `'side'`, both carrying `parentSession`);
 * `parentSession` alone is only consulted for legacy child logs without `origin`.
 * @param agent - Agent (or any object exposing its session).
 * @returns True for subagents and legacy origin-less parent-linked child sessions.
 */
export function isSubagentSession(agent: { session?: unknown } | undefined): boolean {
  const header = (agent?.session as { header?: { origin?: string; parentSession?: unknown } } | undefined)?.header
  if (header?.origin !== undefined) return header.origin === 'subagent'
  return header?.parentSession !== undefined
}

const VERIFIER_SESSION_TOOL = 'verifier_current_session'

/** Concatenate the text of a rendered content-block list (tool result or dispatch payload). */
function blockText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  const parts: string[] = []
  for (const block of value as readonly { type?: string; text?: unknown; content?: unknown }[]) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block?.type === 'tool-result') parts.push(blockText(block.content))
  }
  return parts.join('\n')
}

/**
 * Verdict carried by a completed `verifier_current_session` result.
 *
 * The tool renders its result as JSON, so the verdict is recovered from the emitted
 * text. An unreadable payload returns undefined and the manual review simply does
 * not count: a review that cannot be parsed must never be treated as a pass.
 *
 * The per-criterion field is `score` (the acceptance-facing shape `verifySession`
 * returns), NOT compare's `scoreA`. Reading `scoreA` here silently dropped every
 * criterion and let a verdict with a failed requirement disarm the gate; the raw
 * entry count is kept alongside the parsed rows so a payload whose criteria are
 * missing or malformed fails closed instead of defaulting to "all passed".
 * @param value - Result content blocks (or a raw string).
 * @returns The parsed verdict fields, or undefined.
 */
function parseSessionVerdict(value: unknown): ParsedSessionVerdict | undefined {
  const text = blockText(value)
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1))
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const row = parsed as { winner?: unknown; score?: unknown; criteria?: unknown; sessionId?: unknown; fromSeq?: unknown; toSeq?: unknown }
    const entries = Array.isArray(row.criteria) ? row.criteria : []
    const criteria: AcceptanceCriterion[] = []
    for (const entry of entries) {
      const item = typeof entry === 'object' && entry !== null ? entry as { id?: unknown; name?: unknown; score?: unknown } : {}
      if (typeof item.id !== 'string' || typeof item.score !== 'number' || !Number.isFinite(item.score)) continue
      criteria.push({ id: item.id, ...(typeof item.name === 'string' ? { name: item.name } : {}), score: item.score })
    }
    return { winner: row.winner, score: row.score, criteria, criteriaCount: entries.length, sessionId: row.sessionId, fromSeq: row.fromSeq, toSeq: row.toSeq }
  } catch { return undefined }
}

/** Raw verdict fields plus the bookkeeping needed to judge whether it still covers the task. */
interface ParsedSessionVerdict {
  winner?: unknown
  score?: unknown
  /** Successfully parsed per-criterion rows; `length < criteriaCount` means the payload was malformed. */
  criteria: AcceptanceCriterion[]
  /** Number of entries the payload declared, before any were filtered out. */
  criteriaCount: number
  sessionId?: unknown
  fromSeq?: unknown
  toSeq?: unknown
}

function isConsequential(name: string): boolean {
  if (CONSEQUENTIAL_TOOLS.has(name)) return true
  if (PASSIVE_TOOLS.has(name) || VERIFIER_TOOLS.has(name)) return false
  return /(?:edit|write|patch|apply|deploy|upload|delete|remove|kill|exec|shell|command|migration|database|tunnel|cluster)/iu.test(name)
}

interface CodeDispatchData {
  rootCallId?: string
  subCallId?: string
  name: string
  arguments?: unknown
  isError?: boolean
  content?: readonly { isError?: boolean }[]
}

/** Event names that carry one settled PTC/code dispatch, across the hosts the plugin supports. */
const CODE_DISPATCH_TYPES = new Set(['tool/code-dispatch', 'tool/ptc-dispatch'])

function isSuccessfulCodeDispatch(data: CodeDispatchData): boolean {
  if (data.isError === true) return false
  if (Array.isArray(data.content) && data.content.some(b => b.isError === true)) return false
  return true
}

const CONTINUABLE_SUBAGENT_START = /^\s*started subagent\s+([^\s`]+)/imu
const BACKGROUND_SUBAGENT_JOB_START = /^\s*started background subagent job\s+([^\s`]+)/imu
const GENERAL_SUBAGENT_START = /^\s*started (?:background )?subagent\b/imu
// Current hosts address children by `<name>` in start/settlement text while `senderSessionId` stays
// the child SessionId; anchoring on the fixed status verbs avoids matching anonymous `... finished`.
const SETTLED_SUBAGENT_SUBJECT = /^\s*Background subagent\s+`?([^\s`]+)`?\s+(?:finished\b|was\s+stopped\b|ran\s+out\b|declined\b|failed\b|ended\b)/imu

/** Normalized target of `interrupt_agent` across current (`agent`) and legacy (`target` / `agent_id`) hosts (D12). */
export function interruptAgentTarget(rawArgs: unknown): string {
  const parsed = parseArgumentsObject(rawArgs)
  for (const key of ['agent', 'target', 'agent_id'] as const) {
    const value = parsed[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

/**
 * Whether background subagents started during the current task remain in flight.
 *
 * A background subagent returns immediately with a start receipt (`started subagent <id>`
 * or `started background subagent job <id>`) and settles later via a runtime-injected notice
 * (`source.kind === 'subagent-settled'` or a job settlement notice). Performing session
 * acceptance while subagents are in flight will always fail and steer prematurely because the
 * delegated work has not reported back yet.
 * @param events - session events.
 * @param taskStartSeq - sequence number of the current direct user task statement.
 * @returns True when at least one background subagent remains unsettled.
 */
export function hasPendingSubagents(events: readonly SessionEvent[], taskStartSeq: number): boolean {
  const catalogNameById = new Map<string, string>()
  for (const event of events) {
    if ((event.type as string) !== 'subagent/catalog') continue
    const data = (event as unknown as { data?: { childId?: unknown; name?: unknown } }).data
    if (typeof data?.childId === 'string' && data.childId && typeof data.name === 'string' && data.name) {
      catalogNameById.set(data.childId, data.name)
    }
  }

  const relevant = events.filter(event => event.seq >= taskStartSeq)
  const pendingContinuable = new Map<string, number>()
  const knownContinuable = new Set<string>()
  const pendingJobs = new Map<string, number>()
  let anonymousPendingCount = 0

  const calls = new Map<string, SessionEvent<'tool/call'>>()
  const failedCalls = new Set<string>()
  for (const event of relevant) {
    if (event.type === 'tool/call') {
      calls.set(String(event.data.callId), event)
    } else if (event.type === 'tool/result') {
      if (event.data.error !== undefined || toolResultFailed(event.data.message)) {
        failedCalls.add(String(event.data.message.source.callId))
      }
    }
  }

  const recordContinuable = (idOrName: string, seq: number) => {
    pendingContinuable.set(idOrName, seq)
    knownContinuable.add(idOrName)
  }
  const clearContinuable = (target: string) => {
    if (!target) return
    if (pendingContinuable.delete(target)) return
    const mappedName = catalogNameById.get(target)
    if (mappedName) pendingContinuable.delete(mappedName)
  }

  for (const event of relevant) {
    if (event.type === 'tool/result') {
      const callId = String(event.data.message.source.callId)
      const call = calls.get(callId)
      if (call && isSubagentDelegationTool(call.data.name) && !failedCalls.has(callId)) {
        const text = blockText(event.data.message.content)
        const contMatch = text.match(CONTINUABLE_SUBAGENT_START)
        const jobMatch = text.match(BACKGROUND_SUBAGENT_JOB_START)
        if (contMatch) {
          recordContinuable(contMatch[1]!, event.seq)
        } else if (jobMatch) {
          pendingJobs.set(jobMatch[1]!, event.seq)
        } else if (GENERAL_SUBAGENT_START.test(text)) {
          anonymousPendingCount += 1
        }
      }
    } else if (CODE_DISPATCH_TYPES.has(event.type as string)) {
      const data = (event as unknown as { data: CodeDispatchData }).data
      if (data && isSubagentDelegationTool(data.name) && isSuccessfulCodeDispatch(data)) {
        const text = blockText(data.content)
        const contMatch = text.match(CONTINUABLE_SUBAGENT_START)
        const jobMatch = text.match(BACKGROUND_SUBAGENT_JOB_START)
        if (contMatch) {
          recordContinuable(contMatch[1]!, event.seq)
        } else if (jobMatch) {
          pendingJobs.set(jobMatch[1]!, event.seq)
        } else if (GENERAL_SUBAGENT_START.test(text)) {
          anonymousPendingCount += 1
        }
      }
    }

    if (event.type === 'user/message') {
      const source = (event as unknown as { data?: { source?: { kind?: unknown; senderSessionId?: unknown; summary?: unknown; plugin?: unknown }; content?: unknown } }).data?.source
      const text = blockText((event as unknown as { data?: { content?: unknown } }).data?.content)

      if (source?.kind === 'subagent-settled') {
        const senderId = typeof source.senderSessionId === 'string' && source.senderSessionId ? source.senderSessionId : undefined
        const catalogName = senderId ? catalogNameById.get(senderId) : undefined
        const summary = typeof source.summary === 'string' ? source.summary : ''
        const settledSubject = summary.match(SETTLED_SUBAGENT_SUBJECT)?.[1] ?? text.match(SETTLED_SUBAGENT_SUBJECT)?.[1]

        if (senderId && pendingContinuable.delete(senderId)) {
          // Settled by exact legacy child SessionId.
        } else if (catalogName && pendingContinuable.delete(catalogName)) {
          // Settled by parent `subagent/catalog` childId -> name mapping.
        } else if (settledSubject && pendingContinuable.delete(settledSubject)) {
          // Settled by exact child subject in the runtime settlement notice.
        } else if (
          catalogName !== undefined
          || settledSubject !== undefined
          || (senderId !== undefined && knownContinuable.has(senderId))
        ) {
          // Notice names a specific child that was already interrupted or started before this task;
          // never fall back to substring/oldest deletion, which would drop an active sibling.
        } else {
          let found = false
          for (const [id] of pendingContinuable) {
            if (text.includes(id)) {
              pendingContinuable.delete(id)
              found = true
              break
            }
          }
          if (!found) {
            if (pendingContinuable.size > 0) {
              const oldest = pendingContinuable.keys().next().value
              if (oldest !== undefined) pendingContinuable.delete(oldest)
            } else if (anonymousPendingCount > 0) {
              anonymousPendingCount -= 1
            }
          }
        }
      } else if (source?.plugin === 'tool-jobs' || /background job\b.*finished/iu.test(text)) {
        for (const [jobId] of pendingJobs) {
          if (text.includes(jobId)) {
            pendingJobs.delete(jobId)
            break
          }
        }
      }
    }

    if (event.type === 'tool/call' && !failedCalls.has(String(event.data.callId))) {
      const name = event.data.name
      if (name === 'interrupt_agent') {
        clearContinuable(interruptAgentTarget(event.data.arguments))
      } else if (name === 'job_kill') {
        const jobId = String(parseArgumentsObject(event.data.arguments).job_id ?? '')
        if (jobId && pendingJobs.has(jobId)) pendingJobs.delete(jobId)
      }
    } else if (CODE_DISPATCH_TYPES.has(event.type as string)) {
      const data = (event as unknown as { data: CodeDispatchData }).data
      if (data && isSuccessfulCodeDispatch(data)) {
        if (data.name === 'interrupt_agent') {
          clearContinuable(interruptAgentTarget(data.arguments))
        } else if (data.name === 'job_kill') {
          const jobId = String(parseArgumentsObject(data.arguments).job_id ?? '')
          if (jobId && pendingJobs.has(jobId)) pendingJobs.delete(jobId)
        }
      }
    }
  }

  return pendingContinuable.size > 0 || pendingJobs.size > 0 || anonymousPendingCount > 0
}

function parseArgumentsObject(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {}
    } catch { return {} }
  }
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

const USER_QUESTION_PATTERNS: readonly RegExp[] = [
  /[?？]\s*["'）)』」]*\s*$/u,
  /(?:请|麻烦您?)(?:告知|确认|指示|选择|提供|决定|回复)/u,
  /(?:等待|静待|等)(?:您的|你的|您|你|用户)?(?:确认|指示|回复|决定|指令|反馈|选择|输入)/u,
  /(?:如果您?|如|若)(?:希望|需要|想)(?:继续|执行).*(?:请|告诉我|告知)/u,
  /(?:是否|要不要|可否)(?:需要我?|继续|同意|允许|采用).*[？?]?/u,
  /(?:暂时|先|已)?暂停(?:工作|执行|后续).*(?:等|指示|确认|决定|用户)/u,
  /\b(?:please\s+(?:confirm|let\s+me\s+know|advise|choose|select|provide|indicate|tell\s+me|reply))\b/iu,
  /\b(?:waiting\s+for|awaiting)\s+(?:your\s+|user\s+)?(?:input|instructions?|reply|response|confirmation|decision|guidance|feedback)\b/iu,
  /\b(?:would\s+you\s+like|should\s+i|do\s+you\s+want\s+me\s+to|how\s+would\s+you\s+like|which\s+(?:option|approach|strategy)\s+do\s+you\s+prefer)\b/iu,
  /\b(?:let\s+me\s+know\s+(?:how|what|if|whether|when))\b/iu,
  /\b(?:paused?\s+(?:work|execution|here|for\s+now)|stopping\s+here)\b/iu,
  // Permission offers — "要我…吗？" / "want me to…?". These are the commonest pause in practice and
  // the list above missed every one of them: the question mark sits MID-message because the model
  // keeps justifying after asking, so the trailing text (which the whole-message match still scans)
  // decides nothing. Measured over the turn-final message of every turn in 20 recorded sessions:
  // 44 tool-less messages, of which the old list caught 8 and these three patterns bring to 13 —
  // five real pauses recovered, and not one delivery report misread as a pause.
  /(?:需要|要不要|要)我[^。！!？?\n]{0,80}[？?]/u,
  /\b(?:want|like)\s+me\s+to\b[^.!?\n]{0,80}\?/iu,
  /(?:等你|等您)(?:决定|拍板|回复|答复|确认)/u,
]

export function isAwaitingUserText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  const lastLine = trimmed.split('\n').filter(l => l.trim()).at(-1) ?? ''
  return USER_QUESTION_PATTERNS.some(p => p.test(lastLine) || p.test(trimmed))
}

const ACTION_CARD_OPENING = /^( {0,3})((?:[-+*]|\d{1,9}[.)]) {1,4})?(`{3,}|~{3,})(.*)$/u

/**
 * Whether assistant prose contains a non-empty `action-card` fenced block (DSH 0.2.2-rc.5+ tool-less proposals).
 * Matches the host's fence rules so indented code examples and blockquotes are ignored.
 */
export function hasActionCardFence(text: string): boolean {
  let closing: RegExp | undefined
  let isCard = false
  let hasBody = false
  for (const line of text.split(/\r?\n/u)) {
    if (closing === undefined) {
      const opening = ACTION_CARD_OPENING.exec(line)
      if (opening === null) continue
      const indent = opening[1] ?? ''
      const item = opening[2]
      const marker = opening[3] ?? ''
      const info = opening[4] ?? ''
      if (marker.startsWith('`') && info.includes('`')) continue
      const width = indent.length + (item?.length ?? 0)
      const closingIndent = (item === undefined ? 0 : width) + 3
      closing = new RegExp(`^ {0,${closingIndent}}${marker.charAt(0)}{${marker.length},}[ \\t]*$`, 'u')
      const lang = info.trim().replace(/[^\w-][\s\S]*$/u, '').toLowerCase()
      isCard = lang === 'action-card'
      hasBody = false
    } else if (closing.test(line)) {
      if (isCard && hasBody) return true
      closing = undefined
      isCard = false
      hasBody = false
    } else if (isCard && line.trim().length > 0) {
      hasBody = true
    }
  }
  return isCard && hasBody
}

function narrativeText(blocks: unknown): string {
  if (typeof blocks === 'string') return blocks.trim()
  if (!Array.isArray(blocks)) return ''
  const parts: string[] = []
  for (const block of blocks as readonly { type?: string; text?: unknown; content?: unknown }[]) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block?.type === 'tool-result') parts.push(blockText(block.content))
  }
  return parts.join('\n').trim()
}

export interface UserInteractionPause {
  paused: true
  reason: string
}

/**
 * Whether the agent has paused to ask the user a question, obtain confirmation, or await user instructions.
 *
 * During task execution, an agent may legitimately pause to ask the operator a question
 * (e.g. calling `ask_user_question`, pausing/blocking a goal, or concluding a turn with prose
 * awaiting user guidance). Gating or steering in this state forces the model to keep executing,
 * overriding the user interaction boundary and locking the user out of providing guidance.
 *
 * Returns undefined when the work has already reached its delivery phase (all todos completed
 * with verification evidence), because in that state the agent is delivering the task rather than
 * pausing for input.
 */
export function inspectUserInteractionPause(
  events: readonly SessionEvent[],
  taskStartSeq: number,
  currentTurn?: number,
): UserInteractionPause | undefined {
  const delivery = inspectDeliveryPhase(events)
  if (delivery?.todosComplete && delivery.verification !== undefined) {
    return undefined
  }

  let turnEvents: readonly SessionEvent[] = events
  if (currentTurn !== undefined) {
    const turnStartIndex = events.findLastIndex(e => e.type === 'turn/start' && (e.data as { turn?: number }).turn === currentTurn)
    if (turnStartIndex >= 0) {
      turnEvents = events.slice(turnStartIndex)
    } else {
      const byTurn = events.filter(e => (e.data as { turn?: number } | undefined)?.turn === currentTurn)
      if (byTurn.length > 0) turnEvents = byTurn
    }
  } else {
    const lastTurnStart = events.findLastIndex(e => e.type === 'turn/start')
    if (lastTurnStart >= 0) {
      turnEvents = events.slice(lastTurnStart)
    }
  }

  let lastAskUserSeq = -1
  for (const event of turnEvents) {
    if (event.type === 'tool/call') {
      const call = event as SessionEvent<'tool/call'>
      if (call.data.name === 'ask_user_question') {
        lastAskUserSeq = Math.max(lastAskUserSeq, event.seq)
      }
    } else if (CODE_DISPATCH_TYPES.has(event.type as string)) {
      const data = (event as unknown as { data: CodeDispatchData }).data
      if (data?.name === 'ask_user_question') {
        lastAskUserSeq = Math.max(lastAskUserSeq, event.seq)
      }
    }
  }

  if (lastAskUserSeq >= 0) {
    const hasConsequentialAfter = turnEvents.some(event => {
      if (event.seq <= lastAskUserSeq) return false
      if (event.type === 'tool/call') {
        return isConsequential((event.data as { name: string }).name)
      }
      if (CODE_DISPATCH_TYPES.has(event.type as string)) {
        const data = (event as unknown as { data: CodeDispatchData }).data
        return data ? isConsequential(data.name) : false
      }
      return false
    })
    if (!hasConsequentialAfter) {
      return { paused: true, reason: 'ask_user_question in current turn' }
    }
  }

  const taskEvents = events.filter(e => e.seq >= taskStartSeq)
  let goalPhase: 'active' | 'paused' | 'blocked' | 'complete' | undefined
  for (const event of taskEvents) {
    if (event.type === 'tool/call') {
      const call = event as SessionEvent<'tool/call'>
      if (call.data.name === 'update_goal') {
        const args = parseArgumentsObject(call.data.arguments)
        if (args.action === 'pause') goalPhase = 'paused'
        else if (args.action === 'blocked') goalPhase = 'blocked'
        else if (args.action === 'resume') goalPhase = 'active'
        else if (args.action === 'complete') goalPhase = 'complete'
      }
    } else if (CODE_DISPATCH_TYPES.has(event.type as string)) {
      const data = (event as unknown as { data: CodeDispatchData }).data
      if (data?.name === 'update_goal') {
        const args = parseArgumentsObject(data.arguments)
        if (args.action === 'pause') goalPhase = 'paused'
        else if (args.action === 'blocked') goalPhase = 'blocked'
        else if (args.action === 'resume') goalPhase = 'active'
        else if (args.action === 'complete') goalPhase = 'complete'
      }
    }
  }
  if (goalPhase === 'paused' || goalPhase === 'blocked') {
    return { paused: true, reason: 'goal is ' + goalPhase }
  }

  const assistantMsgs = turnEvents.filter(e => e.type === 'assistant/message')
  const lastAssistant = assistantMsgs.at(-1)
  if (lastAssistant && lastAssistant.type === 'assistant/message') {
    const data = lastAssistant.data as { message?: { content?: readonly { type?: string; text?: unknown }[] } }
    const content = data.message?.content ?? []
    const hasToolCalls = content.some(b => b.type === 'tool-call')
    if (!hasToolCalls) {
      const text = narrativeText(content)
      if (text && hasActionCardFence(text)) {
        const decided = turnEvents.some(event => event.seq > lastAssistant.seq && (event.type as string) === 'action-cards/decision')
        if (!decided) return { paused: true, reason: 'action-card awaiting user decision' }
      }
      if (text && isAwaitingUserText(text)) {
        return { paused: true, reason: 'assistant awaiting user instructions' }
      }
    }
  }

  return undefined
}

/** Whether the session is currently in plan mode: last `plan/mode` event wins, suspending all automatic gates (D8). */
export function planModeActive(events: readonly SessionEvent[]): boolean {
  let active = false
  for (const event of events) {
    if ((event.type as string) !== 'plan/mode') continue
    active = (event as unknown as { data?: { active?: unknown } }).data?.active === true
  }
  return active
}

export function analyzeAutoTask(events: readonly SessionEvent[], policy: AutoVerifyPolicy, sessionId?: string): AutoTaskEvidence {
  const taskStartSeq = latestDirectUserSeq(events)
  if (taskStartSeq === undefined) return { taskStartSeq: 0, toolCalls: 0, completedToolResults: 0, consequentialToolCalls: 0, hasManualSessionVerification: false, manualVerificationAccepted: false, pendingSubagents: false, pendingUserInteraction: false, planMode: planModeActive(events), eligible: false, reason: 'no-direct-user-task' }

  const relevant = events.filter(event => event.seq >= taskStartSeq)
  const calls = relevant.filter((event): event is SessionEvent<'tool/call'> => event.type === 'tool/call')
  const results = new Map<string, SessionEvent<'tool/result'>>()
  // Every settled result, successful or not: freshness has to see a FAILED command as work
  // too. A post-verdict run that edits a file and then fails its test still changed the
  // session state, so the earlier verdict no longer covers it.
  const allResults = new Map<string, SessionEvent<'tool/result'>>()
  for (const event of relevant) {
    if (event.type !== 'tool/result') continue
    allResults.set(String(event.data.message.source.callId), event)
    if (event.data.error !== undefined) continue
    if (toolResultFailed(event.data.message)) continue
    results.set(String(event.data.message.source.callId), event)
  }
  const pairedCalls = calls.filter(event => results.has(String(event.data.callId)))

  // Both names exist in the wild: 0.1.5 emits tool/ptc-dispatch, older hosts tool/code-dispatch.
  const dispatches = relevant
    .filter(event => CODE_DISPATCH_TYPES.has(event.type as string))
    .map(event => ({ seq: event.seq, data: (event as unknown as { data: CodeDispatchData }).data }))
  const successfulDispatches = dispatches.filter(entry => isSuccessfulCodeDispatch(entry.data))

  const toolCalls = calls.filter(event => !VERIFIER_TOOLS.has(event.data.name)).length + dispatches.filter(entry => !VERIFIER_TOOLS.has(entry.data.name)).length
  const completedToolResults = pairedCalls.length + successfulDispatches.length
  const consequentialToolCalls = pairedCalls.filter(event => isConsequential(event.data.name)).length + successfulDispatches.filter(entry => isConsequential(entry.data.name)).length

  // A manual session verification only stands in for the automatic gate when it actually
  // passed the configured threshold AND the reviewed interval still covers everything that
  // settled afterwards. Staleness is measured against the verdict's own `toSeq` (what it
  // actually read), not the sequence of its result, and it counts EVERY settled result —
  // including failed ones. A review that only read up to seq 2 must not stand in for work
  // completed at seq 6 while it was running, and a failed post-pass command must not leave
  // the earlier pass valid either.
  const completedWork = [
    ...calls.filter(event => allResults.has(String(event.data.callId))).map(event => ({ seq: allResults.get(String(event.data.callId))!.seq, name: event.data.name })),
    ...dispatches.map(entry => ({ seq: entry.seq, name: entry.data.name })),
  ]
  const stale = (coveredTo: number) => completedWork.some(entry => entry.seq > coveredTo && isConsequential(entry.name))
  // One entry per completed call, unreadable payloads included: "did the agent try an
  // explicit review" is a separate fact from "did that review pass".
  const manualVerdicts: Array<ParsedSessionVerdict | undefined> = []
  for (const event of pairedCalls) {
    if (event.data.name !== VERIFIER_SESSION_TOOL) continue
    const result = results.get(String(event.data.callId))
    if (result === undefined) continue
    manualVerdicts.push(parseSessionVerdict(result.data.message.content))
  }
  for (const entry of successfulDispatches) {
    if (entry.data.name !== VERIFIER_SESSION_TOOL) continue
    manualVerdicts.push(parseSessionVerdict(entry.data.content))
  }
  const hasManualSessionVerification = manualVerdicts.length > 0
  // Same acceptance rule as the automatic gate, including the per-criterion floor, and
  // strictly fail-closed on anything the payload did not actually establish: a verdict
  // whose criteria are missing or malformed, whose interval does not start inside the
  // current task, whose toSeq predates later consequential work, or that belongs to a
  // different session must never disarm the gate.
  const manualVerificationAccepted = manualVerdicts.some(verdict => {
    if (verdict === undefined) return false
    if (verdict.criteriaCount === 0 || verdict.criteria.length !== verdict.criteriaCount) return false
    if (typeof verdict.fromSeq !== 'number' || !Number.isSafeInteger(verdict.fromSeq)) return false
    if (typeof verdict.toSeq !== 'number' || !Number.isSafeInteger(verdict.toSeq)) return false
    if (verdict.fromSeq > taskStartSeq) return false
    if (sessionId !== undefined && verdict.sessionId !== sessionId) return false
    if (verdict.winner !== 'A' || typeof verdict.score !== 'number' || !Number.isFinite(verdict.score)) return false
    return sessionAccepted({ score: verdict.score, winner: 'A', criteria: verdict.criteria }, policy.threshold) && !stale(verdict.toSeq)
  })

  const pendingSubagents = hasPendingSubagents(events, taskStartSeq)
  const userPause = inspectUserInteractionPause(events, taskStartSeq)
  const pendingUserInteraction = userPause !== undefined
  const planMode = planModeActive(events)

  if (policy.mode === 'manual') return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: false, reason: 'manual-mode' }
  // Planning is the operator's review boundary, checked before every other suppression: an
  // acceptance verdict here could only fail against the missing implementation and command
  // execution the human has not approved yet.
  if (planMode) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode: true, eligible: false, reason: 'plan-mode-active' }
  if (manualVerificationAccepted) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: false, reason: 'already-verified' }
  if (pendingSubagents) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents: true, pendingUserInteraction, planMode, eligible: false, reason: 'pending-subagents' }
  if (pendingUserInteraction) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction: true, planMode, eligible: false, reason: 'user-interaction-paused' }
  if (consequentialToolCalls === 0) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: false, reason: 'no-consequential-work' }
  if (completedToolResults === 0) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: false, reason: 'no-completed-evidence' }
  if (policy.mode === 'smart' && toolCalls < policy.minToolCalls) return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: false, reason: 'insufficient-tool-evidence' }
  return { taskStartSeq, toolCalls, completedToolResults, consequentialToolCalls, hasManualSessionVerification, manualVerificationAccepted, pendingSubagents, pendingUserInteraction, planMode, eligible: true, reason: policy.mode + '-eligible' }
}

/** One criterion's outcome from a session acceptance (candidate A is the session). */
export interface AcceptanceCriterion {
  id: string
  name?: string
  score: number
}

/** Criteria that do not clear the acceptance threshold on their own (D6). */
export function failedAcceptanceCriteria(criteria: readonly AcceptanceCriterion[] | undefined, threshold: number): AcceptanceCriterion[] {
  return (criteria ?? []).filter(criterion => !(criterion.score >= threshold))
}

/** Whether a session acceptance clears the gate: winner A, mean score, and every criterion on its own (D6). */
export function sessionAccepted(evidence: { score: number; winner: 'A' | 'B' | 'tie'; criteria?: readonly AcceptanceCriterion[] }, threshold: number): boolean {
  if (evidence.winner !== 'A' || !(evidence.score >= threshold)) return false
  return failedAcceptanceCriteria(evidence.criteria, threshold).length === 0
}

export function automaticFeedback(score: number, baselineScore: number, winner: 'A' | 'B' | 'tie', threshold: number, failedCriteria: readonly AcceptanceCriterion[] = [], locator?: { sessionId?: string; fromSeq?: number; toSeq?: number; omittedCharacters?: number }, reportedCriteria?: number, diagnostics: readonly Diagnostic[] = []): string {
  const percent = (value: number) => (value * 100).toFixed(1) + '%'
  const located = renderDiagnostics(diagnostics, 1600)
  const diagnosticLines = located === ''
    ? failedCriteria.length > 0
      ? ['The judge did not report any located finding for the failing criteria, so there is no specific cause to act on. The criteria named above are the only locator available: re-read each one against the observed output yourself.']
      : []
    : [located]
  return [
    '[Automatic verifier gate]',
    `The independent verifier did not clear this task for completion: evidence score ${percent(score)}, baseline ${percent(baselineScore)}, verdict ${winner}, required ${percent(threshold)}.`,
    ...(failedCriteria.length > 0
      ? ['Criteria below the threshold: ' + failedCriteria.map(criterion => (criterion.name ?? criterion.id) + ' ' + percent(criterion.score)).join('; ') + '.']
      // "No criterion failed" and "the judge reported no criteria at all" are different
      // situations: claiming a missing breakdown when every criterion passed and only the
      // verdict was a tie tells the agent to look for evidence that is right there.
      : reportedCriteria === 0
        ? ['The judge reported no per-criterion breakdown for this review, so there is no per-requirement locator to act on; the score and verdict above are the only evidence returned.']
        : []),
    ...diagnosticLines,
    ...(winner !== 'A' ? ['The verdict did not favour the session over the empty-work baseline.'] : []),
    ...(locator === undefined
      ? []
      : ['Reviewed range: ' + (locator.sessionId === undefined ? 'this session' : 'session ' + locator.sessionId) + ' seq ' + (locator.fromSeq ?? 0) + '-' + (locator.toSeq ?? 0) + '.']),
    ...(locator?.omittedCharacters !== undefined && locator.omittedCharacters > 0
      ? [locator.omittedCharacters + ' characters of earlier evidence were omitted by the length bound, so a requirement met only there may not have been visible to the judge.']
      : []),
    'Re-open the task requirements, inspect the actual tool outputs for unresolved errors or missing proof, make any necessary corrections, and run a directly relevant verification command before concluding. Do not merely restate that the task is complete.',
  ].join('\n')
}

/** One automatic feedback message may not exceed this many characters, fixed wording included. */
export const MAX_ROUTE_FEEDBACK_CHARS = 4000

/** Locator for one routed candidate: a label plus the identity/event position it can be found by. */
export interface RoutedCandidateRef {
  label: string
  /** Envelope id or callId; omitted from the locator when it equals the label. */
  id?: string
  fromSeq?: number
  toSeq?: number
}

function percent(value: number): string {
  return (Number.isFinite(value) ? value * 100 : 0).toFixed(1) + '%'
}

/**
 * Render one candidate locator within a character budget.
 *
 * Deliberately a label plus an identity/event position rather than the candidate's text:
 * the feedback must let the agent find the object it is being told about, and copying the
 * candidate into the message would pay the evidence budget twice.
 */
function locate(ref: RoutedCandidateRef, budget: number, ordinal: number): string {
  const limit = Math.max(10, Math.floor(budget))
  const position = '[' + ordinal + ']'
  const at = ref.fromSeq === undefined ? '' : ' @seq ' + ref.fromSeq + (ref.toSeq !== undefined && ref.toSeq !== ref.fromSeq ? '-' + ref.toSeq : '')
  const id = ref.id === undefined || ref.id === ref.label ? '' : ' (#' + ref.id + ')'
  // The ordinal is allocated FIRST and always survives, then the event position, and only then
  // the label: truncating label + id + seq together used to delete the distinguishing part of a
  // long id AND the position, leaving same-named candidates impossible to locate. The id is
  // included only when it fits; the ordinal is the locator of last resort.
  const fixed = position + at
  if (fixed.length >= limit) return sanitizeVerifierText(fixed, limit)
  const withId = fixed.length + id.length + 2 < limit ? id : ''
  const labelBudget = Math.max(1, limit - fixed.length - withId.length - 1)
  const label = ref.label.length > labelBudget ? ref.label.slice(0, Math.max(1, labelBudget - 1)) + '…' : ref.label
  return sanitizeVerifierText(position + ' ' + label + withId + at, limit)
}

/** Indices sharing the highest score; ties must not be presented as a unique winner from a stable sort. */
export function topScoreIndices(scores: readonly number[]): number[] {
  const finite = scores.filter(score => Number.isFinite(score))
  if (finite.length === 0) return []
  const best = Math.max(...finite)
  return scores.map((score, index) => ({ score, index })).filter(row => Number.isFinite(row.score) && row.score === best).map(row => row.index)
}

/**
 * Deterministic automatic feedback for one routed comparison.
 *
 * Announces a winner only when the judge really named one; a tie or a byte-identical pair
 * is described as such, with locators instead of copied text. Pure so the wording is
 * testable without a model or a hook.
 * @param candidates - the two candidates, in slot order (A then B).
 * @param result - the engine's comparison result.
 * @param maxChars - message budget.
 * @returns The feedback body (the caller wraps and bounds it).
 */
export function compareRouteFeedbackDetail(
  candidates: readonly [RoutedCandidateRef, RoutedCandidateRef],
  result: { winner: 'A' | 'B' | 'tie'; scoreA: number; scoreB: number; identical?: boolean },
  maxChars = MAX_ROUTE_FEEDBACK_CHARS,
  stage: ReviewStage = 'artifact',
): string {
  const perItem = Math.max(48, Math.floor(maxChars / 6))
  const located = [locate(candidates[0], perItem, 1), locate(candidates[1], perItem, 2)]
  const bound = (text: string): string => sanitizeVerifierText(text, maxChars)
  if (result.identical === true) {
    return bound([
      'The two candidates are byte-identical, so the judge performed NO quality comparison (both sides read as 0.5). Do not buy this comparison again: produce genuinely different options, or proceed with the shared content.',
      'Candidate A: ' + located[0],
      'Candidate B: ' + located[1],
    ].join('\n'))
  }
  if (result.winner === 'tie') {
    return bound([
      'The judge scored both candidates identically (' + percent(result.scoreA) + ' / ' + percent(result.scoreB) + '), so there is NO unique winner. Do not treat the first-listed candidate as the winner.',
      'Choose between them on grounds the judge cannot see (fit, risk, cost), or make the options genuinely distinguishable, then implement and verify the required work.',
      'Tied candidates:',
      '- ' + located[0],
      '- ' + located[1],
    ].join('\n'))
  }
  const winnerIndex = result.winner === 'A' ? 0 : 1
  const winning = result.winner === 'A' ? result.scoreA : result.scoreB
  const losing = result.winner === 'A' ? result.scoreB : result.scoreA
  return bound([
    'Winner: ' + located[winnerIndex] + ' (' + percent(winning) + ' vs ' + percent(losing) + ').',
    // A proposal comparison ranks PLANS: the higher score says "more promising", never "already done".
    ...(stage === 'proposal' ? [PROPOSAL_FEEDBACK_NOTE] : []),
    'Implement the winning candidate and verify the required work before concluding.',
  ].join('\n'))
}

/**
 * What a proposal verdict does and does not mean.
 *
 * The two stages produce the same numbers from different questions, and reading a proposal win as
 * evidence that the work is done is exactly the confusion the stage split exists to prevent.
 */
export const PROPOSAL_FEEDBACK_NOTE = 'This was a PROPOSAL review: neither side has been executed, so the score compares plans, not results. A higher score means more promising, NOT more reliable or already done — implement it and verify the required work before treating anything as complete.'

/**
 * Deterministic automatic feedback for one routed selection.
 *
 * A selection reports relative preference shares only, so this never invents an absolute
 * quality score or a per-criterion explanation. A shared top score is reported as a tie
 * set, and an all-identical field is reported as "no ranking happened" rather than as a
 * confident pick.
 * @param candidates - candidates in candidate order.
 * @param result - the engine's selection result.
 * @param maxChars - message budget.
 * @returns The feedback body (the caller wraps and bounds it).
 */
export function selectRouteFeedbackDetail(
  candidates: readonly RoutedCandidateRef[],
  result: { index: number; ranking: readonly number[]; scores: readonly number[]; identical?: boolean },
  maxChars = MAX_ROUTE_FEEDBACK_CHARS,
  stage: ReviewStage = 'artifact',
): string {
  const perItem = Math.max(32, Math.floor(maxChars / Math.max(2, candidates.length + 3)))
  const located = candidates.map((candidate, index) => locate(candidate, perItem, index + 1))
  const bound = (text: string): string => sanitizeVerifierText(text, maxChars)
  if (result.identical === true) {
    return bound([
      'All ' + candidates.length + ' candidates are byte-identical, so NO ranking was computed (every score is 0.5). Do not buy this comparison again: produce genuinely different options, or proceed with the shared content.',
      ...candidates.map((_, index) => '- ' + located[index]),
    ].join('\n'))
  }
  const top = topScoreIndices(result.scores)
  if (top.length === 0) {
    return 'The judge returned no usable candidate scores for this selection, so there is NO result to act on. Re-run it with real candidates, or continue the work without treating any option as chosen.'
  }
  if (top.length > 1) {
    return bound([
      'The top score is shared by ' + top.length + ' candidates (' + top.map(index => percent(result.scores[index] ?? 0)).join(' / ') + '), so there is NO unique best. The engine listing is a stable sort, not a verdict.',
      'Choose among them on grounds the judge cannot see (fit, risk, cost), or make the candidates genuinely distinguishable, then implement and verify the required work.',
      'Tied candidates:',
      ...top.map(index => '- ' + located[index] + ' (' + percent(result.scores[index] ?? 0) + ')'),
    ].join('\n'))
  }
  const best = top[0]!
  const order = result.ranking.length > 0 ? [...result.ranking] : candidates.map((_, index) => index)
  return bound([
    ...(stage === 'proposal' ? [PROPOSAL_FEEDBACK_NOTE] : []),
    'Ranking (shares are relative preferences, not an absolute quality score, and a selection has no per-criterion breakdown):',
    ...order.map((index, rank) => (rank + 1) + '. ' + located[index] + ' (' + percent(result.scores[index] ?? 0) + ')'),
    'Proceed with ' + located[best] + ', implement it, and verify the required work before concluding.',
  ].join('\n'))
}