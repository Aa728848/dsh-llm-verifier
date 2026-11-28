import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { zh, en, toolLabels, tFormat, detectLanguage, compact, dateTime, verifierActivityText } from '../../src/client/model/client-i18n.ts'
import {
  resolveCacheDirOnSave,
  sameSettingValue,
  sectionForSave,
  WORST_CASE_ROUTE_CALLS_PER_JUDGE,
  WORST_CASE_FINAL_CALLS_PER_JUDGE,
  WORST_CASE_TASK_PER_JUDGE,
  WORST_CASE_SESSION_PER_JUDGE,
  WORST_CASE_CRITERIA_PER_COMPARISON,
  worstCaseRouteCallsPerJudge,
  worstCaseFinalCallsPerJudge,
  computeJudgeCount,
  computeWorstCaseBudget,
  evaluateBudgetWarning,
  isVerdictFailed,
  formatPercentage,
  formatVerdictDetails,
  type VerdictSummary,
} from '../../src/client/model/client-i18n.ts'
import {
  FIELDS,
  validateValues,
  valuesFromView,
} from '../../src/client/model/client-fields.ts'
import { IOT_THINKING_MODES } from '../../src/config/config.ts'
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

describe('activity chip copy', () => {
  it('says which half of the process cycle is running and how many candidates there are', () => {
    expect(verifierActivityText({ active: { stage: 'process', phase: 'generating', candidates: 3 } }, zh)).toEqual({ tone: 'busy', text: '正在过程选优：生成 3 份候选…' })
    expect(verifierActivityText({ active: { stage: 'process', phase: 'comparing', candidates: 4 } }, en)).toEqual({ tone: 'busy', text: 'Selecting the best reply: judging 4 candidates…' })
  })

  it('names the routed phase, the decision it promoted to, and how many calls it reserved', () => {
    expect(verifierActivityText({ active: { stage: 'route', phase: 'classifying', expectedCalls: 1 } }, zh)?.text).toBe('正在识别需要独立复核的对象…')
    expect(verifierActivityText({ active: { stage: 'route', phase: 'reviewing', destination: 'compare', expectedCalls: 6 } }, en)?.text).toBe('Comparing the candidate replies (about 6 calls)…')
    expect(verifierActivityText({ active: { stage: 'route', phase: 'reviewing', destination: 'select', expectedCalls: 30 } }, zh)?.text).toBe('正在为多个候选排名（约 30 次调用）…')
    expect(verifierActivityText({ active: { stage: 'route', phase: 'reviewing', destination: 'track', expectedCalls: 9 } }, en)?.text).toBe('Reviewing task progress (about 9 calls)…')
    // A reviewing cycle without a known destination is a comparison, not a silent row.
    expect(verifierActivityText({ active: { stage: 'route', phase: 'reviewing' } }, zh)?.text).toBe('正在比较候选方案（约 1 次调用）…')
  })

  it('announces the final gate and its outcome, including the pass that says nothing in chat', () => {
    expect(verifierActivityText({ active: { stage: 'final', phase: 'accepting', expectedCalls: 12 } }, en)).toEqual({ tone: 'busy', text: 'Running the final acceptance (about 12 calls)…' })
    expect(verifierActivityText({ settled: { stage: 'final', outcome: 'accepted' } }, zh)).toEqual({ tone: 'ok', text: '最终验收通过' })
    expect(verifierActivityText({ settled: { stage: 'final', outcome: 'rejected' } }, en)?.tone).toBe('error')
    expect(verifierActivityText({ settled: { stage: 'final', outcome: 'unknown-to-this-build' } }, zh)).toBeNull()
  })

  it('shows the auxiliary-thinking bypass while it holds a block, and yields to a real cycle', () => {
    // The bypass withholds a reasoning block's text until it is relayed, so the chip is the only
    // sign of life the chat has while it runs (D15).
    expect(verifierActivityText({ thinking: { startedAt: 1 } }, zh)).toEqual({ tone: 'busy', text: '辅助思考中…' })
    expect(verifierActivityText({ thinking: {} }, en)).toEqual({ tone: 'busy', text: 'Auxiliary thinking…' })
    // A running cycle describes more than the bypass does, so it wins.
    expect(verifierActivityText({ active: { stage: 'final', phase: 'accepting', expectedCalls: 2 }, thinking: { startedAt: 1 } }, zh)?.text).toBe('正在最终验收（约 2 次调用）…')
    // The bypass is happening NOW, a settled line describes something that already finished, and the
    // two overlap for as long as the settled record lives.
    expect(verifierActivityText({ settled: { stage: 'final', outcome: 'accepted' }, thinking: { startedAt: 1 } }, zh)?.text).toBe('辅助思考中…')
    // Nothing held, nothing said: an idle view must not grow a row.
    expect(verifierActivityText({}, zh)).toBeNull()
    expect(verifierActivityText({ thinking: null } as never, en)).toBeNull()
  })

  it('treats an unknown phase as work in progress and a broken count as the minimum', () => {
    // A newer host describing a phase or a stage this build does not know must still show that
    // something is running, not disappear.
    expect(verifierActivityText({ active: { phase: 'verifying', candidates: Number.NaN } }, en)?.text).toBe('Selecting the best reply: generating 2 candidates…')
    expect(verifierActivityText({ active: { stage: 'route', phase: 'something-new' } }, en)?.text).toBe('Identifying what needs independent review…')
    expect(verifierActivityText({ active: { stage: 'final', phase: 'accepting', expectedCalls: Number.NaN } }, en)?.text).toBe('Running the final acceptance (about 1 calls)…')
  })

  it('maps the settled process outcome onto a tone, and says nothing when there is nothing', () => {
    expect(verifierActivityText({ settled: { stage: 'process', outcome: 'replaced' } }, zh)).toEqual({ tone: 'ok', text: zh['process.replaced'] })
    expect(verifierActivityText({ settled: { outcome: 'same' } }, en)).toEqual({ tone: 'ok', text: en['process.same'] })
    expect(verifierActivityText({ settled: { outcome: 'failed' } }, zh)?.tone).toBe('error')
    expect(verifierActivityText({ settled: { outcome: 'unknown-to-this-build' } }, zh)).toBeNull()
    expect(verifierActivityText(null, zh)).toBeNull()
    expect(verifierActivityText(undefined, zh)).toBeNull()
    // An active cycle outranks a settled record; the server never sends both, but the mapping decides.
    expect(verifierActivityText({ active: { stage: 'process', phase: 'comparing', candidates: 2 }, settled: { stage: 'final', outcome: 'accepted' } }, en)?.tone).toBe('busy')
  })
})

