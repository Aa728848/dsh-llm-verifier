import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
// Supplies the `'llm-verifier'` MessageSourceMap member that the injected messages below name.
import type {} from './message-source.ts'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { AttachmentStore, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { SessionHeader } from '@deepseek-ai/dsh-session'
import { Config, installVerifierSettings, resolveConfig } from '../config/config.ts'
import { RequestLimiter, type VerifierClientConfig } from '../judge/caller.ts'
import { TopLogprobCapabilityCache, resolveCapabilityFile } from '../judge/top-logprobs.ts'
import { ScoreCache, SingleFlight, resolveCacheFile, stableHash, type CachedPairScore } from '../engine/cache.ts'
import { VerifierEngine, normalizeCriteria, type JudgeScore, type RunStats } from '../engine/engine.ts'
import { loadVerifierImages } from '../judge/images.ts'
import { extractSession, sanitizeVerifierText, sessionEvents, sessionModelTarget, type SessionExtraction } from '../transcript/session.ts'
import { CriteriaResolver, type ResolvedCriteria } from '../config/criteria.ts'
import { DEFAULT_GROUND_TRUTH_NOTE, EMPTY_WORK_BASELINE, PROPOSAL_CRITERIA, buildPairwisePrompt, extractScore, renderDiagnostics, type Diagnostic, type ReviewStage } from '../scoring/core.ts'
import { resolveTopicDataDir, type SessionArtifactLocator } from '../transcript/topic-storage.ts'
import { PriceResolver, costUsd } from '../judge/pricing.ts'
import { probeWorkspaceChanges, renderWorkspaceChanges } from '../transcript/workspace.ts'
import { verifierActivityProjection } from './activity.ts'

export const name = 'llm-verifier'
export const inject = ['tools', 'agents', 'attachments', 'llm', 'sessionPersistence']
export { Config }
export * from '../scoring/core.ts'
export * from '../engine/engine.ts'
export * from '../engine/cache.ts'
export * from '../transcript/topic-storage.ts'
export * from '../judge/pricing.ts'
export * from '../transcript/workspace.ts'
export { callVerifier, RequestLimiter, type VerifierClientConfig, type VerifierImage, type UsageStats, type VerifierCompletion } from '../judge/caller.ts'

const criterionSchema = { type: 'object' as const, additionalProperties: false, properties: { id: { type: 'string' as const, required: true as const }, name: { type: 'string' as const, required: true as const }, description: { type: 'string' as const, required: true as const } } }
const statsSchema = { type: 'object' as const, additionalProperties: false, properties: { calls: { type: 'integer' as const, required: true as const }, attempts: { type: 'integer' as const, required: true as const }, retries: { type: 'integer' as const, required: true as const }, inputTokens: { type: 'integer' as const, required: true as const }, cachedInputTokens: { type: 'integer' as const, required: true as const }, outputTokens: { type: 'integer' as const, required: true as const }, reasoningTokens: { type: 'integer' as const, required: true as const }, cacheHits: { type: 'integer' as const, required: true as const }, cacheMisses: { type: 'integer' as const, required: true as const }, estimatedCostUsd: { type: 'number' as const, required: true as const }, topLogprobScores: { type: 'integer' as const, required: true as const }, explicitTagScores: { type: 'integer' as const, required: true as const }, usageIncomplete: { type: 'boolean' as const }, channelFallbacks: { type: 'integer' as const } } }
const criterionResultSchema = { type: 'object' as const, additionalProperties: false, properties: { id: { type: 'string' as const, required: true as const }, name: { type: 'string' as const, required: true as const }, scoreA: { type: 'number' as const, required: true as const }, scoreB: { type: 'number' as const, required: true as const } } }
/**
 * The per-criterion row `verifySession` reports: the compare engine's rows reduced to the
 * acceptance-facing `{id, name, score}` shape (`score` is compare's `scoreA`).
 *
 * Deliberately NOT {@link criterionResultSchema}: that one declares compare's `{scoreA, scoreB}`
 * rows, and the host rejects any key a tool's declared output schema does not mention — declaring
 * the wrong criterion shape here is exactly how the explicit session verifier broke.
 */
const acceptanceCriterionResultSchema = { type: 'object' as const, additionalProperties: false, properties: { id: { type: 'string' as const, required: true as const }, name: { type: 'string' as const }, score: { type: 'number' as const, required: true as const } } }
const commonParams = { criteria: { type: 'array' as const, items: criterionSchema }, repeats: { type: 'integer' as const }, images: { type: 'array' as const, items: { type: 'string' as const }, description: 'Optional HTTPS or data:image/...;base64 images. The selected DSH model must accept image input.' } }
/**
 * Review stage an explicit compare/select declares.
 *
 * Omitted keeps the historical artifact semantics, so an existing caller's verdict, cache key and
 * routing de-duplication credential are unchanged. `proposal` means neither side has been executed.
 */
const reviewStageParam = { type: 'string' as const, enum: ['proposal', 'artifact'] as const, description: 'Which stage both sides are in. proposal: unexecuted plans/drafts, scored against the proposal rubric (goal/constraints, feasibility, verification design) when criteria is omitted, and never evidence that the task was completed. artifact (default): completed work with its observed output.' }
/** Verified finding as it appears in a tool result; optional fields were dropped when unverifiable. */
const diagnosticSchema = { type: 'object' as const, additionalProperties: false, properties: { criterion: { type: 'string' as const }, checkpoint: { type: 'string' as const }, evidence: { type: 'string' as const, required: true as const }, finding: { type: 'string' as const, required: true as const }, action: { type: 'string' as const } } }
const diagnosticsSchema = { type: 'array' as const, items: diagnosticSchema, required: true as const }
const reviewStageField = { type: 'string' as const, required: true as const }
const criteriaSourceField = { type: 'string' as const, required: true as const }
function renderJson(value: unknown) { return [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] }
function positive(value: number | undefined, fallback: number, field: string): number { const result = value ?? fallback; if (!Number.isSafeInteger(result) || result <= 0) throw new Error('llm-verifier: ' + field + ' must be a positive integer'); return result }
function capped(value: number | undefined, fallback: number, maximum: number, field: string): number { const result = positive(value, fallback, field); if (result > maximum) throw new Error('llm-verifier: ' + field + ' must be at most ' + maximum); return result }
/** Hard ceilings for explicitly supplied evidence: the tools are model-driven, so they need their own bounds. */
const MAX_EXPLICIT_REPEATS = 8
const MAX_TRACK_STEPS = 32
const MAX_SESSION_CHARS = 2_000_000
/**
 * Redact, bound and validate one batch of caller-supplied evidence strings.
 * @param values - raw tool arguments in order.
 * @param maxItemChars - per-item character cap after redaction.
 * @param maxTotalChars - combined character cap across all items.
 * @param field - argument name used in error messages.
 * @returns Sanitized evidence in the original order.
 */
function explicitEvidence(values: readonly string[], maxItemChars: number, maxTotalChars: number, field: string): string[] {
  const items = values.map((value, index) => {
    if (typeof value !== 'string' || !value.trim()) throw new Error('llm-verifier: ' + field + '[' + index + '] must be a non-empty string')
    return sanitizeVerifierText(value, maxItemChars)
  })
  const total = items.reduce((sum, item) => sum + item.length, 0)
  if (total > maxTotalChars) throw new Error('llm-verifier: ' + field + ' is ' + total + ' characters after redaction; keep the combined evidence under ' + maxTotalChars + ' characters')
  return items
}
/**
 * Bounds for explicitly supplied evidence. The auto-routing knobs are reused as
 * a floor, never as a ceiling: tightening automatic routing must not silently
 * truncate a caller's explicit evidence, but the tools still need a hard bound.
 */
const EXPLICIT_MIN_ITEM_CHARS = 20_000
/**
 * Hard ceiling for the combined evidence of one explicit tool call. The previous
 * 600k ceiling could overflow the judge's context window before it compared
 * anything, so the cap is a fixed budget (~60k tokens) with an actionable error.
 */
const EXPLICIT_MAX_TOTAL_CHARS = 240_000
const EXPLICIT_MIN_TOTAL_CHARS = 120_000
const MAX_EXPLICIT_CANDIDATES = 16
const MAX_EXPLICIT_PLANNED_CALLS = 500
interface EvidenceBounds { evidenceMaxItemChars: number; evidenceMaxInputChars: number }
function explicitItemChars(selected: EvidenceBounds): number { return Math.max(selected.evidenceMaxItemChars, EXPLICIT_MIN_ITEM_CHARS) }
function explicitBudget(selected: EvidenceBounds): number { return Math.min(Math.max(selected.evidenceMaxInputChars * 2, EXPLICIT_MIN_TOTAL_CHARS), EXPLICIT_MAX_TOTAL_CHARS) }
function explicitCandidateLimit(): number { return MAX_EXPLICIT_CANDIDATES }
/**
 * Worst-case tournament pairs for a selection of `count` candidates.
 *
 * A hard upper bound, not an estimate: ring (N) plus every pivot-round pair (non-pivots x
 * pivots, plus pivot-vs-pivot). De-duplicating against the ring can only ever remove
 * pairs, so this never under-counts — which matters because the explicit select guard must reject
 * before any model request is issued.
 * @param count - candidate count.
 * @param pivots - pivot count the tournament will run with.
 * @returns The largest number of pairs the tournament can judge.
 */
function selectComparisonsUpperBound(count: number, pivots = 2): number {
  if (count <= 2) return 1
  // Ring edges plus every pivot-round pair, WITHOUT discounting the ring/pivot overlap.
  // The engine drops those duplicates, so this is a true upper bound for any pivot
  // count; the old two-pivot formula under-counted an explicit selection with more.
  const pivotCount = Math.max(0, Math.min(pivots, count))
  return count + (count - pivotCount) * pivotCount + (pivotCount * (pivotCount - 1)) / 2
}
/**
 * One judge's contribution to a verdict.
 *
 * Only `provider`/`model`/`label`/`ok`/`calls` are always present: a judge that
 * failed a job carries no score, so every score field is optional and the engine
 * omits it instead of assigning undefined.
 */
const judgeScoreSchema = { type: 'object' as const, additionalProperties: false, properties: { provider: { type: 'string' as const, required: true as const }, model: { type: 'string' as const, required: true as const }, label: { type: 'string' as const, required: true as const }, ok: { type: 'boolean' as const, required: true as const }, calls: { type: 'integer' as const, required: true as const }, error: { type: 'string' as const }, scoreA: { type: 'number' as const }, scoreB: { type: 'number' as const }, winner: { type: 'string' as const, enum: ['A', 'B', 'tie'] as const }, scores: { type: 'array' as const, items: { type: 'number' as const } }, ranking: { type: 'array' as const, items: { type: 'integer' as const } } } }
const judgesSchema = { type: 'array' as const, items: judgeScoreSchema, required: true as const }

interface SessionVerificationOptions { fromSeq?: number; toSeq?: number; includeAssistantText?: boolean; redactPatterns?: readonly string[]; maxChars?: number; repeats?: number }

interface SessionVerificationResult { sessionId: string; problem: string; score: number; baselineScore: number; winner: 'A' | 'B' | 'tie'; criteria: Array<{ id: string; name?: string; score: number }>; /** Located findings of the acceptance comparison; empty means "nothing locatable was reported". */ diagnostics: Diagnostic[]; fromSeq: number; toSeq: number; omittedCharacters: number; calls: number; stats: RunStats; judges: JudgeScore[]; agreement: number }

export function apply(ctx: Context, config: Config = {}): void {
  const services = ctx as Context & { attachments: AttachmentStore; sessionPersistence: SessionArtifactLocator & { list(signal?: AbortSignal): Promise<readonly unknown[]> } }
  const entry = resolveConfig(config)
  let limiter = new RequestLimiter(entry.maxConcurrency)
  const current = installVerifierSettings(ctx, entry, () => { limiter = new RequestLimiter(current().maxConcurrency) })
  // Automatic judge pricing: typed rates win, otherwise the installed pi-ai catalog and (when
  // enabled) the models.dev snapshot. One resolver per plugin instance keeps both tables cached.
  const priceResolver = new PriceResolver()
  /**
   * Rates in effect for one route.
   *
   * The operator's typed rates always win. Otherwise the installed catalog prices the route
   * offline, and models.dev is consulted only when that misses. Nothing is ever inferred from a
   * model id alone: the same id sells for 0.10/0.40 at one reseller and 0.65/1.45 at another, so
   * a cross-provider guess would be a fabricated number in a cost column. `priceProviderOverride`
   * is how an operator points a reseller route at the list price they chose to follow.
   * @param provider - route's provider id.
   * @param model - route's model id.
   * @param selected - configuration in effect.
   * @returns The rates plus the source that answered, never throwing.
   */
  const pricesFor = (provider: string, model: string, selected: ReturnType<typeof current>) => priceResolver.resolve(provider, model, {
    manual: {
      input: selected.estimatedInputUsdPerMillion,
      output: selected.estimatedOutputUsdPerMillion,
      cachedInput: selected.estimatedCachedInputUsdPerMillion,
    },
    fromCatalog: selected.autoPriceFromCatalog,
    online: selected.autoPriceOnline,
    ...(selected.priceProviderOverride ? { overrideProvider: selected.priceProviderOverride } : {}),
  })
  const topics = new Map<string, { dataDir: string; cache: ScoreCache; capabilities: TopLogprobCapabilityCache; flights: SingleFlight<{ value: CachedPairScore; hit: boolean }> }>()
  const topic = (header: SessionHeader) => {
    const selected = current()
    const dataDir = resolveTopicDataDir(services.sessionPersistence, header, selected.cacheDir)
    const id = String(header.id)
    const existing = topics.get(id)
    if (existing?.dataDir === dataDir) return existing
    const cacheFile = resolveCacheFile(dataDir)
    const created = { dataDir, cache: new ScoreCache(cacheFile, selected.cacheMaxEntries), capabilities: new TopLogprobCapabilityCache(resolveCapabilityFile(dataDir)), flights: new SingleFlight<{ value: CachedPairScore; hit: boolean }>() }
    topics.set(id, created)
    return created
  }
  const requireAgent = (agent: Agent | undefined): Agent => {
    const selected = agent ?? ctx.agents.currentInitiator()
    if (selected === undefined) throw new Error('llm-verifier: verifier tools require an agent-owned topic so their data can follow topic deletion')
    return selected
  }
  // The configured rubric (preset, or a markdown file) is the one every automatic decision and
  // every explicit tool without its own `criteria` argument scores with. Resolved through a
  // cache so an unchanged file costs one read per boundary, and a broken file degrades to the
  // coding preset instead of disabling the gate.
  const criteriaResolver = new CriteriaResolver()
  const configuredCriteria = () => criteriaResolver.resolve(current().criteriaPreset, current().criteriaFile)
  /**
   * Which review stage an explicit call declared.
   *
   * Omitted keeps the historical artifact semantics, so an existing caller's verdict, cache key
   * and routing de-duplication credential are byte-identical. An unknown value is refused rather
   * than silently treated as an artifact: the caller must know what it was scored against.
   * @param value - the `review_stage` argument.
   * @returns The resolved stage.
   */
  const parseReviewStage = (value: unknown): ReviewStage => {
    if (value === undefined || value === 'artifact') return 'artifact'
    if (value === 'proposal') return 'proposal'
    throw new Error('llm-verifier: review_stage must be proposal or artifact')
  }
  /**
   * The rubric one compare/select actually scores with.
   *
   * An explicit `criteria` always wins (the caller keeps control). Otherwise the stage picks the
   * default: `proposal` scores with the narrow proposal rubric, `artifact` with the configured
   * one. The resolved source is reported in the verdict so a caller can always tell what it was
   * judged against, instead of having to infer it from a score.
   * @param stage - the resolved review stage.
   * @param criteriaInput - the caller's `criteria` argument, if any.
   * @returns The rubric plus its reported source.
   */
  const stageRubric = async (stage: ReviewStage, criteriaInput: unknown): Promise<ResolvedCriteria> => {
    if (criteriaInput !== undefined) return { criteria: normalizeCriteria(criteriaInput), source: 'explicit' }
    if (stage === 'proposal') return { criteria: PROPOSAL_CRITERIA, source: 'proposal' }
    return configuredCriteria()
  }
  /**
   * Task domain the prompt's role sentence names, taken from the rubric that was resolved.
   *
   * `coding` and the unknown-domain sources (`custom`/`fallback`) keep the historical wording;
   * a research/writing/ops rubric no longer tells the judge it is reading a coding trajectory.
   * @param rubric - the rubric in effect.
   * @returns The domain string to forward to the prompt builder.
   */
  const rubricDomain = (rubric: ResolvedCriteria): string => rubric.source
  /**
   * Build the judge ensemble for one topic.
   *
   * Takes a session header rather than an Agent because callers may not have a current initiator.
   * The capability memory still needs a topic, so callers pass the relevant session header.
   * @param header - session header owning the topic whose sidecars the judges use.
   * @returns The engine plus the resolved configuration it was built from.
   */
  const engineForHeader = async (header: SessionHeader) => {
    const selected = current()
    const topicEntry = topic(header)
    // One client per configured judge: the judge identity is part of the scoring
    // cache key, so each judge caches and de-duplicates independently. `judges[0]`
    // is the primary, which keeps a single-judge configuration on exactly the old path.
    const clients: VerifierClientConfig[] = []
    for (const judge of selected.judges) {
      await ctx.llm.resolveCallConfig({ provider: judge.provider, model: judge.model, ...(judge.reasoningEffort ? { reasoningEffort: judge.reasoningEffort as never } : {}), maxTokens: judge.maxTokens })
      clients.push({ ctx, llm: ctx.llm, attachments: services.attachments, topLogprobCapabilities: topicEntry.capabilities, provider: judge.provider, model: judge.model, temperature: selected.temperature, label: judge.label, ...(judge.reasoningEffort ? { reasoningEffort: judge.reasoningEffort } : {}), maxTokens: judge.maxTokens, timeoutMs: selected.timeoutMs, maxRetries: selected.maxRetries, retryBaseDelayMs: selected.retryBaseDelayMs, limiter })
    }
    // One rate table for the whole invocation, taken from the primary judge: the engine reports
    // one cost line per call, exactly as it did with the operator's single manual table.
    const prices = await pricesFor(selected.provider, selected.model, selected)
    return { verifier: new VerifierEngine(clients, selected.maxConcurrency, topicEntry.cache, { input: prices.input, output: prices.output, cachedInput: prices.cachedInput }, topicEntry.flights), selected, prices }
  }
  const engine = async (agent: Agent) => engineForHeader(agent.session.header)
  const images = (values: readonly string[] | undefined, signal: AbortSignal) => loadVerifierImages(values, signal)
  const route = (selected: { provider: string; model: string }) => ({ provider: selected.provider, model: selected.model })
  const requireEnabled = () => { if (!current().enabled) throw new Error('llm-verifier: verifier tools are disabled — enable them in Settings → LLM Verifier') }
  /**
   * Run one explicit tool call and annotate its value with the route that produced it.
   *
   * The route is part of the tool result rather than telemetry: callers need to know
   * which provider/model answered, and no dashboard or sidecar owns that fact anymore.
   */
  const record = async <T>(_toolName: string, _agent: Agent, operation: () => Promise<{ result: T; selected: { provider: string; model: string } }>, _phase = 'explicit'): Promise<T & { provider: string; model: string }> => {
    const completed = await operation()
    return { ...completed.result as T & object, ...route(completed.selected) } as T & { provider: string; model: string }
  }
  /** Host-observed workspace changes inside the reviewed range, degraded to undefined on any failure (D10). */
  const workspaceEvidence = async (agent: Agent, extracted: SessionExtraction, signal: AbortSignal): Promise<string | undefined> => {
    const selected = current()
    if (!selected.workspaceEvidence) return undefined
    const source = probeWorkspaceChanges(ctx)
    if (source === undefined) return undefined
    // Only the changes inside the range being reviewed: a later turn's edits are not evidence for
    // (nor against) the work this verification reads.
    const events = sessionEvents(agent.session).filter(event => event.seq >= extracted.fromSeq && event.seq <= extracted.toSeq)
    const rendered = await renderWorkspaceChanges(events, String(agent.id), source, {
      maxItemChars: selected.evidenceMaxItemChars,
      maxInputChars: selected.evidenceMaxInputChars,
      warn: message => ctx.logger.warn(message),
    }, signal).catch(error => {
      ctx.logger.warn('llm-verifier workspace evidence unavailable: ' + (error instanceof Error ? error.message : String(error)))
      return ''
    })
    return rendered.trim() === '' ? undefined : rendered
  }
  const verifySession = async (agent: Agent, options: SessionVerificationOptions, signal: AbortSignal): Promise<SessionVerificationResult & { provider: string; model: string }> => record('verifier_current_session', agent, async () => {
    const extracted = await extractSession(agent, async (ref: ImageAttachmentRef) => { const stored = await services.attachments.readImage(ref, signal); return { data: stored.data, mediaType: stored.ref.mediaType } }, { fromSeq: options.fromSeq, toSeq: options.toSeq, includeAssistantText: options.includeAssistantText, redactPatterns: options.redactPatterns, maxChars: options.maxChars })
    if (!extracted.problem.trim()) throw new Error('llm-verifier: no direct user task found in the selected session range — widen from_seq so the task statement is included')
    const evidence = await workspaceEvidence(agent, extracted, signal)
    const { verifier, selected } = await engine(agent)
    const rubric = await configuredCriteria()
    const repeats = positive(options.repeats, 2, 'repeats')
    // An EXPLICIT call needs its own ceiling: the tool is model-driven, so a large rubric
    // times repeats times judges could spend thousands of calls before returning anything.
    const planned = rubric.criteria.length * repeats * selected.judges.length
    if (planned > MAX_EXPLICIT_PLANNED_CALLS) throw new Error('llm-verifier: this session verification would issue about ' + planned + ' judge calls; reduce repeats, criteria or judges')
    const compared = await verifier.compare({ problem: extracted.problem, candidateA: extracted.trace, candidateB: EMPTY_WORK_BASELINE, ...(evidence === undefined ? {} : { context: evidence }), criteria: rubric.criteria, ...(rubric.groundTruthNote ? { groundTruthNote: rubric.groundTruthNote } : {}), repeats, images: extracted.images }, signal)
    const result: SessionVerificationResult = { sessionId: extracted.sessionId, problem: extracted.problem, score: compared.scoreA, baselineScore: compared.scoreB, winner: compared.winner, criteria: compared.criteria.map(row => ({ id: row.id, name: row.name, score: row.scoreA })), diagnostics: compared.diagnostics, fromSeq: extracted.fromSeq, toSeq: extracted.toSeq, omittedCharacters: extracted.omittedCharacters, calls: compared.calls, stats: compared.stats, judges: compared.judges, agreement: compared.agreement }
    return { result, selected }
  }, 'explicit')
  ctx.on('agent/disposed', ({ agent }) => {
    topics.delete(String(agent.id))
  })

  ctx.inject(['sessionProjections'], (scope) => {
    scope.effect(async () => {
      const handle = await scope.sessionProjections.register(verifierActivityProjection)
      return () => { void handle.dispose() }
    }, 'llm-verifier: session activity projection')
  })

  ctx.tools.register(defineTool({ name: 'verifier_compare', host: 'independent', description: 'Use autonomously when exactly two substantive answers, patches, plans, or execution trajectories need an independent evidence-based comparison and the choice is consequential or uncertain. Do not use for trivial deterministic questions or when there is only one candidate. Uses the verifier model selected in DSH Settings (or the configured judge ensemble) with top-logprob A–T expectations when supported and explicit-tag fallback otherwise. Pass review_stage="proposal" when neither side has been executed yet: the default rubric then becomes goal/constraints, feasibility and verification design, and the verdict reports reviewStage and criteriaSource. A proposal win is never evidence that the task was completed.', parameters: { problem: { type: 'string', required: true }, candidate_a: { type: 'string', required: true }, candidate_b: { type: 'string', required: true }, review_stage: reviewStageParam, ...commonParams }, output: { schema: { type: 'object', additionalProperties: false, properties: { scoreA: { type: 'number', required: true }, scoreB: { type: 'number', required: true }, winner: { type: 'string', enum: ['A', 'B', 'tie'], required: true }, criteria: { type: 'array', items: criterionResultSchema, required: true }, identical: { type: 'boolean' }, reviewStage: reviewStageField, criteriaSource: criteriaSourceField, diagnostics: diagnosticsSchema, agreement: { type: 'number', required: true }, calls: { type: 'integer', required: true }, stats: { ...statsSchema, required: true }, provider: { type: 'string', required: true }, model: { type: 'string', required: true }, judges: judgesSchema } }, render: (_args, value) => renderJson(value) }, timeoutMs: entry.timeoutMs * 20, async execute(args, exec) { requireEnabled(); const agent = requireAgent(exec.agent); return record('verifier_compare', agent, async () => { const { verifier, selected } = await engine(agent); const [problem, candidateA, candidateB] = explicitEvidence([args.problem, args.candidate_a, args.candidate_b], explicitItemChars(selected), explicitBudget(selected), 'compare input'); const stage = parseReviewStage(args.review_stage); const rubric = await stageRubric(stage, args.criteria); const repeats = capped(args.repeats, 2, MAX_EXPLICIT_REPEATS, 'repeats'); const planned = rubric.criteria.length * repeats * selected.judges.length; if (planned > MAX_EXPLICIT_PLANNED_CALLS) throw new Error('llm-verifier: this comparison would issue about ' + planned + ' judge calls; reduce repeats, criteria or judges'); const result = await verifier.compare({ problem, candidateA, candidateB, criteria: rubric.criteria, ...(rubric.groundTruthNote ? { groundTruthNote: rubric.groundTruthNote } : {}), repeats, reviewStage: stage, domain: rubricDomain(rubric), images: await images(args.images, exec.signal) }, exec.signal); return { result: { ...result, reviewStage: stage, criteriaSource: rubric.source }, selected } }) } }))

  ctx.tools.register(defineTool({ name: 'verifier_select', host: 'independent', description: 'Use autonomously when three or more substantive candidate answers, patches, plans, or trajectories must be ranked and an independent choice is valuable. Use verifier_compare for exactly two candidates. Generating extra candidates pays off only when the artifact is a final deliverable and choosing wrong is expensive: produce them (for example with parallel subagents), then rank the real ones here. Do not pad the list with near-duplicates. Deterministic orchestrators should call this directly once they have three or more real candidates. Pass review_stage="proposal" to rank unexecuted plans or drafts: the default rubric then becomes goal/constraints, feasibility and verification design, and the verdict reports reviewStage and criteriaSource — relative shares, never an acceptance result.', parameters: { problem: { type: 'string', required: true }, candidates: { type: 'array', items: { type: 'string' }, required: true }, review_stage: reviewStageParam, ...commonParams, pivots: { type: 'integer' }, seed: { type: 'integer' } }, output: { schema: { type: 'object', additionalProperties: false, properties: { index: { type: 'integer', required: true }, best: { type: 'string', required: true }, identical: { type: 'boolean' }, reviewStage: reviewStageField, criteriaSource: criteriaSourceField, diagnostics: diagnosticsSchema, scores: { type: 'array', items: { type: 'number' }, required: true }, ranking: { type: 'array', items: { type: 'integer' }, required: true }, pivots: { type: 'array', items: { type: 'integer' }, required: true }, comparisons: { type: 'integer', required: true }, calls: { type: 'integer', required: true }, stats: { ...statsSchema, required: true }, provider: { type: 'string', required: true }, model: { type: 'string', required: true }, judges: judgesSchema } }, render: (_args, value) => renderJson(value) }, timeoutMs: entry.timeoutMs * 100, async execute(args, exec) { requireEnabled(); const agent = requireAgent(exec.agent); return record('verifier_select', agent, async () => { const { verifier, selected } = await engine(agent); const limit = explicitCandidateLimit(); if (args.candidates.length > limit) throw new Error('llm-verifier: candidates must contain at most ' + limit + ' entries'); const candidates = explicitEvidence(args.candidates, explicitItemChars(selected), explicitBudget(selected), 'candidates'); const stage = parseReviewStage(args.review_stage); const rubric = await stageRubric(stage, args.criteria); const criteria = rubric.criteria; const repeats = capped(args.repeats, 2, MAX_EXPLICIT_REPEATS, 'repeats'); const pivots = capped(args.pivots, 2, Math.max(1, candidates.length), 'pivots'); const planned = selectComparisonsUpperBound(candidates.length, pivots) * criteria.length * repeats * selected.judges.length; if (planned > MAX_EXPLICIT_PLANNED_CALLS) throw new Error('llm-verifier: this selection would issue about ' + planned + ' judge calls (candidates x criteria x repeats x judges); reduce candidates, pivots, criteria, repeats or judges'); const result = await verifier.select({ problem: sanitizeVerifierText(args.problem, explicitItemChars(selected)), candidates, criteria, ...(rubric.groundTruthNote ? { groundTruthNote: rubric.groundTruthNote } : {}), repeats, pivots, seed: args.seed ?? 0, reviewStage: stage, domain: rubricDomain(rubric), images: await images(args.images, exec.signal) }, exec.signal); return { result: { ...result, reviewStage: stage, criteriaSource: rubric.source }, selected } }) } }))

  ctx.tools.register(defineTool({ name: 'verifier_track', host: 'independent', description: 'Use autonomously for a genuinely multi-step task when progress at explicit checkpoints is uncertain or needs evidence-based measurement. Deterministic goal/workflow orchestrators should call this directly when real checkpoints already exist. Do not use for a single completed answer or invent checkpoints.', parameters: { problem: { type: 'string', required: true }, steps: { type: 'array', items: { type: 'string' }, required: true }, checkpoints: { type: 'array', items: { type: 'integer' }, required: true }, repeats: commonParams.repeats, images: commonParams.images }, output: { schema: { type: 'object', additionalProperties: false, properties: { scores: { type: 'array', items: { type: 'number' }, required: true }, perRepeat: { type: 'array', items: { type: 'array', items: { type: 'number' } }, required: true }, diagnostics: diagnosticsSchema, calls: { type: 'integer', required: true }, stats: { ...statsSchema, required: true }, provider: { type: 'string', required: true }, model: { type: 'string', required: true }, judges: judgesSchema } }, render: (_args, value) => renderJson(value) }, timeoutMs: entry.timeoutMs * 20, async execute(args, exec) { requireEnabled(); const agent = requireAgent(exec.agent); return record('verifier_track', agent, async () => { const { verifier, selected } = await engine(agent); if (args.steps.length > MAX_TRACK_STEPS) throw new Error('llm-verifier: steps must contain at most ' + MAX_TRACK_STEPS + ' entries'); const steps = explicitEvidence(args.steps, explicitItemChars(selected), explicitBudget(selected), 'steps'); const result = await verifier.track(sanitizeVerifierText(args.problem, explicitItemChars(selected)), steps, args.checkpoints, capped(args.repeats, 2, MAX_EXPLICIT_REPEATS, 'repeats'), exec.signal, await images(args.images, exec.signal)); return { result, selected } }) } }))

  ctx.tools.register(defineTool({ name: 'verifier_current_session', host: 'independent', description: 'Explicitly verify the current DSH session. Extracts the session, applies redaction and bounds, then sends the evidence to the configured verifier model.', parameters: { from_seq: { type: 'integer' }, to_seq: { type: 'integer' }, include_assistant_text: { type: 'boolean' }, redact_patterns: { type: 'array', items: { type: 'string' } }, max_chars: { type: 'integer' }, repeats: { type: 'integer' } }, output: { schema: { type: 'object', additionalProperties: false, properties: { sessionId: { type: 'string', required: true }, problem: { type: 'string', required: true }, score: { type: 'number', required: true }, baselineScore: { type: 'number', required: true }, winner: { type: 'string', enum: ['A', 'B', 'tie'], required: true }, criteria: { type: 'array', items: acceptanceCriterionResultSchema, required: true }, diagnostics: diagnosticsSchema, fromSeq: { type: 'integer', required: true }, toSeq: { type: 'integer', required: true }, omittedCharacters: { type: 'integer', required: true }, agreement: { type: 'number', required: true }, calls: { type: 'integer', required: true }, stats: { ...statsSchema, required: true }, provider: { type: 'string', required: true }, model: { type: 'string', required: true }, judges: judgesSchema } }, render: (_args, value) => renderJson(value) }, timeoutMs: entry.timeoutMs * 20, async execute(args, exec) { requireEnabled(); const agent = requireAgent(exec.agent); return verifySession(agent, { fromSeq: args.from_seq, toSeq: args.to_seq, includeAssistantText: args.include_assistant_text, redactPatterns: args.redact_patterns, maxChars: args.max_chars === undefined ? undefined : capped(args.max_chars, 200000, MAX_SESSION_CHARS, 'max_chars'), repeats: capped(args.repeats, 2, MAX_EXPLICIT_REPEATS, 'repeats') }, exec.signal) } }))
}
