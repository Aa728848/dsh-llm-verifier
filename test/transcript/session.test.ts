import { describe, expect, it } from 'vitest'
import { buildSessionHeader, checkSessionLog, type SessionId } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { Session } from '@deepseek-ai/dsh-session-store'
import { createUserMessage, createAssistantMessage, createToolResultMessage } from '@deepseek-ai/dsh-llm'
import { extractSession, sessionEvents, sessionModelTarget, toolResultBlocks, toolResultFailed } from '../../src/transcript/session.ts'

function createTestSession(id: string): Session {
  const sessionId = id as SessionId
  const data = new ArraySessionData(checkSessionLog(sessionId, buildSessionHeader(sessionId), undefined, undefined, 'snapshot'))
  return Session.fromData(data, { mode: 'create' })
}

describe('session model target', () => {
  it('prefers the host’s current selection over the last request header', () => {
    const agent = {
      model: { current: () => ({ provider: 'next-provider', model: 'next-model', reasoningEffort: 'low' }) },
      session: { requestHeader: () => ({ config: { provider: 'old-provider', model: 'old-model', reasoningEffort: 'high' } }) },
    } as never
    expect(sessionModelTarget(agent)).toEqual({ provider: 'next-provider', model: 'next-model', reasoningEffort: 'low' })
  })

  it('falls back to the logged request on older hosts and reports an unknown route', () => {
    const logged = { session: { requestHeader: () => ({ config: { provider: 'old-provider', model: 'old-model', reasoningEffort: 'high' } }) } } as never
    expect(sessionModelTarget(logged)).toEqual({ provider: 'old-provider', model: 'old-model', reasoningEffort: 'high' })
    const empty = { model: { current: () => undefined }, session: { requestHeader: () => undefined } } as never
    expect(sessionModelTarget(empty)).toBeUndefined()
  })
})