describe('client i18n dictionaries', () => {
  it('has identical keys for zh and en dictionaries', () => {
    const zhKeys = Object.keys(zh).sort()
    const enKeys = Object.keys(en).sort()
    expect(zhKeys).toEqual(enKeys)
    expect(zhKeys.length).toBeGreaterThan(30)
  })

  it('contains non-empty strings for all dictionary entries', () => {
    for (const [key, value] of Object.entries(zh)) {
      expect(typeof value, `zh key ${key}`).toBe('string')
      expect(value.trim().length, `zh key ${key}`).toBeGreaterThan(0)
    }
    for (const [key, value] of Object.entries(en)) {
      expect(typeof value, `en key ${key}`).toBe('string')
      expect(value.trim().length, `en key ${key}`).toBeGreaterThan(0)
    }
  })

  it('keeps the IoT settings copy complete in both dictionaries', () => {
    // The four levels plus the row's own title and help, present and non-empty in BOTH languages.
    // 'I18nDict = typeof zh' already makes a missing English key a compile error; this keeps the
    // level list from drifting away from 'IOT_THINKING_MODES'.
    const keys = ['title', 'help', 'off', 'compact', 'balanced', 'full'] as const
    for (const suffix of keys) {
      const key = ('field.iotThinking.' + suffix) as keyof typeof zh
      expect(zh[key], 'zh ' + key).toBeTruthy()
      expect(en[key], 'en ' + key).toBeTruthy()
      expect(en[key].trim().length, 'en ' + key).toBeGreaterThan(0)
    }
    // DeepSeek main Agent only, one auxiliary call per block, provider-specific rewrite models,
    // and NOT a judge. The removed slash command must not reappear in visible copy.
    for (const copy of [zh['field.iotThinking.help'], en['field.iotThinking.help']]) {
      expect(copy).not.toContain('/iot')
      expect(copy).toMatch(/供应商|provider/u)
      expect(copy).toMatch(/Agent/u)
      expect(copy).toMatch(/推理块|reasoning block/u)
      expect(copy).toMatch(/评分|scor/u)
    }
    expect(zh['field.iotThinking.help']).toContain('主 Agent')
    expect(en['field.iotThinking.help']).toContain('main Agent')
    // The collapsed routing header must mention the level, and visible copy uses Auxiliary Thinking, not IoT.
    expect(zh['settings.summary.routing']).toContain('{iot}')
    expect(en['settings.summary.routing']).toContain('{iot}')
    expect(zh['settings.summary.routing']).toContain('辅助思考')
    expect(en['settings.summary.routing']).toContain('Auxiliary thinking')
    expect(zh['settings.summary.routing']).not.toContain('IoT')
    expect(en['settings.summary.routing']).not.toContain('IoT')
    expect(zh['field.iotThinkingTargets.title']).toBe('生效线路与逐条覆盖')
  })

  it('covers all core verifier tools in toolLabels for both zh and en', () => {
    const expectedTools = [
      'verifier_route_classify',
      'verifier_compare',
      'verifier_select',
      'verifier_track',
      'verifier_current_session',
    ]

    for (const tool of expectedTools) {
      expect(toolLabels.zh[tool], `zh label for ${tool}`).toBeDefined()
      expect(toolLabels.zh[tool]!.trim().length).toBeGreaterThan(0)
      expect(toolLabels.en[tool], `en label for ${tool}`).toBeDefined()
      expect(toolLabels.en[tool]!.trim().length).toBeGreaterThan(0)
    }
  })
})

/**
 * The IoT level control on the settings page.
 *
 * The page itself cannot be rendered in this suite — the client bundle needs the host UI packages and
 * a DOM — so the split is: everything that is pure DATA is executed here (the four segment labels, and
 * that each of them lands in a draft the page accepts), and the rendering WIRING is pinned as source,
 * the same way every other control in this file is pinned. A missing branch, a fifth level without a
 * label, or a native select sneaking in all fail below.
 */
describe('client IoT level control', () => {
  const read = (): string => readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')

  it('labels all four levels in both languages, from the one mode vocabulary', () => {
    // The list the controller validates /iot against IS the list the page renders.
    expect(IOT_THINKING_MODES).toEqual(['off', 'compact', 'balanced', 'full'])
    for (const dictionary of [zh, en]) {
      const labels = IOT_THINKING_MODES.map(mode => dictionary[('field.iotThinking.' + mode) as keyof typeof zh])
      for (const mode of IOT_THINKING_MODES) {
        expect(dictionary[('field.iotThinking.' + mode) as keyof typeof zh], mode).toBeTruthy()
      }
      // Four visible, distinguishable words: a copy-paste that left two levels sharing a label would
      // make the control unusable without ever failing a type check.
      expect(new Set(labels).size).toBe(IOT_THINKING_MODES.length)
    }
    // English and Chinese must actually differ, or one language was never translated.
    expect(IOT_THINKING_MODES.map(mode => zh[('field.iotThinking.' + mode) as keyof typeof zh]))
      .not.toEqual(IOT_THINKING_MODES.map(mode => en[('field.iotThinking.' + mode) as keyof typeof en]))
  })

  it('lands every level in a draft the page keeps and accepts', () => {
    // What picking a segment does: writes that value into the draft. Anything the page would silently
    // degrade (or refuse to save) is unusable as a segment, so each level is round-tripped through the
    // page's own normalization and validation.
    for (const mode of IOT_THINKING_MODES) {
      const draft = { ...valuesFromView({}), iotThinking: mode }
      expect(valuesFromView({ iotThinking: mode }).iotThinking, mode).toBe(mode)
      expect(draft.iotThinking, mode).toBe(mode)
      expect(validateValues(draft).filter(issue => issue.key === 'iotThinking'), mode).toEqual([])
    }
    // An unknown saved value still degrades to the closed path instead of leaking into the control.
    expect(valuesFromView({ iotThinking: 'aggressive' }).iotThinking).toBe('off')
    // The row exists in the registry, so renderSelect is actually reached with this source.
    const field = FIELDS.find(entry => entry.key === 'iotThinking')
    expect(field?.kind).toBe('select')
    expect(field?.select).toBe('iotThinking')
  })

  it('renders the level as the shared segmented control, wired to the draft', () => {
    const source = read()
    // The branch sits next to the other two segmented enums and uses the same control.
    expect(source).toContain("if (field.select === 'iotThinking') return renderSegment(")
    expect(source).toContain("iotThinkingSegments(t), draft.iotThinking, value => patch('iotThinking', value)")
    // The labels come from the mode list, never from a second literal copy of it.
    expect(source).toContain('export function iotThinkingSegments(t: I18nDict)')
    expect(source).toContain('IOT_THINKING_MODES.map(id => ({ value: id, label:')
    // A segmented control must not become a native select: the existing count stays at 12.
    expect(source.match(/<select/g)?.length).toBe(12)
  })
})

describe('client i18n helper functions', () => {
  it('tFormat interpolates parameters correctly', () => {
    const template = 'Updated at {time} · Found {count} items for {days} days'
    expect(tFormat(template, { time: '12:00', count: 5, days: 30 })).toBe('Updated at 12:00 · Found 5 items for 30 days')
    expect(tFormat('No placeholders', {})).toBe('No placeholders')
    expect(tFormat('No placeholders')).toBe('No placeholders')
  })

  it('detectLanguage respects document.documentElement.lang', () => {
    // In node/vitest environment where document is not defined by default or mocked
    if (typeof document !== 'undefined') {
      const originalLang = document.documentElement.lang
      try {
        document.documentElement.lang = 'zh-CN'
        expect(detectLanguage()).toBe('zh')
        document.documentElement.lang = 'zh'
        expect(detectLanguage()).toBe('zh')
        document.documentElement.lang = 'zh-TW'
        expect(detectLanguage()).toBe('zh')
        document.documentElement.lang = 'en'
        expect(detectLanguage()).toBe('en')
        document.documentElement.lang = 'en-US'
        expect(detectLanguage()).toBe('en')
        document.documentElement.lang = 'ja'
        expect(detectLanguage()).toBe('en')
        document.documentElement.lang = ''
        expect(detectLanguage()).toBe('en')
      } finally {
        document.documentElement.lang = originalLang
      }
    } else {
      expect(detectLanguage()).toBe('en')
    }
  })

  it('formats compact numbers localized by language', () => {
    expect(compact(500, 'zh')).toBe('500')
    expect(compact(500, 'en')).toBe('500')
    expect(compact(12345, 'zh')).toBe('1.2万')
    expect(compact(12345, 'en')).toBe('12.3K')
  })

  it('formats dateTime correctly for both languages', () => {
    const timestamp = new Date('2026-08-31T14:30:00Z').getTime()
    const formattedZh = dateTime(timestamp, 'zh')
    const formattedEn = dateTime(timestamp, 'en')
    expect(formattedZh).toBeTruthy()
    expect(formattedEn).toBeTruthy()
  })
})

