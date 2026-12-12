/** Shared Session-panel activity vocabulary for the verifier's host projection and client. */

export const VERIFIER_ACTIVITY_KEY = 'verifierActivity'

export type VerifierActivityStatus = 'running' | 'done' | 'failed' | 'canceled'

export interface VerifierActivityItemView {
  readonly id: string
  readonly toolName: string
  readonly status: VerifierActivityStatus
  readonly startedAt: number
  readonly finishedAt?: number
  readonly turn?: number
}

export interface VerifierActivityView {
  readonly items: readonly VerifierActivityItemView[]
}

export const VERIFIER_ACTIVITY_TOOLS = new Set([
  'verifier_compare',
  'verifier_select',
  'verifier_track',
  'verifier_current_session',
])

/** Whether a host tool name belongs to this plugin's explicit-review surface. */
export function isVerifierActivityTool(name: string): boolean {
  return VERIFIER_ACTIVITY_TOOLS.has(name)
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Most recent explicit verifier tool calls in this Session. */
    verifierActivity: VerifierActivityView
  }
}
