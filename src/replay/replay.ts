import { extractScore } from '../scoring/core.ts'

/** One persisted invocation, reduced to the fields an acceptance decision depends on. */
export interface ReplayInvocation {
  toolName: string
  startedAt: number
  success: boolean
  /** Model calls the invocation actually completed (stats.calls). */
  calls: number
  score?: number
  baselineScore?: number
  winner?: 'A' | 'B' | 'tie'
  outcome?: string
  criteria: Array<{ id: string; score: number }>
}

function numberAt(row: Record<string, unknown>, key: string): number | undefined {
  const value = row[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Read one topic's statistics file into the records a threshold sweep can replay.
 *
 * Loose on purpose: a record written by an older or newer plugin must not abort the replay.
 * Records that carry no verdict come back with no score and are reported as unscored.
 * @param text - raw `verifier/statistics-v1.json`.
 * @returns The parsed invocations; an unreadable document yields an empty list.
 */
export function parseStatisticsRecords(text: string): ReplayInvocation[] {
  let document: unknown
  try { document = JSON.parse(text) } catch { return [] }
  const records = typeof document === 'object' && document !== null ? (document as { records?: unknown }).records : undefined
  if (!Array.isArray(records)) return []
  const out: ReplayInvocation[] = []
  for (const entry of records) {
    if (typeof entry !== 'object' || entry === null) continue
    const row = entry as Record<string, unknown>
    const verdict = typeof row.verdict === 'object' && row.verdict !== null ? row.verdict as Record<string, unknown> : {}
    const criteria: Array<{ id: string; score: number }> = []
    for (const item of Array.isArray(verdict.criteria) ? verdict.criteria : []) {
      if (typeof item !== 'object' || item === null) continue
      const criterion = item as Record<string, unknown>
      if (typeof criterion.id !== 'string') continue
      const score = numberAt(criterion, 'score')
      if (score !== undefined) criteria.push({ id: criterion.id, score })
    }
    const stats = typeof row.stats === 'object' && row.stats !== null ? row.stats as Record<string, unknown> : {}
    out.push({
      toolName: typeof row.toolName === 'string' ? row.toolName : '',
      startedAt: numberAt(row, 'startedAt') ?? 0,
      success: row.success === true,
      calls: numberAt(stats, 'calls') ?? 0,
      criteria,
      ...(numberAt(verdict, 'score') !== undefined ? { score: numberAt(verdict, 'score') } : {}),
      ...(numberAt(verdict, 'baselineScore') !== undefined ? { baselineScore: numberAt(verdict, 'baselineScore') } : {}),
      ...(verdict.winner === 'A' || verdict.winner === 'B' || verdict.winner === 'tie' ? { winner: verdict.winner } : {}),
      ...(typeof verdict.outcome === 'string' && verdict.outcome ? { outcome: verdict.outcome } : {}),
    })
  }
  return out
}

/** Why a recorded acceptance failed at one threshold, so a sweep shows WHAT the threshold decides. */
export interface ThresholdRow {
  threshold: number
  total: number
  accepted: number
  rejectedVerdict: number
  rejectedMean: number
  rejectedCriterion: number
  unscored: number
}

/** Apply the explicit acceptance rule: winner A, mean above threshold, every criterion above it. */
function accepted(record: ReplayInvocation, threshold: number): boolean {
  if (record.winner !== 'A' || record.score === undefined) return false
  if (record.score < threshold) return false
  return record.criteria.every(criterion => criterion.score >= threshold)
}

/**
 * Re-score every recorded session acceptance at each threshold with the explicit acceptance rule.
 * The stored verdict already carries everything the tool returned, so a sweep costs no model calls.
 * @param invocations - records from {@link parseStatisticsRecords}.
 * @param thresholds - thresholds to test, typically 0.5..0.9.
 * @returns One row per threshold, in the given order.
 */
export function sweepThresholds(invocations: readonly ReplayInvocation[], thresholds: readonly number[]): ThresholdRow[] {
  const gateRecords = invocations.filter(record => record.toolName === 'verifier_current_session')
  return thresholds.map(threshold => {
    const row: ThresholdRow = { threshold, total: gateRecords.length, accepted: 0, rejectedVerdict: 0, rejectedMean: 0, rejectedCriterion: 0, unscored: 0 }
    for (const record of gateRecords) {
      if (record.score === undefined || record.winner === undefined) { row.unscored += 1; continue }
      if (accepted(record, threshold)) { row.accepted += 1; continue }
      if (record.winner !== 'A') row.rejectedVerdict += 1
      else if (record.score < threshold) row.rejectedMean += 1
      else row.rejectedCriterion += 1
    }
    return row
  })
}

/** One captured judge call re-parsed through the current scorer. */
export interface DecisionReplayRow {
  label: string
  channel: string
  stored?: number
  reparsed?: number
  mode: 'match' | 'drift' | 'unreadable' | 'not-scored'
}

/** Re-parse captured judge answers with the current score parser. */
export function replayDecisionScores(calls: ReadonlyArray<{ label: string; channel: string; output: string; score?: number }>): DecisionReplayRow[] {
  return calls.map(call => {
    const completion = { text: call.output, tokens: [], positions: [] }
    const progressTags = [...call.output.matchAll(/<c(\d+)>/gu)].map(match => '<c' + match[1] + '>')
    const tagged = call.output.includes('<score_A>') || progressTags.length > 0
    let reparsed: number | undefined
    if (tagged) {
      try {
        reparsed = call.output.includes('<score_A>')
          ? extractScore(completion, '<score_A>')
          : 1 - extractScore(completion, progressTags[progressTags.length - 1]!)
      } catch { reparsed = undefined }
    }
    const head = { label: call.label, channel: call.channel, ...(call.score !== undefined ? { stored: call.score } : {}) }
    if (!tagged) return { ...head, mode: 'not-scored' as const }
    if (reparsed === undefined) return { ...head, mode: 'unreadable' as const }
    return { ...head, reparsed, mode: call.score !== undefined && Math.abs(call.score - reparsed) < 1e-9 ? 'match' as const : 'drift' as const }
  })
}
