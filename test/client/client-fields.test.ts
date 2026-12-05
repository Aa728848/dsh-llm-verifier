import { describe, expect, it } from 'vitest'
import { zh, en } from '../../src/client/model/client-i18n.ts'
import { resolveConfig } from '../../src/config/config.ts'
import {
  CONFIG_DEFAULTS,
  FIELDS,
  SECTIONS,
  SETTINGS_TABS,
  acceptsNumber,
  fieldsOfSection,
  isFieldChanged,
  isFieldVisible,
  issueMap,
  issueMessageKey,
  resetField,
  renderSections,
  renderTabSections,
  sectionSummary,
  textIssue,
  validateValues,
  valuesFromView,
  type FieldSpec,
  type Values,
} from '../../src/client/model/client-fields.ts'

const base: Values = { ...CONFIG_DEFAULTS, provider: 'deepseek-official', model: 'deepseek-flash' }
const translateFor = (dictionary: Record<string, string>) => (key: string): string | undefined => dictionary[key]
const zhT = translateFor(zh as unknown as Record<string, string>)
const enT = translateFor(en as unknown as Record<string, string>)
const format = (template: string, params?: Record<string, string | number>): string =>
  (zhT(template) ?? template).replace(/\{(\w+)\}/gu, (_match, name: string) => String(params?.[name] ?? ''))
const field = (key: string): FieldSpec => {
  const found = FIELDS.find(candidate => candidate.key === key)
  if (!found) throw new Error('unknown field ' + key)
  return found
}
const codesFor = (values: Values, key: string): string[] =>
  validateValues(values).filter(issue => issue.key === key).map(issue => issue.code)

describe('manual-only settings field registry', () => {
  it('registers exactly the keys the runtime config still exposes', () => {
    expect(FIELDS.map(entry => entry.key).sort()).toEqual([
      'acceptanceThreshold',
      'autoPriceFromCatalog',
      'autoPriceOnline',
      'cacheDir',
      'cacheMaxEntries',
      'captureDecisions',
      'criteriaFile',
      'criteriaPreset',
      'enabled',
      'estimatedCachedInputUsdPerMillion',
      'estimatedInputUsdPerMillion',
      'estimatedOutputUsdPerMillion',
      'evidenceMaxInputChars',
      'evidenceMaxItemChars',
      'extraJudges',
      'maxConcurrency',
      'maxRetries',
      'maxTokens',
      'priceProviderOverride',
      'provider',
      'retryBaseDelayMs',
      'temperature',
      'timeoutMs',
      'workspaceEvidence',
    ].sort())
    for (const legacy of ['autoVerifyMode', 'autoRouteSemantic', 'autoProcessSelection', 'iotThinking', 'autoMaxModelCallsPerTask']) {
      expect(FIELDS.some(entry => String(entry.key) === legacy), legacy).toBe(false)
    }
    const sections = new Set(SECTIONS.map(section => section.id))
    for (const entry of FIELDS) expect(sections.has(entry.section)).toBe(true)
    for (const section of SECTIONS) expect(fieldsOfSection(section.id).length, section.id).toBeGreaterThan(0)
  })

  it('has no automation tab and keeps every section addressable', () => {
    expect(SETTINGS_TABS.map(tab => tab.id)).toEqual(['general', 'judges', 'limits', 'data'])
    expect(SETTINGS_TABS.some(tab => String(tab.id) === 'automation')).toBe(false)
    const homes = SETTINGS_TABS.flatMap(tab => tab.sections)
    expect(homes.sort()).toEqual(SECTIONS.map(section => section.id).sort())
  })

  it('resolves every localized field, section and validation key in both dictionaries', () => {
    for (const entry of FIELDS) {
      for (const dictionary of [zhT, enT]) {
        expect(typeof dictionary(entry.titleKey), entry.titleKey).toBe('string')
        expect(typeof dictionary(entry.helpKey), entry.helpKey).toBe('string')
        if (entry.helpKeyOff) expect(typeof dictionary(entry.helpKeyOff)).toBe('string')
      }
    }
    for (const key of [
      ...SECTIONS.map(section => section.titleKey),
      ...SETTINGS_TABS.map(tab => tab.titleKey),
      'settings.invalid.required',
      'settings.invalid.range',
      'settings.invalid.min',
      'settings.invalid.max',
      'settings.invalid.integer',
      'settings.invalid.cacheDirRelative',
      'settings.invalid.evidenceBudget',
      'settings.summary.review',
      'settings.summary.storage',
      'settings.summary.execution',
      'settings.summary.on',
      'settings.summary.off',
    ]) {
      expect(typeof zhT(key), 'zh ' + key).toBe('string')
      expect(typeof enT(key), 'en ' + key).toBe('string')
    }
  })

  it('mirrors resolveConfig scalar defaults exactly', () => {
    const resolved = resolveConfig({ ...base, extraJudges: [] }) as unknown as Record<string, unknown>
    for (const key of [
      'enabled', 'acceptanceThreshold', 'evidenceMaxItemChars', 'evidenceMaxInputChars', 'captureDecisions',
      'criteriaPreset', 'criteriaFile', 'workspaceEvidence', 'maxTokens', 'temperature',
      'timeoutMs', 'maxConcurrency', 'maxRetries', 'retryBaseDelayMs', 'cacheDir', 'cacheMaxEntries',
      'estimatedInputUsdPerMillion', 'estimatedOutputUsdPerMillion', 'estimatedCachedInputUsdPerMillion',
      'autoPriceFromCatalog', 'autoPriceOnline', 'priceProviderOverride',
    ]) {
      expect(CONFIG_DEFAULTS[key as keyof Values], key).toEqual(resolved[key])
    }
  })
})

