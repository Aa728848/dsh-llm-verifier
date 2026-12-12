import { describe, expect, it } from 'vitest'
import { applyVerifierActivity } from '../../src/plugin/activity.ts'

function event(type: string, data: unknown, time = 100): never {
  return { type, seq: 1, time, data } as never
}

describe('verifier session activity projection', () => {
  it('tracks one explicit call from running to done', () => {
    const running = applyVerifierActivity({ items: [] }, event('tool/call', { name: 'verifier_compare', callId: 'call-1' }))
    expect(running.items).toEqual([{ id: 'call-1', toolName: 'verifier_compare', status: 'running', startedAt: 100 }])

    const done = applyVerifierActivity(running, event('tool/result', { message: { callId: 'call-1', isError: false } }, 180))
    expect(done.items[0]).toMatchObject({ status: 'done', finishedAt: 180 })
  })

  it('marks a failed result and ignores unrelated tools', () => {
    const running = applyVerifierActivity({ items: [] }, event('tool/call', { name: 'verifier_track', callId: 'call-2' }))
    const failed = applyVerifierActivity(running, event('tool/result', { message: { callId: 'call-2', isError: true } }, 210))
    expect(failed.items[0]?.status).toBe('failed')
    expect(applyVerifierActivity(failed, event('tool/call', { name: 'bash', callId: 'call-3' }))).toBe(failed)
  })

  it('keeps only the most recent twelve calls', () => {
    let view = { items: [] as ReturnType<typeof applyVerifierActivity>['items'] }
    for (let index = 0; index < 14; index += 1) {
      view = applyVerifierActivity(view, event('tool/call', { name: 'verifier_compare', callId: 'call-' + index }, index))
    }
    expect(view.items).toHaveLength(12)
    expect(view.items[0]?.id).toBe('call-2')
    expect(view.items.at(-1)?.id).toBe('call-13')
  })

  it('cancels an unfinished call when its turn ends', () => {
    const running = applyVerifierActivity({ items: [] }, event('tool/call', { name: 'verifier_compare', callId: 'call-9', turn: 2 }))
    const canceled = applyVerifierActivity(running, event('turn/end', { turn: 2 }, 300))
    expect(canceled.items[0]).toMatchObject({ status: 'canceled', finishedAt: 300 })
  })
})