describe('client-judges helpers', () => {
  describe('normalizeExtraJudges', () => {
    it('returns empty array for absent, null, or garbage input', () => {
      expect(normalizeExtraJudges(undefined)).toEqual([])
      expect(normalizeExtraJudges(null)).toEqual([])
      expect(normalizeExtraJudges('garbage')).toEqual([])
      expect(normalizeExtraJudges(123)).toEqual([])
      expect(normalizeExtraJudges({})).toEqual([])
      expect(normalizeExtraJudges([null, undefined, 42, 'string', true, {}])).toEqual([])
      expect(normalizeExtraJudges([{ provider: 'only-provider' }])).toEqual([])
      expect(normalizeExtraJudges([{ model: 'only-model' }])).toEqual([])
      expect(normalizeExtraJudges([{ provider: '', model: 'm' }])).toEqual([])
      expect(normalizeExtraJudges([{ provider: 'p', model: '  ' }])).toEqual([])
      expect(normalizeExtraJudges([{ provider: 123, model: 'm' }])).toEqual([])
      expect(normalizeExtraJudges([{ provider: 'p', model: {} }])).toEqual([])
    })

    it('caps entries at MAX_EXTRA_JUDGES (4)', () => {
      const input = [
        { provider: 'p1', model: 'm1' },
        { provider: 'p2', model: 'm2' },
        { provider: 'p3', model: 'm3' },
        { provider: 'p4', model: 'm4' },
        { provider: 'p5', model: 'm5' },
        { provider: 'p6', model: 'm6' },
      ]
      const result = normalizeExtraJudges(input)
      expect(result).toHaveLength(MAX_EXTRA_JUDGES)
      expect(result.map(j => j.provider)).toEqual(['p1', 'p2', 'p3', 'p4'])
    })

    it('trims strings and omits empty or non-string optional fields', () => {
      const input = [
        {
          provider: '  openai  ',
          model: '  gpt-4o  ',
          reasoningEffort: '   ',
          label: '',
        },
        {
          provider: 'deepseek',
          model: 'deepseek-chat',
          reasoningEffort: ' high ',
          label: ' Backup Judge ',
        },
        {
          provider: 'anthropic',
          model: 'claude-3-5-sonnet',
          reasoningEffort: 123,
          label: null,
        },
      ]
      const result = normalizeExtraJudges(input)
      expect(result).toHaveLength(3)

      expect(result[0]).toEqual({
        provider: 'openai',
        model: 'gpt-4o',
      })
      expect('reasoningEffort' in result[0]).toBe(false)
      expect('label' in result[0]).toBe(false)

      expect(result[1]).toEqual({
        provider: 'deepseek',
        model: 'deepseek-chat',
        reasoningEffort: 'high',
        label: 'Backup Judge',
      })

      expect(result[2]).toEqual({
        provider: 'anthropic',
        model: 'claude-3-5-sonnet',
      })
      expect('reasoningEffort' in result[2]).toBe(false)
      expect('label' in result[2]).toBe(false)
    })
  })

  describe('judgeIdentity', () => {
    it('formats provider and model identity, trimming whitespace', () => {
      expect(judgeIdentity('openai', 'gpt-4o')).toBe('openai/gpt-4o')
      expect(judgeIdentity('  deepseek ', ' deepseek-reasoner ')).toBe('deepseek/deepseek-reasoner')
    })
  })

  describe('judgeConflict', () => {
    const primary = { provider: 'openai', model: 'gpt-4o' }

    it('detects duplicate of primary judge at index 0', () => {
      const judges: ExtraJudgeDraft[] = [
        { provider: 'openai', model: 'gpt-4o' },
      ]
      expect(judgeConflict(primary, judges)).toEqual({ index: 0, duplicateOf: 'primary' })
    })

    it('detects duplicate of primary judge with untrimmed strings', () => {
      const judges: ExtraJudgeDraft[] = [
        { provider: 'deepseek', model: 'deepseek-chat' },
        { provider: '  openai ', model: ' gpt-4o  ' },
      ]
      expect(judgeConflict(primary, judges)).toEqual({ index: 1, duplicateOf: 'primary' })
    })

    it('detects duplicate among extra judges (first duplicate wins)', () => {
      const judges: ExtraJudgeDraft[] = [
        { provider: 'deepseek', model: 'deepseek-chat' },
        { provider: 'anthropic', model: 'claude-3-5-sonnet' },
        { provider: 'deepseek', model: 'deepseek-chat' },
      ]
      expect(judgeConflict(primary, judges)).toEqual({ index: 2, duplicateOf: 0 })
    })

    it('prioritizes primary duplicate over subsequent duplicate', () => {
      const judges: ExtraJudgeDraft[] = [
        { provider: 'openai', model: 'gpt-4o' },
        { provider: 'openai', model: 'gpt-4o' },
      ]
      expect(judgeConflict(primary, judges)).toEqual({ index: 0, duplicateOf: 'primary' })
    })

    it('returns undefined when there are no duplicates', () => {
      const judges: ExtraJudgeDraft[] = [
        { provider: 'deepseek', model: 'deepseek-chat' },
        { provider: 'anthropic', model: 'claude-3-5-sonnet' },
      ]
      expect(judgeConflict(primary, judges)).toBeUndefined()
      expect(judgeConflict(primary, [])).toBeUndefined()
    })
  })

  describe('addExtraJudge and removeExtraJudge', () => {
    it('adds a judge when below cap', () => {
      const initial: ExtraJudgeDraft[] = [{ provider: 'p1', model: 'm1' }]
      const next = addExtraJudge(initial, { provider: ' p2 ', model: ' m2 ', reasoningEffort: ' medium ' })
      expect(next).toHaveLength(2)
      expect(next[1]).toEqual({ provider: 'p2', model: 'm2', reasoningEffort: 'medium' })
    })

    it('is a no-op when adding past MAX_EXTRA_JUDGES (4)', () => {
      const initial: ExtraJudgeDraft[] = [
        { provider: 'p1', model: 'm1' },
        { provider: 'p2', model: 'm2' },
        { provider: 'p3', model: 'm3' },
        { provider: 'p4', model: 'm4' },
      ]
      const next = addExtraJudge(initial, { provider: 'p5', model: 'm5' })
      expect(next).toHaveLength(MAX_EXTRA_JUDGES)
      expect(next).toEqual(initial)
    })

    it('removes judge by index', () => {
      const initial: ExtraJudgeDraft[] = [
        { provider: 'p1', model: 'm1' },
        { provider: 'p2', model: 'm2' },
        { provider: 'p3', model: 'm3' },
      ]
      const removed = removeExtraJudge(initial, 1)
      expect(removed).toHaveLength(2)
      expect(removed.map(j => j.provider)).toEqual(['p1', 'p3'])
    })

    it('returns copy for invalid remove indices', () => {
      const initial: ExtraJudgeDraft[] = [{ provider: 'p1', model: 'm1' }]
      expect(removeExtraJudge(initial, -1)).toEqual(initial)
      expect(removeExtraJudge(initial, 5)).toEqual(initial)
    })
  })

  describe('serializeExtraJudges', () => {
    it('always includes provider and model, trimming whitespace', () => {
      const input: ExtraJudgeDraft[] = [
        { provider: '  openai ', model: ' gpt-4o ' },
      ]
      expect(serializeExtraJudges(input)).toEqual([
        { provider: 'openai', model: 'gpt-4o' },
      ])
    })

    it('omits empty optional keys and asserts reasoningEffort is not in entry', () => {
      const input: ExtraJudgeDraft[] = [
        { provider: 'deepseek', model: 'deepseek-chat', reasoningEffort: '', label: '' },
        { provider: 'openai', model: 'gpt-4o' },
      ]
      const serialized = serializeExtraJudges(input)
      expect(serialized).toHaveLength(2)

      expect(serialized[0]).toEqual({ provider: 'deepseek', model: 'deepseek-chat' })
      expect('reasoningEffort' in serialized[0]).toBe(false)
      expect('label' in serialized[0]).toBe(false)

      expect(serialized[1]).toEqual({ provider: 'openai', model: 'gpt-4o' })
      expect('reasoningEffort' in serialized[1]).toBe(false)
      expect('label' in serialized[1]).toBe(false)
    })

    it('includes non-empty optional keys and never produces undefined', () => {
      const input: ExtraJudgeDraft[] = [
        {
          provider: 'deepseek',
          model: 'deepseek-chat',
          reasoningEffort: ' high ',
          label: ' Panel 1 ',
        },
      ]
      const serialized = serializeExtraJudges(input)
      expect(serialized[0]).toEqual({
        provider: 'deepseek',
        model: 'deepseek-chat',
        reasoningEffort: 'high',
        label: 'Panel 1',
      })
      for (const val of Object.values(serialized[0])) {
        expect(val).toBeDefined()
        expect(typeof val).toBe('string')
      }
    })

    it('caps serialized output at MAX_EXTRA_JUDGES (4)', () => {
      const input: ExtraJudgeDraft[] = [
        { provider: 'p1', model: 'm1' },
        { provider: 'p2', model: 'm2' },
        { provider: 'p3', model: 'm3' },
        { provider: 'p4', model: 'm4' },
        { provider: 'p5', model: 'm5' },
      ]
      expect(serializeExtraJudges(input)).toHaveLength(MAX_EXTRA_JUDGES)
    })
  })
})

