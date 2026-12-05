import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CRITERIA_PRESET_IDS, type CriteriaPresetId } from '../scoring/core.ts'

/** A configured rubric: a bundled task-class preset, or a markdown file. */
export type CriteriaPresetSelection = CriteriaPresetId | 'custom'

export const VERIFIER_SETTINGS_NAMESPACE = 'llm-verifier' as never

export interface JudgeConfig {
  provider?: string
  model?: string
  reasoningEffort?: string
  maxTokens?: number
  label?: string
}

export interface ResolvedJudge {
  provider: string
  model: string
  reasoningEffort?: string
  maxTokens: number
  label: string
}

export const MAX_EXTRA_JUDGES = 4

export interface Config {
  enabled?: boolean
  acceptanceThreshold?: number
  /** Character caps for the evidence block sent to a judge. */
  evidenceMaxItemChars?: number
  evidenceMaxInputChars?: number
  /** Persist a bounded snapshot of every verifier model call. */
  captureDecisions?: boolean
  /** Rubric used by explicit reviews. */
  criteriaPreset?: CriteriaPresetSelection
  criteriaFile?: string
  /** Attach the host's own record of workspace changes to explicit session acceptance. */
  workspaceEvidence?: boolean
  provider?: string
  model?: string
  reasoningEffort?: string
  maxTokens?: number
  temperature?: number
  label?: string
  timeoutMs?: number
  maxConcurrency?: number
  maxRetries?: number
  retryBaseDelayMs?: number
  cacheDir?: string
  cacheMaxEntries?: number
  estimatedInputUsdPerMillion?: number
  estimatedOutputUsdPerMillion?: number
  /** USD per million prompt tokens served from cache; 0 falls back to the input rate. */
  estimatedCachedInputUsdPerMillion?: number
  /** Price a judge route from the installed pi-ai catalog when the operator typed no rate. */
  autoPriceFromCatalog?: boolean
  /** Consult the models.dev snapshot when the installed catalog has no price for the route. */
  autoPriceOnline?: boolean
  /** Provider id whose list price to follow for a route neither price table knows. */
  priceProviderOverride?: string
  extraJudges?: JudgeConfig[]
}

export interface ResolvedConfig {
  enabled: boolean
  acceptanceThreshold: number
  evidenceMaxItemChars: number
  evidenceMaxInputChars: number
  captureDecisions: boolean
  criteriaPreset: CriteriaPresetSelection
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
  judges: ResolvedJudge[]
}
/**
 * Recursively unwrap a volatile configuration container or reference into a plain value.
 *
 * DSH 0.1.7 wraps volatile-marked schemas in cosmokit Volatile references (`{ get(): T }`).
 * Resolving safely unwraps these references, ensuring callers receive plain config objects
 * without breaking when running under older hosts or direct test invocations.
 */
export function unwrapVolatileConfig<T>(value: T): T {
  if (value && typeof value === 'object' && 'get' in value && typeof (value as { get?: unknown }).get === 'function') {
    return unwrapVolatileConfig((value as { get(): unknown }).get() as T)
  }
  return value
}

/**
 * Cross-copy identity of the cosmokit volatile reference protocol.
 *
 * `cosmokit` publishes this symbol through `Symbol.for` exactly so that separate copies of the
 * library (the host ESM bundle, this plugin's CJS bundle) recognise each other's references. The
 * plugin implements the same protocol locally instead of importing `@deepseek-ai/cosmokit`: the
 * harness resolves its vendor packages only for hosts that publish them, and `config.ts` is also
 * evaluated inside the browser settings bundle, where neither a Node require nor a host-only import
 * may appear.
 */
const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write')

/** A stable reference to one immutable configuration snapshot. */
export interface VolatileConfigRef<T> {
  /** @returns the current immutable snapshot, including `undefined` for an absent value. */
  get(): T
}

/** Schemas that already carry the volatile reference protocol. */
const volatileRefSchemas = new WeakSet<object>()

