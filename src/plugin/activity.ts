/** Host projection of explicit verifier calls, consumed by the Session activity panel. */

import { z } from 'zod'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import {
  isVerifierActivityTool,
  type VerifierActivityItemView,
  type VerifierActivityView,
} from '../activity.ts'

const MAX_ACTIVITY_ITEMS = 12

const activityItemSchema = z.object({
  id: z.string().min(1),
  toolName: z.string().min(1),
  status: z.enum(['running', 'done', 'failed', 'canceled']),
  startedAt: z.number(),
  finishedAt: z.number().optional(),
  turn: z.number().optional(),
}).strict() as z.ZodType<VerifierActivityItemView>

const activityViewSchema = z.object({ items: z.array(activityItemSchema) }).strict() as z.ZodType<VerifierActivityView>

/** Empty projection state for one Session. */
function emptyActivity(): VerifierActivityView {
  return { items: [] }
}

/** Fold one committed Session event into the activity view. */
export function applyVerifierActivity(state: VerifierActivityView, event: SessionEvent): VerifierActivityView {
  if (event.type === 'tool/call') {
    const data = event.data as { name?: unknown; callId?: unknown; turn?: unknown }
    if (typeof data.name !== 'string' || !isVerifierActivityTool(data.name) || typeof data.callId !== 'string') return state
    const item: VerifierActivityItemView = {
      id: data.callId,
      toolName: data.name,
      status: 'running',
      startedAt: event.time,
      ...(typeof data.turn === 'number' ? { turn: data.turn } : {}),
    }
    return { items: [...state.items.filter(candidate => candidate.id !== item.id), item].slice(-MAX_ACTIVITY_ITEMS) }
  }
  if (event.type === 'tool/result') {
    const message = (event.data as { message?: { callId?: unknown; isError?: boolean } }).message
    if (typeof message?.callId !== 'string') return state
    const status: VerifierActivityItemView['status'] = message.isError === true ? 'failed' : 'done'
    if (!state.items.some(candidate => candidate.id === message.callId)) return state
    return {
      items: state.items.map(candidate => candidate.id === message.callId
        ? { ...candidate, status, finishedAt: event.time }
        : candidate),
    }
  }
  if (event.type === 'turn/end') {
    const turn = (event.data as { turn?: unknown }).turn
    if (typeof turn !== 'number' || !state.items.some(candidate => candidate.status === 'running')) return state
    return {
      items: state.items.map(candidate => candidate.status === 'running'
        && candidate.turn !== undefined && candidate.turn <= turn
        ? { ...candidate, status: 'canceled', finishedAt: event.time }
        : candidate),
    }
  }
  return state
}

/** Projection definition registered on `ctx.sessionProjections` when the host provides it. */
export const verifierActivityProjection = {
  key: 'verifierActivity',
  stateVersion: 1,
  stateSchema: activityViewSchema,
  init: emptyActivity,
  apply: applyVerifierActivity,
  wire: { viewSchema: activityViewSchema, view: (state: VerifierActivityView) => state },
} satisfies ProjectionDefinition<'verifierActivity', VerifierActivityView>