describe('resolveCacheDirOnSave rule', () => {
  it('trims and keeps non-empty draft directory', () => {
    expect(resolveCacheDirOnSave('  custom-cache  ', 'verifier')).toBe('custom-cache')
    expect(resolveCacheDirOnSave('my/topic/cache', 'verifier')).toBe('my/topic/cache')
    expect(resolveCacheDirOnSave('verifier', 'custom')).toBe('verifier')
  })

  it('keeps previously loaded value when draft is empty string, whitespace, or nullish', () => {
    expect(resolveCacheDirOnSave('', 'verifier')).toBe('verifier')
    expect(resolveCacheDirOnSave('   ', 'my-saved-cache')).toBe('my-saved-cache')
    expect(resolveCacheDirOnSave(undefined, 'custom-dir')).toBe('custom-dir')
    expect(resolveCacheDirOnSave(null, 'custom-dir')).toBe('custom-dir')
  })

  it('returns undefined when both draft and previously loaded value are empty or whitespace', () => {
    expect(resolveCacheDirOnSave('', '')).toBeUndefined()
    expect(resolveCacheDirOnSave('   ', '   ')).toBeUndefined()
    expect(resolveCacheDirOnSave(undefined, undefined)).toBeUndefined()
    expect(resolveCacheDirOnSave(null, '')).toBeUndefined()
  })
})

describe('sameSettingValue', () => {
  it('treats a missing key and an explicit undefined as the same value', () => {
    expect(sameSettingValue({ reasoningEffort: undefined }, {})).toBe(true)
    expect(sameSettingValue({}, { reasoningEffort: undefined })).toBe(true)
  })

  it('ignores object key order but not array order', () => {
    expect(sameSettingValue({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 })).toBe(true)
    expect(sameSettingValue([1, 2], [1, 2])).toBe(true)
    expect(sameSettingValue([1, 2], [2, 1])).toBe(false)
    expect(sameSettingValue([1, 2], [1, 2, 3])).toBe(false)
  })

  it('never equates an absent value with null, 0 or false', () => {
    expect(sameSettingValue(null, undefined)).toBe(false)
    expect(sameSettingValue(0, undefined)).toBe(false)
    expect(sameSettingValue(false, undefined)).toBe(false)
    expect(sameSettingValue(0, false)).toBe(false)
    expect(sameSettingValue('0', 0)).toBe(false)
  })

  it('compares nested judge drafts', () => {
    const judge = { provider: 'deepseek-official', model: 'deepseek-flash', maxTokens: 32768 }
    expect(sameSettingValue([judge], [{ maxTokens: 32768, model: 'deepseek-flash', provider: 'deepseek-official' }])).toBe(true)
    expect(sameSettingValue([judge], [{ ...judge, maxTokens: 4096 }])).toBe(false)
  })
})

describe('settings save layer', () => {
  const BASE = {
    autoMaxModelCallsPerTask: 96,
    autoMaxModelCallsPerSession: 240,
    enabled: true,
    autoVerifyMaxPerSession: 8,
    extraJudges: [] as unknown[],
  }

  it('drops every field that only repeats the base composition', () => {
    expect(sectionForSave({}, { enabled: true, autoMaxModelCallsPerTask: 96, extraJudges: [] }, BASE)).toEqual({})
  })

  it('keeps a field whose value differs from the base', () => {
    expect(sectionForSave({}, { enabled: true, autoMaxModelCallsPerTask: 54 }, BASE))
      .toEqual({ autoMaxModelCallsPerTask: 54 })
  })

  it('prunes a stored copy of a value the base already supplies', () => {
    // The shape this plugin used to write: every field pinned, including the
    // budget values that later moved 48 -> 64 -> 96 in the plugin defaults.
    const stored = { enabled: true, autoVerifyMaxPerSession: 8, autoMaxModelCallsPerTask: 54 }
    const draft = { enabled: true, autoVerifyMaxPerSession: 8, autoMaxModelCallsPerTask: 54 }
    expect(sectionForSave(stored, draft, BASE)).toEqual({ autoMaxModelCallsPerTask: 54 })
  })

  it('reverts an override in both host write modes', () => {
    // The reported regression: 调用策略 had been stored as 'strict', the user
    // picked 默认平衡 (= the base), pressed 保存, and the stored strict stayed.
    // The host's update() only merges, so the pruned key kept its old value.
    const base = { autoVerifyMode: 'smart', enabled: true }
    const stored = { autoVerifyMode: 'strict', enabled: false }
    const draft = { autoVerifyMode: 'smart', enabled: false }

    // settings.replace: the returned section IS the new user layer.
    const replaced = sectionForSave(stored, draft, base)
    expect(replaced).toEqual({ enabled: false })
    expect({ ...base, ...replaced }.autoVerifyMode).toBe('smart')

    // settings.update: merge the patch into the stored section, so a key left
    // out keeps its value — every draft value must be pinned instead.
    const merged = sectionForSave(stored, draft, base, { reInheritBase: false })
    expect(merged).toEqual({ enabled: false, autoVerifyMode: 'smart' })
    expect({ ...base, ...stored, ...merged }.autoVerifyMode).toBe('smart')
  })

  it('keeps user-layer keys this client does not own in both write modes', () => {
    expect(sectionForSave({ futureKey: 'keep-me' }, { enabled: true }, BASE)).toEqual({ futureKey: 'keep-me' })
  })

  it('writes every draft field when the host reports no base', () => {
    expect(sectionForSave({}, { enabled: true, autoMaxModelCallsPerTask: 96 }, undefined))
      .toEqual({ enabled: true, autoMaxModelCallsPerTask: 96 })
  })

  it('never stores an undefined override but keeps a key the base omits', () => {
    expect(sectionForSave({}, { reasoningEffort: undefined, autoVerifyThreshold: 0.65 }, BASE))
      .toEqual({ autoVerifyThreshold: 0.65 })
  })

  it('clears a stored override the draft no longer carries', () => {
    const stored = { label: 'old judge', cacheDir: 'legacy-cache', reasoningEffort: 'high' }
    expect(sectionForSave(stored, { label: undefined, cacheDir: undefined, reasoningEffort: undefined }, BASE))
      .toEqual({})
  })

  it('clears a stored override even when the host reports no base', () => {
    expect(sectionForSave({ label: 'old judge' }, { label: undefined }, undefined)).toEqual({})
  })

  it('keeps an extra judge whose base counterpart differs', () => {
    const judge = { provider: 'antigravity', model: 'gemini-3.8-flash' }
    expect(sectionForSave({}, { extraJudges: [judge] }, BASE)).toEqual({ extraJudges: [judge] })
  })
})