describe('current session extraction', () => {
  it('keeps direct evidence, skips plugin instructions, and redacts secrets', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-000000000001' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Fix task token = abc123 Bearer live-secret' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'hidden plugin instruction' }], source: { kind: 'llm-verifier' } }), { surfaceOp: 'append' })
    session.append('assistant/message', { turn: 1, step: 1, message: createAssistantMessage({ content: [{ type: 'text', text: 'running checks' }], source: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }) }, { surfaceOp: 'append' })
    session.append('tool/call', { turn: 1, step: 1, callId: 'call-1' as never, name: 'pwsh', arguments: '{"command":"test"}' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'call-1' as never, content: [{ type: 'text', text: 'exit 0 password=hunter2' }], isError: false }) }, { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.problem).toContain('Fix task')
    expect(result.problem).toContain('[REDACTED]')
    expect(result.problem).not.toContain('abc123')
    expect(result.problem).not.toContain('live-secret')
    expect(result.trace).not.toContain('hidden plugin instruction')
    expect(result.trace).toContain('exit 0')
    expect(result.trace).not.toContain('hunter2')
  })

  it('takes the task statement from a team message when no user message is present', async () => {
    // Agent Teams hands a teammate its work over a team-message. `latestDirectUserSeq`
    // accepts that as the task boundary, so extraction must too: otherwise the window
    // produced a trace but an empty problem and verification failed outright.
    const session = createTestSession('session-00000000-0000-4000-8000-000000000007' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Implement the assigned team task' }], source: { kind: 'team-message' as never } as never }), { surfaceOp: 'append' })
    session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'c-1' as never, content: [{ type: 'text', text: 'done' }], isError: false }) }, { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.problem).toBe('Implement the assigned team task')
  })

  it('prefers the user task when a later team message hands it over', async () => {
    // A normal user task followed by a hand-off keeps the ORIGINAL task as the problem;
    // the team message is trace evidence, not a replacement statement.
    const session = createTestSession('session-00000000-0000-4000-8000-000000000008' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Original user task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Team hand-off for the same work' }], source: { kind: 'team-message' as never } as never }), { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.problem).toBe('Original user task')
    expect(result.trace).toContain('Team hand-off for the same work')
  })

  it('resets the problem to a team task that opens a new window', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-00000000000a' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Old task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    const teamSeq = session.snapshotEvents().at(-1)!.seq + 1
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'New assigned task' }], source: { kind: 'team-message' as never } as never }), { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') }, { fromSeq: teamSeq })
    expect(result.problem).toBe('New assigned task')
  })

  it('ignores user-question-reply, schedule, time-context, and session-auto-resume messages as task statements', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-00000000000b' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Original task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '{"answer_to_pending_question":true}' }],
      source: { kind: 'user-question-reply', callId: 'call-1', outcome: 'answered' } as never,
    }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'This is a scheduled message from the user\n[SCHEDULE REMINDER]' }],
      source: { kind: 'schedule' } as never,
    }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: '<system-reminder>\nTime sampled while preparing\n</system-reminder>' }],
      source: { kind: 'time-context' } as never,
    }), { surfaceOp: 'append' })
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Continue the interrupted task after restart' }],
      source: { kind: 'session-auto-resume' } as never,
    }), { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.problem).toBe('Original task')
    expect(result.trace).not.toContain('answer_to_pending_question')
    expect(result.trace).not.toContain('SCHEDULE REMINDER')
    expect(result.trace).not.toContain('Time sampled while preparing')
    expect(result.trace).not.toContain('Continue the interrupted task after restart')
  })

  it('extracts PTC mode tool/code-dispatch events and redacts content', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-000000000002' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Run PTC task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('tool/code-dispatch', { subCallId: 'code-1' as never, name: 'edit', arguments: { file: 'src/main.ts' }, isError: false, content: [{ type: 'text', text: 'updated file api_key=secret-value' }] })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.trace).toContain('--- Code Dispatch edit')
    expect(result.trace).toContain('src/main.ts')
    expect(result.trace).toContain('[REDACTED]')
    expect(result.trace).not.toContain('secret-value')
  })

  it('extracts Session V3 tool/ptc-dispatch, file content blocks, and team messages', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-000000000003' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Team task instructions' }, { type: 'file' as never, path: 'src/config.ts' } as never], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('tool/ptc-dispatch' as never, { subCallId: 'ptc-1', name: 'run_test', arguments: { target: 'unit' }, isError: false, content: [{ type: 'text', text: 'all tests passed' }] } as never)
    session.append('team/message/queued' as never, { message: { senderName: 'Alice', content: [{ type: 'text', text: 'Reviewed PR #123' }] } } as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Follow-up from Bob' }], source: { kind: 'team-message' as never } as never }), { surfaceOp: 'append' })
    const agent = { id: session.id, session } as never
    const result = await extractSession(agent, async () => { throw new Error('no image expected') })
    expect(result.trace).toContain('[File] src/config.ts')
    expect(result.trace).toContain('--- PTC Dispatch run_test')
    expect(result.trace).toContain('all tests passed')
    expect(result.trace).toContain('--- Team Message Queued from Alice')
    expect(result.trace).toContain('Reviewed PR #123')
    expect(result.trace).toContain('--- Team Message seq')
    expect(result.trace).toContain('Follow-up from Bob')
  })
})

