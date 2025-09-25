import { describe, it, expect } from 'vitest'
import { generateFixCommands, buildIntegratedRecommendations } from '../src/index'

describe('generateFixCommands', () => {
  it('generates add and move commands based on report and pkg', () => {
    const pkg = {
      name: 'x',
      dependencies: { 'left-in-deps': '^1.0.0' },
      devDependencies: { 'in-dev': '^2.0.0' }
    }
    const report: any = {
      usedSrc: ['missing-at-runtime', 'in-dev'],
      usedTest: ['only-test'],
      declared: ['left-in-deps', 'in-dev'],
      depcheck: { dependencies: ['possibly-unused'] },
      suggestions: [{ severity: 'info', message: "Package 'react' is a framework" }],
      pkg,
    }

    const cmds = generateFixCommands(report)
    // should include add for missing-at-runtime
    expect(cmds.some(c => c.type === 'add' && c.pkg === 'missing-at-runtime')).toBe(true)
    // should include move-to-deps for in-dev because it's used in src
    expect(cmds.some(c => c.type === 'move-to-deps' && c.pkg === 'in-dev')).toBe(true)
    // depcheck suggested remove only if declared - 'possibly-unused' not declared so not suggested
  })
})

describe('buildIntegratedRecommendations', () => {
  it('combines suggestions, commands and AI text', () => {
    const report: any = {
      suggestions: [{ severity: 'high', message: 'Do A' }],
      fixCommands: [{ command: 'pnpm add foo', note: 'add foo' }]
    }
    const ai = 'AI: Consider X\nAI: Consider Y'
    const doc = buildIntegratedRecommendations(report, ai)
    expect(doc).toContain('Do A')
    expect(doc).toContain('pnpm add foo')
    expect(doc).toContain('AI: Consider X')
  })
})