describe('budget worst case and sanity warnings', () => {
  it('defines correct constants for worst case calls per judge', () => {
    // Routing (18 pairs x 3 criteria, one round per pair) plus the final acceptance
    // (3 criteria x 2 repeats) per judge.
    expect(WORST_CASE_ROUTE_CALLS_PER_JUDGE).toBe(54)
    expect(WORST_CASE_FINAL_CALLS_PER_JUDGE).toBe(6)
    expect(WORST_CASE_TASK_PER_JUDGE).toBe(60)
    expect(WORST_CASE_SESSION_PER_JUDGE).toBe(160)
  })

  it('computes judge count correctly including primary judge', () => {
    expect(computeJudgeCount(0)).toBe(1)
    expect(computeJudgeCount(1)).toBe(2)
    expect(computeJudgeCount(3)).toBe(4)
    expect(computeJudgeCount(-2)).toBe(1)
  })

  it('computes worst case budgets proportional to judge count', () => {
    // 54 routing calls (eight-candidate tournament) + 6 final-acceptance calls per judge.
    expect(computeWorstCaseBudget(1)).toEqual({ worstCaseTask: 60, worstCaseSession: 160 })
    expect(computeWorstCaseBudget(2)).toEqual({ worstCaseTask: 120, worstCaseSession: 320 })
    expect(computeWorstCaseBudget(3)).toEqual({ worstCaseTask: 180, worstCaseSession: 480 })
  })

  it('scales the route estimate with the criteria count the engine actually reserves for', () => {
    // All built-in presets have three criteria, which is why the historical constants still hold.
    expect(WORST_CASE_CRITERIA_PER_COMPARISON).toBe(3)
    expect(worstCaseRouteCallsPerJudge()).toBe(WORST_CASE_ROUTE_CALLS_PER_JUDGE)
    expect(worstCaseFinalCallsPerJudge()).toBe(WORST_CASE_FINAL_CALLS_PER_JUDGE)
    // A custom rubric file with more criteria costs proportionally more.
    expect(worstCaseRouteCallsPerJudge(6)).toBe(108)
    expect(worstCaseFinalCallsPerJudge(6)).toBe(12)
    expect(computeWorstCaseBudget(1, 6)).toEqual({ worstCaseTask: 120, worstCaseSession: 160 })
    // Degenerate counts are clamped, never zero or negative.
    expect(worstCaseRouteCallsPerJudge(0)).toBe(18)
    expect(worstCaseFinalCallsPerJudge(0)).toBe(2)
    // The warning follows: the shipped 96/240 clears three criteria but not six.
    expect(evaluateBudgetWarning('smart', 0, 96, 240, 3)).toBeNull()
    expect(evaluateBudgetWarning('smart', 0, 96, 240, 6)).toMatchObject({ warnTask: true, warnSession: false, worstCaseTask: 120 })
  })

  it('suppresses budget warnings in manual mode', () => {
    const warning = evaluateBudgetWarning('manual', 2, 10, 10)
    expect(warning).toBeNull()
  })

  it('returns null when budgets meet or exceed worst case requirements', () => {
    // 1 judge (0 extra): task worst case 60, session worst case 160 — the shipped
    // defaults (96 / 240) clear both.
    expect(evaluateBudgetWarning('smart', 0, 96, 240)).toBeNull()
    // 2 judges (1 extra): task worst case 120, session worst case 320
    expect(evaluateBudgetWarning('smart', 1, 120, 320)).toBeNull()
  })

  it('warns on task budget below worst case requirement', () => {
    const warning = evaluateBudgetWarning('smart', 1, 64, 350)
    expect(warning).not.toBeNull()
    expect(warning?.warnTask).toBe(true)
    expect(warning?.warnSession).toBe(false)
    expect(warning?.judgeCount).toBe(2)
    expect(warning?.worstCaseTask).toBe(120)
    expect(warning?.worstCaseSession).toBe(320)
  })

  it('warns on session budget below worst case requirement', () => {
    const warning = evaluateBudgetWarning('smart', 1, 120, 240)
    expect(warning).not.toBeNull()
    expect(warning?.warnTask).toBe(false)
    expect(warning?.warnSession).toBe(true)
    expect(warning?.judgeCount).toBe(2)
    expect(warning?.worstCaseSession).toBe(320)
  })

  it('warns on both task and session budgets when both are inadequate', () => {
    const warning = evaluateBudgetWarning('strict', 2, 64, 240)
    expect(warning).not.toBeNull()
    expect(warning?.warnTask).toBe(true)
    expect(warning?.warnSession).toBe(true)
    expect(warning?.judgeCount).toBe(3)
    expect(warning?.worstCaseTask).toBe(180)
    expect(warning?.worstCaseSession).toBe(480)
  })
})

describe('verdict dashboard helpers', () => {
  describe('formatPercentage', () => {
    it('formats numbers to 1 decimal place percentage', () => {
      expect(formatPercentage(0.65)).toBe('65.0%')
      expect(formatPercentage(0.854)).toBe('85.4%')
      expect(formatPercentage(1)).toBe('100.0%')
      expect(formatPercentage(0)).toBe('0.0%')
      expect(formatPercentage(Number.NaN)).toBe('--')
    })
  })

  describe('isVerdictFailed', () => {
    it('treats failed model call as failure regardless of verdict', () => {
      expect(isVerdictFailed(undefined, false)).toBe(true)
      expect(isVerdictFailed({ outcome: 'passed' }, false)).toBe(true)
    })

    it('returns false for successful call without verdict or with passed outcome', () => {
      expect(isVerdictFailed(undefined, true)).toBe(false)
      expect(isVerdictFailed({ outcome: 'passed' }, true)).toBe(false)
      expect(isVerdictFailed({ outcome: 'tie' }, true)).toBe(false)
    })

    it('identifies below-threshold and error outcomes as failure', () => {
      expect(isVerdictFailed({ outcome: 'below-threshold' }, true)).toBe(true)
      expect(isVerdictFailed({ outcome: 'error' }, true)).toBe(true)
    })
  })

  describe('formatVerdictDetails', () => {
    it('formats passed verdict with score, threshold, winner, and phase in zh', () => {
      const verdict: VerdictSummary = {
        phase: 'final',
        outcome: 'passed',
        score: 0.85,
        threshold: 0.65,
        winner: 'A',
      }
      const res = formatVerdictDetails(verdict, zh)
      expect(res.outcomeText).toBe('通过')
      expect(res.phaseText).toBe('最终验收')
      expect(res.scoreText).toBe('得分 85.0%（阈值 65.0%）')
      expect(res.winnerText).toBe('胜方 A')
      expect(res.isFailed).toBe(false)
    })

    it('formats below-threshold verdict with score and threshold in en', () => {
      const verdict: VerdictSummary = {
        phase: 'final',
        outcome: 'below-threshold',
        score: 0.42,
        threshold: 0.65,
        winner: 'B',
      }
      const res = formatVerdictDetails(verdict, en)
      expect(res.outcomeText).toBe('Below Threshold')
      expect(res.phaseText).toBe('Final Acceptance')
      expect(res.scoreText).toBe('Score 42.0% (threshold 65.0%)')
      expect(res.winnerText).toBe('Winner B')
      expect(res.isFailed).toBe(true)
    })

    it('formats score without threshold when threshold is undefined', () => {
      const verdict: VerdictSummary = {
        phase: 'compare',
        outcome: 'passed',
        score: 0.9,
        winner: 'A',
      }
      const res = formatVerdictDetails(verdict, zh)
      expect(res.scoreText).toBe('得分 90.0%')
      expect(res.phaseText).toBe('两项对比')
    })

    it('renders the track checkpoint progression', () => {
      const verdict: VerdictSummary = {
        phase: 'track',
        outcome: 'below-threshold',
        score: 0.7894736842105262,
        scores: [0, 0.10526315789473684, 0.7894736842105262],
        threshold: 0.8,
      }
      expect(formatVerdictDetails(verdict, zh).checkpointsText).toBe('检查点 0.0% → 10.5% → 78.9%')
      expect(formatVerdictDetails(verdict, en).checkpointsText).toBe('Checkpoints 0.0% → 10.5% → 78.9%')
    })

    it('localizes the compared outcome and omits a threshold a comparison never had', () => {
      const verdict: VerdictSummary = { phase: 'compare', outcome: 'compared', score: 0.9, scoreB: 0.2, winner: 'B' }
      const zhRes = formatVerdictDetails(verdict, zh)
      expect(zhRes.outcomeText).toBe('已比较')
      expect(zhRes.scoreText).toBe('得分 90.0%')
      expect(zhRes.winnerText).toBe('胜方 B')
      expect(zhRes.isFailed).toBe(false)
      expect(formatVerdictDetails(verdict, en).outcomeText).toBe('Compared')
      // A record written by an older build still renders.
      expect(formatVerdictDetails({ phase: 'compare', outcome: 'below-threshold', score: 0.2, threshold: 0.65 }, zh).isFailed).toBe(true)
    })

    it('renders the per-criterion breakdown of a session acceptance', () => {
      const verdict: VerdictSummary = {
        phase: 'final',
        outcome: 'below-threshold',
        score: 0.6667,
        baselineScore: 0,
        criteria: [{ id: 'specification', score: 1 }, { id: 'error_signals', score: 0 }],
        winner: 'A',
        threshold: 0.65,
      }
      expect(formatVerdictDetails(verdict, zh).criteriaText).toBe('标准 specification 100.0% · error_signals 0.0%')
      expect(formatVerdictDetails(verdict, en).criteriaText).toBe('Criteria specification 100.0% · error_signals 0.0%')
      expect(formatVerdictDetails({ outcome: 'passed', score: 1 }, zh).criteriaText).toBeUndefined()
    })

    it('omits the progression for a single checkpoint', () => {
      expect(formatVerdictDetails({ outcome: 'below-threshold', score: 0, scores: [0] }, zh).checkpointsText).toBeUndefined()
      expect(formatVerdictDetails({ outcome: 'below-threshold', score: 0 }, zh).checkpointsText).toBeUndefined()
    })

    it('formats tie winner localized in zh and en', () => {
      const verdict: VerdictSummary = {
        outcome: 'tie',
        winner: 'tie',
      }
      expect(formatVerdictDetails(verdict, zh).winnerText).toBe('胜方 平局')
      expect(formatVerdictDetails(verdict, en).winnerText).toBe('Winner Tie')
    })

    it('gracefully handles unknown phases and outcomes by falling back to raw string', () => {
      const verdict: VerdictSummary = {
        phase: 'custom_phase',
        outcome: 'custom_outcome',
      }
      const res = formatVerdictDetails(verdict, zh)
      expect(res.phaseText).toBe('custom_phase')
      expect(res.outcomeText).toBe('custom_outcome')
    })
  })
})

