import { describe, expect, it } from 'vitest'
import { Session } from '@deepseek-ai/dsh-session'
import { createAssistantMessage, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { analyzeAutoTask, automaticFeedback, compareRouteFeedbackDetail, failedAcceptanceCriteria, hasActionCardFence, hasPendingSubagents, inspectUserInteractionPause, isAwaitingUserText, isSubagentSession, planModeActive, selectRouteFeedbackDetail, sessionAccepted, topScoreIndices, type RoutedCandidateRef } from '../../src/routing/auto.ts'

function taskSession() {
  const session = Session.create('session-00000000-0000-4000-8000-000000000009' as never)
  session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Implement and test the feature' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
  return session
}

function call(session: ReturnType<typeof taskSession>, name: string, id: string) {
  session.append('tool/call', { turn: 1, step: 1, callId: id as never, name, arguments: '{}' })
  session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: id as never, content: [{ type: 'text', text: 'ok' }], isError: false }) }, { surfaceOp: 'append' })
}

const smart = { mode: 'smart' as const, minToolCalls: 3, maxPerTask: 2, maxPerSession: 8, threshold: 0.65 }

/** A completed verifier_current_session call carrying a rendered verdict payload. */
function sessionVerify(session: ReturnType<typeof taskSession>, id: string, payload: string) {
  session.append('tool/call', { turn: 1, step: 1, callId: id as never, name: 'verifier_current_session', arguments: '{}' })
  session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: id as never, content: [{ type: 'text', text: payload }], isError: false }) }, { surfaceOp: 'append' })
}
/** The acceptance-facing criteria shape `verifySession` actually returns: `{id, name, score}`. */
const passingCriteria = [
  { id: 'specification', name: 'Specification Adherence', score: 1 },
  { id: 'output_match', name: 'Output Match', score: 1 },
  { id: 'error_signals', name: 'Error Signal Detection', score: 1 },
]
const verdict = (score: number, winner = 'A', overrides: Record<string, unknown> = {}) => JSON.stringify({
  sessionId: 's', problem: 'p', score, baselineScore: 0.2, winner,
  criteria: passingCriteria, fromSeq: 0, toSeq: 9, omittedCharacters: 0, calls: 3, stats: {}, ...overrides,
})

describe('session acceptance', () => {
  const criteria = [
    { id: 'specification', name: 'Specification Adherence', score: 1 },
    { id: 'output_match', name: 'Output Match', score: 1 },
    { id: 'error_signals', name: 'Error Signal Detection', score: 0 },
  ]

  it('rejects a session whose mean passes but one criterion failed', () => {
    // 0.667 clears the 0.65 mean, and the empty-work baseline always scores 0, so
    // without the per-criterion floor a completely failed requirement was invisible.
    expect(sessionAccepted({ score: 0.6667, winner: 'A', criteria }, 0.65)).toBe(false)
    expect(failedAcceptanceCriteria(criteria, 0.65).map(value => value.id)).toEqual(['error_signals'])
    // A criterion exactly at the threshold is accepted; the boundary is not a failure.
    expect(sessionAccepted({ score: 0.65, winner: 'A', criteria: [{ id: 'a', score: 0.65 }] }, 0.65)).toBe(true)
    // Without a breakdown the mean still decides.
    expect(sessionAccepted({ score: 0.6667, winner: 'A' }, 0.65)).toBe(true)
    // Losing to the baseline, or missing the mean, never passes.
    expect(sessionAccepted({ score: 1, winner: 'B' }, 0.65)).toBe(false)
    expect(sessionAccepted({ score: 0.5, winner: 'A', criteria: [] }, 0.65)).toBe(false)
  })

  it('names the failing criteria in the feedback and stays silent without them', () => {
    const message = automaticFeedback(0.6667, 0, 'A', 0.65, [{ id: 'error_signals', name: 'Error Signal Detection', score: 0 }])
    expect(message).toContain('Criteria below the threshold: Error Signal Detection 0.0%.')
    expect(automaticFeedback(0.4, 0, 'A', 0.65)).not.toContain('Criteria below the threshold')
  })
})

