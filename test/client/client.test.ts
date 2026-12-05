import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { zh, en, toolLabels, tFormat, detectLanguage, compact, dateTime } from '../../src/client/model/client-i18n.ts'
import {
  resolveCacheDirOnSave,
  sameSettingValue,
  sectionForSave,
  isVerdictFailed,
  formatPercentage,
  formatVerdictDetails,
  type VerdictSummary,
} from '../../src/client/model/client-i18n.ts'
import {
  type ExtraJudgeDraft,
  MAX_EXTRA_JUDGES,
  normalizeExtraJudges,
  judgeIdentity,
  judgeConflict,
  addExtraJudge,
  removeExtraJudge,
  serializeExtraJudges,
} from '../../src/client/model/client-judges.ts'

describe('client i18n dictionaries', () => {
  it('has identical keys for zh and en dictionaries', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
    expect(Object.keys(zh).length).toBeGreaterThan(30)
  })

  it('contains non-empty strings for all dictionary entries', () => {
    for (const [key, value] of Object.entries(zh)) expect(value.trim().length, 'zh ' + key).toBeGreaterThan(0)
    for (const [key, value] of Object.entries(en)) expect(value.trim().length, 'en ' + key).toBeGreaterThan(0)
  })

  it('covers the retained verifier tools in both languages', () => {
    for (const tool of ['verifier_compare', 'verifier_select', 'verifier_track', 'verifier_current_session']) {
      expect(toolLabels.zh[tool]?.trim().length, tool).toBeGreaterThan(0)
      expect(toolLabels.en[tool]?.trim().length, tool).toBeGreaterThan(0)
    }
  })
})

describe('client i18n helper functions', () => {
  it('interpolates parameters', () => {
    expect(tFormat('Updated {time} · {count} items', { time: '12:00', count: 5 })).toBe('Updated 12:00 · 5 items')
    expect(tFormat('No placeholders')).toBe('No placeholders')
  })

  it('detects the document language and falls back to English', () => {
    if (typeof document !== 'undefined') {
      const original = document.documentElement.lang
      try {
        document.documentElement.lang = 'zh-CN'
        expect(detectLanguage()).toBe('zh')
        document.documentElement.lang = 'en-US'
        expect(detectLanguage()).toBe('en')
        document.documentElement.lang = 'ja'
        expect(detectLanguage()).toBe('en')
      } finally { document.documentElement.lang = original }
    } else {
      expect(detectLanguage()).toBe('en')
    }
  })

  it('formats compact numbers and timestamps', () => {
    expect(compact(12345, 'zh')).toBe('1.2万')
    expect(compact(12345, 'en')).toBe('12.3K')
    expect(dateTime(new Date('2026-08-31T14:30:00Z').getTime(), 'zh')).toBeTruthy()
    expect(dateTime(new Date('2026-08-31T14:30:00Z').getTime(), 'en')).toBeTruthy()
  })
})

describe('extra judge helpers', () => {
  it('normalizes, caps, trims and drops incomplete entries', () => {
    expect(normalizeExtraJudges(undefined)).toEqual([])
    expect(normalizeExtraJudges([null, 42, {}, { provider: 'p' }, { provider: 'p', model: '  ' }])).toEqual([])
    const result = normalizeExtraJudges([
      { provider: '  openai  ', model: '  gpt-4o  ', reasoningEffort: '   ', label: '' },
      { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: ' high ', label: ' Backup Judge ' },
    ])
    expect(result).toEqual([
      { provider: 'openai', model: 'gpt-4o' },
      { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: 'high', label: 'Backup Judge' },
    ])
    expect(normalizeExtraJudges(Array.from({ length: 6 }, (_, i) => ({ provider: 'p' + i, model: 'm' + i })))).toHaveLength(MAX_EXTRA_JUDGES)
  })

  it('identifies duplicates against the primary judge and earlier extras', () => {
    const primary = { provider: 'openai', model: 'gpt-4o' }
    expect(judgeIdentity('  deepseek ', ' deepseek-reasoner ')).toBe('deepseek/deepseek-reasoner')
    expect(judgeConflict(primary, [{ provider: 'openai', model: 'gpt-4o' }])).toEqual({ index: 0, duplicateOf: 'primary' })
    expect(judgeConflict(primary, [
      { provider: 'deepseek', model: 'deepseek-chat' },
      { provider: 'anthropic', model: 'claude' },
      { provider: 'deepseek', model: 'deepseek-chat' },
    ])).toEqual({ index: 2, duplicateOf: 0 })
    expect(judgeConflict(primary, [])).toBeUndefined()
  })

  it('adds, removes, and serializes only complete judges', () => {
    const initial: ExtraJudgeDraft[] = [{ provider: 'p1', model: 'm1' }]
    expect(addExtraJudge(initial, { provider: ' p2 ', model: ' m2 ', reasoningEffort: ' medium ' })[1])
      .toEqual({ provider: 'p2', model: 'm2', reasoningEffort: 'medium' })
    expect(addExtraJudge(Array.from({ length: MAX_EXTRA_JUDGES }, (_, i) => ({ provider: 'p' + i, model: 'm' })), { provider: 'x', model: 'y' })).toHaveLength(MAX_EXTRA_JUDGES)
    expect(removeExtraJudge(initial, -1)).toEqual(initial)
    expect(removeExtraJudge([...initial, { provider: 'p2', model: 'm2' }], 1)).toEqual(initial)
    expect(serializeExtraJudges([{ provider: ' deepseek ', model: ' chat ', reasoningEffort: '', label: ' ' }]))
      .toEqual([{ provider: 'deepseek', model: 'chat' }])
  })
})

