import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  captureNativeModelSelect,
  createModelDirectory,
  fallbackUseMediaQuery,
  readHostModelCatalog,
  renderNativeModelSlot,
  resolveModelBadgeText,
  resolveNativeModelHooks,
  type ModelDirectorySnapshot,
} from '../../src/client/model/client-native-model.ts'

const initial: ModelDirectorySnapshot = {
  current: { provider: 'p', model: 'm' },
  routable: null,
  groups: [],
  failures: [],
  status: 'idle',
  pending: null,
  error: null,
}

describe('native model directory adapter', () => {
  it('publishes immutable snapshots and unsubscribes listeners', () => {
    const directory = createModelDirectory(initial)
    const listener = vi.fn()
    const unsubscribe = directory.store.subscribe(listener)
    directory.update({ status: 'loading' })

    expect(directory.store.getSnapshot()).not.toBe(initial)
    expect(directory.store.getSnapshot()).toMatchObject({ status: 'loading', current: initial.current })
    expect(listener).toHaveBeenCalledOnce()

    unsubscribe()
    directory.update({ status: 'ready' })
    expect(listener).toHaveBeenCalledOnce()
  })

  it('resolves localized model badges with English fallback', () => {
    expect(resolveModelBadgeText('Recommended', 'zh')).toBe('Recommended')
    expect(resolveModelBadgeText({ en: 'Recommended', zh: '推荐' }, 'zh')).toBe('推荐')
    expect(resolveModelBadgeText({ en: 'Recommended', zh: '推荐' }, 'en')).toBe('Recommended')
    expect(resolveModelBadgeText({ en: 'Recommended', fr: 'Recommandé' }, 'zh')).toBe('Recommended')
  })

  it('captures the exact registered DSH component and its dictionaries without mounting services', () => {
    const component = () => null
    const dictionaries = { zh: { 'menu.model': '模型' }, en: { 'menu.model': 'Model' } }
    const plugin = vi.fn()
    const captured = captureNativeModelSelect({
      apply(ctx: unknown) {
        const context = ctx as any
        context.effect(() => context.locale.register('model', dictionaries))
        context.plugin(plugin)
        context.inject(['commandUi', 'modelDirectories'], () => { throw new Error('must not mount the command contribution') })
        context.inject(['slots', 'modelDirectories'], (scope: any) => {
          scope.slots.inject('conversation.input.model', () => scope.slots.register({}, component))
        })
      },
    })

    expect(captured.component).toBe(component)
    expect(captured.dictionaries).toEqual(dictionaries)
    expect(plugin).not.toHaveBeenCalled()
  })

  it('fails soft when the host has no compatible registration', () => {
    expect(captureNativeModelSelect({}).component).toBeUndefined()
    expect(captureNativeModelSelect({ apply: () => { throw new Error('old host') } }).component).toBeUndefined()
  })

  it('handles NativeModelSelect child slots with or without an options bag', () => {
    // Newer ModelSelect renders `conversation.input.model.options` as a list slot and omits the 3rd parameter.
    expect(renderNativeModelSlot('conversation.input.model.options', { locked: false })).toBeNull()
    expect(renderNativeModelSlot('conversation.input.model.badge', {}, {})).toBeNull()
    expect(renderNativeModelSlot('conversation.input.model.badge', {}, { fallback: 'badge' })).toBe('badge')
    expect(renderNativeModelSlot('conversation.input.model.pane', { closePane: () => {} }, { entryKey: 'agent-team' })).toBeNull()
    expect(renderNativeModelSlot('conversation.input.model.pane', { closePane: () => {} }, { entryKey: 'agent-team', fallback: 'pane' })).toBe('pane')
    const hostSelectSource = readFileSync(new URL('../../src/client/view/host-model-select.tsx', import.meta.url), 'utf8')
    expect(hostSelectSource).toContain('renderSlot={renderNativeModelSlot}')
    expect(hostSelectSource).toContain('useMobile={nativeHooks.useMobile}')
    expect(hostSelectSource).toContain('useDocumentPortal={nativeHooks.useDocumentPortal}')
  })

  it('forwards host useMobile and useDocumentPortal hooks when supplied and falls back cleanly on older hosts', () => {
    const hostMobile = () => true
    const HostPortal = ({ children }: { children?: unknown }) => children as null
    const hostPortal = () => HostPortal
    const fallbackMobile = () => false
    const FallbackPortal = ({ children }: { children?: unknown }) => children as null
    const fallbackPortal = () => FallbackPortal

    const fromHost = resolveNativeModelHooks(
      { useMobile: hostMobile, useDocumentPortal: hostPortal },
      { useMobile: fallbackMobile, useDocumentPortal: fallbackPortal },
    )
    expect(fromHost.useMobile).toBe(hostMobile)
    expect(fromHost.useDocumentPortal).toBe(hostPortal)

    const fromFallback = resolveNativeModelHooks(
      {},
      { useMobile: fallbackMobile, useDocumentPortal: fallbackPortal },
    )
    expect(fromFallback.useMobile).toBe(fallbackMobile)
    expect(fromFallback.useDocumentPortal).toBe(fallbackPortal)

    expect(fallbackUseMediaQuery('(prefers-reduced-motion: reduce)')).toBe(false)
  })
})

