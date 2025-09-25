import { describe, expect, it } from 'vitest'
import { expandSimplePattern, checkWorkspace } from '../src/index'
import path from 'path'

describe('workspace helpers', () => {
  it('expandSimplePattern resolves fixtures/*', async () => {
    const root = path.resolve('./test')
    const res = await expandSimplePattern(root, 'fixtures/*')
    expect(res.length).toBeGreaterThanOrEqual(2)
    const names = res.map((r: string) => path.basename(r)).sort()
    expect(names).toEqual(expect.arrayContaining(['pkg-a', 'pkg-b']))
  })

  it('checkWorkspace returns reports for fixtures', async () => {
    const root = path.resolve('./test')
    const reports = await checkWorkspace(root)
    // should include fixture package roots
    const keys = Object.keys(reports)
    expect(keys.length).toBeGreaterThanOrEqual(1)
  })
})