describe('automatic verification policy', () => {
  it('requires consequential work and enough evidence in smart mode', () => {
    const session = taskSession()
    call(session, 'read', 'one')
    call(session, 'grep', 'two')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'no-consequential-work' })
    call(session, 'edit', 'three')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: true, toolCalls: 3, consequentialToolCalls: 1 })
  })

  it('does not count a failed consequential call paired with an unrelated success', () => {
    const session = taskSession()
    session.append('tool/call', { turn: 1, step: 1, callId: 'bad' as never, name: 'edit', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'bad' as never, content: [{ type: 'text', text: 'failed' }], isError: true }), error: { name: 'Error', code: 'FAILED' } }, { surfaceOp: 'append' })
    call(session, 'read', 'good')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ consequentialToolCalls: 0, eligible: false, reason: 'no-consequential-work' })
  })

  it('strict mode accepts one completed consequential call', () => {
    const session = taskSession()
    call(session, 'ssh_exec', 'one')
    expect(analyzeAutoTask(session.snapshotEvents(), { ...smart, mode: 'strict' })).toMatchObject({ eligible: true, reason: 'strict-eligible' })
  })

  it('suppresses the gate only for a passing manual verification that is still current', () => {
    // A passing review of the work as it stands clears the task.
    const accepted = taskSession()
    call(accepted, 'edit', 'one'); call(accepted, 'pwsh', 'two'); call(accepted, 'read', 'three')
    sessionVerify(accepted, 'four', verdict(0.81))
    expect(analyzeAutoTask(accepted.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'already-verified', hasManualSessionVerification: true, manualVerificationAccepted: true })

    // A FAILING verdict must not disarm the gate (the old behaviour let it through).
    const failing = taskSession()
    call(failing, 'edit', 'one'); call(failing, 'pwsh', 'two'); call(failing, 'read', 'three')
    sessionVerify(failing, 'four', verdict(0.2, 'B'))
    expect(analyzeAutoTask(failing.snapshotEvents(), smart)).toMatchObject({ eligible: true, hasManualSessionVerification: true, manualVerificationAccepted: false })

    // A pass whose MEAN clears the threshold but whose breakdown has a failed
    // requirement does not count: the automatic gate keeps the same floor, so the
    // explicit path must not be a loophole around it.
    const failedCriterion = taskSession()
    call(failedCriterion, 'edit', 'one'); call(failedCriterion, 'pwsh', 'two'); call(failedCriterion, 'read', 'three')
    sessionVerify(failedCriterion, 'four', JSON.stringify({ sessionId: 's', score: 0.7, baselineScore: 0, winner: 'A', fromSeq: 0, toSeq: 9, criteria: [{ id: 'specification', score: 1 }, { id: 'error_signals', score: 0 }] }))
    expect(analyzeAutoTask(failedCriterion.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false, eligible: true })
    // A breakdown that clears every criterion still counts.
    const cleanCriteria = taskSession()
    call(cleanCriteria, 'edit', 'one'); call(cleanCriteria, 'pwsh', 'two'); call(cleanCriteria, 'read', 'three')
    sessionVerify(cleanCriteria, 'four', JSON.stringify({ sessionId: 's', score: 0.7, baselineScore: 0, winner: 'A', fromSeq: 0, toSeq: 9, criteria: [{ id: 'specification', score: 0.65 }, { id: 'error_signals', score: 0.9 }] }))
    expect(analyzeAutoTask(cleanCriteria.snapshotEvents(), smart)).toMatchObject({ manualVerificationAccepted: true, eligible: false, reason: 'already-verified' })

    // A pass below the configured threshold does not count either.
    const belowThreshold = taskSession()
    call(belowThreshold, 'edit', 'one'); call(belowThreshold, 'pwsh', 'two'); call(belowThreshold, 'read', 'three')
    sessionVerify(belowThreshold, 'four', verdict(0.5))
    expect(analyzeAutoTask(belowThreshold.snapshotEvents(), smart)).toMatchObject({ eligible: true, manualVerificationAccepted: false })

    // A pass followed by more consequential work is stale.
    const stale = taskSession()
    call(stale, 'edit', 'one'); call(stale, 'pwsh', 'two'); call(stale, 'read', 'three')
    sessionVerify(stale, 'four', verdict(0.9))
    call(stale, 'edit', 'five')
    expect(analyzeAutoTask(stale.snapshotEvents(), smart)).toMatchObject({ eligible: true, manualVerificationAccepted: false })

    // An unreadable result is never a pass.
    const unreadable = taskSession()
    call(unreadable, 'edit', 'one'); call(unreadable, 'pwsh', 'two'); call(unreadable, 'read', 'three')
    call(unreadable, 'verifier_current_session', 'four')
    expect(analyzeAutoTask(unreadable.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false })
  })

  it('fails closed on a manual verdict that does not cover the current task', () => {
    // The read-back regression: the tool returns `score` on each criterion, but the parser
    // only read compare's `scoreA`, so every row was filtered out and the empty breakdown
    // passed the per-criterion floor. A malformed payload must not be treated as "all clear".
    const legacyShape = taskSession()
    call(legacyShape, 'edit', 'one'); call(legacyShape, 'pwsh', 'two'); call(legacyShape, 'read', 'three')
    sessionVerify(legacyShape, 'four', JSON.stringify({ sessionId: 's', score: 0.9, winner: 'A', fromSeq: 0, toSeq: 9, criteria: [{ id: 'a', scoreA: 1 }, { id: 'b', scoreA: 1 }] }))
    expect(analyzeAutoTask(legacyShape.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false })

    // Same for a verdict that reports no criteria at all.
    const noCriteria = taskSession()
    call(noCriteria, 'edit', 'one'); call(noCriteria, 'pwsh', 'two'); call(noCriteria, 'read', 'three')
    sessionVerify(noCriteria, 'four', verdict(0.9, 'A', { criteria: [] }))
    expect(analyzeAutoTask(noCriteria.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false })

    // A verdict from a different session never discharges this one's gate.
    const otherSession = taskSession()
    call(otherSession, 'edit', 'one'); call(otherSession, 'pwsh', 'two'); call(otherSession, 'read', 'three')
    sessionVerify(otherSession, 'four', verdict(0.9))
    expect(analyzeAutoTask(otherSession.snapshotEvents(), smart, 'a-different-session')).toMatchObject({ manualVerificationAccepted: false })
  })

  it('accepts a verdict exactly at the threshold but rejects one whose reviewed interval is stale', () => {
    const boundary = taskSession()
    call(boundary, 'edit', 'one'); call(boundary, 'pwsh', 'two'); call(boundary, 'read', 'three')
    sessionVerify(boundary, 'four', verdict(0.65, 'A', { criteria: [{ id: 'specification', score: 0.65 }] }))
    expect(analyzeAutoTask(boundary.snapshotEvents(), smart)).toMatchObject({ manualVerificationAccepted: true, eligible: false, reason: 'already-verified' })

    // The verdict reviewed only up to seq 2, but the pwsh result at seq 4 is consequential
    // work that happened after it: judging staleness by the verdict's OWN receipt expected
    // this to count, and that is exactly the hole F01 closes.
    const staleInterval = taskSession()
    call(staleInterval, 'edit', 'one'); call(staleInterval, 'pwsh', 'two'); call(staleInterval, 'read', 'three')
    sessionVerify(staleInterval, 'four', verdict(0.9, 'A', { toSeq: 2 }))
    expect(analyzeAutoTask(staleInterval.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false, eligible: true })

    // Covering that same work (toSeq 4) is accepted: the read result that follows is
    // passive, so it does not make the verdict stale.
    const covered = taskSession()
    call(covered, 'edit', 'one'); call(covered, 'pwsh', 'two'); call(covered, 'read', 'three')
    sessionVerify(covered, 'four', verdict(0.9, 'A', { toSeq: 4 }))
    expect(analyzeAutoTask(covered.snapshotEvents(), smart)).toMatchObject({ manualVerificationAccepted: true })

    // An operation that completes WHILE the verification runs also invalidates it.
    const during = taskSession()
    call(during, 'edit', 'one'); call(during, 'read', 'two')
    during.append('tool/call', { turn: 1, step: 1, callId: 'verifier' as never, name: 'verifier_current_session', arguments: '{}' })
    call(during, 'pwsh', 'three')
    during.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'verifier' as never, content: [{ type: 'text', text: verdict(0.9, 'A', { toSeq: 4 }) }], isError: false }) }, { surfaceOp: 'append' })
    expect(analyzeAutoTask(during.snapshotEvents(), smart)).toMatchObject({ manualVerificationAccepted: false, eligible: true })
  })

  it('treats a FAILED post-pass command as new work that invalidates the pass', () => {
    const value = taskSession()
    call(value, 'edit', 'one'); call(value, 'pwsh', 'two'); call(value, 'read', 'three')
    sessionVerify(value, 'four', verdict(0.9))
    // The reviewed interval ends at seq 9. This command runs afterwards and FAILS after
    // editing a file: it is real work, so the earlier pass no longer covers the session.
    // Collecting only successful results was the hole.
    value.append('tool/call', { turn: 1, step: 1, callId: 'five' as never, name: 'pwsh', arguments: '{}' })
    value.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'five' as never, content: [{ type: 'text', text: 'FAIL 1 test failed', isError: true }], isError: true }) }, { surfaceOp: 'append' })
    expect(analyzeAutoTask(value.snapshotEvents(), smart)).toMatchObject({ hasManualSessionVerification: true, manualVerificationAccepted: false, eligible: true })
  })

  it('treats a team message as the task boundary for teammate sessions', () => {
    const session = Session.create('session-00000000-0000-4000-8000-000000000010' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Implement the assigned team task' }], source: { kind: 'team-message' } as never }), { surfaceOp: 'append' })
    call(session, 'edit', 'one'); call(session, 'pwsh', 'two'); call(session, 'read', 'three')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: true, consequentialToolCalls: 2 })
  })

  it('recognizes delegated child sessions without misclassifying independent forks or side conversations', () => {
    expect(isSubagentSession(undefined)).toBe(false)
    expect(isSubagentSession({ session: {} })).toBe(false)
    expect(isSubagentSession({ session: { header: { id: 's1' } } })).toBe(false)
    expect(isSubagentSession({ session: { header: { id: 's2', origin: 'subagent' } } })).toBe(true)
    expect(isSubagentSession({ session: { header: { id: 's2b', origin: 'subagent', parentSession: 's1' } } })).toBe(true)
    // Legacy pre-origin child log still falls back to parentSession.
    expect(isSubagentSession({ session: { header: { id: 's3', parentSession: 's1' } } })).toBe(true)
    expect(isSubagentSession({ session: { header: { id: 's4', isSeeded: true } } })).toBe(false)
    // DSH 0.2.3-alpha.3+ side conversations record source lineage in parentSession with origin: 'side'.
    expect(isSubagentSession({ session: { header: { id: 's5', origin: 'side', parentSession: 's1' } } })).toBe(false)
    expect(isSubagentSession({ session: { header: { id: 's6', origin: 'side' } } })).toBe(false)
  })

  it('builds actionable low-score feedback', () => {
    expect(automaticFeedback(0.42, 0.31, 'A', 0.65)).toContain('42.0%')
    expect(automaticFeedback(0.42, 0.31, 'A', 0.65)).toContain('verification command')
  })

  it('recognizes PTC mode tool/code-dispatch events for eligibility', () => {
    const session = taskSession()
    session.append('tool/code-dispatch', { subCallId: 'c1' as never, name: 'read', arguments: '{}', isError: false, content: [{ type: 'text', text: 'data' }] })
    session.append('tool/code-dispatch', { subCallId: 'c2' as never, name: 'grep', arguments: '{}', isError: false, content: [{ type: 'text', text: 'match' }] })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'no-consequential-work' })
    session.append('tool/code-dispatch', { subCallId: 'c3' as never, name: 'edit', arguments: '{}', isError: false, content: [{ type: 'text', text: 'done' }] })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: true, toolCalls: 3, consequentialToolCalls: 1 })
  })

  it('counts DSH 0.1.5 tool/ptc-dispatch events the same way', () => {
    const session = taskSession()
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p1', name: 'read', arguments: '{}', isError: false, content: [{ type: 'text', text: 'data' }] } as never)
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p2', name: 'grep', arguments: '{}', isError: false, content: [{ type: 'text', text: 'match' }] } as never)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'no-consequential-work' })
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p3', name: 'edit', arguments: '{}', isError: false, content: [{ type: 'text', text: 'done' }] } as never)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: true, toolCalls: 3, consequentialToolCalls: 1 })
  })

  it('treats run_code as passive wrapper when it only dispatches passive tools', () => {
    const session = taskSession()
    call(session, 'run_code', 'wrap-1')
    session.append('tool/ptc-dispatch' as never, { rootCallId: 'wrap-1', subCallId: 'p1', name: 'read', arguments: '{}', isError: false, content: [{ type: 'text', text: 'data' }] } as never)
    session.append('tool/ptc-dispatch' as never, { rootCallId: 'wrap-1', subCallId: 'p2', name: 'grep', arguments: '{}', isError: false, content: [{ type: 'text', text: 'match' }] } as never)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'no-consequential-work', consequentialToolCalls: 0 })

    call(session, 'run_code', 'wrap-2')
    session.append('tool/ptc-dispatch' as never, { rootCallId: 'wrap-2', subCallId: 'p3', name: 'edit', arguments: '{}', isError: false, content: [{ type: 'text', text: 'done' }] } as never)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: true, consequentialToolCalls: 1 })
  })

  it('treats todo_write and present as passive bookkeeping for eligibility', () => {
    const session = taskSession()
    call(session, 'todo_write', 't1')
    call(session, 'present', 'pr1')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ eligible: false, reason: 'no-consequential-work', consequentialToolCalls: 0 })
  })

  it('classifies DSH 0.2.2 Office, terminal, schedule, worktree, and CUA tools for eligibility and staleness', () => {
    const passiveNames = [
      'office_render', 'load_workspace_dependencies', 'lsp',
      'schedule_list', 'schedule_view',
      'terminal_read', 'terminal_list', 'user_terminal_list', 'user_terminal_read',
      'session_search', 'session_event_search', 'session_trace', 'session_event_trace', 'session_event_read',
      'cua_run_code',
    ] as const
    const passiveSession = taskSession()
    for (const [index, name] of passiveNames.entries()) {
      call(passiveSession, name, 'passive-' + index)
    }
    expect(analyzeAutoTask(passiveSession.snapshotEvents(), smart)).toMatchObject({
      toolCalls: passiveNames.length,
      consequentialToolCalls: 0,
      eligible: false,
      reason: 'no-consequential-work',
    })

    // Passive inspection after a passing manual review must not invalidate that review.
    const stillFresh = taskSession()
    call(stillFresh, 'edit', 'e1'); call(stillFresh, 'pwsh', 'e2'); call(stillFresh, 'read', 'e3')
    sessionVerify(stillFresh, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
    call(stillFresh, 'office_render', 'p-render')
    call(stillFresh, 'terminal_read', 'p-tread')
    call(stillFresh, 'user_terminal_read', 'p-utread')
    expect(analyzeAutoTask(stillFresh.snapshotEvents(), smart)).toMatchObject({
      manualVerificationAccepted: true,
      eligible: false,
      reason: 'already-verified',
    })

    // Each consequential tool (none of which matched the fallback regex before) must both count
    // toward eligibility and invalidate an earlier manual verification when run afterwards.
    const consequentialNames = [
      'office_convert', 'office_recalculate', 'cua',
      'terminal_open', 'terminal_send', 'terminal_signal', 'terminal_close',
      'schedule_create', 'create_worktree',
    ] as const
    for (const name of consequentialNames) {
      const strictSession = taskSession()
      call(strictSession, name, 'c-' + name)
      expect(analyzeAutoTask(strictSession.snapshotEvents(), { ...smart, mode: 'strict' }), name + ' should be consequential').toMatchObject({
        consequentialToolCalls: 1,
        eligible: true,
        reason: 'strict-eligible',
      })

      const postPass = taskSession()
      call(postPass, 'edit', 'e1'); call(postPass, 'pwsh', 'e2'); call(postPass, 'read', 'e3')
      sessionVerify(postPass, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
      call(postPass, name, 'after-' + name)
      expect(analyzeAutoTask(postPass.snapshotEvents(), smart), name + ' after pass should invalidate verdict').toMatchObject({
        manualVerificationAccepted: false,
        eligible: true,
      })
    }
  })

  it('classifies DSH timeline, inspection, market, action-card, and ralph tools for eligibility and staleness', () => {
    const passiveNames = [
      'timeline_tree', 'timeline_tasks', 'timeline_pull', 'timeline_read', 'timeline_reply',
      'cordis_inspect_list', 'cordis_inspect_query', 'plugin_market', 'propose_action',
    ] as const
    const passiveSession = taskSession()
    for (const [index, name] of passiveNames.entries()) {
      call(passiveSession, name, 'passive-' + index)
    }
    expect(analyzeAutoTask(passiveSession.snapshotEvents(), smart)).toMatchObject({
      toolCalls: passiveNames.length,
      consequentialToolCalls: 0,
      eligible: false,
      reason: 'no-consequential-work',
    })

    const stillFresh = taskSession()
    call(stillFresh, 'edit', 'e1'); call(stillFresh, 'pwsh', 'e2'); call(stillFresh, 'read', 'e3')
    sessionVerify(stillFresh, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
    call(stillFresh, 'timeline_tasks', 'p-tasks')
    call(stillFresh, 'timeline_reply', 'p-reply')
    call(stillFresh, 'propose_action', 'p-action')
    expect(analyzeAutoTask(stillFresh.snapshotEvents(), smart)).toMatchObject({
      manualVerificationAccepted: true,
      eligible: false,
      reason: 'already-verified',
    })

    const strictSession = taskSession()
    call(strictSession, 'ralph', 'c-ralph')
    expect(analyzeAutoTask(strictSession.snapshotEvents(), { ...smart, mode: 'strict' })).toMatchObject({
      consequentialToolCalls: 1,
      eligible: true,
      reason: 'strict-eligible',
    })

    const postPass = taskSession()
    call(postPass, 'edit', 'e1'); call(postPass, 'pwsh', 'e2'); call(postPass, 'read', 'e3')
    sessionVerify(postPass, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
    call(postPass, 'ralph', 'after-ralph')
    expect(analyzeAutoTask(postPass.snapshotEvents(), smart)).toMatchObject({
      manualVerificationAccepted: false,
      eligible: true,
    })
  })

  it('suppresses eligibility when a background continuable subagent is in flight', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-1' as never, name: 'subagent', arguments: '{"prompt":"investigate"}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-1' as never, content: [{ type: 'text', text: 'started subagent 6a7dd90d-fa00-4c8c-9c0d-f2d3d5053a8f' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: true,
      eligible: false,
      reason: 'pending-subagents',
    })

    // Settle the subagent with the runtime notice
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent 6a7dd90d-fa00-4c8c-9c0d-f2d3d5053a8f finished and will do no further work unless you send it more.\nIts closing message:\nFindings ready.' }],
      source: { kind: 'subagent-settled', senderSessionId: '6a7dd90d-fa00-4c8c-9c0d-f2d3d5053a8f' } as never,
    }), { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: false,
      eligible: true,
      reason: 'smart-eligible',
    })
  })

  it('suppresses eligibility when a background subagent job is in flight', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-job' as never, name: 'subagent', arguments: '{"prompt":"investigate"}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-job' as never, content: [{ type: 'text', text: 'started background subagent job subagent-1' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: true,
      eligible: false,
      reason: 'pending-subagents',
    })

    // Settle via tool-jobs notice
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'background job subagent-1 (subagent: investigate) finished [status: completed, exit code: 0]. Read its output with job_output.' }],
      source: { kind: 'tool-jobs' } as never,
    }), { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: false,
      eligible: true,
    })
  })

  it('suppresses eligibility for subagents dispatched via PTC mode', () => {
    const session = taskSession()
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p1', name: 'read', arguments: '{}', isError: false, content: [{ type: 'text', text: 'data' }] } as never)
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p2', name: 'edit', arguments: '{}', isError: false, content: [{ type: 'text', text: 'done' }] } as never)
    session.append('tool/ptc-dispatch' as never, { subCallId: 'p3', name: 'subagent', arguments: '{}', isError: false, content: [{ type: 'text', text: 'started subagent child-abc' }] } as never)

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: true,
      eligible: false,
      reason: 'pending-subagents',
    })

    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent child-abc finished' }],
      source: { kind: 'subagent-settled', senderSessionId: 'child-abc' } as never,
    }), { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: false,
      eligible: true,
    })
  })

  it('does not flag foreground subagent output as pending', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'fg' as never, name: 'subagent', arguments: '{"run_in_background":false}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'fg' as never, content: [{ type: 'text', text: 'Synchronous analysis completed directly.' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({
      pendingSubagents: false,
      eligible: true,
    })
  })

  it('marks subagent settled when interrupt_agent is called', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-2' as never, name: 'subagent', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-2' as never, content: [{ type: 'text', text: 'started subagent target-agent-1' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    session.append('tool/call', { turn: 1, step: 2, callId: 'intr' as never, name: 'interrupt_agent', arguments: JSON.stringify({ target: 'target-agent-1' }) })
    session.append('tool/result', { turn: 1, step: 2, message: createToolResultMessage({ callId: 'intr' as never, content: [{ type: 'text', text: 'interrupted' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
  })

  it('clears named subagents on interrupt_agent({ agent }) only when the call did not fail', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-oar' as never, name: 'subagent_oar', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-oar' as never, content: [{ type: 'text', text: 'started subagent worker-1' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // A rejected interrupt_agent call must not clear the still-running child.
    session.append('tool/call', { turn: 1, step: 2, callId: 'intr-fail' as never, name: 'interrupt_agent', arguments: JSON.stringify({ agent: 'worker-1' }) })
    session.append('tool/result', { turn: 1, step: 2, message: createToolResultMessage({ callId: 'intr-fail' as never, content: [{ type: 'text', text: 'unknown agent' }], isError: true }) }, { surfaceOp: 'append' })
    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // Current hosts pass `{ agent: "<name>" }` instead of `{ target }` / `{ agent_id }`.
    session.append('tool/call', { turn: 1, step: 3, callId: 'intr-ok' as never, name: 'interrupt_agent', arguments: JSON.stringify({ agent: 'worker-1' }) })
    session.append('tool/result', { turn: 1, step: 3, message: createToolResultMessage({ callId: 'intr-ok' as never, content: [{ type: 'text', text: 'interrupt requested for agent worker-1' }], isError: false }) }, { surfaceOp: 'append' })
    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
  })

  it('settles named subagents via subagent/catalog without prefix collisions or unrelated sibling notices', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')

    // Start two prefix-overlapping named subagents (`reviewer` and `reviewer-extra`).
    session.append('subagent/catalog' as never, { version: 3, childId: 'sess-short', childCreatedAt: 1, mode: 'continuable', label: 'Review core', name: 'reviewer' } as never)
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-short' as never, name: 'subagent', arguments: '{"name":"reviewer"}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-short' as never, content: [{ type: 'text', text: 'started subagent reviewer' }], isError: false }) }, { surfaceOp: 'append' })

    session.append('subagent/catalog' as never, { version: 3, childId: 'sess-long', childCreatedAt: 2, mode: 'continuable', label: 'Review extra', name: 'reviewer-extra' } as never)
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-long' as never, name: 'subagent_oar', arguments: '{"name":"reviewer-extra"}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-long' as never, content: [{ type: 'text', text: 'started subagent reviewer-extra' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // Settling `reviewer-extra` (senderSessionId = sess-long) must NOT substring-match and drop `reviewer`.
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent reviewer-extra finished and will do no further work unless you send it more.' }],
      source: { kind: 'subagent-settled', form: 'notice', summary: 'Background subagent reviewer-extra finished and will do no further work unless you send it more.', senderSessionId: 'sess-long' } as never,
    }), { surfaceOp: 'append' })
    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // A late settlement notice from an unrelated/pre-task named child must NOT evict `reviewer` via oldest-entry fallback.
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent pretask-helper was stopped before it finished.' }],
      source: { kind: 'subagent-settled', form: 'notice', summary: 'Background subagent pretask-helper was stopped before it finished.', senderSessionId: 'sess-pretask' } as never,
    }), { surfaceOp: 'append' })
    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // Finally `reviewer` itself settles via its child SessionId.
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent reviewer finished and will do no further work unless you send it more.' }],
      source: { kind: 'subagent-settled', form: 'notice', summary: 'Background subagent reviewer finished and will do no further work unless you send it more.', senderSessionId: 'sess-short' } as never,
    }), { surfaceOp: 'append' })
    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
  })

  it('keeps pending true if only one of multiple subagents settled', () => {
    const session = taskSession()
    call(session, 'read', 'r1')
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-a' as never, name: 'subagent', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-a' as never, content: [{ type: 'text', text: 'started subagent agent-alpha' }], isError: false }) }, { surfaceOp: 'append' })
    session.append('tool/call', { turn: 1, step: 1, callId: 'sub-b' as never, name: 'subagent', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'sub-b' as never, content: [{ type: 'text', text: 'started subagent agent-beta' }], isError: false }) }, { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)

    // Settle only alpha
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent agent-alpha finished' }],
      source: { kind: 'subagent-settled', senderSessionId: 'agent-alpha' } as never,
    }), { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(true)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingSubagents: true, eligible: false })

    // Settle beta
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Background subagent agent-beta finished' }],
      source: { kind: 'subagent-settled', senderSessionId: 'agent-beta' } as never,
    }), { surfaceOp: 'append' })

    expect(hasPendingSubagents(session.snapshotEvents(), 0)).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingSubagents: false, eligible: true })
  })

  it('detects user interaction pause when ask_user_question is called in current turn', () => {
    const session = taskSession()
    session.append('turn/start', { turn: 1 })
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 2, callId: 'ask-1' as never, name: 'ask_user_question', arguments: '{"questions":[{"id":"q1","question":"Continue?"}]}' })
    session.append('tool/result', { turn: 1, step: 2, message: createToolResultMessage({ callId: 'ask-1' as never, content: [{ type: 'text', text: '{"answers":[{"id":"q1","selected":["Yes"]}]}' }], isError: false }) }, { surfaceOp: 'append' })

    const pause = inspectUserInteractionPause(session.snapshotEvents(), 0, 1)
    expect(pause).toEqual({ paused: true, reason: 'ask_user_question in current turn' })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingUserInteraction: true, eligible: false, reason: 'user-interaction-paused' })

    // If consequential work follows it in the same turn, it is not paused
    call(session, 'edit', 'e2')
    expect(inspectUserInteractionPause(session.snapshotEvents(), 0, 1)).toBeUndefined()
  })

  it('detects user interaction pause when goal is paused or blocked', () => {
    const session = taskSession()
    session.append('turn/start', { turn: 1 })
    call(session, 'edit', 'e1')
    session.append('tool/call', { turn: 1, step: 2, callId: 'g1' as never, name: 'update_goal', arguments: JSON.stringify({ action: 'pause' }) })
    session.append('tool/result', { turn: 1, step: 2, message: createToolResultMessage({ callId: 'g1' as never, content: [{ type: 'text', text: '{"goal":{"phase":"paused"}}' }], isError: false }) }, { surfaceOp: 'append' })

    const pause = inspectUserInteractionPause(session.snapshotEvents(), 0, 1)
    expect(pause).toEqual({ paused: true, reason: 'goal is paused' })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingUserInteraction: true, eligible: false, reason: 'user-interaction-paused' })
  })

  it('detects user interaction pause when assistant message asks a question or awaits user guidance', () => {
    const session = taskSession()
    session.append('turn/start', { turn: 1 })
    call(session, 'edit', 'e1')
    call(session, 'edit', 'e2')
    call(session, 'read', 'r1')
    session.append('assistant/message', {
      turn: 1,
      step: 3,
      message: createAssistantMessage({
        content: [{ type: 'text', text: '遇到网络配置问题，请问是否切换到备用服务器？' }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      }),
    }, { surfaceOp: 'append' })

    const pause = inspectUserInteractionPause(session.snapshotEvents(), 0, 1)
    expect(pause).toEqual({ paused: true, reason: 'assistant awaiting user instructions' })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingUserInteraction: true, eligible: false, reason: 'user-interaction-paused' })
  })

  it('suppresses the gate while plan mode is active and resumes it on exit', () => {
    const session = taskSession()
    call(session, 'edit', 'one'); call(session, 'pwsh', 'two'); call(session, 'read', 'three')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ planMode: false, eligible: true })

    session.append('plan/mode', { active: true })
    // Consequential work already exists, yet a planning session must never be gated or
    // steered: the verdict could only demand the execution the human has not approved yet.
    expect(planModeActive(session.snapshotEvents())).toBe(true)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ planMode: true, eligible: false, reason: 'plan-mode-active' })
    // Research during planning keeps the suppression.
    call(session, 'grep', 'four')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ planMode: true, eligible: false, reason: 'plan-mode-active' })

    // Approval exits plan mode; the gate sees the earlier work again.
    session.append('plan/mode', { active: false })
    expect(planModeActive(session.snapshotEvents())).toBe(false)
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ planMode: false, eligible: true })
  })

  it('folds plan/mode events like the host projection: empty log inactive, last event wins', () => {
    const session = taskSession()
    expect(planModeActive(session.snapshotEvents())).toBe(false)
    session.append('plan/mode', { active: true })
    session.append('plan/mode', { active: false })
    expect(planModeActive(session.snapshotEvents())).toBe(false)
    session.append('plan/mode', { active: true })
    expect(planModeActive(session.snapshotEvents())).toBe(true)
    // A malformed or non-boolean payload never activates the suppression (fail open).
    expect(planModeActive([{ seq: 9, type: 'plan/mode', time: 0, data: {} } as never])).toBe(false)
    expect(planModeActive([{ seq: 9, type: 'plan/mode', time: 0, data: { active: 'yes' } } as never])).toBe(false)
  })

  it('suppresses even when plan mode was entered before the current task statement', () => {
    const session = Session.create('session-00000000-0000-4000-8000-00000000000a' as never)
    session.append('plan/mode', { active: true })
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Implement and test the feature' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    call(session, 'edit', 'one'); call(session, 'pwsh', 'two'); call(session, 'read', 'three')
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ planMode: true, eligible: false, reason: 'plan-mode-active' })
  })

  it('correctly matches and rejects assistant text in isAwaitingUserText', () => {
    expect(isAwaitingUserText('Please confirm if I should proceed with step 2?')).toBe(true)
    expect(isAwaitingUserText('Please let me know which database you prefer.')).toBe(true)
    expect(isAwaitingUserText('Waiting for your instructions.')).toBe(true)
    expect(isAwaitingUserText('请问您希望如何处理？')).toBe(true)
    expect(isAwaitingUserText('请告知您的选择。')).toBe(true)
    expect(isAwaitingUserText('当前已暂停执行，等待用户确认。')).toBe(true)

    expect(isAwaitingUserText('I will now fix the second error in src/auto.ts.')).toBe(false)
    expect(isAwaitingUserText('All tests passed successfully.')).toBe(false)
    expect(isAwaitingUserText('已成功创建文件并完成修改。')).toBe(false)
  })

  // The incident these pin: the agent ended its turn with "要我直接改这处提示词吗？我的建议是补三句：…"
  // — a permission offer, not a delivery report — and the boundary read it as a finished turn and
  // injected "[Automatic verifier gate] …" demanding more work while the operator was mid-answer.
  // The trailing sentence moves the question mark away from the end, so nothing in the old list matched.
  it('detects permission offers whose question mark is not the final character', () => {
    expect(isAwaitingUserText('要我直接改这处提示词吗？我的建议是补三句：① 兜底只对当次派发失败的那个任务生效。')).toBe(true)
    expect(isAwaitingUserText('要我继续推进到 G/H 验收完成吗？另外提醒一句：真实订阅端到端仍未验证。')).toBe(true)
    expect(isAwaitingUserText('要我现在写文档，还是你先跑真实冒烟？')).toBe(true)
    expect(isAwaitingUserText('需要我把这份架构说明也写进 README 吗？目前 README 讲的是"怎么用"。')).toBe(true)
    // A conditional or negated mention of the same words is a statement, not a permission offer.
    expect(isAwaitingUserText('结论：不需要我改任何代码，测试已经全绿，改动清单如下。')).toBe(false)
    expect(isAwaitingUserText('如果你希望我改这处提示词，落点是两个必须同步修改的副本。')).toBe(false)
    expect(isAwaitingUserText('Want me to run the regression suite? It takes about a minute.')).toBe(true)

    // The same shapes in a DELIVERY REPORT must stay reports: every turn-final message of 20
    // recorded sessions was replayed against this detector and each of these lines came from one.
    expect(isAwaitingUserText('两个任务写作用域不重叠（一个动 routes/token-store/index/client，一个只动 model-catalog + 其测试），可安全并行。等它们回报后我逐项核验。')).toBe(false)
    expect(isAwaitingUserText('建议你按顺序做一次真实验证：登录 → 确认令牌刷新并落盘 → 一轮含工具的对话。若发现问题，0.8.5 可退回带 GLM 线路的版本。')).toBe(false)
    expect(isAwaitingUserText('所以结论是：请求现在携带了缓存标记，但**未向真实端点发过任何请求**。')).toBe(false)
    expect(isAwaitingUserText('Five files touched, all inside the allowed set. Two caveats I could not evidence locally and flagged to the parent.')).toBe(false)
    expect(isAwaitingUserText('变更范围：5 个文件、88 增 4 删，全部在 presets/dispatch/ 与 src/host/agent-preset.ts。')).toBe(false)
  })

  it('suppresses the gate for a permission offer that carries no tool call', () => {
    const session = taskSession()
    session.append('turn/start', { turn: 1 })
    call(session, 'edit', 'e1')
    call(session, 'pwsh', 'p1')
    call(session, 'read', 'r1')
    session.append('assistant/message', {
      turn: 1,
      step: 3,
      message: createAssistantMessage({
        content: [{ type: 'text', text: '要我来完成这个干净构建 + 打包对比 + 发布吗？' }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      }),
    }, { surfaceOp: 'append' })

    expect(inspectUserInteractionPause(session.snapshotEvents(), 0, 1)).toEqual({ paused: true, reason: 'assistant awaiting user instructions' })
    expect(analyzeAutoTask(session.snapshotEvents(), smart)).toMatchObject({ pendingUserInteraction: true, eligible: false, reason: 'user-interaction-paused' })
  })
})

