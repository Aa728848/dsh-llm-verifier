import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: the registry behind `ctx.slots` is a service of this package, so its `Context`
// declaration has to be in this program for the registrations below to be type-checked at all.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-responsive/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  zh, en, dictionaries, toolLabels, tFormat, useLanguage, detectLanguage,
  compact, money, duration, dateTime, type I18nDict,
  resolveCacheDirOnSave, sameSettingValue, sectionForSave,
  computeJudgeCount,
} from '../model/client-i18n.ts'
import { CRITERIA_PRESETS, DEFAULT_GROUND_TRUTH_NOTE, buildPairwisePrompt } from '../../scoring/core.ts'
import {
  type ExtraJudgeDraft,
  MAX_EXTRA_JUDGES,
  normalizeExtraJudges,
  judgeIdentity,
  judgeConflict,
  addExtraJudge,
  removeExtraJudge,
  serializeExtraJudges,
} from '../model/client-judges.ts'
import { startSettingsPageLoad } from '../model/client-loading.ts'
import { registerVerifierActivity } from '../model/client-activity.ts'
import {
  fallbackUseMediaQuery,
  readHostModelCatalog,
  type ModelCatalogFailureView,
  type ModelCatalogRemote,
  type ModelProviderGroupView,
  type NativeDocumentPortalHook,
  type NativeMediaQueryHook,
  type NativeMobileHook,
  type RemoteCatalogServiceGetter,
} from '../model/client-native-model.ts'
import { HostModelSelect } from './host-model-select.tsx'
import {
  FIELDS,
  SECTIONS,
  SETTINGS_TABS,
  acceptsNumber,
  isFieldChanged,
  isFieldEnabled,
  issueMap,
  issueMessageKey,
  resetField,
  sectionSummary,
  renderTabSections,
  textIssue,
  validateValues,
  valuesFromView,
  type FieldIssue,
  type FieldSpec,
  type Format,
  type SettingsTabId,
  type Translate,
  type Values,
} from '../model/client-fields.ts'

export type { Values } from '../model/client-fields.ts'

export {
  zh, en, dictionaries, toolLabels, tFormat, useLanguage, detectLanguage, compact, money, duration, dateTime, type I18nDict,
  resolveCacheDirOnSave, sameSettingValue, sectionForSave,
  computeJudgeCount,
}