describe('session extraction bounds', () => {
  async function longSession(id: string) {
    const session = createTestSession(id as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Long running task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    for (let index = 0; index < 20; index += 1) {
      const callId = ('c-' + index) as never
      session.append('tool/call', { turn: 1, step: index + 1, callId, name: 'pwsh', arguments: '{"command":"echo ' + 'x'.repeat(200) + '"}' })
      session.append('tool/result', { turn: 1, step: index + 1, message: createToolResultMessage({ callId, content: [{ type: 'text', text: 'line-' + index + ' ' + 'y'.repeat(300) }], isError: false }) }, { surfaceOp: 'append' })
    }
    // A short newest event, so "the tail is what survives" can be asserted exactly.
    session.append('tool/call', { turn: 1, step: 99, callId: 'c-final' as never, name: 'pwsh', arguments: '{"command":"final check"}' })
    session.append('tool/result', { turn: 1, step: 99, message: createToolResultMessage({ callId: 'c-final' as never, content: [{ type: 'text', text: 'NEWEST-EVIDENCE' }], isError: false }) }, { surfaceOp: 'append' })
    return { id: session.id, session }
  }

  it('never returns a trace longer than maxChars, truncation notice included', async () => {
    const agent = await longSession('session-00000000-0000-4000-8000-000000000004')
    for (const maxChars of [1, 10, 55, 120, 2000]) {
      const result = await extractSession(agent as never, async () => { throw new Error('no image expected') }, { maxChars })
      expect(result.trace.length, 'maxChars=' + maxChars).toBeLessThanOrEqual(maxChars)
    }
  })

  it('keeps the newest evidence and reports the omitted characters', async () => {
    const agent = await longSession('session-00000000-0000-4000-8000-000000000005')
    const result = await extractSession(agent as never, async () => { throw new Error('no image expected') }, { maxChars: 200 })
    expect(result.trace).toContain('NEWEST-EVIDENCE')
    expect(result.trace).not.toContain('line-0 ')
    expect(result.omittedCharacters).toBeGreaterThan(0)
  })

  it('rejects a non-positive maxChars instead of returning the whole trace', async () => {
    const agent = await longSession('session-00000000-0000-4000-8000-000000000006')
    await expect(extractSession(agent as never, async () => { throw new Error('no image expected') }, { maxChars: 0 })).rejects.toThrow(/positive integer/)
    await expect(extractSession(agent as never, async () => { throw new Error('no image expected') }, { maxChars: Number.NaN })).rejects.toThrow(/positive integer/)
  })
})

describe('session event accessor', () => {
  it('reads the 0.1.5 snapshotEvents() shape', () => {
    const events = [{ seq: 0, type: 'user/message' }]
    expect(sessionEvents({ snapshotEvents: () => events as never })).toBe(events)
  })

  it('falls back to the legacy events array', () => {
    const events = [{ seq: 0, type: 'user/message' }]
    expect(sessionEvents({ events: events as never })).toBe(events)
  })

  it('returns an empty log instead of throwing on an unknown session shape', () => {
    expect(sessionEvents({})).toEqual([])
    expect(sessionEvents(undefined)).toEqual([])
    expect(sessionEvents({ events: undefined })).toEqual([])
  })
})

describe('tool result shape across host versions', () => {
  const text = { type: 'text' as const, text: 'output' }

  it('reads the outcome from the message on 0.1.7 and from the nested block before it', () => {
    // 0.1.7: a tool-role message whose content IS the result, with `isError` on the message.
    expect(toolResultFailed({ isError: true, content: [text] })).toBe(true)
    expect(toolResultFailed({ isError: false, content: [text] })).toBe(false)
    // 0.1.6 and earlier: the same flag on the `tool-result` block that wrapped the result.
    expect(toolResultFailed({ content: [{ type: 'tool-result', content: [], isError: true } as never] })).toBe(true)
    // Absent on either shape means the invocation succeeded, not that it failed.
    expect(toolResultFailed({ content: [text] })).toBe(false)
    expect(toolResultFailed({ content: [] })).toBe(false)
  })

  it('unwraps the nested block content and leaves a flat 0.1.7 block alone', () => {
    const inner = [{ type: 'text' as const, text: 'legacy output' }]
    expect(toolResultBlocks({ type: 'tool-result', content: inner } as never)).toEqual(inner)
    // An empty wrapper yields an empty list, which is distinct from "not a wrapper at all".
    expect(toolResultBlocks({ type: 'tool-result', content: [] } as never)).toEqual([])
    expect(toolResultBlocks(text)).toBeUndefined()
  })

  it('renders a pre-0.1.7 nested result as tool-output evidence', async () => {
    const session = createTestSession('session-00000000-0000-4000-8000-00000000000b' as never)
    session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'Legacy host task' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: {
        id: 'legacy-message',
        role: 'user',
        source: { kind: 'tool', callId: 'legacy-call' },
        content: [{ type: 'tool-result', toolCallId: 'legacy-call', content: [{ type: 'text', text: 'LEGACY-NESTED-OUTPUT' }] }],
      },
    } as never, { surfaceOp: 'append' })
    const result = await extractSession({ id: session.id, session } as never, async () => { throw new Error('no image expected') })
    expect(result.trace).toContain('LEGACY-NESTED-OUTPUT')
  })
})