describe('manual-only settings values', () => {
  it('builds exactly the defaults from an empty or absent namespace view', () => {
    expect(valuesFromView({})).toEqual(CONFIG_DEFAULTS)
    expect(valuesFromView(undefined)).toEqual(CONFIG_DEFAULTS)
    expect(validateValues(base)).toEqual([])
  })

  it('reads the explicit-review overrides and discards removed automation keys', () => {
    const values = valuesFromView({
      enabled: false,
      acceptanceThreshold: 0.8,
      evidenceMaxItemChars: 12000,
      evidenceMaxInputChars: 40000,
      criteriaPreset: 'debug',
      workspaceEvidence: false,
      maxRetries: 0,
      cacheDir: '  nested/cache  ',
      reasoningEffort: 'high',
      extraJudges: [{ provider: 'p', model: 'm' }],
      autoVerifyMode: 'strict',
      autoRouteSemantic: true,
      autoProcessSelection: 'every-step',
      iotThinking: 'full',
    })
    expect(values).toMatchObject({
      enabled: false,
      acceptanceThreshold: 0.8,
      evidenceMaxItemChars: 12000,
      evidenceMaxInputChars: 40000,
      criteriaPreset: 'debug',
      workspaceEvidence: false,
      maxRetries: 0,
      cacheDir: 'nested/cache',
      reasoningEffort: 'high',
    })
    expect(values.extraJudges).toHaveLength(1)
    for (const key of ['autoVerifyMode', 'autoRouteSemantic', 'autoProcessSelection', 'iotThinking']) {
      expect(key in values, key).toBe(false)
    }
    expect(valuesFromView({ criteriaPreset: 'nonsense' }).criteriaPreset).toBe('coding')
  })
})

