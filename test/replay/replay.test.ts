import { describe, expect, it } from 'vitest'
import { parseStatisticsRecords, replayDecisionScores, sweepThresholds } from '../../src/replay/replay.ts'

const statistics = JSON.stringify({
  version: 1,
  records: [
    { toolName: 'verifier_current_session', startedAt: 1, success: true, verdict: { phase: 'final', score: 1, baselineScore: 0, winner: 'A', criteria: [{ id: 'a', score: 1 }, { id: 'b', score: 1 }] } },
    { toolName: 'verifier_current_session', startedAt: 2, success: true, verdict: { phase: 'final', score: 0.6, baselineScore: 0, winner: 'A', criteria: [{ id: 'a', score: 1 }, { id: 'b', score: 0.2 }] } },
    { toolName: 'verifier_current_session', startedAt: 3, success: false },
  ],
})

describe('parseStatisticsRecords', () => {
  it('reads verdict fields and survives malformed input', () => {
    const records = parseStatisticsRecords(statistics)
    expect(records).toHaveLength(3)
    expect(records[0]).toMatchObject({ toolName: 'verifier_current_session', score: 1, winner: 'A' })
    expect(records[2]).toMatchObject({ success: false, criteria: [] })
    expect(records[2]!.score).toBeUndefined()
    expect(parseStatisticsRecords('not json')).toEqual([])
    expect(parseStatisticsRecords('{"version":1}')).toEqual([])
  })
})

describe('sweepThresholds', () => {
  it('applies the mean and per-criterion floors', () => {
    const rows = sweepThresholds(parseStatisticsRecords(statistics), [0.5, 0.65, 0.9])
    expect(rows.find(row => row.threshold === 0.5)).toMatchObject({ accepted: 1, rejectedCriterion: 1, unscored: 1 })
    expect(rows.find(row => row.threshold === 0.65)).toMatchObject({ accepted: 1, rejectedMean: 1, unscored: 1 })
    expect(rows.find(row => row.threshold === 0.9)).toMatchObject({ accepted: 1, rejectedMean: 1, unscored: 1 })
    expect(sweepThresholds([], [0.65])[0]).toMatchObject({ total: 0, accepted: 0 })
  })
})

describe('replayDecisionScores', () => {
  it('re-parses explicit tags and flags drift and unreadable answers', () => {
    const rows = replayDecisionScores([
      { label: 'clean', channel: 'explicit-tag', output: '<score_A> K </score_A>\n<score_B> T </score_B>', score: 9 / 19 },
      { label: 'changed', channel: 'explicit-tag', output: '<score_A> A </score_A>\n<score_B> T </score_B>', score: 0.5 },
      { label: 'broken', channel: 'explicit-tag', output: '<score_A> ZZ </score_A>', score: 0.5 },
      { label: 'distribution', channel: 'top-logprobs', output: '<score_A> A </score_A>', score: 0.83 },
    ])
    expect(rows[0]).toMatchObject({ mode: 'match', reparsed: 9 / 19 })
    expect(rows[1]).toMatchObject({ mode: 'drift', reparsed: 1 })
    expect(rows[2]!.mode).toBe('unreadable')
    expect(rows[3]).toMatchObject({ mode: 'drift', stored: 0.83 })
  })

  it('ignores non-scoring calls and handles progress checkpoints', () => {
    const rows = replayDecisionScores([
      { label: 'progress', channel: 'explicit-tag', output: '<c1> K </c1>\n<c2> T </c2>', score: 1 },
      { label: 'route', channel: 'explicit-tag', output: '{"kind":"none"}' },
    ])
    expect(rows[0]).toMatchObject({ mode: 'match', reparsed: 1 })
    expect(rows[1]!.mode).toBe('not-scored')
  })
})