const NS = 'llm-verifier'
export interface Loaded { settings: SettingsNamespaceView; writable: boolean }
interface ModelCatalogState {
  groups: readonly ModelProviderGroupView[]
  failures: readonly ModelCatalogFailureView[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
}
interface VerifierRemote extends ModelCatalogRemote {
  $on?(event: string, listener: (...args: unknown[]) => void): () => void
  settings: {
      describe(): Promise<{
        ok: boolean
        value: { writable: boolean; namespaces: readonly SettingsNamespaceView[] }
        error: { message: string }
      }>
      /**
       * Merge a patch into the stored section. Absent keys keep their stored
       * value, so this cannot undo an override.
       */
      update(
        ns: string,
        patch: Record<string, unknown>,
        expectedRevision: number | undefined,
      ): Promise<{
        ok: boolean
        value: SettingsNamespaceView
        error: { message: string }
      }>
      /**
       * Replace the stored section wholesale, so keys left out re-inherit the
       * composition base. Optional: a host without it falls back to 'update'
       * with every draft value pinned.
       */
      replace?(
        ns: string,
        section: Record<string, unknown>,
        expectedRevision: number | undefined,
      ): Promise<{
        ok: boolean
        value: SettingsNamespaceView
        error: { message: string }
      }>
  }
}

interface VerifierSettingsProps {
  remote: VerifierRemote
  getRemoteService?: RemoteCatalogServiceGetter
  useMobile?: NativeMobileHook
  useMediaQuery?: NativeMediaQueryHook
  useDocumentPortal?: NativeDocumentPortalHook
}
const shell: React.CSSProperties = { width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 16, padding: '0 0 24px', color: 'var(--dsw-alias-label-primary)' }
const settingsHeader: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 }
const settingsHeading: React.CSSProperties = { margin: 0, fontSize: 16, fontWeight: 500, lineHeight: '24px', color: 'var(--dsw-alias-label-primary)' }
const settingsIntro: React.CSSProperties = { margin: 0, fontSize: 13, lineHeight: '20px', color: 'var(--dsw-alias-label-tertiary)' }
const statusChips: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }
const statusChip: React.CSSProperties = { padding: '1px 8px', borderRadius: 999, border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-secondary)', fontSize: 11, lineHeight: '18px' }
const panelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', minWidth: 0 }
const group: React.CSSProperties = { width: '100%', display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--dsw-alias-border-l2)', marginTop: 16 }
const sectionTitle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '14px 0 6px', border: 0, background: 'transparent', textAlign: 'left', font: 'inherit', color: 'var(--dsw-alias-label-primary)' }
const sectionHeadingStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, lineHeight: '20px' }
const sectionSummaryStyle: React.CSSProperties = { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: '1 1 auto' }
const badgeStyle: React.CSSProperties = { flex: '0 0 auto', padding: '0 6px', borderRadius: 999, fontSize: 11, lineHeight: '16px', color: 'var(--dsw-alias-label-tertiary)', border: '1px solid var(--dsw-alias-border-l2)' }
const linkButton: React.CSSProperties = { border: 0, background: 'transparent', padding: 0, font: 'inherit', fontSize: 12, lineHeight: '18px', cursor: 'pointer', color: 'var(--dsw-alias-link)' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 24px', padding: '14px 0', borderBottom: '1px solid var(--dsw-alias-border-l2)' }
const subRow: React.CSSProperties = { paddingTop: 6, borderBottom: '1px solid var(--dsw-alias-border-l2)' }
const labelCell: React.CSSProperties = { flex: '1 1 200px', minWidth: 0 }
const controlCell: React.CSSProperties = { flex: '0 1 280px', maxWidth: '100%', minWidth: 0, display: 'flex', justifyContent: 'flex-end' }
/** The switch is a fixed 40px glyph; this cell keeps it on the same right edge as every other control. */
const toggleCell: React.CSSProperties = { width: '100%', display: 'flex', justifyContent: 'flex-end' }
const fieldTitle: React.CSSProperties = { fontSize: 14, fontWeight: 400, lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' }
const fieldHelp: React.CSSProperties = { fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)', marginTop: 2 }
const fullLine: React.CSSProperties = { flex: '1 1 100%', margin: '0 0 2px', fontSize: 12, lineHeight: '18px' }
const unitStyle: React.CSSProperties = { flex: '0 0 auto', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }
const sliderStyle: React.CSSProperties = { width: '100%', margin: 0, accentColor: 'var(--dsw-alias-state-business-primary)' }
const judgeCard: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, padding: 12, borderRadius: 12, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-specific-input-major)' }
const judgeGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))', gap: 10 }
const judgeField: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }
const judgeFieldLabel: React.CSSProperties = { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: '18px' }
/** Every input and select shares one box, including the fields inside judge cards. */
const controlStyle: React.CSSProperties = { boxSizing: 'border-box', width: '100%', height: 36, borderRadius: 8, color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-specific-input-major)', border: '1px solid var(--dsw-alias-border-l2)', font: 'inherit', fontSize: 14, lineHeight: '22px', outline: 'none' }
const selectStyle: React.CSSProperties = { ...controlStyle, padding: '0 34px 0 12px' }
const inputStyle: React.CSSProperties = { ...controlStyle, padding: '0 12px' }
const toggleStyle = (enabled: boolean): React.CSSProperties => ({ position: 'relative', flex: '0 0 auto', width: 40, height: 22, padding: 0, border: 0, borderRadius: 999, cursor: 'pointer', transition: 'background .15s ease', background: enabled ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-specific-input-major)' })
const toggleThumbStyle = (enabled: boolean): React.CSSProperties => ({ position: 'absolute', top: 3, left: enabled ? 21 : 3, width: 16, height: 16, borderRadius: '50%', background: 'var(--dsw-static-neutral-00)', boxShadow: '0 1px 3px rgba(0,0,0,.28)', transition: 'left .15s ease' })
const muted: React.CSSProperties = { color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }
/** Chart palette rides the state aliases so bars and line stay legible in both themes. */
/** Status chip tones; each one mixes its own state token, so a fill, a ring and its text move together. */
type StatusTone = 'pass' | 'warn' | 'error' | 'neutral'
function toneChip(tone: StatusTone): React.CSSProperties {
  const token = tone === 'error' ? 'var(--dsw-alias-state-error-primary)'
    : tone === 'warn' ? 'var(--dsw-alias-state-warn-primary)'
      : tone === 'pass' ? 'var(--dsw-alias-state-success-primary)'
        : 'var(--dsw-alias-state-business-primary)'
  return {
    background: `color-mix(in srgb, ${token} 14%, transparent)`,
    border: `1px solid color-mix(in srgb, ${token} 32%, transparent)`,
    // Amber's 500 step is a fill; its 600 step is the readable text rung.
    color: tone === 'warn' ? 'var(--dsw-alias-state-warn-label)' : token,
  }
}
const toolColors: Record<string, string> = { verifier_route_classify: '#d97706', verifier_compare: '#4f8cff', verifier_select: '#8b6df6', verifier_track: '#2fc5c9', verifier_current_session: '#f5a524' }

function record(value: unknown): Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {} }
function values(view: SettingsNamespaceView): Values { return valuesFromView(record(view.value)) }
function message(error: unknown): string { return error instanceof Error ? error.message : String(error) }
/** The endpoint answered but rejected the request: a transport fallback would only repeat it. */
class EndpointError extends Error {}
function endOfToday(): number { const date = new Date(); date.setHours(0,0,0,0); date.setDate(date.getDate() + 1); return date.getTime() }