/**
 * S04: a tie, a byte-identical pair and a real winner are three different outcomes, and
 * automatic feedback must say which one happened — including the locator the agent needs
 * to find the object it is being told about.
 */
describe('routed selection feedback', () => {
  const ref = (label: string, id?: string, fromSeq?: number, toSeq?: number): RoutedCandidateRef => ({ label, ...(id === undefined ? {} : { id }), ...(fromSeq === undefined ? {} : { fromSeq }), ...(toSeq === undefined ? {} : { toSeq }) })

  it('names a unique winner with a locator and never the loser', () => {
    const text = compareRouteFeedbackDetail([ref('A', 'call-a', 1, 2), ref('B', 'call-b', 3, 4)], { winner: 'A', scoreA: 0.9, scoreB: 0.2 })
    expect(text).toContain('Winner: [1] A (#call-a) @seq 1-2')
    expect(text).toContain('90.0% vs 20.0%')
    expect(text).not.toContain('Winner: B')
    expect(text).toContain('verify the required work')
  })

  it('reports a tie as no unique winner instead of promoting the first entry', () => {
    const text = compareRouteFeedbackDetail([ref('A'), ref('B')], { winner: 'tie', scoreA: 0.5, scoreB: 0.5 })
    expect(text).toContain('NO unique winner')
    expect(text).not.toContain('Winner:')
    expect(text).toContain('Tied candidates:')
  })

  it('says a proposal verdict ranks plans, not results', () => {
    const artifact = compareRouteFeedbackDetail([ref('A'), ref('B')], { winner: 'A', scoreA: 0.9, scoreB: 0.2 })
    expect(artifact).not.toContain('PROPOSAL review')
    // Omitting the stage keeps the historical artifact wording byte for byte.
    expect(compareRouteFeedbackDetail([ref('A'), ref('B')], { winner: 'A', scoreA: 0.9, scoreB: 0.2 }, undefined, 'artifact')).toBe(artifact)

    const proposal = compareRouteFeedbackDetail([ref('A'), ref('B')], { winner: 'A', scoreA: 0.9, scoreB: 0.2 }, undefined, 'proposal')
    expect(proposal).toContain('PROPOSAL review')
    expect(proposal).toContain('neither side has been executed')
    expect(proposal).toContain('NOT more reliable or already done')
    const selected = selectRouteFeedbackDetail([ref('A'), ref('B'), ref('C')], { index: 0, ranking: [0, 1, 2], scores: [0.6, 0.3, 0.1] }, undefined, 'proposal')
    expect(selected).toContain('PROPOSAL review')
  })

  it('reports byte-identical candidates as an unperformed comparison', () => {
    const text = compareRouteFeedbackDetail([ref('A'), ref('B')], { winner: 'tie', scoreA: 0.5, scoreB: 0.5, identical: true })
    expect(text).toContain('byte-identical')
    expect(text).toContain('NO quality comparison')
    expect(text).not.toContain('NO unique winner')
  })

  it('reports a shared top score in a selection as a tie set', () => {
    const text = selectRouteFeedbackDetail([ref('A'), ref('B'), ref('C')], { index: 0, ranking: [0, 1, 2], scores: [0.5, 0.5, 0.25] })
    expect(text).toContain('top score is shared by 2 candidates')
    expect(text).toContain('NO unique best')
    // The stable-sort first entry must not be announced as the pick.
    expect(text).not.toContain('Proceed with')
  })

  it('names a unique best with its relative share and locator', () => {
    const text = selectRouteFeedbackDetail([ref('A', 'x', 1, 2), ref('B', 'y', 3, 4), ref('C', 'z', 5, 6)], { index: 2, ranking: [2, 1, 0], scores: [0.1, 0.3, 0.6] })
    expect(text).toContain('Proceed with [3] C (#z) @seq 5-6')
    expect(text).toContain('relative preference')
  })

  it('reports an all-identical selection without inventing a ranking', () => {
    const text = selectRouteFeedbackDetail([ref('A'), ref('B')], { index: 0, ranking: [0, 1], scores: [0.5, 0.5], identical: true })
    expect(text).toContain('byte-identical')
    expect(text).toContain('NO ranking was computed')
    expect(text).not.toContain('Proceed with')
  })

  it('says there is no result when the judge returned no usable scores', () => {
    expect(selectRouteFeedbackDetail([ref('A'), ref('B')], { index: 0, ranking: [], scores: [] })).toContain('NO result to act on')
  })

  it('bounds every feedback body, long locators included', () => {
    const long = 'x'.repeat(5000)
    const text = selectRouteFeedbackDetail(
      Array.from({ length: 8 }, (_, index) => ref('label-' + index + '-' + long, 'id-' + index, index, index)),
      { index: 0, ranking: [0, 1, 2, 3, 4, 5, 6, 7], scores: [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3] },
      400,
    )
    expect(text.length).toBeLessThanOrEqual(400)
  })

  it('keeps the candidate ordinal and event position when labels and ids are long', () => {
    // Same label, ids that only differ after 200 characters: truncating label + id + seq
    // together used to delete both the distinguishing id suffix AND the event position.
    const longA = ref('same-label', 'x'.repeat(200) + '-A', 10, 20)
    const longB = ref('same-label', 'x'.repeat(200) + '-B', 30, 40)
    const text = compareRouteFeedbackDetail([longA, longB], { winner: 'tie', scoreA: 0.5, scoreB: 0.5 }, 500)
    expect(text).toContain('[1]')
    expect(text).toContain('[2]')
    expect(text).toContain('@seq 10-20')
    expect(text).toContain('@seq 30-40')
    expect(text.length).toBeLessThanOrEqual(500)
  })

  it('finds the tied-for-top set and refuses to name one for unusable scores', () => {
    expect(topScoreIndices([0.2, 0.9, 0.9])).toEqual([1, 2])
    expect(topScoreIndices([0.5, 0.5, 0.5])).toEqual([0, 1, 2])
    expect(topScoreIndices([])).toEqual([])
    expect(topScoreIndices([Number.NaN, Number.NaN])).toEqual([])
  })

  it('locates the reviewed range and admits a missing or truncated breakdown', () => {
    const withLocator = automaticFeedback(0.2, 0.1, 'B', 0.65, [], { sessionId: 's-1', fromSeq: 4, toSeq: 9, omittedCharacters: 1200 }, 0)
    expect(withLocator).toContain('no per-criterion breakdown')
    expect(withLocator).toContain('session s-1 seq 4-9')
    expect(withLocator).toContain('1200 characters of earlier evidence were omitted')
    const failed = automaticFeedback(0.2, 0.1, 'A', 0.65, [{ id: 'spec', name: 'Spec', score: 0 }], { sessionId: 's', fromSeq: 0, toSeq: 3 })
    expect(failed).toContain('Spec 0.0%')
    expect(failed).not.toContain('no per-criterion breakdown')
  })

  it('does not claim a missing breakdown when every reported criterion passed', () => {
    // A tie (or a wrong winner) with all criteria passing is not "no breakdown".
    const tie = automaticFeedback(0.7, 0.5, 'tie', 0.65, [], { sessionId: 's', fromSeq: 0, toSeq: 3 }, 3)
    expect(tie).not.toContain('no per-criterion breakdown')
    const missing = automaticFeedback(0.7, 0.5, 'tie', 0.65, [], { sessionId: 's', fromSeq: 0, toSeq: 3 }, 0)
    expect(missing).toContain('no per-criterion breakdown')
  })
})

