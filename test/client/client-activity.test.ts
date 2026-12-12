import { describe, expect, it } from 'vitest'
import { verifierActivityItems } from '../../src/client/model/client-activity.ts'

describe('verifier session activity items', () => {
  it('maps host status, time, and labels into panel items', () => {
    const items = verifierActivityItems({ items: [
      { id: 'a', toolName: 'verifier_compare', status: 'running', startedAt: 100 },
      { id: 'b', toolName: 'verifier_track', status: 'failed', startedAt: 200, finishedAt: 260 },
    ] }, 'en')
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ id: 'a', status: 'running', time: 100, weight: 2 })
    expect(items[0]?.text).toContain('Running')
    expect(items[1]).toMatchObject({ id: 'b', status: 'failed', time: 260, weight: 0 })
    expect(items[1]?.text).toContain('Failed')
  })

  it('returns no items for an absent or empty projection', () => {
    expect(verifierActivityItems(undefined, 'zh')).toEqual([])
    expect(verifierActivityItems({ items: [] }, 'zh')).toEqual([])
  })
})