describe('manual-only validation', () => {
  it('mirrors the explicit-review numeric bounds', () => {
    expect(codesFor({ ...base, acceptanceThreshold: 1.5 }, 'acceptanceThreshold')).toEqual(['range'])
    expect(codesFor({ ...base, temperature: 2.5 }, 'temperature')).toEqual(['range'])
    expect(codesFor({ ...base, maxConcurrency: 0 }, 'maxConcurrency')).toEqual(['min'])
    expect(codesFor({ ...base, maxRetries: 1.5 }, 'maxRetries')).toEqual(['integer'])
    expect(codesFor({ ...base, maxRetries: 0 }, 'maxRetries')).toEqual([])
    expect(codesFor({ ...base, estimatedOutputUsdPerMillion: -1 }, 'estimatedOutputUsdPerMillion')).toEqual(['min'])
    expect(codesFor({ ...base, timeoutMs: Number.NaN }, 'timeoutMs')).toEqual(['required'])
  })

  it('keeps the total evidence cap at least twice the per-item cap', () => {
    expect(codesFor({ ...base, evidenceMaxItemChars: 20000, evidenceMaxInputChars: 30000 }, 'evidenceMaxInputChars')).toEqual(['evidenceBudget'])
    expect(codesFor({ ...base, evidenceMaxItemChars: 20000, evidenceMaxInputChars: 40000 }, 'evidenceMaxInputChars')).toEqual([])
    expect(codesFor({ ...base, evidenceMaxItemChars: 99 }, 'evidenceMaxItemChars')).toEqual(['min'])
  })

  it('rejects paths outside the topic and empty identity fields, but not optional text', () => {
    expect(codesFor({ ...base, cacheDir: 'C:\\verifier' }, 'cacheDir')).toEqual(['cacheDirRelative'])
    expect(codesFor({ ...base, cacheDir: 'a/../b' }, 'cacheDir')).toEqual(['cacheDirRelative'])
    expect(codesFor({ ...base, cacheDir: '/' }, 'cacheDir')).toEqual(['cacheDirRelative'])
    expect(codesFor({ ...base, cacheDir: ' ' }, 'cacheDir')).toEqual(['required'])
    expect(codesFor({ ...base, cacheDir: 'nested/verifier' }, 'cacheDir')).toEqual([])
    expect(codesFor({ ...base, provider: '' }, 'provider')).toEqual(['required'])
    expect(codesFor({ ...base, model: '  ' }, 'model')).toEqual(['required'])
    expect(codesFor({ ...base, priceProviderOverride: '' }, 'priceProviderOverride')).toEqual([])
    expect(codesFor({ ...base, criteriaPreset: 'custom', criteriaFile: '' }, 'criteriaFile')).toEqual([])
  })

  it('only reveals the custom rubric file for the custom preset', () => {
    expect(isFieldVisible(field('criteriaFile'), base)).toBe(false)
    expect(isFieldVisible(field('criteriaFile'), { ...base, criteriaPreset: 'custom' })).toBe(true)
  })

  it('reports parse-time feedback for a half-typed number', () => {
    const threshold = field('acceptanceThreshold')
    expect(textIssue(threshold, '0.7')).toBeNull()
    expect(textIssue(threshold, '')).toBeNull()
    expect(textIssue(threshold, '1.5')?.code).toBe('range')
    expect(textIssue(threshold, 'abc')?.code).toBe('required')
    expect(textIssue(field('maxRetries'), '3.5')?.code).toBe('integer')
    expect(acceptsNumber(threshold, '0.65')).toBe(true)
    expect(acceptsNumber(threshold, '1.5')).toBe(false)
    expect(acceptsNumber(threshold, '')).toBe(false)
  })

  it('maps issues to localized keys and keeps the first issue per field', () => {
    const issues = validateValues({ ...base, acceptanceThreshold: 5, temperature: 5 })
    const map = issueMap(issues)
    expect(map.get('acceptanceThreshold')?.code).toBe('range')
    expect(issueMessageKey({ key: 'acceptanceThreshold', code: 'range' })).toBe('settings.invalid.range')
    expect(issues.map(issue => issue.key)).toContain('temperature')
  })
})

describe('manual-only field actions and summaries', () => {
  it('tracks a changed field, restores it, and gives identity fields no reset', () => {
    const threshold = field('acceptanceThreshold')
    expect(isFieldChanged(threshold, base)).toBe(false)
    const changed = { ...base, acceptanceThreshold: 0.8 }
    expect(isFieldChanged(threshold, changed)).toBe(true)
    expect(resetField(changed, 'acceptanceThreshold').acceptanceThreshold).toBe(CONFIG_DEFAULTS.acceptanceThreshold)
    expect(field('provider').kind).toBe('model')
    expect(isFieldChanged(field('provider'), { ...base, provider: 'other' })).toBe(false)
    expect(isFieldChanged(field('extraJudges'), base)).toBe(false)
  })

  it('summarizes the review, storage and execution sections without automation state', () => {
    expect(sectionSummary('tools', base, zhT, format)).toBe(zhT('settings.summary.on'))
    const review = sectionSummary('review', base, zhT, format)
    expect(review).toContain('0.65')
    expect(review).toContain('20000')
    expect(review).toContain('60000')
    expect(sectionSummary('execution', base, enT, format)).toContain('300000')
    expect(sectionSummary('review', base, zhT, format)).not.toContain('{')
  })

  it('renders every tab with only its visible fields', () => {
    const all = renderSections(base)
    expect(all.map(entry => entry.section.id)).toEqual(SECTIONS.map(section => section.id))
    const general = renderTabSections('general', base)
    expect(general.map(entry => entry.section.id)).toEqual(['tools', 'review'])
    expect(general.flatMap(entry => entry.fields.map(entry => entry.key))).not.toContain('criteriaFile')
    expect(renderTabSections('judges', base).flatMap(entry => entry.fields.map(entry => entry.key))).toContain('extraJudges')
  })
})