const SETTINGS_CSS = `
.llm-verifier-segments { position: relative; display: inline-flex; align-items: center; gap: 2px; padding: 2px; box-sizing: border-box; border-radius: 7px; background: var(--dsw-specific-input-major); }
.llm-verifier-segments::before { content: ""; position: absolute; left: 0; top: 0; width: var(--llm-verifier-pill-w, 0px); height: var(--llm-verifier-pill-h, 0px); border-radius: 7px; background: var(--dsw-alias-bg-module-platform); box-shadow: 0 1px 2px var(--dsw-alias-bg-mask-2); opacity: 0; pointer-events: none; transform: translate(var(--llm-verifier-pill-x, 0px), var(--llm-verifier-pill-y, 0px)); }
.llm-verifier-segments[data-pill]::before { opacity: 1; transition: transform 180ms cubic-bezier(.2,.8,.2,1), width 180ms cubic-bezier(.2,.8,.2,1), height 180ms cubic-bezier(.2,.8,.2,1); }
body[data-ds-dark-theme] .llm-verifier-segments::before { background: rgba(255,255,255,.14); box-shadow: none; }
.llm-verifier-segments > * { position: relative; z-index: 1; }
.llm-verifier-segment { appearance: none; margin: 0; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font: inherit; font-size: 14px; font-weight: 500; line-height: 18px; padding: 3px 12px; transition: color 120ms ease; }
.llm-verifier-segment:hover:not([data-active]) { color: var(--dsw-alias-label-primary); }
.llm-verifier-segment[data-active] { color: var(--dsw-alias-label-primary); }
.llm-verifier-segment:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.llm-verifier-segment:disabled { cursor: not-allowed; opacity: .45; }
.llm-verifier-segments-compact .llm-verifier-segment { font-size: 12px; line-height: 18px; padding: 3px 10px; }
.llm-verifier-settings-tabs { display: flex; align-self: stretch; flex-wrap: wrap; width: 100%; }
.llm-verifier-settings-tabs > [role="tab"] { flex: 1 1 0; min-width: max-content; }
.llm-verifier-settings-tab-icon { width: 15px; height: 15px; margin-right: 6px; vertical-align: -2px; }
.llm-verifier-settings-pages { position: relative; min-width: 0; }
.llm-verifier-settings-leaving { position: absolute; inset: 0 0 auto; pointer-events: none; }
.llm-verifier-settings-panel { min-width: 0; }
.llm-verifier-settings-panel[data-enter] { animation: llm-verifier-page-in 180ms cubic-bezier(.2,.8,.2,1); }
.llm-verifier-settings-panel[data-enter="back"], .llm-verifier-settings-panel[data-leave="forward"] { --llm-verifier-page-shift: -20px; }
.llm-verifier-settings-panel[data-enter="forward"], .llm-verifier-settings-panel[data-leave="back"] { --llm-verifier-page-shift: 20px; }
.llm-verifier-settings-panel[data-leave] { animation: llm-verifier-page-out 180ms cubic-bezier(.2,.8,.2,1) forwards; }
@keyframes llm-verifier-page-in { from { opacity: 0; transform: translateX(var(--llm-verifier-page-shift)); filter: blur(2px); } to { opacity: 1; transform: none; filter: blur(0); } }
@keyframes llm-verifier-page-out { from { opacity: 1; transform: none; filter: blur(0); } to { opacity: 0; transform: translateX(var(--llm-verifier-page-shift)); filter: blur(2px); } }
@media (prefers-reduced-motion: reduce) { .llm-verifier-settings-panel[data-enter], .llm-verifier-settings-panel[data-leave] { animation: none; } }
`

interface SlidingOption<T extends string> {
  value: T
  label: string
  icon?: React.ReactNode
  id?: string
  controls?: string
}

function syncSlidingPill(control: HTMLDivElement | null): void {
  if (!control) return
  const active = control.querySelector('[data-active]')
  if (!(active instanceof HTMLElement)) {
    control.removeAttribute('data-pill')
    return
  }
  const box = control.getBoundingClientRect()
  const item = active.getBoundingClientRect()
  if (box.width === 0 || item.width === 0) {
    control.removeAttribute('data-pill')
    return
  }
  control.style.setProperty('--llm-verifier-pill-x', `${item.left - box.left - control.clientLeft}px`)
  control.style.setProperty('--llm-verifier-pill-y', `${item.top - box.top - control.clientTop}px`)
  control.style.setProperty('--llm-verifier-pill-w', `${item.width}px`)
  control.style.setProperty('--llm-verifier-pill-h', `${item.height}px`)
  control.setAttribute('data-pill', '')
}

function SlidingSegments<T extends string>(props: {
  label: string
  options: readonly SlidingOption<T>[]
  value: T
  onPick(value: T): void
  disabled?: boolean
  role?: 'group' | 'tablist'
  className?: string
  compact?: boolean
}) {
  const group = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { syncSlidingPill(group.current) })
  useLayoutEffect(() => {
    const control = group.current
    if (!control || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => syncSlidingPill(control))
    observer.observe(control)
    return () => observer.disconnect()
  }, [])
  const tabs = props.role === 'tablist'
  const classes = ['llm-verifier-segments', props.compact ? 'llm-verifier-segments-compact' : '', props.className ?? ''].filter(Boolean).join(' ')
  return <div ref={group} className={classes} role={props.role ?? 'group'} aria-label={props.label}>
    {props.options.map(option => <button
      key={option.value}
      id={option.id}
      type="button"
      className="llm-verifier-segment"
      role={tabs ? 'tab' : 'button'}
      data-active={option.value === props.value ? '' : undefined}
      aria-selected={tabs ? option.value === props.value : undefined}
      aria-pressed={tabs ? undefined : option.value === props.value}
      aria-controls={option.controls}
      disabled={props.disabled}
      onClick={() => { if (option.value !== props.value) props.onPick(option.value) }}
    >{option.icon}{option.label}</button>)}
  </div>
}

function SettingsTabIcon({ id }: { id: SettingsTabId }) {
  const paths: Record<SettingsTabId, React.ReactNode> = {
    general: <path d="M4 8h6M14 8h6M12 5.4v5.2M4 16h16M8 13.4v5.2"/>,
    judges: <><path d="M12 3.4 19 6v5.2c0 4.3-2.8 7.5-7 9.4-4.2-1.9-7-5.1-7-9.4V6z"/><path d="m8.8 12 2.1 2.1 4.3-4.3"/></>,
    limits: <><path d="M4.2 16a8 8 0 1 1 15.6 0"/><path d="m12 12 4-4M8 16h8"/></>,
    data: <><ellipse cx="12" cy="5.5" rx="7" ry="3"/><path d="M5 5.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6M5 11.5v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></>,
  }
  return <svg className="llm-verifier-settings-tab-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">{paths[id]}</svg>
}

const PAGE_MOTION_MS = 180