/** Whether a value implements the shared cosmokit volatile reference protocol. */
export function isVolatileConfigRef(value: unknown): value is VolatileConfigRef<unknown> {
  return typeof value === 'object' && value !== null && VOLATILE_WRITE in value
}

/**
 * Deep-freeze one plain snapshot for a volatile reference.
 *
 * Mirrors cosmokit's own snapshot rules: primitives pass through, arrays and plain objects are
 * copied and frozen, and functions, cycles and class instances are rejected.
 */
function freezeVolatileSnapshot(value: unknown, ancestors = new Set<object>()): unknown {
  if (typeof value === 'function') throw new TypeError('volatile config cannot contain functions')
  if (value === null || typeof value !== 'object') return value
  if (ancestors.has(value)) throw new TypeError('volatile config cannot contain cycles')
  ancestors.add(value)
  try {
    if (Array.isArray(value)) return Object.freeze(value.map(item => freezeVolatileSnapshot(item, ancestors)))
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError('volatile config objects must be plain objects or arrays')
    }
    return Object.freeze(Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, freezeVolatileSnapshot(item, ancestors)]),
    ))
  } finally {
    ancestors.delete(value)
  }
}

/**
 * Create a stable reference holding an immutable copy of the supplied data.
 *
 * The returned object is frozen and exposes only `get()` plus the shared write symbol, so the
 * owning runtime (the host Loader) is the only writer.
 * @param value - validated config data produced by the schema itself.
 * @returns a reference whose snapshot is replaced only through the volatile protocol.
 */
export function createVolatileConfigRef<T>(value: T): VolatileConfigRef<T> {
  let current = freezeVolatileSnapshot(value) as T
  const ref: Record<PropertyKey, unknown> = { get: () => current }
  Object.defineProperty(ref, VOLATILE_WRITE, {
    value: (next: unknown) => { current = next as T },
    enumerable: false,
  })
  return Object.freeze(ref) as unknown as VolatileConfigRef<T>
}

/**
 * Make a schema's successful parses return a volatile reference.
 *
 * A volatile-marked schema must not only set `meta.volatile` (which is all the community
 * `schemastery` builder can express): the host Loader identifies live configuration by walking
 * `fiber.config` for cosmokit references, so a schema that returns a plain object is treated as
 * having no live fields. The entry then takes the volatile-only update path, finds zero references,
 * and silently drops every saved value.
 *
 * The shadow is installed on the instance, leaving the community prototype untouched, and is
 * idempotent: a schema already handling the protocol is returned unchanged.
 * @param schema - schema to extend with the volatile reference protocol.
 * @returns the same schema, now returning references from `~standard.validate`.
 */
export function installVolatileRefProtocol<T extends z>(schema: T): T {
  if (volatileRefSchemas.has(schema as unknown as object)) return schema
  const standard = (schema as unknown as {
    '~standard'?: { version?: number; vendor?: string; validate?: (value: unknown) => unknown }
  })['~standard']
  if (!standard || typeof standard.validate !== 'function') return schema
  volatileRefSchemas.add(schema as unknown as object)
  const validate = standard.validate
  const shadow = {
    version: standard.version ?? 1,
    vendor: standard.vendor ?? 'schemastery',
    validate(value: unknown) {
      const result = validate(value) as { value?: unknown; issues?: unknown } | undefined
      // A rejection stays a rejection: the fail-closed path must never be wrapped into a value.
      if (!result || typeof result !== 'object' || 'issues' in result) return result
      if (isVolatileConfigRef(result.value)) return result
      return { ...result, value: createVolatileConfigRef(result.value) }
    },
  }
  Object.defineProperty(schema, '~standard', { value: shadow, enumerable: false, configurable: true })
  return schema
}

/**
 * Mark a Schemastery schema as volatile so DSH 0.1.7+ projects its fields into SettingsForms.
 *
 * Sets the `volatile` metadata that drives `volatileForm` / `isVolatilePath`, then installs the
 * volatile reference protocol so the host Loader can actually commit live values into the running
 * fiber. Compatible with both `@deepseek-ai/schemastery` (which provides `.volatile()`) and
 * community `schemastery` (where `.extra('volatile', true)` attaches the metadata alone).
 */
