import { normalizeExtraJudges, type ExtraJudgeDraft } from './client-judges.ts'

/**
 * The settings form's single source of truth for the manual verifier.
 *
 * Every key here is a key the runtime config still reads. Automatic routing,
 * process selection, auxiliary thinking and their budgets were removed from
 * the backend, so keeping their drafts here would let the page save fields the
 * host no longer understands.
 */
export interface Values {
  enabled: boolean
  acceptanceThreshold: number
  evidenceMaxItemChars: number
  evidenceMaxInputChars: number
  captureDecisions: boolean
  criteriaPreset: 'coding' | 'debug' | 'research' | 'ops' | 'writing' | 'custom'
  criteriaFile: string
  workspaceEvidence: boolean
  provider: string
  model: string
  reasoningEffort?: string
  maxTokens: number
  temperature: number
  timeoutMs: number
  maxConcurrency: number
  maxRetries: number
  retryBaseDelayMs: number
  cacheDir: string
  cacheMaxEntries: number
  estimatedInputUsdPerMillion: number
  estimatedOutputUsdPerMillion: number
  estimatedCachedInputUsdPerMillion: number
  autoPriceFromCatalog: boolean
  autoPriceOnline: boolean
  priceProviderOverride: string
  extraJudges: ExtraJudgeDraft[]
}

/** Plugin defaults mirrored from 'resolveConfig'. */
export const CONFIG_DEFAULTS: Values = {
  enabled: true,
  acceptanceThreshold: 0.65,
  evidenceMaxItemChars: 20000,
  evidenceMaxInputChars: 60000,
  captureDecisions: true,
  criteriaPreset: 'coding',
  criteriaFile: '',
  workspaceEvidence: true,
  provider: '',
  model: '',
  maxTokens: 65536,
  temperature: 0.2,
  timeoutMs: 300000,
  maxConcurrency: 8,
  maxRetries: 3,
  retryBaseDelayMs: 500,
  cacheDir: 'verifier',
  cacheMaxEntries: 10000,
  estimatedInputUsdPerMillion: 0,
  estimatedOutputUsdPerMillion: 0,
  estimatedCachedInputUsdPerMillion: 0,
  autoPriceFromCatalog: true,
  autoPriceOnline: true,
  priceProviderOverride: '',
  extraJudges: [],
}

export type SectionId = 'tools' | 'review' | 'model' | 'execution' | 'storage' | 'cost'

export interface SectionSpec {
  id: SectionId
  titleKey: string
  tier: 'core' | 'advanced'
  open: boolean
}

export const SECTIONS: readonly SectionSpec[] = [
  { id: 'tools', titleKey: 'section.tools', tier: 'core', open: true },
  { id: 'review', titleKey: 'section.review', tier: 'core', open: true },
  { id: 'model', titleKey: 'section.model', tier: 'core', open: true },
  { id: 'execution', titleKey: 'section.execution', tier: 'advanced', open: false },
  { id: 'storage', titleKey: 'section.storage', tier: 'advanced', open: false },
  { id: 'cost', titleKey: 'section.cost', tier: 'advanced', open: false },
]

export type SettingsTabId = 'general' | 'judges' | 'limits' | 'data'

export interface SettingsTabSpec {
  id: SettingsTabId
  titleKey: string
  sections: readonly SectionId[]
}

export const SETTINGS_TABS: readonly SettingsTabSpec[] = [
  { id: 'general', titleKey: 'settings.tab.general', sections: ['tools', 'review'] },
  { id: 'judges', titleKey: 'settings.tab.judges', sections: ['model'] },
  { id: 'limits', titleKey: 'settings.tab.limits', sections: ['execution'] },
  { id: 'data', titleKey: 'settings.tab.data', sections: ['storage', 'cost'] },
]

export type FieldKind = 'toggle' | 'number' | 'text' | 'select' | 'model' | 'custom'
export type SelectSource = 'criteriaPreset'
export type UnitKey = 'settings.unit.ms' | 'settings.unit.chars' | 'settings.unit.calls' | 'settings.unit.tokens'