describe('DSH 0.2.3 tool classification and tool-less action-card pauses', () => {
  it('treats list_workspace, list_session, and cordis_inspect as passive read-only tools', () => {
    const session = taskSession()
    call(session, 'list_workspace', 'c1')
    call(session, 'list_session', 'c2')
    call(session, 'cordis_inspect', 'c3')
    const analysis = analyzeAutoTask(session.snapshotEvents(), smart)
    expect(analysis.consequentialToolCalls).toBe(0)
    expect(analysis.eligible).toBe(false)
    expect(analysis.reason).toBe('no-consequential-work')
  })

  it('treats enter_worktree, exit_worktree, plugin_manager, and session_send_message as consequential and invalidates stale reviews', () => {
    for (const toolName of ['enter_worktree', 'exit_worktree', 'plugin_manager', 'session_send_message']) {
      const session = taskSession()
      call(session, 'edit', 'c1')
      call(session, 'read', 'c2')
      sessionVerify(session, 'v1', verdict(0.9, 'A', { sessionId: 's-1', fromSeq: 0, toSeq: session.snapshotEvents().at(-1)!.seq }))
      expect(analyzeAutoTask(session.snapshotEvents(), smart, 's-1').manualVerificationAccepted).toBe(true)

      call(session, toolName, 'c3')
      const after = analyzeAutoTask(session.snapshotEvents(), smart, 's-1')
      expect(after.consequentialToolCalls).toBeGreaterThanOrEqual(2)
      expect(after.manualVerificationAccepted).toBe(false)
      expect(after.eligible).toBe(true)
    }
  })

  it('recognizes top-level non-empty action-card fences while ignoring indented examples and blockquotes', () => {
    expect(hasActionCardFence('Here is an option:\n```action-card\n{"kind":"plugin"}\n```')).toBe(true)
    expect(hasActionCardFence('~~~ACTION-CARD\n{"kind":"plugin"}\n~~~')).toBe(true)
    expect(hasActionCardFence('- ```action-card\n  {"kind":"plugin"}\n  ```')).toBe(true)
    // Empty blocks, 4-space indented examples, blockquotes, and other languages must not match.
    expect(hasActionCardFence('```action-card\n   \n```')).toBe(false)
    expect(hasActionCardFence('    ```action-card\n    {"kind":"plugin"}\n    ```')).toBe(false)
    expect(hasActionCardFence('> ```action-card\n> {"kind":"plugin"}\n> ```')).toBe(false)
    expect(hasActionCardFence('```json\n{"action-card": true}\n```')).toBe(false)
  })

  it('pauses automatic gating for an undecided action-card proposal and resumes once decided', () => {
    const session = taskSession()
    session.append('turn/start' as never, { turn: 1 } as never)
    call(session, 'edit', 'c1')
    call(session, 'read', 'c2')
    call(session, 'read', 'c3')
    session.append('assistant/message', {
      turn: 1,
      step: 2,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'Proposed next step:\n```action-card\n{"title":"Install helper"}\n```' }],
      }),
    }, { surfaceOp: 'append' })

    const beforeDecision = inspectUserInteractionPause(session.snapshotEvents(), 0, 1)
    expect(beforeDecision).toEqual({ paused: true, reason: 'action-card awaiting user decision' })
    const blocked = analyzeAutoTask(session.snapshotEvents(), smart)
    expect(blocked.pendingUserInteraction).toBe(true)
    expect(blocked.eligible).toBe(false)

    // Once the user records a decision on the card, the pause lifts.
    session.append('action-cards/decision' as never, { cardId: 'card-1', decision: 'dismissed' } as never)
    expect(inspectUserInteractionPause(session.snapshotEvents(), 0, 1)).toBeUndefined()
  })

  it('classifies DSH 0.2.3-alpha.3 document, IM, and Stagehand tools for eligibility and staleness', () => {
    const passiveNames = [
      'document_render',
      'im_history', 'im_members', 'im_read', 'im_read_file', 'im_read_image',
      'stagehand_extract', 'stagehand_observe', 'stagehand_screenshot', 'stagehand_navigate', 'stagehand_tabs',
    ] as const
    const passiveSession = taskSession()
    for (const [index, name] of passiveNames.entries()) {
      call(passiveSession, name, 'passive-' + index)
    }
    expect(analyzeAutoTask(passiveSession.snapshotEvents(), smart)).toMatchObject({
      toolCalls: passiveNames.length,
      consequentialToolCalls: 0,
      eligible: false,
      reason: 'no-consequential-work',
    })

    // Passive reads after a passing manual review must not invalidate the verdict.
    const stillFresh = taskSession()
    call(stillFresh, 'edit', 'e1'); call(stillFresh, 'pwsh', 'e2'); call(stillFresh, 'read', 'e3')
    sessionVerify(stillFresh, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
    call(stillFresh, 'document_render', 'p-doc')
    call(stillFresh, 'im_read', 'p-im')
    call(stillFresh, 'stagehand_screenshot', 'p-sh')
    expect(analyzeAutoTask(stillFresh.snapshotEvents(), smart)).toMatchObject({
      manualVerificationAccepted: true,
      eligible: false,
      reason: 'already-verified',
    })

    const consequentialNames = [
      'document_convert', 'document_recalculate',
      'im_reply', 'im_send', 'im_send_file',
      'stagehand_act',
    ] as const
    for (const name of consequentialNames) {
      const strictSession = taskSession()
      call(strictSession, name, 'c-' + name)
      expect(analyzeAutoTask(strictSession.snapshotEvents(), { ...smart, mode: 'strict' }), name + ' should be consequential').toMatchObject({
        consequentialToolCalls: 1,
        eligible: true,
        reason: 'strict-eligible',
      })

      const postPass = taskSession()
      call(postPass, 'edit', 'e1'); call(postPass, 'pwsh', 'e2'); call(postPass, 'read', 'e3')
      sessionVerify(postPass, 'v1', verdict(0.9, 'A', { toSeq: 9 }))
      call(postPass, name, 'after-' + name)
      expect(analyzeAutoTask(postPass.snapshotEvents(), smart), name + ' after pass should invalidate verdict').toMatchObject({
        manualVerificationAccepted: false,
        eligible: true,
      })
    }
  })
})
