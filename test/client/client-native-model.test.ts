import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import {
  captureNativeModelSelect,
  createModelDirectory,
  fallbackUseMediaQuery,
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
