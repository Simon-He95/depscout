import { describe, expect, it } from 'vitest'
import { extractImportsFromCode, getPackageNameFromSpecifier } from '../src/index'

describe('dependency checker helpers', () => {
  it('extracts imports', () => {
    const code = "import fs from 'fs'\nimport express from 'express'\nconst x = require('lodash/map')\nconst y = import('vue/runtime')"
    const pkgs = extractImportsFromCode(code)
    expect(pkgs.has('fs')).toBe(true)
    expect(pkgs.has('express')).toBe(true)
    expect(pkgs.has('lodash')).toBe(true)
    expect(pkgs.has('vue')).toBe(true)
  })

  it('parses package specifiers', () => {
    expect(getPackageNameFromSpecifier('@scope/pkg/sub/path')).toBe('@scope/pkg')
    expect(getPackageNameFromSpecifier('lodash/map')).toBe('lodash')
    expect(getPackageNameFromSpecifier('react')).toBe('react')
  })
})
