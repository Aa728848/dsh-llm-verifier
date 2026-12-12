import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import { apply } from '../../src/plugin/index.ts'

function assemble(config: Record<string, unknown> = {}) {
  const tools = new Map<string, { description?: string; host?: string; output?: { schema?: { properties?: Record<string, unknown> } } }>()
  const hooks = new Map<string, unknown>()
  const rpc = new Map<string, unknown>()
  const ctx = {
    inject() {},
    on(name: string, handler: unknown) { hooks.set(name, handler) },
    effect() {},
    get() { return undefined },
    logger: { warn() {}, info() {}, error() {}, debug() {} },
    tools: { register(definition: { name: string }) { tools.set(definition.name, definition) } },
    agents: { currentInitiator() { return undefined } },
    llm: { resolveCallConfig: async () => ({}) },
    attachments: {},
    sessionPersistence: { list: async () => [] },
    connection: { rpc: { handle(channel: string, handler: unknown) { rpc.set(channel, handler) } } },
  } as unknown as Context
  apply(ctx, config as never)
  return { tools, hooks, rpc }
}

describe('plugin assembly - manual only', () => {
  it('registers exactly the four explicit review tools', () => {
    const { tools } = assemble({ provider: 'deepseek-official', model: 'deepseek-flash' })
    expect([...tools.keys()].sort()).toEqual(['verifier_compare', 'verifier_current_session', 'verifier_select', 'verifier_track'])
    for (const [name, definition] of tools) {
      expect(definition.host, name).toBe('independent')
    }
    expect(tools.get('verifier_current_session')?.description).not.toMatch(/smart|strict|automatic/i)
  })

  it('installs no automatic lifecycle hooks', () => {
    const { hooks } = assemble()
    expect(hooks.has('agent/pre-step')).toBe(false)
    expect(hooks.has('agent/turn-stopping')).toBe(false)
    expect(hooks.has('llm/stream')).toBe(false)
    expect(hooks.has('agent/disposed')).toBe(true)
  })

  it('registers no statistics, decision, or probe RPC endpoints', () => {
    const { rpc } = assemble()
    expect([...rpc.keys()]).toEqual([])
  })

  it('declares one DSH 0.3 support range across engines and every host peer', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    const range = '>=0.3.0-rc.1 <0.4.0-0'
    expect(manifest.engines.dsh).toBe(range)
    const dshPeers = Object.entries(manifest.peerDependencies as Record<string, string>)
      .filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
      .map(([name, declared]) => [name, declared])
    expect(dshPeers).toHaveLength(8)
    for (const [name, declared] of dshPeers) expect(declared, name).toBe(range)
  })
})