/**
 * Real DSH design tokens this client is allowed to reference.
 *
 * The names come from the host token sheet
 * (`packages/client/ui-theme/src/styles/design-platform.css`); an unknown custom property is
 * silently dropped by CSS, so a typo or an invented name is invisible at build time and simply
 * resolves to nothing. That is how the statistics page ended up with `--dsw-text-primary`,
 * `--dsw-surface-sunken` and `--dsw-alias-bg-module` references whose hard-coded dark fallbacks
 * painted dark cards on a light page. Keep this list exact: it is also the record of which rungs
 * this UI is allowed to paint on.
 */
const DESIGN_TOKENS: ReadonlySet<string> = new Set([
  '--dsw-alias-bg-base',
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
  '--dsw-specific-tip',
  '--dsw-static-neutral-00',
])

/** Every source file that can reference a token, read from disk (a new client module must be covered). */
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
    expect(references.length).toBeGreaterThan(20)
    for (const { file, token } of references) {
      expect(DESIGN_TOKENS.has(token), file + ' references ' + token).toBe(true)
    }
  })

  it('keeps the allow-list exact, so a removed reference cannot leave a stale entry behind', () => {
    const referenced = new Set(clientTokenReferences().map(reference => reference.token))
    expect([...DESIGN_TOKENS].filter(token => !referenced.has(token))).toEqual([])
  })
})

/** Body of one exported function declaration, up to its column-zero closing brace. */
function declarationBody(source: string, name: string): string {
  const start = source.indexOf('export function ' + name + '(')
  expect(start, name).toBeGreaterThanOrEqual(0)
  const end = source.indexOf('\n}\n', start)
  return source.slice(start, end === -1 ? undefined : end)
}

/** One `const NAME: React.CSSProperties = { ... }` object literal, up to its column-zero brace. */
function styleObject(source: string, name: string): string {
  const start = source.indexOf('const ' + name + ': React.CSSProperties = {')
  expect(start, name).toBeGreaterThanOrEqual(0)
  const end = source.indexOf('\n}', start)
  expect(end, name).toBeGreaterThan(start)
  return source.slice(start, end)
}

/**
 * The activity card is ONE element that owns both the dock-column width and the card surface.
 *
 * The composer stack is a host region a host or skin stylesheet may paint (the dock row, for
 * instance with the tip surface). A wrapper holding the dock-column width but no background of its
 * own then shows that paint as a "mask" reaching well past the card on both sides — the reported
 * "背景遮罩超出了位置" — because a background is only ever clipped to the border box it is declared
 * on. The host's own TodoPanel does the same single-element thing for the same reason, so this also
 * keeps the chip a member of that family. Splitting the card back into a wrapper plus an inner bar
 * reintroduces the bug whatever the inner element looks like, hence the regression.
 */
describe('client activity card structure', () => {
  const read = (): string => readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')

  it('renders the chip as a single box', () => {
    const body = declarationBody(read(), 'VerifierActivityChip')
    expect(body.match(/<div/g)?.length).toBe(1)
    expect(body).toContain('style={activityCard}')
  })

  it('declares the dock-column width and the card surface on that one element', () => {
    const card = styleObject(read(), 'activityCard')
    // The width axis (chat content column minus the composer clearances and the four dock insets).
    expect(card).toContain('--dsh-composer-side-clearance')
    expect(card).toContain('maxWidth')
    expect(card).toContain('--dsh-composer-card-max-width')
    // The surface, its stroke and the card's fixed height, on the very same element.
    expect(card).toContain('borderRadius: 12')
    expect(card).toContain('border:')
    expect(card).toContain('--dsw-alias-border-l1')
    expect(card).toContain('background:')
    expect(card).toContain('--dsw-specific-tip')
    expect(card).toContain('height: 36')
  })

  it('leaves no second element on that width axis for a host-painted row surface to show through', () => {
    const source = read()
    const dockWidths = source.match(/width: 'calc\(100% - var\(--dsh-composer-side-clearance/g) ?? []
    expect(dockWidths.length).toBe(1)
  })
})

/**
 * DSH 0.1.7 renamed the whole host icon set from a size suffix to a stroke suffix
 * (`IconDataOutline16` → `IconDataOutlineRegular`), and the icon module stays external to this
 * bundle. A named import of either spelling is therefore `undefined` on a host on the other side of
 * the rename, and React throws on an undefined element type — the settings page would fail to
 * render at all rather than lose one glyph. The regression pins the runtime probe that replaces the
 * named import, in the source-scan style the two suites above already use.
 *
 * The statistics mark is the other half of this story: every host glyph paints on `currentColor`,
 * and the guide capsule pins that ink to a grey label alias, so a host glyph registered there is
 * necessarily monochrome. It is painted locally instead, and that has to stay true — swapping the
 * badge back for a host icon would bring the grey one back without failing any other test.
 */
describe('client host icon resolution', () => {
  const read = (): string => readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')

  it('imports no line-specific icon name, which no single host line can satisfy', () => {
    const imports = read().split('\n').filter(line => line.startsWith('import '))
    for (const line of imports) {
      expect(line).not.toMatch(/Icon(Data|Refresh)Outline(16|Regular)/)
    }
  })

  it('probes both vocabularies in order and renders nothing when neither is present', () => {
    const source = read()
    expect(source).toContain('hostIcons.IconRefreshOutlineRegular ?? hostIcons.IconRefreshOutline16')
    // One fallback per borrowed icon: an absent name drops the glyph instead of handing React `undefined`.
    expect(source.match(/\?\? \(\(\) => null\)/g)?.length).toBe(1)
  })

  it('paints the statistics mark itself instead of borrowing a monochrome host glyph', () => {
    const source = read()
    const badge = /export function VerifierSidebarIcon[\s\S]*?\n}/.exec(source)?.[0] ?? ''
    expect(badge).not.toBe('')
    // A locally painted mark: an inline SVG with its own gradient, on the host's IconProps shape.
    expect(badge).toContain('<svg width={size} height={size} viewBox="0 0 24 24"')
    expect(badge).toContain('<linearGradient id={gradientId}')
    expect(badge).toContain('useId()')
    expect(badge).not.toMatch(/hostIcons\./)
    // The guide capsule and the dashboard header are the two surfaces that show it.
    expect(source).toContain('icon: VerifierSidebarIcon,')
    expect(source).toContain('<VerifierSidebarIcon size={26} />')
  })
})

