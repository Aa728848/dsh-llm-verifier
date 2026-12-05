import type { ComponentType, ReactNode } from 'react'

export interface NativeDocumentPortalProps {
  readonly children?: ReactNode
  readonly onKeyDown?: (event: KeyboardEvent) => void
  readonly onKeyDownCapture?: (event: KeyboardEvent) => void
}

export type NativeMobileHook = () => boolean
export type NativeMediaQueryHook = (query: string) => boolean
export type NativeDocumentPortalHook = () => ComponentType<NativeDocumentPortalProps>

/** Fallback media-query reader for pre-0.2.3-alpha.3 hosts without `uiResponsive` (D12). */
export function fallbackUseMediaQuery(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia(query).matches
  } catch {
    return false
  }
}

/**
 * Resolve the standard hooks that DSH 0.2.3-alpha.3+'s `ModelSelect` requires (`useMobile`,
 * `useDocumentPortal`), preferring host-injected slot hooks and falling back cleanly on older
 * 0.2.x hosts or standalone renders (D12).
 */
export function resolveNativeModelHooks(
  host: { useMobile?: NativeMobileHook; useDocumentPortal?: NativeDocumentPortalHook },
  fallback: { useMobile: NativeMobileHook; useDocumentPortal: NativeDocumentPortalHook },
): { useMobile: NativeMobileHook; useDocumentPortal: NativeDocumentPortalHook } {
  return {
    useMobile: typeof host.useMobile === 'function' ? host.useMobile : fallback.useMobile,
    useDocumentPortal: typeof host.useDocumentPortal === 'function' ? host.useDocumentPortal : fallback.useDocumentPortal,
  }
}

export interface JudgeModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

export type ModelBadgeText = string | ({ en: string } & Record<string, string>)

/** Resolve provider-authored badge text for the settings page's two supported locales. */
export function resolveModelBadgeText(text: ModelBadgeText, lang: 'zh' | 'en'): string {
  return typeof text === 'string' ? text : text[lang] ?? text.en
}

/** Child-slot shim for DSH's ModelSelect; list slots omit `options` and keyed panes pass `entryKey` (D12). */
export function renderNativeModelSlot(
  _name: string,
  _owner: unknown,
  options?: { fallback?: ReactNode; entryKey?: string },
): ReactNode {
  return options?.fallback ?? null
}

export interface ModelProviderGroupView {
  id: string
  name: string
  models: readonly {
    id: string
    name: string
    reasoning?: { efforts: readonly { id: string; name: string }[]; defaultEffort?: string }
    badge?: { text: ModelBadgeText; tone: 'neutral' | 'info' | 'success' | 'warning' }
  }[]
}

export interface ModelCatalogFailureView {
  id: string
  name: string
  message: string
}

export interface ModelCatalogResponse {
  ok: boolean
  value: {
    groups: readonly ModelProviderGroupView[]
    failures: readonly { id?: string; provider?: string; name?: string; message: string }[]
  }
  error: { code?: string; message: string }
}

export interface ModelCatalogRemote {
  models?: { catalog?: () => Promise<ModelCatalogResponse> }
  session?: { modelCatalog?: () => Promise<ModelCatalogResponse> }
}

export type RemoteCatalogServiceGetter = (name: 'remote.models' | 'remote.session') => unknown

function tryGetRemoteService(getService: RemoteCatalogServiceGetter | undefined, name: 'remote.models' | 'remote.session'): unknown {
  if (typeof getService !== 'function') return undefined
  try {
    return getService(name)
  } catch {
    return undefined
  }
}

function tryReadRemoteNamespace<K extends keyof ModelCatalogRemote>(remote: ModelCatalogRemote, key: K): ModelCatalogRemote[K] | undefined {
  // Cordis's traceable proxy throws on undeclared dotted services (`remote.models`) when a plugin
  // keeps them optional for older 0.2.x hosts (D12).
  try {
    return remote[key]
  } catch {
    return undefined
  }
}