export interface FieldSpec {
  key: keyof Values
  section: SectionId
  titleKey: string
  helpKey: string
  helpKeyOff?: string
  kind: FieldKind
  select?: SelectSource
  min?: number
  max?: number
  integer?: boolean
  slider?: boolean
  unitKey?: UnitKey
  resettable?: boolean
  visibleWhen?: (values: Values) => boolean
  enabledWhen?: (values: Values) => boolean
}

const fieldOf = (key: keyof Values, section: SectionId, kind: FieldKind): Pick<FieldSpec, 'key' | 'section' | 'kind' | 'titleKey' | 'helpKey'> => ({
  key,
  section,
  kind,
  titleKey: 'field.' + String(key) + '.title',
  helpKey: 'field.' + String(key) + '.help',
})

const number = (key: keyof Values, section: SectionId, options: Omit<FieldSpec, 'key' | 'section' | 'kind' | 'titleKey' | 'helpKey'> = {}): FieldSpec => ({ ...fieldOf(key, section, 'number'), ...options })
const toggle = (key: keyof Values, section: SectionId): FieldSpec => fieldOf(key, section, 'toggle')
const text = (key: keyof Values, section: SectionId, resettable = false): FieldSpec => ({ ...fieldOf(key, section, 'text'), resettable })

export const FIELDS: readonly FieldSpec[] = [
  { ...toggle('enabled', 'tools'), helpKey: 'field.enabled.helpOn', helpKeyOff: 'field.enabled.helpOff' },

  selectForCriteria(),
  { ...text('criteriaFile', 'review', true), visibleWhen: values => values.criteriaPreset === 'custom' },
  number('acceptanceThreshold', 'review', { min: 0, max: 1, slider: true }),
  number('evidenceMaxItemChars', 'review', { min: 100, integer: true, unitKey: 'settings.unit.chars' }),
  number('evidenceMaxInputChars', 'review', { min: 1000, integer: true, unitKey: 'settings.unit.chars' }),
  toggle('workspaceEvidence', 'review'),

  { key: 'provider', section: 'model', kind: 'model', titleKey: 'field.judgeModel.title', helpKey: 'field.judgeModel.help', resettable: false },
  number('maxTokens', 'model', { min: 1, integer: true, unitKey: 'settings.unit.tokens' }),
  number('temperature', 'model', { min: 0, max: 2 }),
  { key: 'extraJudges', section: 'model', kind: 'custom', titleKey: 'field.extraJudges.title', helpKey: 'field.extraJudges.help' },

  number('maxConcurrency', 'execution', { min: 1, integer: true }),
  number('maxRetries', 'execution', { min: 0, integer: true }),
  number('retryBaseDelayMs', 'execution', { min: 1, integer: true, unitKey: 'settings.unit.ms' }),
  number('timeoutMs', 'execution', { min: 1, integer: true, unitKey: 'settings.unit.ms' }),

  toggle('captureDecisions', 'storage'),
  text('cacheDir', 'storage', true),
  number('cacheMaxEntries', 'storage', { min: 1, integer: true }),

  toggle('autoPriceFromCatalog', 'cost'),
  toggle('autoPriceOnline', 'cost'),
  text('priceProviderOverride', 'cost', true),
  number('estimatedInputUsdPerMillion', 'cost', { min: 0 }),
  number('estimatedOutputUsdPerMillion', 'cost', { min: 0 }),
  number('estimatedCachedInputUsdPerMillion', 'cost', { min: 0 }),
]

function selectForCriteria(): FieldSpec {
  return { ...fieldOf('criteriaPreset', 'review', 'select'), select: 'criteriaPreset' }
}

export function fieldsOfSection(section: SectionId): FieldSpec[] {
  return FIELDS.filter(field => field.section === section)
}

export function isFieldVisible(field: FieldSpec, values: Values): boolean {
  return field.visibleWhen ? field.visibleWhen(values) : true
}

export function isFieldEnabled(field: FieldSpec, values: Values): boolean {
  return field.enabledWhen ? field.enabledWhen(values) : true
}