describe('host model catalog reader (D12)', () => {
  it('prefers remote.models.catalog() via ctx.get() on DSH 0.2.3-alpha.4+ even when remote.models throws on undeclared inject', async () => {
    const groups = [{ id: 'deepseek-official', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }] }]
    const modelsService = {
      tag: 'models-this',
      catalog: vi.fn(async function (this: { tag: string }) {
        expect(this.tag).toBe('models-this')
        return {
          ok: true,
          value: {
            groups,
            failures: [
              { id: 'p1', name: 'Provider 1', message: 'timeout' },
              { provider: 'p2', message: 'no key' },
              { message: 'unknown failure' },
            ],
          },
          error: { message: '' },
        }
      }),
    }
    const legacyCatalog = vi.fn()
    const remote = {
      get models(): never {
        throw new Error('cannot get property "remote.models" without inject')
      },
      session: { modelCatalog: legacyCatalog },
    }
    const result = await readHostModelCatalog(remote, name => (name === 'remote.models' ? modelsService : undefined))
    expect(modelsService.catalog).toHaveBeenCalledOnce()
    expect(legacyCatalog).not.toHaveBeenCalled()
    expect(result.groups).toEqual(groups)
    expect(result.failures).toEqual([
      { id: 'p1', name: 'Provider 1', message: 'timeout' },
      { id: 'p2', name: 'p2', message: 'no key' },
      { id: 'unknown', name: 'unknown', message: 'unknown failure' },
    ])
  })

  it('reads direct remote.models.catalog() when no service getter is provided', async () => {
    const catalog = vi.fn(async () => ({ ok: true, value: { groups: [], failures: [] }, error: { message: '' } }))
    const result = await readHostModelCatalog({ models: { catalog } })
    expect(catalog).toHaveBeenCalledOnce()
    expect(result).toEqual({ groups: [], failures: [] })
  })

  it('falls back to remote.session.modelCatalog() on pre-0.2.3-alpha.4 hosts with receiver preserved', async () => {
    const sessionService = {
      tag: 'session-this',
      modelCatalog: vi.fn(async function (this: { tag: string }) {
        expect(this.tag).toBe('session-this')
        return { ok: true, value: { groups: [], failures: [] }, error: { message: '' } }
      }),
    }
    const remote = {
      get models(): never {
        throw new Error('cannot get property "remote.models" without inject')
      },
      session: sessionService,
    }
    const result = await readHostModelCatalog(remote, () => undefined)
    expect(sessionService.modelCatalog).toHaveBeenCalledOnce()
    expect(result).toEqual({ groups: [], failures: [] })
  })

  it('fails closed when remote.models.catalog() returns an error instead of falling back to remote.session', async () => {
    const legacyCatalog = vi.fn()
    const catalog = vi.fn(async () => ({
      ok: false,
      value: { groups: [], failures: [] },
      error: { code: 'models/provider-models-unavailable', message: 'provider has no available models' },
    }))
    await expect(readHostModelCatalog({ models: { catalog }, session: { modelCatalog: legacyCatalog } }))
      .rejects.toThrow('provider has no available models')
    expect(catalog).toHaveBeenCalledOnce()
    expect(legacyCatalog).not.toHaveBeenCalled()
  })

  it('throws when neither model catalog endpoint is mounted', async () => {
    await expect(readHostModelCatalog({})).rejects.toThrow(/catalog endpoint is unavailable/i)
    await expect(readHostModelCatalog({ session: {} }, () => { throw new Error('boom') })).rejects.toThrow(/catalog endpoint is unavailable/i)
  })
})