/**
 * Every control in a settings row must share one box model and one right edge.
 *
 * The row is a two-cell flex line (label | control); its controls used to come from two different
 * implementations — the host `Input` (an inline-flex wrapper that shrinks to its content and
 * hard-codes 32px) for numbers/text and a 36px native select — so the same column rendered at two
 * heights, two widths and two right edges. The regression therefore has to pin the source shape,
 * not a rendered pixel: one shared style constant, native elements only, and a control column that
 * cannot be squeezed by a long label. Mirrors the source-scan style of the tests above.
 */
describe('client settings layout', () => {
  const read = (): string => readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')
  /** One single-line `const NAME: React.CSSProperties = { ... }` declaration, verbatim. */
  const declaration = (source: string, name: string): string =>
    new RegExp('const ' + name + ': React\\.CSSProperties = \\{[^}]*\\}').exec(source)?.[0] ?? ''

  it('declares one shared control box and derives only the per-element padding from it', () => {
    const source = read()
    const control = declaration(source, 'controlStyle')
    for (const expected of [
      "boxSizing: 'border-box'",
      "width: '100%'",
      'height: 36',
      'borderRadius: 8',
      "font: 'inherit'",
      'fontSize: 14',
      "lineHeight: '22px'",
      '--dsw-alias-label-primary',
      '--dsw-specific-input-major',
      '--dsw-alias-border-l2',
      "outline: 'none'",
    ]) expect(control, 'controlStyle ' + expected).toContain(expected)
    // select and input must be the same constant plus their own padding, never a parallel box model.
    expect(declaration(source, 'selectStyle')).toBe("const selectStyle: React.CSSProperties = { ...controlStyle, padding: '0 34px 0 12px' }")
    expect(declaration(source, 'inputStyle')).toBe("const inputStyle: React.CSSProperties = { ...controlStyle, padding: '0 12px' }")
  })

  it('renders every settings control as a native element across the shared constant', () => {
    const source = read()
    // The host Input's wrapper collapses to content (inline-flex) and fixes 32px, which is exactly
    // the misalignment being fixed — so the primitives import must not carry it at all.
    expect(source).not.toContain("Input } from '@deepseek-ai/dsh-client-ui-primitives'")
    expect(source).not.toContain('Input,')
    expect(source).not.toContain('<Input')
    // The text renderer and the judges-grid label input carry the shared constant verbatim.
    expect(source.match(/style=\{inputStyle\}/g)?.length).toBe(2)
    // The number renderer keeps it and only adds the flex share for its unit suffix.
    expect(source.match(/style=\{\{ \.\.\.inputStyle, flex: '1 1 auto', minWidth: 0 \}\}/g)?.length).toBe(1)
    // Extra judges keep native selects; the primary judge uses DSH's ModelSelect component.
    const selects = source.match(/<select/g)?.length ?? 0
    const styledSelects = (source.match(/style=\{selectStyle\}/g)?.length ?? 0)
      + (source.match(/style=\{\{ \.\.\.selectStyle/g)?.length ?? 0)
    expect(selects).toBe(12)
    expect(styledSelects).toBe(selects)
    expect(source).toContain("if (field.kind === 'model') return <HostModelSelect")
    expect(source).toContain("if (field.select === 'mode') return renderSegment(")
    expect(source).toContain("if (field.select === 'processSelection') return renderSegment(")
    // No control may carry a rival box model inline (the shared constant is the only one).
    expect(source).not.toMatch(/\{\{[^}]*height: 36, borderRadius: 8/)
  })

  it('lets the control column adapt to narrow settings panels without a positive floor', () => {
    const source = read()
    const cell = declaration(source, 'controlCell')
    expect(cell).toContain("flex: '0 1 280px'")
    expect(cell).toContain("justifyContent: 'flex-end'")
    // The column can shrink and wrap, while its content still starts from a consistent width.
    expect(cell).toContain("maxWidth: '100%'")
    expect(cell).toContain('minWidth: 0')
    expect(cell).not.toMatch(/minWidth: (?!0\b)\d/)
    expect(declaration(source, 'row')).toContain("flexWrap: 'wrap'")
  })

  it('lays each extra judge out as a responsive card instead of a five-column table', () => {
    const source = read()
    expect(declaration(source, 'judgeGrid')).toContain("repeat(auto-fit, minmax(min(210px, 100%), 1fr))")
    expect(source).toContain('data-judge-index={idx}')
    expect(source).not.toContain('minmax(110px, 1.2fr)')
  })

  it('parks the fixed-width switch on the same right edge as the inputs and selects', () => {
    const source = read()
    const toggle = declaration(source, 'toggleCell')
    expect(toggle).toContain("width: '100%'")
    expect(toggle).toContain("justifyContent: 'flex-end'")
    // The switch itself is a 40px glyph and must be wrapped, not asked to stretch.
    expect(source).toContain("return <div style={toggleCell}><button type=\"button\" role=\"switch\"")
  })

  it('writes valid drafts automatically in order without a manual save bar', () => {
    const source = read()
    expect(source).toContain('saveInFlight')
    expect(source).toContain('persistRef.current(saveVersion.current)')
    expect(source).toContain('window.setTimeout(()=>void persistRef.current(version),300)')
    expect(source).toContain("t['settings.autosave.saving']")
    expect(source).not.toContain('stickyBar')
    expect(source).not.toContain("t['settings.save']")
    expect(source).not.toContain("t['settings.reload']")
  })

  it('declares every settings hook before the loading early return', () => {
    const source = read()
    const earlyReturn = source.indexOf('if(!loaded||!draft)return')
    const settingsEnd = source.indexOf('function Metric', earlyReturn)
    expect(earlyReturn).toBeGreaterThan(0)
    expect(settingsEnd).toBeGreaterThan(earlyReturn)
    expect(source.slice(earlyReturn, settingsEnd)).not.toMatch(/\buse(?:Effect|LayoutEffect|Memo|Ref|State)\b/)
  })

  it('uses icon tabs with a measured sliding pill and two-way page transitions', () => {
    const source = read()
    expect(source).toContain('function SettingsTabIcon')
    expect(source).toContain('function SlidingSegments')
    expect(source).toContain('new ResizeObserver(() => syncSlidingPill(control))')
    expect(source).toContain("still.setAttribute('data-leave', direction)")
    expect(source).toContain('data-enter={pageDirection ?? undefined}')
    expect(source).toContain('@keyframes llm-verifier-page-in')
    expect(source).toContain('@keyframes llm-verifier-page-out')
    expect(source).toContain('@media (prefers-reduced-motion: reduce)')
  })
})






describe('auxiliary-thinking global model and target editors', () => {
  const source = readFileSync(new URL('../../src/client/view/client.tsx', import.meta.url), 'utf8')
  it('renders global model settings and add/remove target controls', () => {
    expect(source).toContain('const renderThinkingRoute = () =>')
    expect(source).toContain('const renderThinkingTargets = () =>')
    expect(source).toContain('data-thinking-route')
    expect(source).toContain('<details style={auxThinkingCard} data-thinking-route>')
    expect(source).toContain("padding: '10px 12px'")
    expect(source).toContain('minHeight: 44')
    expect(source).toContain('<summary')
    expect(source).toContain("gridTemplateColumns: 'repeat(3, minmax(0, 1fr))'")
    expect(source).toContain('data-thinking-target-index={idx}')
    expect(source).toContain('addThinkingTarget')
    expect(source).toContain('removeThinkingTarget(idx)')
    for (const suffix of ['title', 'help', 'add', 'remove', 'itemTitle', 'mainProviderAria', 'mainModelAria', 'rewriteProviderAria', 'rewriteModelAria', 'rewriteEffortAria', 'duplicate', 'allModels', 'followGlobal', 'empty']) {
      expect(zh[('field.iotThinkingTargets.' + suffix) as keyof typeof zh], suffix).toBeTruthy()
      expect(en[('field.iotThinkingTargets.' + suffix) as keyof typeof en], suffix).toBeTruthy()
    }
    expect(source).toContain("t['field.iotThinkingRoute.followRoute']")
    // Every visible route label carries the index, so a raw key would render a literal "{index}".
    for (const key of ['mainProviderAria', 'rewriteProviderAria', 'rewriteModelAria', 'rewriteEffortAria']) {
      expect(source).not.toContain("{t['field.iotThinkingTargets." + key + "']}</span>")
    }
    // The three overrides are one decision set: they share one row instead of the auto-fit grid.
    expect(source.split('style={auxThinkingGrid}').length - 1).toBe(2)
    expect(source).toContain('data-thinking-empty-hint')
    expect(source).toContain("draft.iotThinkingTargets.length === 0")
    expect(zh['field.iotThinkingRoute.title']).toBe('辅助思考模型')
    expect(en['field.iotThinkingRoute.title']).toBe('Auxiliary-thinking model')
    expect(zh['field.iotThinkingRoute.followRoute']).toBe('跟随生效线路')
    expect(en['field.iotThinkingRoute.followRoute']).toBe('Follow the enabled route')
    // The empty-route hint is the only place the UI says "on but doing nothing".
    expect(zh['field.iotThinkingTargets.empty']).toContain('没有生效线路')
    expect(en['field.iotThinkingTargets.empty']).toContain('No enabled route')
    expect(zh['field.iotThinking.title']).toBe('辅助思考')
    expect(en['field.iotThinking.title']).toBe('Auxiliary Thinking')
  })
})

describe('DSH 0.2.3 client slot assembly and cross-version guards', () => {
  it('registers Session panel, settings icon, and composer model-menu slots while degrading cleanly on older hosts', async () => {
    vi.resetModules()
    vi.doMock('@deepseek-ai/dsh-client-ui-primitives', () => ({
      Button: () => null,
      StateDot: () => null,
      IconRefreshOutlineRegular: undefined,
      IconRefreshOutline16: undefined,
      HoverCard: undefined,
      HoverCardGroup: undefined,
      Switch: undefined,
      IconChevronRightOutlineRegular: undefined,
    }))
    vi.doMock('@deepseek-ai/dsh-client-ui-model-selection/client', () => ({ apply: undefined }))
    const clientModule = await import('../../src/client/view/client.tsx')
    const injectedSlots: string[] = []
    const registered: Array<{ name: string; id?: string; key?: string }> = []
    const listeners = new Map<string, (...args: unknown[]) => void>()
    const describeSpy = vi.fn(async () => ({
      ok: true,
      value: {
        writable: true,
        namespaces: [{
          ns: 'llm-verifier',
          revision: 1,
          applies: 'live',
          base: {},
          user: {},
          value: { enabled: true, autoVerifyMode: 'smart', iotThinking: 'off', provider: 'deepseek-official', model: 'deepseek-flash' },
        }],
      },
      error: { message: '' },
    }))
    const disposers: Array<() => void> = []
    const mockCtx = {
      get: (service: string) => service === 'connection' ? { rpc: { call: vi.fn() } } : undefined,
      remote: {
        $on: (event: string, fn: (...args: unknown[]) => void) => {
          listeners.set(event, fn)
          return () => { listeners.delete(event) }
        },
        settings: { describe: describeSpy, update: vi.fn() },
        session: { modelCatalog: vi.fn() },
      },
      effect: (fn: () => (() => void) | void) => {
        const cleanup = fn()
        if (typeof cleanup === 'function') disposers.push(cleanup)
      },
      on: vi.fn(),
      inject: vi.fn(),
      slots: {
        inject: (name: string, register: () => unknown) => {
          injectedSlots.push(name)
          register()
        },
        register: (descriptor: { name: string; id?: string; key?: string }) => {
          registered.push(descriptor)
          return () => {}
        },
      },
    }

    clientModule.apply(mockCtx as never)

    expect(injectedSlots).toEqual(expect.arrayContaining([
      'settings.section',
      'settings.section.icon',
      'conversation.view',
      'conversation.input.dock',
      'conversation.session.panel.section',
      'conversation.session.panel.section.actions',
      'conversation.session.panel.indicator',
      'conversation.input.model.options',
      'conversation.input.model.pane',
      'sidebar.right.pane.tab',
      'sidebar.right.pane.tab.title',
    ]))
    expect(registered).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'settings.section.icon', id: 'llm-verifier' }),
      expect.objectContaining({ name: 'conversation.session.panel.section', id: 'llm-verifier' }),
      expect.objectContaining({ name: 'conversation.session.panel.section.actions', key: 'llm-verifier' }),
      expect.objectContaining({ name: 'conversation.session.panel.indicator', id: 'llm-verifier.activity' }),
      expect.objectContaining({ name: 'conversation.input.model.options', id: 'llm-verifier' }),
      expect.objectContaining({ name: 'conversation.input.model.pane', key: 'llm-verifier' }),
    ]))

    // Host `settings/document-updated` pushes trigger a live refresh for our namespace only.
    listeners.get('settings/document-updated')?.('other-namespace', 2)
    expect(describeSpy).toHaveBeenCalledTimes(0)
    listeners.get('settings/document-updated')?.('llm-verifier', 2)
    expect(describeSpy).toHaveBeenCalledTimes(1)

    for (const cleanup of disposers) cleanup()
    expect(listeners.size).toBe(0)
  })

  it('probes newer host primitives at runtime instead of named-importing symbols absent from older 0.2 hosts', () => {
    const panelSource = readFileSync(fileURLToPath(new URL('../../src/client/view/session-panel.tsx', import.meta.url)), 'utf8')
    const menuSource = readFileSync(fileURLToPath(new URL('../../src/client/view/model-menu.tsx', import.meta.url)), 'utf8')
    expect(panelSource).not.toMatch(/import\s*\{[^}]*\bHoverCardGroup\b/)
    expect(panelSource).not.toMatch(/import\s*\{[^}]*\bHoverCard\b/)
    expect(menuSource).not.toMatch(/import\s*\{[^}]*\bSwitch\b/)
    expect(menuSource).not.toMatch(/import\s*\{[^}]*\bIconChevronRightOutlineRegular\b/)
    expect(menuSource).toContain('data-model-menu-pane={VERIFIER_MODEL_MENU_PANE_KEY}')
    expect(panelSource).toContain('data-session-panel-row=""')
    // DSH 0.2.3-alpha.3 session panel indicators draw their own overlaid 6x6 dot and contrast ring.
    expect(panelSource).toContain("position: 'absolute'")
    expect(panelSource).toContain('inset: 0')
    expect(panelSource).toContain("boxShadow: '0 0 0 1.5px var(--dsw-alias-bg-base)'")
    // DSH 0.2.3-alpha.3 settings section forwards standard responsive & document-portal hooks to NativeModelSelect.
    const clientSource = readFileSync(fileURLToPath(new URL('../../src/client/view/client.tsx', import.meta.url)), 'utf8')
    expect(clientSource).toContain('useMobile={useMobile}')
    expect(clientSource).toContain('useDocumentPortal={useDocumentPortal}')
    expect(clientSource).toContain('(useMediaQuery ?? fallbackUseMediaQuery)')
    expect(clientSource).not.toContain("window.matchMedia('(prefers-reduced-motion: reduce)')")
  })
})