export function isFieldChanged(field: FieldSpec, values: Values): boolean {
  if (field.resettable === false || field.kind === 'custom') return false
  const current = values[field.key]
  const fallback = CONFIG_DEFAULTS[field.key]
  if (Array.isArray(current) || Array.isArray(fallback)) return JSON.stringify(current) !== JSON.stringify(fallback)
  return current !== fallback
}

export function resetField<K extends keyof Values>(values: Values, key: K): Values {
  return { ...values, [key]: CONFIG_DEFAULTS[key] }
}

export function valuesFromView(view: Record<string, unknown> | undefined): Values {
  const v = view ?? {}
  const numberOr = (key: keyof Values): number => {
    const raw = v[key]
    return raw === undefined || raw === null ? (CONFIG_DEFAULTS[key] as number) : Number(raw)
  }
  const preset =
    v.criteriaPreset === 'debug' || v.criteriaPreset === 'research' || v.criteriaPreset === 'ops' ||
    v.criteriaPreset === 'writing' || v.criteriaPreset === 'custom' ? v.criteriaPreset : 'coding'
  return {
    enabled: v.enabled !== false,
    acceptanceThreshold: numberOr('acceptanceThreshold'),
    evidenceMaxItemChars: numberOr('evidenceMaxItemChars'),
    evidenceMaxInputChars: numberOr('evidenceMaxInputChars'),
    captureDecisions: v.captureDecisions !== false,
    criteriaPreset: preset,
    criteriaFile: typeof v.criteriaFile === 'string' ? v.criteriaFile.trim() : '',
    workspaceEvidence: v.workspaceEvidence !== false,
    provider: String(v.provider ?? ''),
    model: String(v.model ?? ''),
    ...(typeof v.reasoningEffort === 'string' && v.reasoningEffort.trim() ? { reasoningEffort: v.reasoningEffort.trim() } : {}),
    maxTokens: numberOr('maxTokens'),
    temperature: numberOr('temperature'),
    timeoutMs: numberOr('timeoutMs'),
    maxConcurrency: numberOr('maxConcurrency'),
    maxRetries: numberOr('maxRetries'),
    retryBaseDelayMs: numberOr('retryBaseDelayMs'),
    cacheDir: typeof v.cacheDir === 'string' && v.cacheDir.trim() ? v.cacheDir.trim() : CONFIG_DEFAULTS.cacheDir,
    cacheMaxEntries: numberOr('cacheMaxEntries'),
    estimatedInputUsdPerMillion: numberOr('estimatedInputUsdPerMillion'),
    estimatedOutputUsdPerMillion: numberOr('estimatedOutputUsdPerMillion'),
    estimatedCachedInputUsdPerMillion: numberOr('estimatedCachedInputUsdPerMillion'),
    autoPriceFromCatalog: v.autoPriceFromCatalog !== false,
    autoPriceOnline: v.autoPriceOnline !== false,
    priceProviderOverride: typeof v.priceProviderOverride === 'string' ? v.priceProviderOverride.trim() : '',
    extraJudges: normalizeExtraJudges(v.extraJudges),
  }
}

export function textIssue(field: FieldSpec, raw: string): FieldIssue | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { key: field.key, code: 'required' }
  if (field.integer && !Number.isSafeInteger(parsed)) return { key: field.key, code: 'integer' }
  if (field.min !== undefined && field.max !== undefined) {
    if (parsed < field.min || parsed > field.max) return { key: field.key, code: 'range', params: { min: field.min, max: field.max } }
  } else if (field.min !== undefined && parsed < field.min) {
    return { key: field.key, code: 'min', params: { min: field.min } }
  } else if (field.max !== undefined && parsed > field.max) {
    return { key: field.key, code: 'max', params: { max: field.max } }
  }
  return null
}

export function acceptsNumber(field: FieldSpec, raw: string): boolean {
  const trimmed = raw.trim()
  if (trimmed === '') return false
  return textIssue(field, trimmed) === null
}

export interface FieldIssue {
  key: keyof Values
  code: 'required' | 'range' | 'min' | 'max' | 'integer' | 'cacheDirRelative' | 'evidenceBudget'
  params?: Record<string, string | number>
}

