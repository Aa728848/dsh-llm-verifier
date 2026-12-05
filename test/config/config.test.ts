import { describe, expect, it } from 'vitest'
import { Config, resolveConfig } from '../../src/config/config.ts'

describe('config - manual-only surface', () => {
  it('defaults to an explicit acceptance threshold and bounded evidence', () => {
    const resolved = resolveConfig({})
    expect(resolved.enabled).toBe(true)
    expect(resolved.acceptanceThreshold).toBe(0.65)
    expect(resolved.evidenceMaxItemChars).toBe(20000)
    expect(resolved.evidenceMaxInputChars).toBe(60000)
    expect(resolved.workspaceEvidence).toBe(true)
    expect(resolved.captureDecisions).toBe(true)
  })

  it('validates the explicit-review limits and still rejects empty routes', () => {
    expect(() => resolveConfig({ acceptanceThreshold: 1.5 })).toThrow('llm-verifier: acceptanceThreshold must be between 0 and 1')
    expect(() => resolveConfig({ evidenceMaxItemChars: 50 })).toThrow(/evidenceMaxItemChars/)
    expect(() => resolveConfig({ evidenceMaxItemChars: 2000, evidenceMaxInputChars: 3000 })).toThrow(/fit at least two/)
    expect(() => resolveConfig({ provider: '  ' })).toThrow('llm-verifier: provider must be non-empty')
    expect(() => resolveConfig({ model: '' })).toThrow('llm-verifier: model must be non-empty')
    expect(() => resolveConfig({ maxRetries: -1 })).toThrow(/maxRetries/)
  })

  it('round-trips the settings fields that remain', () => {
    const resolved = resolveConfig({ provider: 'openai', model: 'gpt-4.5-preview', reasoningEffort: 'medium', maxTokens: 4096, acceptanceThreshold: 0.7, evidenceMaxItemChars: 12000, evidenceMaxInputChars: 30000, workspaceEvidence: false })
    expect(resolved).toMatchObject({ provider: 'openai', model: 'gpt-4.5-preview', reasoningEffort: 'medium', maxTokens: 4096, acceptanceThreshold: 0.7, evidenceMaxItemChars: 12000, evidenceMaxInputChars: 30000, workspaceEvidence: false })
    expect(resolved.judges).toEqual([{ provider: 'openai', model: 'gpt-4.5-preview', reasoningEffort: 'medium', maxTokens: 4096, label: 'gpt-4.5-preview' }])
  })

  it('schema keeps the same defaults and can disable workspace evidence', () => {
    const parsed = Config({}) as { acceptanceThreshold?: number; workspaceEvidence?: boolean }
    expect(parsed.acceptanceThreshold).toBe(0.65)
    expect(parsed.workspaceEvidence).toBe(true)
    expect((Config({ workspaceEvidence: false }) as { workspaceEvidence?: boolean }).workspaceEvidence).toBe(false)
  })
})
