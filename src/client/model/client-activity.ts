/** Session-panel activity for explicit verifier calls, read from the host projection. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-session-projection/types'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionPanelActivityItem } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { VERIFIER_ACTIVITY_KEY, type VerifierActivityItemView, type VerifierActivityView } from '../../activity.ts'
import { dictionaries, detectLanguage, toolLabels } from './client-i18n.ts'

const NO_ITEMS: readonly SessionPanelActivityItem[] = []

/** Project one host activity view into the panel's item vocabulary. */
export function verifierActivityItems(view: VerifierActivityView | undefined, lang: 'zh' | 'en'): readonly SessionPanelActivityItem[] {
  if (view === undefined || view.items.length === 0) return NO_ITEMS
  const labels = toolLabels[lang]
  const t = dictionaries[lang]
  return view.items.map((item: VerifierActivityItemView) => ({
    id: item.id,
    status: item.status,
    text: (labels[item.toolName as keyof typeof labels] ?? item.toolName) + ' · ' + (
      item.status === 'running' ? t['sessionPanel.running']
        : item.status === 'failed' ? t['sessionPanel.status.error']
          : item.status === 'canceled' ? t['sessionPanel.status.warn']
            : t['sessionPanel.status.ok']
    ),
    time: item.finishedAt ?? item.startedAt,
    weight: item.status === 'running' ? 2 : 0,
    details: { title: labels[item.toolName as keyof typeof labels] ?? item.toolName },
  }))
}

/** Register the activity only when the web profile exposes the Session panel service. */
export function registerVerifierActivity(ctx: ClientContext): void {
  ctx.inject(['sessions', 'sessionPanelActivities'], (scope) => {
    scope.effect(() => scope.sessionPanelActivities.register({
      id: 'llm-verifier',
      order: 150,
      title: () => dictionaries[detectLanguage()]['sessionPanel.title'],
      observe: (sessionId: SessionId) => {
        let cachedView: VerifierActivityView | undefined
        let cachedLanguage: 'zh' | 'en' | undefined
        let cached: readonly SessionPanelActivityItem[] = NO_ITEMS
        return {
          getSnapshot: () => {
            const view = scope.sessions.list.getSnapshot().projectionsBySession[sessionId]?.values[VERIFIER_ACTIVITY_KEY]
            const language = detectLanguage()
            if (view !== cachedView || language !== cachedLanguage) {
              cachedView = view
              cachedLanguage = language
              cached = verifierActivityItems(view, language)
            }
            return cached
          },
          subscribe: (listener: () => void) => scope.sessions.list.subscribe(listener),
        }
      },
    }), 'llm-verifier: session activity')
  })
}