/**
 * Read the deployment model catalog across DSH 0.2.x hosts (D12).
 *
 * Prefers `remote.models.catalog()` (DSH 0.2.3-alpha.4+) via `ctx.get('remote.models')` so the
 * plugin never has to hard-inject `remote.models`, falling back to `remote.session.modelCatalog()`
 * on older hosts. An error response from an active endpoint fails closed instead of retrying the legacy one (D3).
 */
export async function readHostModelCatalog(
  remote: ModelCatalogRemote,
  getService?: RemoteCatalogServiceGetter,
): Promise<{ groups: readonly ModelProviderGroupView[]; failures: readonly ModelCatalogFailureView[] }> {
  const models = (tryGetRemoteService(getService, 'remote.models') as ModelCatalogRemote['models'] | undefined)
    ?? tryReadRemoteNamespace(remote, 'models')
  let response: ModelCatalogResponse
  if (typeof models?.catalog === 'function') {
    response = await models.catalog()
  } else {
    const session = (tryGetRemoteService(getService, 'remote.session') as ModelCatalogRemote['session'] | undefined)
      ?? tryReadRemoteNamespace(remote, 'session')
    if (typeof session?.modelCatalog !== 'function') {
      throw new Error('llm-verifier: host model catalog endpoint is unavailable')
    }
    response = await session.modelCatalog()
  }
  if (!response.ok) throw new Error(response.error.message)
  return {
    groups: response.value.groups,
    failures: response.value.failures.map(failure => ({
      id: failure.id ?? failure.provider ?? failure.name ?? 'unknown',
      name: failure.name ?? failure.id ?? failure.provider ?? 'unknown',
      message: failure.message,
    })),
  }
}

export interface ModelDirectorySnapshot {
  current: JudgeModelSelection | null
  retainedEffort?: string
  routable: boolean | null
  groups: readonly ModelProviderGroupView[]
  failures: readonly ModelCatalogFailureView[]
  status: 'idle' | 'loading' | 'ready' | 'selecting' | 'error'
  pending: JudgeModelSelection | null
  error: string | null
}

export interface ModelDirectoryStore {
  getSnapshot(): ModelDirectorySnapshot
  subscribe(listener: () => void): () => void
}

/** The small external-store face consumed by DSH's ModelSelect. */
export function createModelDirectory(initial: ModelDirectorySnapshot): {
  store: ModelDirectoryStore
  update(patch: Partial<ModelDirectorySnapshot>): void
} {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    store: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    update(patch) {
      snapshot = { ...snapshot, ...patch }
      for (const listener of listeners) listener()
    },
  }
}

interface NativeModelSelectionModule {
  apply?: (ctx: any) => void
}

export interface NativeModelSelectCapture {
  component?: ComponentType<any>
  dictionaries: Record<'zh' | 'en', Record<string, string>>
}

/**
 * DSH ships ModelSelect through its public plugin registration, but does not re-export the component
 * from the package barrel. Replay that registration against an isolated context to borrow the exact
 * component without mounting a second model-directory service or replacing the composer's slot.
 */
export function captureNativeModelSelect(module: NativeModelSelectionModule): NativeModelSelectCapture {
  const result: NativeModelSelectCapture = { dictionaries: { zh: {}, en: {} } }
  if (typeof module.apply !== 'function') return result
  const noop = () => {}
  const slots = {
    inject(name: string, register: () => void) {
      if (name === 'conversation.input.model') register()
      return noop
    },
    register(_descriptor: unknown, component: ComponentType<any>) {
      result.component = component
      return noop
    },
  }
  const scope = { slots, modelDirectories: {}, sessions: {} }
  const ctx = {
    locale: {
      register(_ns: string, dictionaries: Record<'zh' | 'en', Record<string, string>>) {
        result.dictionaries = dictionaries
        return noop
      },
      bind: () => (key: string) => key,
    },
    effect(callback: () => unknown) { callback(); return noop },
    plugin: noop,
    inject(names: readonly string[], callback: (scope: unknown) => void) {
      if (names.includes('slots') && names.includes('modelDirectories')) callback(scope)
      return noop
    },
  }
  try { module.apply(ctx) } catch { /* An older host keeps the legacy controls. */ }
  return result
}