export function markVolatile<T extends z>(schema: T): T {
  let marked: T
  if (schema.meta?.volatile) {
    // Already marked: host `.volatile()` throws on a second call, so never re-enter it.
    marked = schema
  } else if (typeof (schema as { volatile?: unknown }).volatile === 'function') {
    marked = (schema as unknown as { volatile(): T }).volatile()
  } else {
    const result = typeof schema.extra === 'function' ? (schema.extra('volatile', true) as T) : schema
    if (result && result.meta) {
      result.meta.volatile = true
    }
    marked = result
  }
  return installVolatileRefProtocol(marked)
}

/**
 * `schemastery` and `@deepseek-ai/schemastery` both augment the global `Schemastery`
 * namespace. When the host's `volatile` mode joins that namespace, `z.object()` infers
 * `Volatile<...>` fields that the plain config interfaces do not have; these casts keep the
 * public schema types on the runtime shape instead of the merged type.
 */
export const JudgeConfig = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string(),
  maxTokens: z.number().step(1).min(1),
  label: z.string(),
}) as unknown as z<JudgeConfig>

export const Config = markVolatile(z.object({
  enabled: z.boolean().default(true),
  acceptanceThreshold: z.number().min(0).max(1).default(0.65),
  evidenceMaxItemChars: z.number().step(1).min(100).default(20000),
  evidenceMaxInputChars: z.number().step(1).min(1000).default(60000),
  captureDecisions: z.boolean().default(true),
  criteriaPreset: z.union([...CRITERIA_PRESET_IDS, 'custom'] as const).default('coding'),
  criteriaFile: z.string().default(''),
  workspaceEvidence: z.boolean().default(true),
  provider: z.string().default('deepseek-official'),
  model: z.string().default('deepseek-flash'),
  reasoningEffort: z.string(),
  maxTokens: z.number().step(1).min(1).default(65536),
  temperature: z.number().min(0).max(2).default(0.2),
  label: z.string(),
  timeoutMs: z.number().step(1).min(1).default(300000),
  maxConcurrency: z.number().step(1).min(1).default(8),
  maxRetries: z.number().step(1).min(0).default(3),
  retryBaseDelayMs: z.number().step(1).min(1).default(500),
  cacheDir: z.string().default('verifier'),
  cacheMaxEntries: z.number().step(1).min(1).default(10000),
  estimatedInputUsdPerMillion: z.number().min(0).default(0),
  estimatedOutputUsdPerMillion: z.number().min(0).default(0),
  estimatedCachedInputUsdPerMillion: z.number().min(0).default(0),
  autoPriceFromCatalog: z.boolean().default(true),
  autoPriceOnline: z.boolean().default(true),
  priceProviderOverride: z.string().default(''),
  extraJudges: z.array(z.object({
    provider: z.string(),
    model: z.string(),
    reasoningEffort: z.string(),
    maxTokens: z.number().step(1).min(1),
    label: z.string(),
  })).default([]),
})) as unknown as z<Config>


function resolveJudgeLabel(
  rawLabel: string | undefined,
  provider: string,
  model: string,
  takenLabels: Set<string>,
): string {
  const initial = rawLabel?.trim() || model
  if (!takenLabels.has(initial)) {
    takenLabels.add(initial)
    return initial
  }
  const fallback = `${provider}/${model}`
  if (!takenLabels.has(fallback)) {
    takenLabels.add(fallback)
    return fallback
  }
  let index = 2
  while (takenLabels.has(`${fallback}#${index}`)) {
    index++
  }
  const resolved = `${fallback}#${index}`
  takenLabels.add(resolved)
  return resolved
}