export function validateValues(values: Values): FieldIssue[] {
  const issues: FieldIssue[] = []
  for (const field of FIELDS) {
    if (field.kind === 'custom' || field.kind === 'toggle') continue
    if (!isFieldVisible(field, values)) continue
    const raw = values[field.key]
    if (field.kind === 'number') {
      const value = typeof raw === 'number' ? raw : Number.NaN
      if (!Number.isFinite(value)) { issues.push({ key: field.key, code: 'required' }); continue }
      if (field.integer && !Number.isSafeInteger(value)) { issues.push({ key: field.key, code: 'integer' }); continue }
      if (field.min !== undefined && field.max !== undefined) {
        if (value < field.min || value > field.max) { issues.push({ key: field.key, code: 'range', params: { min: field.min, max: field.max } }); continue }
      } else if (field.min !== undefined && value < field.min) {
        issues.push({ key: field.key, code: 'min', params: { min: field.min } }); continue
      } else if (field.max !== undefined && value > field.max) {
        issues.push({ key: field.key, code: 'max', params: { max: field.max } }); continue
      }
      continue
    }
    if (field.kind === 'text' && field.key !== 'criteriaFile' && field.key !== 'priceProviderOverride') {
      const value = typeof raw === 'string' ? raw.trim() : ''
      if (!value) { issues.push({ key: field.key, code: 'required' }); continue }
      if (field.key === 'cacheDir' && (/^(?:[A-Za-z]:[\\/]|[\\/]{1,2})/u.test(value) || value.split(/[\\/]+/u).includes('..'))) {
        issues.push({ key: field.key, code: 'cacheDirRelative' })
      }
    }
  }
  if (values.evidenceMaxInputChars < values.evidenceMaxItemChars * 2) {
    issues.push({ key: 'evidenceMaxInputChars', code: 'evidenceBudget', params: { factor: 2 } })
  }
  if (!values.provider.trim()) issues.push({ key: 'provider', code: 'required' })
  if (!values.model.trim()) issues.push({ key: 'model', code: 'required' })
  return issues
}

export function issueMap(issues: readonly FieldIssue[]): Map<keyof Values, FieldIssue> {
  const map = new Map<keyof Values, FieldIssue>()
  for (const issue of issues) if (!map.has(issue.key)) map.set(issue.key, issue)
  return map
}

export function issueMessageKey(issue: FieldIssue): string {
  return 'settings.invalid.' + issue.code
}

export type Translate = (key: string) => string | undefined
export type Format = (template: string, params?: Record<string, string | number>) => string

export function sectionSummary(id: SectionId, values: Values, t: Translate, format: Format): string {
  const label = (key: string): string => t(key) ?? key
  const state = values.enabled ? label('settings.summary.on') : label('settings.summary.off')
  switch (id) {
    case 'tools': return state
    case 'review':
      return format('settings.summary.review', {
        threshold: values.acceptanceThreshold,
        item: values.evidenceMaxItemChars,
        input: values.evidenceMaxInputChars,
      })
    case 'storage':
      return format('settings.summary.storage', {
        state: values.captureDecisions ? label('settings.summary.on') : label('settings.summary.off'),
        entries: values.cacheMaxEntries,
      })
    case 'execution':
      return format('settings.summary.execution', { concurrency: values.maxConcurrency, timeout: values.timeoutMs })
    case 'model':
    case 'cost':
    default: return ''
  }
}

export function renderSections(values: Values): { section: SectionSpec; fields: FieldSpec[] }[] {
  return SECTIONS.map(section => ({
    section,
    fields: fieldsOfSection(section.id).filter(field => isFieldVisible(field, values)),
  }))
}

export function renderTabSections(tab: SettingsTabId, values: Values): { section: SectionSpec; fields: FieldSpec[] }[] {
  const spec = SETTINGS_TABS.find(candidate => candidate.id === tab)
  if (!spec) throw new Error('Unknown settings tab: ' + tab)
  const sections = new Set(spec.sections)
  return renderSections(values).filter(entry => sections.has(entry.section.id))
}