describe('resolveCacheDirOnSave rule', () => {
  it('trims a non-empty draft and keeps the previous value when empty', () => {
    expect(resolveCacheDirOnSave('  custom-cache  ', 'verifier')).toBe('custom-cache')
    expect(resolveCacheDirOnSave('', 'verifier')).toBe('verifier')
    expect(resolveCacheDirOnSave('   ', 'my-saved-cache')).toBe('my-saved-cache')
    expect(resolveCacheDirOnSave(undefined, undefined)).toBeUndefined()
  })
})

describe('sameSettingValue', () => {
  it('ignores object key order but not array order or absent-vs-null', () => {
    expect(sameSettingValue({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true)
    expect(sameSettingValue([1, 2], [2, 1])).toBe(false)
    expect(sameSettingValue(null, undefined)).toBe(false)
    expect(sameSettingValue(0, false)).toBe(false)
  })
})

describe('settings save layer', () => {
  const BASE = { enabled: true, acceptanceThreshold: 0.65, evidenceMaxItemChars: 20000, extraJudges: [] as unknown[] }

  it('drops values that only repeat the base composition', () => {
    expect(sectionForSave({}, { enabled: true, acceptanceThreshold: 0.65, extraJudges: [] }, BASE)).toEqual({})
  })

  it('keeps a value that differs from the base and prunes a stale stored copy', () => {
    expect(sectionForSave({}, { enabled: true, acceptanceThreshold: 0.8 }, BASE)).toEqual({ acceptanceThreshold: 0.8 })
    const stored = { enabled: true, evidenceMaxItemChars: 12000 }
    expect(sectionForSave(stored, { enabled: true, evidenceMaxItemChars: 12000 }, BASE)).toEqual({ evidenceMaxItemChars: 12000 })
  })

  it('supports both replace and merge write modes', () => {
    const stored = { acceptanceThreshold: 0.9, enabled: false }
    const draft = { acceptanceThreshold: 0.65, enabled: false }
    expect(sectionForSave(stored, draft, BASE)).toEqual({ enabled: false })
    expect(sectionForSave(stored, draft, BASE, { reInheritBase: false })).toEqual({ enabled: false, acceptanceThreshold: 0.65 })
  })

  it('keeps unknown user keys, clears undefined overrides, and writes everything without a base', () => {
    expect(sectionForSave({ futureKey: 'keep-me' }, { enabled: true }, BASE)).toEqual({ futureKey: 'keep-me' })
    expect(sectionForSave({}, { reasoningEffort: undefined, acceptanceThreshold: 0.7 }, BASE)).toEqual({ acceptanceThreshold: 0.7 })
    expect(sectionForSave({}, { enabled: true, acceptanceThreshold: 0.65 }, undefined)).toEqual({ enabled: true, acceptanceThreshold: 0.65 })
    expect(sectionForSave({ label: 'old', criteriaFile: 'old.md' }, { label: undefined, criteriaFile: undefined }, BASE)).toEqual({})
  })
})

describe('verdict dashboard helpers', () => {
  it('formats percentages and identifies failures', () => {
    expect(formatPercentage(0.854)).toBe('85.4%')
    expect(formatPercentage(Number.NaN)).toBe('--')
    expect(isVerdictFailed(undefined, false)).toBe(true)
    expect(isVerdictFailed({ outcome: 'passed' }, true)).toBe(false)
    expect(isVerdictFailed({ outcome: 'below-threshold' }, true)).toBe(true)
  })

  it('formats a final verdict with score, threshold, criteria and winner', () => {
    const verdict: VerdictSummary = {
      phase: 'final', outcome: 'below-threshold', score: 0.6667, threshold: 0.65, winner: 'A',
      criteria: [{ id: 'specification', score: 1 }, { id: 'error_signals', score: 0 }],
    }
    const details = formatVerdictDetails(verdict, zh)
    expect(details.outcomeText).toBe('未达标')
    expect(details.scoreText).toContain('66.7%')
    expect(details.criteriaText).toContain('specification 100.0%')
    expect(details.winnerText).toBe('胜方 A')
    expect(details.isFailed).toBe(true)
  })

  it('renders checkpoint progression and falls back to unknown phases', () => {
    expect(formatVerdictDetails({ outcome: 'below-threshold', score: 0.5, scores: [0, 0.5] }, en).checkpointsText)
      .toContain('0.0% → 50.0%')
    const unknown = formatVerdictDetails({ phase: 'custom_phase', outcome: 'custom_outcome' }, zh)
    expect(unknown.phaseText).toBe('custom_phase')
    expect(unknown.outcomeText).toBe('custom_outcome')
  })
})

const DESIGN_TOKENS: ReadonlySet<string> = new Set([
  '--dsw-alias-bg-mask-2',
  '--dsw-alias-bg-module-platform',
  '--dsw-alias-bg-multi-select',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-border-l3',
  '--dsw-alias-interactive-bg-hover',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary',
  '--dsw-alias-link',
  '--dsw-alias-markdown-code-block',
  '--dsw-alias-state-business-primary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-label',
  '--dsw-alias-state-warn-primary',
  '--dsw-alias-state-warn-tertiary',
  '--dsw-specific-input-major',
  '--dsw-static-neutral-00',
])

function clientTokenReferences(): { file: string; token: string }[] {
  const dir = fileURLToPath(new URL('../../src', import.meta.url))
  const references: { file: string; token: string }[] = []
  for (const relative of readdirSync(dir, { recursive: true })) {
    if (!/[.]tsx?$/.test(relative)) continue
    const source = readFileSync(join(dir, relative), 'utf8')
    for (const match of source.matchAll(/var\((--dsw-[a-z0-9-]+)/g)) references.push({ file: relative, token: match[1] })
  }
  return references
}

describe('client design tokens', () => {
  it('references only tokens the DSH token sheet defines', () => {
    const references = clientTokenReferences()
    expect(references.length).toBeGreaterThan(10)
    for (const { file, token } of references) expect(DESIGN_TOKENS.has(token), file + ' references ' + token).toBe(true)
  })

  it('keeps the allow-list exact', () => {
    const referenced = new Set(clientTokenReferences().map(reference => reference.token))
    expect([...DESIGN_TOKENS].filter(token => !referenced.has(token))).toEqual([])
  })
})

describe('manual-only settings page source', () => {
  const source = readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')
  const declaration = (name: string): string =>
    new RegExp('const ' + name + ': React\\.CSSProperties = \\{[^}]*\\}').exec(source)?.[0] ?? ''

  it('keeps one shared control box and the retained model picker', () => {
    const control = declaration('controlStyle')
    for (const expected of ["boxSizing: 'border-box'", "width: '100%'", 'height: 36', 'borderRadius: 8', "font: 'inherit'", 'fontSize: 14', "outline: 'none'"]) {
      expect(control, expected).toContain(expected)
    }
    expect(declaration('selectStyle')).toBe("const selectStyle: React.CSSProperties = { ...controlStyle, padding: '0 34px 0 12px' }")
    expect(declaration('inputStyle')).toBe("const inputStyle: React.CSSProperties = { ...controlStyle, padding: '0 12px' }")
    expect(source).toContain("if (field.kind === 'model') return <HostModelSelect")
    expect(source).toContain('useMobile={useMobile}')
    expect(source).toContain('useDocumentPortal={useDocumentPortal}')
  })

  it('renders only the manual settings controls', () => {
    expect((source.match(/<select/g) ?? []).length).toBe(4)
    expect((source.match(/style=\{selectStyle\}/g) ?? []).length).toBe(4)
    expect((source.match(/style=\{inputStyle\}/g) ?? []).length).toBe(2)
    for (const removed of ['autoVerifyMode', 'autoRouteSemantic', 'autoProcessSelection', 'iotThinking', 'renderThinkingRoute', 'settings.profile', 'session.panel', 'conversation.input.model.options', 'conversation.input.dock']) {
      expect(source, removed).not.toContain(removed)
    }
    expect(source).toContain("if (field.select === 'criteriaPreset')")
    expect(source).toContain('renderJudges()')
    expect(source).toContain('renderTabSections(activeTab, draft)')
  })

  it('keeps the adaptive row and autosave behavior', () => {
    expect(declaration('controlCell')).toContain("flex: '0 1 280px'")
    expect(declaration('controlCell')).toContain("justifyContent: 'flex-end'")
    expect(declaration('row')).toContain("flexWrap: 'wrap'")
    expect(source).toContain('saveInFlight')
    expect(source).toContain('persistRef.current(saveVersion.current)')
    expect(source).not.toContain('stickyBar')
    expect(source).toContain('function SlidingSegments')
    expect(source).toContain('@keyframes llm-verifier-page-in')
  })
})

describe('statistics page source', () => {
  const source = readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')

  it('keeps the statistics dashboard and judge probe, without process-cycle panels', () => {
    expect(source).toContain('export function StatisticsPage')
    expect(source).toContain("const payload = { kind: 'probe' }")
    expect(source).toContain("'llm-verifier/statistics'")
    expect(source).toContain("t['probe.button']")
    expect(source).not.toContain('processCycles')
    expect(source).not.toContain('buildProcessCycles')
    expect(source).not.toContain('VerifierActivityChip')
    expect(source).not.toContain('VerifierSessionPanel')
  })
})

describe('manual-only client surface', () => {
  it('deletes the obsolete quick-control, session-panel, activity and process modules', () => {
    for (const relative of [
      'src/client/view/model-menu.tsx',
      'src/client/view/session-panel.tsx',
      'src/client/model/client-session-store.ts',
      'src/client/model/client-settings-store.ts',
      'src/client/model/client-process-cycles.ts',
    ]) expect(existsSync(fileURLToPath(new URL('../../' + relative, import.meta.url))), relative).toBe(false)
  })
})

describe('DSH client slot assembly', () => {
  it('registers only settings, the statistics view, and the right sidebar', async () => {
    vi.resetModules()
    vi.doMock('@deepseek-ai/dsh-client-ui-primitives', () => ({ Button: () => null, IconRefreshOutlineRegular: undefined, IconRefreshOutline16: undefined }))
    vi.doMock('@deepseek-ai/dsh-client-ui-model-selection/client', () => ({ apply: undefined }))
    const clientModule = await import('../../src/client/view/client.tsx')
    const injectedSlots: string[] = []
    const registered: Array<{ name: string; id?: string; key?: string; inject?: () => Record<string, unknown> }> = []
    const modelsCatalog = vi.fn(async () => ({ ok: true, value: { groups: [], failures: [] }, error: { message: '' } }))
    const modelsService = { catalog: modelsCatalog }
    const mockCtx = {
      get: (service: string) => {
        if (service === 'connection') return { rpc: { call: vi.fn() } }
        if (service === 'remote.models') return modelsService
        return undefined
      },
      remote: {
        settings: { describe: vi.fn(), update: vi.fn() },
        get models(): never { throw new Error('cannot get property "remote.models" without inject') },
        session: {},
      },
      effect: vi.fn(),
      on: vi.fn(),
      inject: vi.fn(),
      slots: {
        inject: (name: string, register: () => unknown) => { injectedSlots.push(name); register() },
        register: (descriptor: { name: string; id?: string; key?: string; inject?: () => Record<string, unknown> }) => { registered.push(descriptor); return () => {} },
      },
    }
    clientModule.apply(mockCtx as never)
    expect(injectedSlots.sort()).toEqual([
      'conversation.view',
      'settings.section',
      'settings.section.icon',
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
    ])
    expect(registered).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'settings.section.icon', id: 'llm-verifier' }),
      expect.objectContaining({ name: 'conversation.view', id: 'llm-verifier-statistics' }),
    ]))
    const settingsReg = registered.find(entry => entry.name === 'settings.section' && entry.id === 'llm-verifier')
    const settingsProps = settingsReg?.inject?.() as { remote: unknown; getRemoteService?: (name: 'remote.models' | 'remote.session') => unknown }
    expect(settingsProps?.getRemoteService?.('remote.models')).toBe(modelsService)
    expect(settingsProps?.getRemoteService?.('remote.session')).toBeUndefined()
    const { readHostModelCatalog } = await import('../../src/client/model/client-native-model.ts')
    await expect(readHostModelCatalog(settingsProps.remote as never, settingsProps.getRemoteService)).resolves.toEqual({ groups: [], failures: [] })
    expect(modelsCatalog).toHaveBeenCalledOnce()
    for (const removed of ['conversation.input.dock', 'conversation.session.panel.section', 'conversation.input.model.options', 'conversation.input.model.pane']) {
      expect(injectedSlots).not.toContain(removed)
    }
  })
})