export function resolveConfig(config: Config = {}): ResolvedConfig {
  config = unwrapVolatileConfig(config)
  const provider = (config.provider ?? 'deepseek-official').trim()
  const model = (config.model ?? 'deepseek-flash').trim()
  if (!provider) throw new Error('llm-verifier: provider must be non-empty')
  if (!model) throw new Error('llm-verifier: model must be non-empty')
  const acceptanceThreshold = config.acceptanceThreshold ?? 0.65
  if (!Number.isFinite(acceptanceThreshold) || acceptanceThreshold < 0 || acceptanceThreshold > 1) throw new Error('llm-verifier: acceptanceThreshold must be between 0 and 1')
  const evidenceMaxItemChars = config.evidenceMaxItemChars ?? 20000
  const evidenceMaxInputChars = config.evidenceMaxInputChars ?? 60000
  if (!Number.isSafeInteger(evidenceMaxItemChars) || evidenceMaxItemChars < 100) throw new Error('llm-verifier: evidenceMaxItemChars must be a safe integer of at least 100')
  if (!Number.isSafeInteger(evidenceMaxInputChars) || evidenceMaxInputChars < evidenceMaxItemChars * 2) throw new Error('llm-verifier: evidenceMaxInputChars must fit at least two evidence items')
  const temperature = config.temperature ?? 0.2
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error('llm-verifier: temperature must be between 0 and 2')
  const values = {
    maxTokens: config.maxTokens ?? 65536,
    timeoutMs: config.timeoutMs ?? 300000,
    maxConcurrency: config.maxConcurrency ?? 8,
    retryBaseDelayMs: config.retryBaseDelayMs ?? 500,
    cacheMaxEntries: config.cacheMaxEntries ?? 10000,
  }
  for (const [name, value] of Object.entries(values)) if (!Number.isSafeInteger(value) || value <= 0) throw new Error('llm-verifier: ' + name + ' must be a positive safe integer')
  const maxRetries = config.maxRetries ?? 3
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) throw new Error('llm-verifier: maxRetries must be a non-negative safe integer')
  const cacheDir = (config.cacheDir ?? 'verifier').trim()
  if (!cacheDir) throw new Error('llm-verifier: cacheDir must be non-empty')
  if (/^(?:[A-Za-z]:[\\/]|[\\/]{1,2})/u.test(cacheDir)) throw new Error('llm-verifier: cacheDir must be relative to the topic directory')
  if (cacheDir.split(/[\\/]+/u).includes('..')) throw new Error('llm-verifier: cacheDir must stay inside the topic directory')
  const estimatedInputUsdPerMillion = config.estimatedInputUsdPerMillion ?? 0
  const estimatedOutputUsdPerMillion = config.estimatedOutputUsdPerMillion ?? 0
  const estimatedCachedInputUsdPerMillion = config.estimatedCachedInputUsdPerMillion ?? 0
  if (![estimatedInputUsdPerMillion, estimatedOutputUsdPerMillion, estimatedCachedInputUsdPerMillion].every(value => Number.isFinite(value) && value >= 0)) throw new Error('llm-verifier: estimated token prices must be finite non-negative numbers')
  const priceProviderOverride = (config.priceProviderOverride ?? '').trim()
  const criteriaPreset = config.criteriaPreset ?? 'coding'
  if (criteriaPreset !== 'custom' && !CRITERIA_PRESET_IDS.includes(criteriaPreset as CriteriaPresetId)) throw new Error('llm-verifier: criteriaPreset must be one of ' + [...CRITERIA_PRESET_IDS, 'custom'].join(', '))
  const criteriaFile = (config.criteriaFile ?? '').trim()
  const reasoningEffort = config.reasoningEffort?.trim()
  const extraJudges = config.extraJudges ?? []
  if (!Array.isArray(extraJudges)) throw new Error('llm-verifier: extraJudges must be an array')
  if (extraJudges.length > MAX_EXTRA_JUDGES) throw new Error(`llm-verifier: extraJudges cannot exceed ${MAX_EXTRA_JUDGES}`)
  const seenJudges = new Set<string>([`${provider}\u0000${model}`])
  const takenLabels = new Set<string>()
  const primaryLabel = resolveJudgeLabel(config.label, provider, model, takenLabels)
  const judges: ResolvedJudge[] = [{ provider, model, ...(reasoningEffort ? { reasoningEffort } : {}), maxTokens: values.maxTokens, label: primaryLabel }]
  for (let i = 0; i < extraJudges.length; i++) {
    const extra = extraJudges[i]
    if (!extra || typeof extra !== 'object') throw new Error(`llm-verifier: extraJudges[${i}] must be an object`)
    const extraProvider = (extra.provider ?? '').trim()
    if (!extraProvider) throw new Error(`llm-verifier: extraJudges[${i}].provider must be non-empty`)
    const extraModel = (extra.model ?? '').trim()
    if (!extraModel) throw new Error(`llm-verifier: extraJudges[${i}].model must be non-empty`)
    const identityKey = `${extraProvider}\u0000${extraModel}`
    if (seenJudges.has(identityKey)) throw new Error(`llm-verifier: duplicate judge: ${extraProvider}/${extraModel}`)
    seenJudges.add(identityKey)
    let extraMaxTokens = values.maxTokens
    if (extra.maxTokens !== undefined) {
      if (typeof extra.maxTokens !== 'number' || !Number.isSafeInteger(extra.maxTokens) || extra.maxTokens <= 0) throw new Error(`llm-verifier: extraJudges[${i}].maxTokens must be a positive safe integer`)
      extraMaxTokens = extra.maxTokens
    }
    const extraEffort = extra.reasoningEffort?.trim()
    const extraLabel = resolveJudgeLabel(extra.label, extraProvider, extraModel, takenLabels)
    judges.push({ provider: extraProvider, model: extraModel, ...(extraEffort ? { reasoningEffort: extraEffort } : {}), maxTokens: extraMaxTokens, label: extraLabel })
  }
  return {
    enabled: config.enabled ?? true,
    acceptanceThreshold,
    evidenceMaxItemChars,
    evidenceMaxInputChars,
    captureDecisions: config.captureDecisions ?? true,
    criteriaPreset,
    criteriaFile,
    workspaceEvidence: config.workspaceEvidence ?? true,
    provider,
    model,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    maxRetries,
    cacheDir,
    estimatedInputUsdPerMillion,
    estimatedOutputUsdPerMillion,
    estimatedCachedInputUsdPerMillion,
    autoPriceFromCatalog: config.autoPriceFromCatalog ?? true,
    autoPriceOnline: config.autoPriceOnline ?? true,
    priceProviderOverride,
    ...values,
    temperature,
    judges,
  }
}