export function VerifierSettings({ remote, getRemoteService, useMobile, useMediaQuery, useDocumentPortal }: VerifierSettingsProps) {
  const lang = useLanguage()
  const t = dictionaries[lang]
  const prefersReducedMotion = (useMediaQuery ?? fallbackUseMediaQuery)('(prefers-reduced-motion: reduce)')
  const [loaded,setLoaded]=useState<Loaded|null>(null); const [draft,setDraft]=useState<Values|null>(null); const [error,setError]=useState<string|null>(null); const [editing,setEditing]=useState<Record<string,string>>({})
  const [catalog,setCatalog]=useState<ModelCatalogState>({ groups: [], failures: [], status: 'idle', error: null })
  const [saveState,setSaveState]=useState<'saving'|'saved'|null>(null)
  const [openSections,setOpenSections]=useState<Record<string,boolean>>(()=>Object.fromEntries(SECTIONS.map(section=>[section.id,section.open])))
  const [activeTab,setActiveTab]=useState<SettingsTabId>('general')
  const [pageDirection,setPageDirection]=useState<'forward'|'back'|null>(null)
  const panelRef=useRef<HTMLDivElement>(null)
  const leavingRef=useRef<HTMLDivElement>(null)
  const pageTimer=useRef<number|null>(null)
  const saveVersion=useRef(0)
  const writtenVersion=useRef(0)
  const saveInFlight=useRef(false)
  const persistRef=useRef<(version:number)=>Promise<void>>(async()=>{})
  const readSettings=async():Promise<Loaded>=>{
    const s=await remote.settings.describe()
    if(!s.ok)throw new Error(s.error.message)
    const view=s.value.namespaces.find((x:SettingsNamespaceView)=>x.ns===NS)
    if(!view)throw new Error(t['settings.nsUnregistered'])
    return {settings:view,writable:s.value.writable}
  }
  const readCatalog=():Promise<Pick<ModelCatalogState,'groups'|'failures'>>=>readHostModelCatalog(remote,getRemoteService)
  const catalogLoaded=(next:Pick<ModelCatalogState,'groups'|'failures'>)=>setCatalog({...next,status:'ready',error:null})
  const catalogFailed=(cause:unknown)=>setCatalog(current=>({...current,status:'error',error:message(cause)}))
  const loadCatalog=()=>{
    setCatalog(current=>({...current,status:'loading',error:null}))
    void readCatalog().then(catalogLoaded,catalogFailed)
  }
  const load=()=>{
    setError(null)
    setCatalog(current=>({...current,status:'loading',error:null}))
    startSettingsPageLoad(readSettings,readCatalog,{
      settings:next=>{setLoaded(next);setDraft(values(next.settings));setEditing({})},
      catalog:catalogLoaded,
      settingsError:cause=>setError(message(cause)),
      catalogError:catalogFailed,
    })
  }
  useEffect(()=>{load()},[])
  // Another writer — the settings shell's reset, a second window, an edit to
  // settings.yaml — can move this namespace under a page that never re-reads
  // it, and the stale draft would then be written straight back on the next
  // save. Re-read whenever the page regains focus, but only while the draft
  // holds no unsaved edit: a pending edit belongs to the user, and the
  // revision check on save still rejects a write that raced a moved namespace.
  const latest=useRef({loaded,draft})
  latest.current={loaded,draft}
  useEffect(()=>{
    const sync=()=>{
      if(document.visibilityState==='hidden')return
      const {loaded:at,draft:local}=latest.current
      if(!at||!local)return
      if(!sameSettingValue(local,values(at.settings)))return
      void (async()=>{
        try{
          const s=await remote.settings.describe()
          if(!s.ok)return
          const view=s.value.namespaces.find((x:SettingsNamespaceView)=>x.ns===NS)
          if(!view||view.revision===at.settings.revision)return
          const next:Loaded={...at,settings:view,writable:s.value.writable}
          latest.current={loaded:next,draft:values(view)}
          setLoaded(next);setDraft(values(view));setEditing({});setSaveState(null)
        }catch{/* keep the last good view; the reload button still forces a read */}
      })()
    }
    window.addEventListener('focus',sync)
    document.addEventListener('visibilitychange',sync)
    const unsubs: Array<() => void> = []
    if (typeof remote.$on === 'function') {
      unsubs.push(remote.$on('settings/document-updated', (ns) => {
        if (ns === undefined || ns === NS) sync()
      }))
      const refreshCatalog = () => { loadCatalog() }
      for (const event of ['llm/adapters-updated', 'llm/models-updated', 'credentials/record-updated', 'credentials/reference-updated']) {
        unsubs.push(remote.$on(event, refreshCatalog))
      }
    }
    return ()=>{
      window.removeEventListener('focus',sync)
      document.removeEventListener('visibilitychange',sync)
      for (const dispose of unsubs) { try { dispose() } catch { /* ignore remote listener teardown */ } }
    }
  },[remote])
  const patch=<K extends keyof Values>(key:K,value:Values[K])=>{setSaveState(null);setDraft(v=>v?{...v,[key]:value}:v)}
  const selectJudgeModel=(selection:{provider:string;model:string;reasoningEffort?:string})=>{
    setSaveState(null)
    setDraft(current=>{
      if(!current)return current
      const next={...current,provider:selection.provider,model:selection.model}
      if(selection.reasoningEffort)next.reasoningEffort=selection.reasoningEffort
      else delete next.reasoningEffort
      return next
    })
  }
  const conflict = useMemo(() => (draft ? judgeConflict({ provider: draft.provider, model: draft.model }, draft.extraJudges) : undefined), [draft?.provider, draft?.model, draft?.extraJudges])
  const addJudge = () => {
    if (!loaded || !draft || draft.extraJudges.length >= MAX_EXTRA_JUDGES) return
    const firstGroup = catalog.groups[0]
    const firstProvider = firstGroup?.id ?? ''
    const firstModelObj = firstGroup?.models[0]
    const firstModel = firstModelObj?.id ?? ''
    const defaultEffort = firstModelObj?.reasoning?.defaultEffort
    const newJudge: ExtraJudgeDraft = {
      provider: firstProvider,
      model: firstModel,
      ...(defaultEffort ? { reasoningEffort: defaultEffort } : {}),
    }
    patch('extraJudges', addExtraJudge(draft.extraJudges, newJudge))
  }
  const removeJudge = (idx: number) => {
    if (!draft) return
    patch('extraJudges', removeExtraJudge(draft.extraJudges, idx))
  }
  const updateJudge = (idx: number, updates: Partial<ExtraJudgeDraft>) => {
    if (!draft) return
    const next = draft.extraJudges.map((j, i) => (i === idx ? { ...j, ...updates } : j))
    patch('extraJudges', next)
  }
  const translate = useMemo<Translate>(() => (key: string) => (t as unknown as Record<string, string | undefined>)[key], [t])
  const format = useMemo<Format>(() => (key: string, params?: Record<string, string | number>) => tFormat(translate(key) ?? key, params), [translate])
  const issues = useMemo(() => (draft ? validateValues(draft) : []), [draft])
  const issuesByField = useMemo(() => issueMap(issues), [issues])
  // Writes are serialized. A newer draft waits for the active request, then uses the revision
  // returned by that request; rapid edits therefore cannot finish out of order.
  const persist=async(version:number)=>{
    if(saveInFlight.current)return
    const {loaded:at,draft:target}=latest.current
    if(!at||!target)return
    writtenVersion.current=version
    if(!at.writable||sameSettingValue(target,values(at.settings)))return
    if(validateValues(target).length>0||judgeConflict({provider:target.provider,model:target.model},target.extraJudges)){
      setSaveState(null)
      return
    }
    saveInFlight.current=true;setSaveState('saving');setError(null)
    try{
      const editable:Record<string,unknown>={
        ...target,
        extraJudges:serializeExtraJudges(target.extraJudges),
        reasoningEffort:target.reasoningEffort||undefined,
        cacheDir:resolveCacheDirOnSave(target.cacheDir,values(at.settings).cacheDir),
      }
      const base=at.settings.base===undefined?undefined:record(at.settings.base)
      const replaceSettings=remote.settings.replace
      const canReplace=typeof replaceSettings==='function'
      const section=sectionForSave(record(at.settings.user),editable,base,{reInheritBase:canReplace})
      const res=canReplace
        ?await replaceSettings.call(remote.settings,NS,section as never,at.settings.revision)
        :await remote.settings.update(NS,section as never,at.settings.revision)
      if(!res.ok)throw new Error(res.error.message)
      const next={...at,settings:res.value}
      latest.current={...latest.current,loaded:next}
      setLoaded(next)
      if(latest.current.draft&&sameSettingValue(latest.current.draft,target)){
        setDraft(values(res.value));setEditing({})
      }
      setSaveState('saved')
    }catch(e){setError(message(e));setSaveState(null)}finally{
      saveInFlight.current=false
      if(writtenVersion.current<saveVersion.current)void persistRef.current(saveVersion.current)
    }
  }
  persistRef.current=persist
  useEffect(()=>{
    if(!loaded||!draft||!loaded.writable||sameSettingValue(draft,values(loaded.settings)))return
    const version=++saveVersion.current
    const timer=window.setTimeout(()=>void persistRef.current(version),300)
    return()=>window.clearTimeout(timer)
  },[draft])
  useEffect(() => () => {
    if (pageTimer.current !== null) window.clearTimeout(pageTimer.current)
  }, [])
  if(!loaded||!draft)return <div style={shell}><h2 style={settingsHeading}>{t['settings.title']}</h2><p style={settingsIntro}>{error??t['settings.loading']}</p>{error&&<div><Button variant="outline" onClick={()=>void load()}>{t['settings.retry']}</Button></div>}</div>
  const readOnly = !loaded.writable
  const issueText = (issue: FieldIssue): string => tFormat(translate(issueMessageKey(issue)) ?? issueMessageKey(issue), issue.params)
  const helpFor = (field: FieldSpec): string =>
    field.key === 'enabled'
      ? translate(draft.enabled ? field.helpKey : (field.helpKeyOff ?? field.helpKey)) ?? ''
      : translate(field.helpKey) ?? ''
  const inputAria = (field: FieldSpec): string => translate(field.titleKey) ?? String(field.key)
  const setSectionOpen = (id: string, open: boolean) => setOpenSections(current => ({ ...current, [id]: open }))
  const pickTab = (next: SettingsTabId) => {
    if (next === activeTab) return
    const direction = SETTINGS_TABS.findIndex(tab => tab.id === next) > SETTINGS_TABS.findIndex(tab => tab.id === activeTab) ? 'forward' : 'back'
    const panel = panelRef.current
    const leaving = leavingRef.current
    if (panel && leaving && !prefersReducedMotion) {
      const still = panel.cloneNode(true) as HTMLElement
      still.removeAttribute('id')
      still.removeAttribute('data-enter')
      still.setAttribute('aria-hidden', 'true')
      still.setAttribute('inert', '')
      still.setAttribute('data-leave', direction)
      leaving.replaceChildren(still)
      if (pageTimer.current !== null) window.clearTimeout(pageTimer.current)
      pageTimer.current = window.setTimeout(() => still.remove(), PAGE_MOTION_MS)
    }
    setPageDirection(direction)
    setActiveTab(next)
  }
  const jumpTo = (key: keyof Values) => {
    const targetKey = key === 'model' || key === 'reasoningEffort' ? 'provider' : key
    const field = FIELDS.find(candidate => candidate.key === targetKey)
    if (!field) return
    const tab = SETTINGS_TABS.find(candidate => candidate.sections.includes(field.section))
    if (tab) pickTab(tab.id)
    setSectionOpen(field.section, true)
    window.requestAnimationFrame(() => {
      const node = document.querySelector('[data-field="' + String(targetKey) + '"]')
      if (!(node instanceof HTMLElement)) return
      node.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const focusable = node.querySelector('input, select, button, textarea')
      if (focusable instanceof HTMLElement) focusable.focus({ preventScroll: true })
    })
  }
  const resetOne = (field: FieldSpec) => {
    setSaveState(null)
    setEditing(current => { if (!(field.key in current)) return current; const next = { ...current }; delete next[field.key]; return next })
    setDraft(current => (current ? resetField(current, field.key) : current))
  }
  const messageFor = (field: FieldSpec): FieldIssue | null => {
    const issue = field.kind === 'model' ? issuesByField.get('provider') ?? issuesByField.get('model') : issuesByField.get(field.key)
    if (issue) return issue
    if (field.kind === 'number' && editing[field.key] !== undefined) return textIssue(field, editing[field.key])
    return null
  }
  const renderSegment = <T extends string,>(label: string, options: readonly { value: T; label: string }[], value: T, onPick: (value: T) => void, enabled = true) => <SlidingSegments
    compact
    label={label}
    options={options}
    value={value}
    onPick={onPick}
    disabled={readOnly || !enabled}
  />
  const renderNumber = (field: FieldSpec, enabled: boolean) => {
    const key = field.key
    const current = Number(draft[key])
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input
          style={{ ...inputStyle, flex: '1 1 auto', minWidth: 0 }}
          type="text"
          inputMode="decimal"
          disabled={readOnly || !enabled}
          aria-label={inputAria(field)}
          aria-invalid={messageFor(field) ? true : undefined}
          value={editing[key] ?? String(draft[key] ?? '')}
          onChange={event => {
            const raw = event.target.value
            setEditing(state => (state[key] === raw ? state : { ...state, [key]: raw }))
            if (acceptsNumber(field, raw)) patch(key, Number(raw.trim()) as never)
          }}
          onBlur={() => setEditing(state => { if (!(key in state)) return state; const next = { ...state }; delete next[key]; return next })}
        />
        {field.unitKey && <span style={unitStyle}>{t[field.unitKey]}</span>}
      </div>
      {field.slider && <input
        type="range"
        style={sliderStyle}
        min={field.min ?? 0}
        max={field.max ?? 1}
        step={field.max !== undefined && field.max <= 1 ? 0.001 : 1}
        disabled={readOnly || !enabled}
        aria-label={inputAria(field)}
        value={Number.isFinite(current) ? current : field.min ?? 0}
        onChange={event => patch(key, Number(event.target.value) as never)}
      />}
    </div>
  }
  const renderText = (field: FieldSpec, enabled: boolean) => {
    const key = field.key
    const placeholder = key === 'criteriaFile' ? 'criteria/my-task.md' : key === 'cacheDir' ? 'verifier' : undefined
    return <input
      style={inputStyle}
      type="text"
      disabled={readOnly || !enabled}
      placeholder={placeholder}
      aria-label={inputAria(field)}
      value={String(draft[key] ?? '')}
      onChange={event => patch(key, event.target.value as never)}
    />
  }
  const renderSelect = (field: FieldSpec, enabled: boolean) => {
    if (field.select === 'criteriaPreset') return <select style={selectStyle} disabled={readOnly || !enabled} aria-label={inputAria(field)} value={draft.criteriaPreset} onChange={event => patch('criteriaPreset', event.target.value as Values['criteriaPreset'])}>
      {(['coding','debug','research','ops','writing','custom'] as const).map(id => <option key={id} value={id}>{t[('field.criteriaPreset.' + id) as keyof I18nDict] as string}</option>)}
    </select>
    return null
  }
  const renderControl = (field: FieldSpec) => {
    const enabled = isFieldEnabled(field, draft)
    if (field.kind === 'toggle') {
      const on = Boolean(draft[field.key])
      return <div style={toggleCell}><button type="button" role="switch" aria-checked={on} aria-label={inputAria(field)} disabled={readOnly || !enabled} onClick={() => patch(field.key, !on as never)} style={toggleStyle(on)}><span style={toggleThumbStyle(on)}/></button></div>
    }
    if (field.kind === 'number') return renderNumber(field, enabled)
    if (field.kind === 'text') return renderText(field, enabled)
    if (field.kind === 'select') return renderSelect(field, enabled)
    if (field.kind === 'model') return <HostModelSelect
      lang={lang}
      selection={{ provider: draft.provider, model: draft.model, ...(draft.reasoningEffort ? { reasoningEffort: draft.reasoningEffort } : {}) }}
      groups={catalog.groups}
      failures={catalog.failures}
      status={catalog.status}
      error={catalog.error}
      readOnly={readOnly || !enabled}
      useMobile={useMobile}
      useDocumentPortal={useDocumentPortal}
      onSelect={selectJudgeModel}
      onReload={loadCatalog}
    />
    return null
  }
  const renderJudges = () => {
    const conflictText = (idx: number): string | null => {
      if (conflict?.index !== idx) return null
      const judge = draft.extraJudges[idx]
      const id = judgeIdentity(judge?.provider ?? '', judge?.model ?? '')
      return conflict.duplicateOf === 'primary'
        ? tFormat(t['field.extraJudges.conflictPrimary'], { index: idx + 1, id })
        : tFormat(t['field.extraJudges.conflictDuplicate'], { index: idx + 1, other: conflict.duplicateOf + 1, id })
    }
    return <Fragment key="extraJudges">
      <div style={row}>
        <div style={labelCell}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={fieldTitle}>{translate('field.extraJudges.title') ?? 'extraJudges'}</span>
            <span style={badgeStyle}>{tFormat(t['field.extraJudges.count'], { count: draft.extraJudges.length, max: MAX_EXTRA_JUDGES })}</span>
          </div>
          <div style={fieldHelp}>{translate('field.extraJudges.help') ?? ''}</div>
        </div>
        <div style={controlCell}><Button variant="outline" disabled={readOnly || draft.extraJudges.length >= MAX_EXTRA_JUDGES || !catalog.groups[0]?.models[0]} onClick={addJudge}>{t['field.extraJudges.add']}</Button></div>
      </div>
      {draft.extraJudges.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0 0 14px', borderBottom: '1px solid var(--dsw-alias-border-l2)' }}>
        {draft.extraJudges.map((judge, idx) => {
          const judgeGroup = catalog.groups.find(group => group.id === judge.provider)
          const judgeModels = judgeGroup?.models ?? []
          const judgeModel = judgeModels.find(entry => entry.id === judge.model)
          const judgeEfforts = judgeModel?.reasoning?.efforts ?? []
          const cardConflict = conflictText(idx)
          return <div key={idx} style={judgeCard} data-judge-index={idx}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ ...fieldTitle, fontSize: 13, fontWeight: 500 }}>{tFormat(t['field.extraJudges.itemTitle'], { index: idx + 1 })}</span>
              <button type="button" style={linkButton} disabled={readOnly} aria-label={tFormat(t['field.extraJudges.removeAria'], { index: idx + 1 })} onClick={() => removeJudge(idx)}>{t['field.extraJudges.remove']}</button>
            </div>
            <div style={judgeGrid}>
              <label style={judgeField}>
                <span style={judgeFieldLabel}>{t['field.provider.title']}</span>
                <select style={selectStyle} disabled={readOnly} aria-label={tFormat(t['field.extraJudges.providerAria'], { index: idx + 1 })} value={judge.provider} onChange={event => {
                  const newProvider = event.target.value
                  const targetGroup = catalog.groups.find(group => group.id === newProvider)
                  const firstM = targetGroup?.models[0]
                  updateJudge(idx, { provider: newProvider, model: firstM?.id ?? '', ...(firstM?.reasoning?.defaultEffort ? { reasoningEffort: firstM.reasoning.defaultEffort } : { reasoningEffort: undefined }) })
                }}>
                  {!catalog.groups.some(group => group.id === judge.provider) && judge.provider && <option value={judge.provider}>{judge.provider}</option>}
                  {catalog.groups.map(group => <option key={group.id} value={group.id}>{group.name} · {group.id}</option>)}
                </select>
              </label>
              <label style={judgeField}>
                <span style={judgeFieldLabel}>{t['field.model.title']}</span>
                <select style={selectStyle} disabled={readOnly} aria-label={tFormat(t['field.extraJudges.modelAria'], { index: idx + 1 })} value={judge.model} onChange={event => {
                  const newModel = event.target.value
                  const found = judgeModels.find(entry => entry.id === newModel)
                  updateJudge(idx, { model: newModel, ...(found?.reasoning?.defaultEffort ? { reasoningEffort: found.reasoning.defaultEffort } : { reasoningEffort: undefined }) })
                }}>
                  {!judgeModels.some(entry => entry.id === judge.model) && judge.model && <option value={judge.model}>{judge.model}</option>}
                  {judgeModels.map(entry => <option key={entry.id} value={entry.id}>{entry.name} · {entry.id}</option>)}
                </select>
              </label>
              <label style={judgeField}>
                <span style={judgeFieldLabel}>{t['field.reasoningEffort.title']}</span>
                <select style={selectStyle} disabled={readOnly} aria-label={tFormat(t['field.extraJudges.effortAria'], { index: idx + 1 })} value={judge.reasoningEffort ?? ''} onChange={event => updateJudge(idx, { reasoningEffort: event.target.value || undefined })}>
                  <option value="">{t['field.reasoningEffort.default']}</option>
                  {judgeEfforts.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </label>
              <label style={judgeField}>
                <span style={judgeFieldLabel}>{t['field.extraJudges.labelTitle']}</span>
                <input style={inputStyle} type="text" disabled={readOnly} placeholder={t['field.extraJudges.labelPlaceholder']} aria-label={tFormat(t['field.extraJudges.labelAria'], { index: idx + 1 })} value={judge.label ?? ''} onChange={event => updateJudge(idx, { label: event.target.value })}/>
              </label>
            </div>
            {cardConflict && <p style={{ margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-warn-label)' }}>{cardConflict}</p>}
          </div>
        })}
      </div>}
    </Fragment>
  }
  const renderRow = (field: FieldSpec) => {
    const message = messageFor(field)
    const changed = isFieldChanged(field, draft)
    const enabled = isFieldEnabled(field, draft)
    const preview = field.key === 'criteriaPreset' && draft.criteriaPreset !== 'custom' ? (() => {
      const preset = CRITERIA_PRESETS[draft.criteriaPreset]
      const first = preset[0]
      if (!first) return null
      return <details style={{ margin: '2px 0 6px 4px', fontSize: 12 }}>
        <summary style={{ cursor: 'pointer', color: 'var(--dsw-alias-label-secondary)' }}>{tFormat(t['field.criteriaPreset.previewSummary'], { count: preset.length })}</summary>
        <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 240, overflow: 'auto', background: 'var(--dsw-alias-markdown-code-block)', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: 10, marginTop: 8 }}>{buildPairwisePrompt(t['field.criteriaPreset.sampleTask'], t['field.criteriaPreset.sampleA'], t['field.criteriaPreset.sampleB'], first, DEFAULT_GROUND_TRUTH_NOTE)}</pre>
      </details>
    })() : null
    return <Fragment key={String(field.key)}>
      <div style={{ ...row, ...(field.enabledWhen ? subRow : null) }} data-field={String(field.key)} data-disabled={enabled ? undefined : ''}>
        <div style={labelCell}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={fieldTitle}>{translate(field.titleKey) ?? String(field.key)}</span>
            {changed && <span style={badgeStyle}>{t['settings.fieldChanged']}</span>}
            {changed && <button type="button" style={linkButton} disabled={readOnly} onClick={() => resetOne(field)}>{t['settings.fieldReset']}</button>}
          </div>
          <div style={fieldHelp}>{helpFor(field)}</div>
        </div>
        <div style={{ ...controlCell, opacity: enabled ? 1 : 0.45 }}>{renderControl(field)}</div>
        {message && <p style={{ ...fullLine, color: 'var(--dsw-alias-state-error-primary)' }}>{issueText(message)}</p>}
      </div>
      {preview}
    </Fragment>
  }
  const sections = renderTabSections(activeTab, draft)
  return <div style={shell}>
    <style>{SETTINGS_CSS}</style>
    <header style={settingsHeader}>
      <h2 style={settingsHeading}>{t['settings.title']}</h2>
      <p style={settingsIntro}>{t['settings.intro']}</p>
      <div style={statusChips}>
        <span style={statusChip}>{tFormat(t['settings.summary.judges'], { count: computeJudgeCount(draft.extraJudges.length) })}</span>
        {saveState && <span style={{ ...statusChip, color: saveState === 'saved' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-secondary)' }}>{saveState === 'saving' ? t['settings.autosave.saving'] : t['settings.autosave.saved']}</span>}
      </div>
    </header>

    <SlidingSegments
      role="tablist"
      className="llm-verifier-settings-tabs"
      label={t['settings.tabs.aria']}
      options={SETTINGS_TABS.map(tab => ({
        value: tab.id,
        label: translate(tab.titleKey) ?? tab.id,
        icon: <SettingsTabIcon id={tab.id}/>,
        id: 'verifier-tab-' + tab.id,
        controls: 'verifier-panel-' + tab.id,
      }))}
      value={activeTab}
      onPick={pickTab}
    />

    {(issues.length > 0 || error) && <div style={{ fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary)' }}>
      {issues.length > 0
        ? <span>{tFormat(t['settings.invalid.summary'], { count: issues.length })} <button type="button" style={linkButton} onClick={() => jumpTo(issues[0].key)}>{t['settings.jumpToIssue']}</button></span>
        : error}
    </div>}

    <div className="llm-verifier-settings-pages">
      <div ref={leavingRef} className="llm-verifier-settings-leaving"/>
      <div ref={panelRef} key={activeTab} className="llm-verifier-settings-panel" data-enter={pageDirection ?? undefined} style={panelStyle} role="tabpanel" id={'verifier-panel-' + activeTab} aria-labelledby={'verifier-tab-' + activeTab}>


      {sections.map(entry => {
        const title = translate(entry.section.titleKey) ?? entry.section.id
        const advanced = entry.section.tier === 'advanced'
        const open = !advanced || openSections[entry.section.id] === true
        const summary = advanced && !open ? sectionSummary(entry.section.id, draft, translate, format) : ''
        const heading = <>
          <span style={sectionHeadingStyle}>{title}</span>
          {advanced && <span style={badgeStyle}>{t['settings.advancedBadge']}</span>}
          {summary && <span style={sectionSummaryStyle}>{summary}</span>}
          {advanced && <span style={{ marginLeft: summary ? 0 : 'auto', color: 'var(--dsw-alias-label-tertiary)', fontSize: 12 }}>{open ? '▾' : '▸'}</span>}
        </>
        return <section key={entry.section.id} style={group} data-section={entry.section.id}>
          {advanced
            ? <button type="button" style={{ ...sectionTitle, cursor: 'pointer' }} aria-expanded={open} aria-label={tFormat(translate(open ? 'settings.sectionCollapse' : 'settings.sectionExpand') ?? '', { title })} onClick={() => setSectionOpen(entry.section.id, !open)}>{heading}</button>
            : <div style={sectionTitle}>{heading}</div>}
          {open && entry.fields.map(field => (field.kind === 'custom' ? renderJudges() : renderRow(field)))}
          {open && entry.section.id === 'tools' && !draft.enabled && <p style={{ margin: '8px 0 0', fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-warn-label)' }}>{t['field.enabled.warnDisabled']}</p>}
        </section>
      })}
      </div>
    </div>

    {catalog.failures.length > 0 && <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--dsw-alias-state-warn-tertiary)', color: 'var(--dsw-alias-state-warn-label)', fontSize: 12, lineHeight: '18px' }}>
      <div style={{ fontWeight: 500, marginBottom: 3 }}>{t['settings.catalogFailures']}</div>
      {catalog.failures.map(failure => <div key={failure.id}>{failure.name}: {failure.message}</div>)}
    </div>}
  </div>
}

/** Monochrome shield-check navigation glyph for `settings.section.icon` (DSH 0.2.2+ Settings nav). */
export function VerifierSettingsNavIcon({ size = 16 }: { size?: number; active?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M12 3.4 19 6v5.2c0 4.3-2.8 7.5-7 9.4-4.2-1.9-7-5.1-7-9.4V6l7-2.6Z" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <path d="m8.8 12.1 2.1 2.1 4.3-4.3" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const inject = ['slots', 'remote', 'remote.session', 'remote.settings']

export function apply(ctx: ClientContext): void {
  const remote = ctx.remote as unknown as VerifierRemote
  const getRemoteService: RemoteCatalogServiceGetter = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined)
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'llm-verifier',
    order: 35,
    label: 'LLM Verifier',
    inject: () => ({ remote, getRemoteService }),
  }, VerifierSettings as never))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: 'llm-verifier',
  }, VerifierSettingsNavIcon as never))
  registerVerifierActivity(ctx)
}