export function installVerifierSettings(ctx: Context, entry: ResolvedConfig, onChange: () => void): () => ResolvedConfig {
  let source: () => Config | ResolvedConfig = () => entry
  const ns = VERIFIER_SETTINGS_NAMESPACE
  ctx.inject(['settings'], (sctx: Context & { settings?: any }) => {
    if (!sctx.settings) return
    if (typeof sctx.settings.installSection === 'function') {
      sctx.settings.installSection(ctx, ns, Config as z<ResolvedConfig>, entry, {
        setSource(current: () => ResolvedConfig) { source = current },
        onChange,
        validate(value: ResolvedConfig) { resolveConfig(value) },
      })
    } else if (typeof sctx.settings.register === 'function') {
      const scope = sctx.settings.register(ns, Config as z<ResolvedConfig>, {
        base: entry,
        validate: (value: ResolvedConfig) => { resolveConfig(value) },
      })
      source = () => scope.get()
      sctx.effect(() => () => {
        source = () => entry
        onChange()
      })
      onChange()
      scope.watch(() => {
        onChange()
      })
    } else {
      // DSH 0.1.7+: settings projections are driven by the entry's volatile Config schema.
      if (typeof sctx.settings.configure === 'function') {
        sctx.effect(() => sctx.settings.configure({ auto: false }, ctx.fiber))
      }
      source = () => {
        const fiber = ctx.fiber as { effectiveConfig?: unknown; config?: unknown } | undefined
        return unwrapVolatileConfig((fiber?.effectiveConfig ?? fiber?.config ?? entry) as Config)
      }
      ;(ctx as any).on?.('loader/volatile-update', () => {
        onChange()
      })
    }
  })
  return () => resolveConfig(source())
}
