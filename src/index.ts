import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import pc from 'picocolors'
// Node builtin modules to ignore when suggesting installs
const NODE_BUILTINS = new Set([
  'assert','buffer','child_process','cluster','console','constants','crypto','dgram','dns','domain','events','fs','http','https','net','os','path','punycode','querystring','readline','repl','stream','string_decoder','timers','tls','tty','url','util','v8','vm','zlib'
])
import 'dotenv/config'

// remove common ANSI escape sequences (e.g. from colored terminal output)
function stripAnsi(s: string) {
  // covers CSI sequences like \x1B[31m, \x1B[1m, \x1B[0m, etc.
  return String(s).replace(/\x1B\[[0-9;]*[\dA-PR-TZcf-nqry=><]/g, '')
}

// CLI and AI helpers (top-level so CLI can call them)
function prettyPrintReport(report: any) {
  const lines: string[] = []
  lines.push(pc && pc.bold ? pc.bold('Dependency report') : 'Dependency report')
  lines.push('')
  if (report.duplicateDeclaredDeps?.length) {
    lines.push(pc && pc.yellow ? pc.yellow('Duplicate declared deps (in dependencies & devDependencies):') : 'Duplicate declared deps (in dependencies & devDependencies):')
    for (const d of report.duplicateDeclaredDeps) lines.push(`  - ${d}`)
    lines.push('')
  }
  const dupNames = Object.keys(report.duplicateVersions ?? {})
  if (dupNames.length) {
    lines.push(pc && pc.red ? pc.red('Packages with multiple versions in lockfile:') : 'Packages with multiple versions in lockfile:')
    for (const n of dupNames) lines.push(`  - ${n}: ${report.duplicateVersions[n].join(', ')}`)
    lines.push('')
  }
  if (report.ghostDependencies?.length) {
    const filteredGhosts = (report.ghostDependencies as string[]).filter(g => !NODE_BUILTINS.has(g))
    if (filteredGhosts.length) {
      lines.push(pc && pc.magenta ? pc.magenta('Ghost/missing dependencies (used in code but not declared):') : 'Ghost/missing dependencies (used in code but not declared):')
      for (const g of filteredGhosts) lines.push(`  - ${g}`)
      lines.push('')
    }
  }

  if (report.suggestions?.length) {
    const header = pc && pc.cyan ? pc.cyan('Suggestions:') : 'Suggestions:'
    lines.push(header)
    for (const s of report.suggestions) {
      const sevLabel = s.severity ? `(${s.severity}) ` : ''
      let sevColored = sevLabel
      try {
  if (s.severity === 'high' && typeof pc?.bold === 'function' && typeof pc?.red === 'function') sevColored = pc.red(pc.bold(sevLabel))
  else if (s.severity === 'medium' && typeof pc?.yellow === 'function') sevColored = pc.yellow(sevLabel)
  else if (s.severity === 'low' && typeof pc?.dim === 'function') sevColored = pc.dim(sevLabel)
  else if (s.severity === 'info' && typeof pc?.cyan === 'function') sevColored = pc.cyan(sevLabel)
      } catch (e) {
        // fall back to uncolored
        sevColored = sevLabel
      }
      lines.push(`  - ${sevColored}${s.message}`)
    }
    lines.push('')
  }

  if ((report as any).fixCommands && (report as any).fixCommands.length) {
    lines.push(pc && pc.green ? pc.green('Fix commands:') : 'Fix commands:')
    for (const c of (report as any).fixCommands) {
      if (c.command) lines.push(`  - ${c.command}  # ${c.note ?? c.type}`)
      else lines.push(`  - ${c.type}${c.pkg ? ` ${c.pkg}` : ''}: ${c.note}`)
    }
    lines.push('')
  }

  if (report.integratedRecommendations) {
    lines.push(pc && pc.blue ? pc.blue('Integrated recommendations:') : 'Integrated recommendations:')
    for (const l of String(report.integratedRecommendations).split(/\r?\n/)) {
      lines.push(`  ${l}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

function markdownReport(report: any) {
  const lines: string[] = []
  lines.push('# Dependency Report')
  lines.push('')
  lines.push('## Summary')
  lines.push(`- declared: ${report.declared?.length ?? 0}`)
  lines.push(`- used: ${report.used?.length ?? 0}`)
  lines.push(`- ghost (missing): ${report.ghostDependencies?.length ?? 0}`)
  lines.push(`- duplicate declared: ${report.duplicateDeclaredDeps?.length ?? 0}`)
  lines.push(`- packages with multiple versions: ${Object.keys(report.duplicateVersions ?? {}).length}`)
  lines.push('')
  if (report.ghostDependencies?.length) {
    const filteredGhosts = (report.ghostDependencies as string[]).filter(g => !NODE_BUILTINS.has(g))
    if (filteredGhosts.length) {
      lines.push('## Missing / Ghost Dependencies')
      for (const g of filteredGhosts) lines.push(`- ${g}`)
      lines.push('')
    }
  }
  if (Object.keys(report.duplicateVersions ?? {}).length) {
    lines.push('## Packages with multiple versions')
    for (const k of Object.keys(report.duplicateVersions)) lines.push(`- ${k}: ${report.duplicateVersions[k].join(', ')}`)
    lines.push('')
  }

  if (report.suggestions?.length) {
    lines.push('## Suggestions')
    for (const s of report.suggestions) lines.push(`- ${s.severity ?? 'info'}: ${s.message}`)
    lines.push('')
  }

  if ((report as any).fixCommands && (report as any).fixCommands.length) {
    lines.push('## Fix Commands')
    for (const c of (report as any).fixCommands) {
      if (c.command) lines.push(`- ${c.command}  # ${c.note ?? c.type}`)
      else lines.push(`- ${c.type}${c.pkg ? ` ${c.pkg}` : ''}: ${c.note}`)
    }
    lines.push('')
  }

  if (report.integratedRecommendations) {
    lines.push('## Integrated recommendations')
    lines.push('')
    lines.push('```')
    lines.push(String(report.integratedRecommendations))
    lines.push('```')
    lines.push('')
  }
  return lines.join('\n')
}

function parseCliArgs(argv: string[]) {
  const out: { format: string; outPath?: string; ai?: boolean; model?: string } = { format: 'json' }
  for (const a of argv.slice(2)) {
    if (a.startsWith('--format=')) out.format = a.split('=')[1]
    if (a.startsWith('--out=')) out.outPath = a.split('=')[1]
    if (a === '--ai') out.ai = true
    if (a.startsWith('--model=')) out.model = a.split('=')[1]
  }
  return out
}

async function outputReport(report: any, opts: { format: string; outPath?: string; ai?: boolean }) {
  // If outPath points at a directory, prefer Markdown-friendly output and
  // also write a JSON copy for tooling. If outPath is a file, behave as before.
  let content = ''
  if (opts.format === 'pretty') content = prettyPrintReport(report)
  else if (opts.format === 'md' || opts.format === 'markdown') content = markdownReport(report)
  else content = JSON.stringify(report, null, 2)

  if (opts.outPath) {
    try {
      // if it's an existing directory, write dependency-report.md and dependency-report.json
      const st = await fs.promises.stat(opts.outPath).catch(() => null)
      if (st && st.isDirectory()) {
        const mdPath = path.join(opts.outPath, 'dependency-report.md')
        await fs.promises.writeFile(mdPath, stripAnsi(markdownReport(report)), 'utf8')
        const jsonPath = path.join(opts.outPath, 'dependency-report.json')
        await fs.promises.writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf8')
        console.log('Wrote report to', mdPath)
        return
      }

      // If outPath doesn't exist but looks like a directory (no extension), create it and write
      if (!path.extname(opts.outPath)) {
        await fs.promises.mkdir(opts.outPath, { recursive: true })
        const mdPath = path.join(opts.outPath, 'dependency-report.md')
        await fs.promises.writeFile(mdPath, stripAnsi(markdownReport(report)), 'utf8')
        const jsonPath = path.join(opts.outPath, 'dependency-report.json')
        await fs.promises.writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf8')
        console.log('Wrote report to', mdPath)
        return
      }
    } catch (e) {
      // Fall through to file-writing behavior on error
    }

    // If outPath is a file path (or dir-detection failed), write the chosen format to that path
    // If the target file is a Markdown file, strip ANSI escapes so the file stays readable
    const ext = path.extname(opts.outPath || '').toLowerCase()
    if (ext === '.md' || opts.format === 'md' || opts.format === 'markdown') {
      await fs.promises.writeFile(opts.outPath, stripAnsi(content), 'utf8')
    } else {
      await fs.promises.writeFile(opts.outPath, content, 'utf8')
    }
    console.log('Wrote report to', opts.outPath)
  } else {
    console.log(content)
  }
}

async function runOpenAI(report: any, model = 'deepseek-v3.1') {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY not set')

  const prompt = `You are an assistant that reads a project's dependency report and provides concise actionable recommendations.\n\nReport:\n${JSON.stringify(report, null, 2)}\n\nGive 5 short suggestions (one per line) to improve dependency health.`

  const controller = new AbortController()
  const to = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch('https://next-api.fazhiplus.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 300,
        temperature: 0.2,
      }),
      signal: controller.signal,
    })
    clearTimeout(to)
    if (!res.ok) {
      const text = await res.text()
      throw new Error(`OpenAI error: ${res.status} ${text}`)
    }
    const data: any = await res.json()
    const msg = data?.choices?.[0]?.message?.content
    return msg ?? null
  } catch (e) {
    clearTimeout(to)
    throw e
  }
}

type LockMap = Map<string, Set<string>>

async function readJSON(file: string) {
  const content = await fs.promises.readFile(file, 'utf8')
  return JSON.parse(content)
}

async function parsePnpmLock(lockPath: string): Promise<LockMap> {
  const map: LockMap = new Map()
  try {
    const content = await fs.promises.readFile(lockPath, 'utf8')

    // try YAML parse if `yaml` package is available for robust parsing
    try {
      // @ts-ignore - optional dependency
      const YAML = await import('yaml')
      const parsed = YAML.parse(content)
      const pkgs = parsed && (parsed.packages ?? parsed.packages)
      if (pkgs && typeof pkgs === 'object') {
        for (const rawKey of Object.keys(pkgs)) {
          const m = /^\/?(?:node_modules\/)?(.+?)@(.+)$/.exec(rawKey)
          if (m) {
            const name = m[1]
            const version = m[2]
            const set = map.get(name) ?? new Set<string>()
            set.add(version)
            map.set(name, set)
          }
        }
        return map
      }
    } catch (e) {
      // yaml not available or parse failed - fallback to regex
    }

    const lines = content.split(/\r?\n/)
    const keyRe = /^\s*'((?:@[^/']+\/)?[^@']+)@([^']+)':/ // captures name and version
    for (const line of lines) {
      const m = keyRe.exec(line)
      if (m) {
        const name = m[1]
        const version = m[2]
        const set = map.get(name) ?? new Set<string>()
        set.add(version)
        map.set(name, set)
      }
    }
  } catch (e) {
    // lockfile not found or unreadable
  }
  return map
}

async function parsePackageLock(lockPath: string): Promise<LockMap> {
  const map: LockMap = new Map()
  try {
    const content = await fs.promises.readFile(lockPath, 'utf8')
    const parsed = JSON.parse(content)
    function walkDeps(obj: any) {
      if (!obj || typeof obj !== 'object') return
      for (const [name, info] of Object.entries(obj)) {
        if (name === 'dependencies' && typeof info === 'object') {
          for (const [pkg, meta] of Object.entries(info as any)) {
            const ver = (meta as any).version
            if (ver) {
              const set = map.get(pkg) ?? new Set<string>()
              set.add(ver)
              map.set(pkg, set)
            }
            walkDeps(meta)
          }
        } else if (typeof info === 'object') {
          walkDeps(info)
        }
      }
    }
    // npm package-lock.json top-level dependencies
    if (parsed.dependencies && typeof parsed.dependencies === 'object') {
      for (const [pkg, meta] of Object.entries(parsed.dependencies)) {
        const ver = (meta as any).version
        if (ver) {
          const set = map.get(pkg) ?? new Set<string>()
          set.add(ver)
          map.set(pkg, set)
        }
      }
    }
    // also walk recursively in case of nested lock structures
    walkDeps(parsed)
  } catch (e) {
    // ignore
  }
  return map
}

async function parseYarnLock(lockPath: string): Promise<LockMap> {
  const map: LockMap = new Map()
  try {
    const content = await fs.promises.readFile(lockPath, 'utf8')
    const lines = content.split(/\r?\n/)
    // look for keys like "pkg@^1.0.0:" or "@scope/pkg@1.2.3:"
    const keyRe = /^\s*(['"]?)(@?[^@\n]+?)@([^:'"\n]+)\1:\s*$/
    for (const line of lines) {
      const m = keyRe.exec(line)
      if (m) {
        const name = m[2]
        const version = m[3]
        const set = map.get(name) ?? new Set<string>()
        set.add(version)
        map.set(name, set)
      }
    }
  } catch (e) {
    // ignore
  }
  return map
}

async function parseLockfiles(projectRoot: string): Promise<LockMap> {
  // try pnpm first
  const pnpm = path.join(projectRoot, 'pnpm-lock.yaml')
  try {
    await fs.promises.access(pnpm)
    const m = await parsePnpmLock(pnpm)
    if (m.size > 0) return m
  } catch (e) { }

  const pkgLock = path.join(projectRoot, 'package-lock.json')
  try {
    await fs.promises.access(pkgLock)
    const m = await parsePackageLock(pkgLock)
    if (m.size > 0) return m
  } catch (e) { }

  const yarnLock = path.join(projectRoot, 'yarn.lock')
  try {
    await fs.promises.access(yarnLock)
    const m = await parseYarnLock(yarnLock)
    if (m.size > 0) return m
  } catch (e) { }

  return new Map()
}

async function findSourceFiles(dir: string, exts = ['.ts', '.js', '.mjs', '.tsx', '.jsx']): Promise<string[]> {
  const out: string[] = []
  async function walk(d: string) {
    let entries: string[]
    try {
      entries = await fs.promises.readdir(d)
    } catch (e) {
      return
    }
    await Promise.all(entries.map(async (name) => {
      const p = path.join(d, name)
      const st = await fs.promises.stat(p)
      if (st.isDirectory()) return walk(p)
      if (exts.includes(path.extname(name))) out.push(p)
    }))
  }
  await walk(dir)
  return out
}

function extractImportsFromCode(code: string): Set<string> {
  const imports = new Set<string>()
  const importRe = /import\s+(?:[^'"\n]+\s+from\s+)?['"]([^'"]+)['"]/g
  const fromRe = /from\s+['"]([^'"]+)['"]/g
  const requireRe = /require\(\s*['"]([^'"]+)['"]\s*\)/g
  const dynamicRe = /import\(\s*['"]([^'"]+)['"]\s*\)/g
  let m: RegExpExecArray | null
  for (const re of [importRe, fromRe, requireRe, dynamicRe]) {
    // reset lastIndex for safety
    re.lastIndex = 0
    while ((m = re.exec(code))) {
      const v = m[1]
      if (!v) continue
      if (v.startsWith('.') || v.startsWith('/')) continue
      // keep package name only (strip subpath)
      const pkg = getPackageNameFromSpecifier(v)
      if (pkg) imports.add(pkg)
    }
  }
  return imports
}

function getPackageNameFromSpecifier(spec: string): string | null {
  // scoped packages: @scope/name[/subpath]
  if (spec.startsWith('@')) {
    const parts = spec.split('/')
    if (parts.length >= 2) return parts.slice(0, 2).join('/')
    return null
  }
  const parts = spec.split('/')
  return parts[0]
}

// export helpers for testing or external use
export { extractImportsFromCode, getPackageNameFromSpecifier, expandSimplePattern }

// Generate safe fix commands (PNPM-focused) and manual notes based on the report
export function generateFixCommands(report: any) {
  const cmds: Array<{ type: string; pkg: string; command?: string; note?: string }> = []

  const pkg = report.pkg ?? null
  const deps = new Set(Object.keys(pkg?.dependencies ?? {}))
  const devs = new Set(Object.keys(pkg?.devDependencies ?? {}))
  const declaredAll = new Set(report.declared ?? [])

  const usedSrc = new Set(report.usedSrc ?? [])
  const usedTest = new Set(report.usedTest ?? [])

  // avoid suggesting installation of Node built-in modules
  const nodeBuiltins = new Set([
    'assert','buffer','child_process','cluster','console','constants','crypto','dgram','dns','domain','events','fs','http','https','net','os','path','punycode','querystring','readline','repl','stream','string_decoder','timers','tls','tty','url','util','v8','vm','zlib'
  ])

  const seenCommands = new Set<string>()
  const seenManual = new Set<string>()

  // missing runtime deps: those in usedSrc but not declared
  for (const m0 of Array.from(usedSrc)) {
    const m = String(m0)
    if (nodeBuiltins.has(m)) continue
    if (!declaredAll.has(m)) {
      const cmd = `pnpm add ${m}`
      if (!seenCommands.has(cmd)) {
        cmds.push({ type: 'add', pkg: m, command: cmd, note: 'Adds as a runtime dependency' })
        seenCommands.add(cmd)
      }
    }
  }

  // move dependencies that are only used in tests -> move to devDependencies
  for (const d0 of Array.from(deps)) {
    const d = String(d0)
    if (nodeBuiltins.has(d)) continue
    if (usedTest.has(d) && !usedSrc.has(d)) {
      const cmd = `pnpm remove ${d} && pnpm add -D ${d}`
      if (!seenCommands.has(cmd)) {
        cmds.push({ type: 'move-to-dev', pkg: d, command: cmd, note: 'Move to devDependencies' })
        seenCommands.add(cmd)
      }
    }
  }

  // declared in dev but used in src -> move to deps
  for (const d0 of Array.from(devs)) {
    const d = String(d0)
    if (nodeBuiltins.has(d)) continue
    if (usedSrc.has(d)) {
      const cmd = `pnpm remove ${d} && pnpm add ${d}`
      if (!seenCommands.has(cmd)) {
        cmds.push({ type: 'move-to-deps', pkg: d, command: cmd, note: 'Move to dependencies' })
        seenCommands.add(cmd)
      }
    }
  }

  // depcheck suggestions (if present)
  if (report.depcheck && report.depcheck.dependencies && Array.isArray(report.depcheck.dependencies)) {
    for (const u0 of report.depcheck.dependencies) {
      const u = String(u0)
      if (nodeBuiltins.has(u)) continue
      // only suggest remove if package is actually declared
      if (declaredAll.has(u)) {
        const cmd = `pnpm remove ${u}`
        if (!seenCommands.has(cmd)) {
          cmds.push({ type: 'remove', pkg: u, command: cmd, note: 'Remove unused dependency reported by depcheck' })
          seenCommands.add(cmd)
        }
      }
    }
  }

  // duplicate-version and peerCandidates are manual actions
  if (report.suggestions && Array.isArray(report.suggestions)) {
    for (const s of report.suggestions) {
      if (s.message && /peerDependencies/.test(s.message)) {
        const m = s.message.match(/'([^']+)'/)
        if (m) {
          const key = `manual-peer:${m[1]}`
          if (!seenManual.has(key)) {
            cmds.push({ type: 'manual-peer', pkg: m[1], note: 'Consider moving to peerDependencies (edit package.json)' })
            seenManual.add(key)
          }
        }
      }
      if (s.message && /multiple versions/.test(s.message)) {
        const m = s.message.match(/Package '([^']+)' appears/)
        if (m) {
          const key = `manual-dup:${m[1]}`
          if (!seenManual.has(key)) {
            cmds.push({ type: 'manual-dup', pkg: m[1], note: 'Align versions or dedupe using resolutions/overrides' })
            seenManual.add(key)
          }
        }
      }
    }
  }

  return cmds
}

export function buildIntegratedRecommendations(report: any, aiText: string | null) {
  const parts: string[] = []
  parts.push('Automated recommendations:')
  if (report.suggestions && report.suggestions.length) {
    for (const s of report.suggestions) parts.push(`- ${s.severity ?? 'info'}: ${s.message}`)
  }
  if ((report as any).fixCommands && (report as any).fixCommands.length) {
    parts.push('\nSuggested commands:')
    for (const c of (report as any).fixCommands) {
      if (c.command) parts.push(`- ${c.command}  # ${c.note ?? c.type}`)
      else parts.push(`- ${c.type}: ${c.note}`)
    }
  }
  if (aiText) {
    parts.push('\nAI suggestions:')
    parts.push(...aiText.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean))
  }
  return parts.join('\n')
}

async function collectUsedPackages(workDirs: string[]): Promise<Set<string>> {
  const used = new Set<string>()
  for (const d of workDirs) {
    const files = await findSourceFiles(d)
    for (const f of files) {
      try {
        const code = await fs.promises.readFile(f, 'utf8')
        const pkgs = extractImportsFromCode(code)
        for (const p of pkgs) used.add(p)
      } catch (e) {
        // ignore unreadable files
      }
    }
  }
  return used
}

function detectDuplicateDeclaredDeps(pkg: any) {
  const d = pkg.dependencies ?? {}
  const dd = pkg.devDependencies ?? {}
  const both: string[] = []
  for (const k of Object.keys(d)) if (k in dd) both.push(k)
  return both
}

export async function checkDeps(projectRoot = process.cwd()) {
  const pkgPath = path.join(projectRoot, 'package.json')
  let pkg: any = {}
  try {
    pkg = await readJSON(pkgPath)
  } catch (e) {
    throw new Error('package.json not found')
  }

  const lock = await parseLockfiles(projectRoot)

  const duplicateVersions: Record<string, string[]> = {}
  for (const [name, versions] of lock) {
    if (versions.size > 1) duplicateVersions[name] = Array.from(versions)
  }

  const declaredDeps = new Set<string>(Object.keys(pkg.dependencies ?? {}))
  const declaredDev = new Set<string>(Object.keys(pkg.devDependencies ?? {}))
  const declaredPeer = new Set<string>(Object.keys(pkg.peerDependencies ?? {}))
  const declaredAll = new Set<string>([...declaredDeps, ...declaredDev, ...declaredPeer])

  // collect used packages separately for src and test so we can infer runtime vs dev usage
  const usedSrc = await collectUsedPackages([path.join(projectRoot, 'src')])
  const usedTest = await collectUsedPackages([path.join(projectRoot, 'test')])
  const usedAll = new Set<string>([...usedSrc, ...usedTest])

  const ghost: string[] = []
  for (const u0 of usedAll) {
    const u = String(u0)
    if (NODE_BUILTINS.has(u)) continue
    if (!declaredAll.has(u)) ghost.push(u)
  }

  const dupDeclared = detectDuplicateDeclaredDeps(pkg)

  // build suggestions based on heuristics
  const suggestions: Array<{ severity?: string; message: string }> = []

  // missing runtime deps (used in src but not declared)
  for (const u0 of usedSrc) {
    const u = String(u0)
    if (NODE_BUILTINS.has(u)) continue
    if (!declaredAll.has(u)) {
      suggestions.push({ severity: 'high', message: `Package '${u}' is imported in source files but not declared in package.json. This will cause runtime errors for consumers; add it to dependencies.` })
    }
  }

  // packages only used in tests -> should be devDependencies
  for (const u of usedTest) {
    if (!usedSrc.has(u) && declaredDeps.has(u)) {
      suggestions.push({ severity: 'medium', message: `Package '${u}' is only used in tests but listed in dependencies; consider moving it to devDependencies.` })
    }
  }

  // declared as dev but used in src -> move to dependencies
  for (const d of declaredDev) {
    if (usedSrc.has(d)) {
      suggestions.push({ severity: 'high', message: `Package '${d}' is declared in devDependencies but is imported in source files; move it to dependencies.` })
    }
  }

  // peer dependency candidates: declared deps that are often left as peer if this package is a library
  // heuristic: if pkg.json has "name" and version and contains "main" or "module", suggest peer for common frameworks
  const isLibrary = !!(pkg.name && (pkg.main || pkg.module || pkg.types))
  if (isLibrary) {
    for (const d of declaredDeps) {
      // if dep is a large framework (react/vue/angular/express) suggest peer
      if (/(^react$|^vue$|^@angular\/|^express$)/.test(d)) {
        suggestions.push({ severity: 'info', message: `Package '${d}' is a framework/runtime that is often a peerDependency for libraries. Consider moving it to peerDependencies to avoid duplicate instances in consumers.` })
      }
    }
  }

  // duplicate versions guidance
  for (const [name, versions] of Object.entries(duplicateVersions)) {
    suggestions.push({ severity: 'info', message: `Package '${name}' appears with multiple versions in the lockfile (${versions.join(', ')}). This can lead to duplicate bundles or multiple runtime copies; consider aligning versions or using peerDependencies where appropriate.` })
  }

  // try to run depcheck (optional). We'll attempt to import programmatically,
  // falling back to running `npx depcheck --json` if import fails.
  let depcheckReport: any = null
  try {
    depcheckReport = await runDepcheck(projectRoot)
    // depcheck returns unused/deps; provide suggestions based on its findings
    if (depcheckReport && depcheckReport.dependencies && Array.isArray(depcheckReport.dependencies) && depcheckReport.dependencies.length) {
      for (const unused of depcheckReport.dependencies) {
        suggestions.push({ severity: 'low', message: `depcheck reports '${unused}' may be unused (declared but not used). Consider removing it.` })
      }
    }
  } catch (e) {
    // ignore errors from depcheck; it's optional
    depcheckReport = { error: String(e) }
  }

  return {
    duplicateVersions,
    ghostDependencies: ghost.sort(),
    duplicateDeclaredDeps: dupDeclared.sort(),
    used: Array.from(usedAll).sort(),
    usedSrc: Array.from(usedSrc).sort(),
    usedTest: Array.from(usedTest).sort(),
    declared: Array.from(declaredAll).sort(),
    depcheck: depcheckReport,
    suggestions,
    pkg,
  }
}

async function runDepcheck(projectRoot: string) {
  // try programmatic import first
  try {
    // dynamic import to avoid hard dependency
    // it's optional; suppress TS error when not installed
    // @ts-ignore
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = await import('depcheck')
    const depcheck = (mod && (mod.default ?? mod)) as any
    if (typeof depcheck === 'function') {
      return await new Promise((resolve, reject) => {
        depcheck(projectRoot, { skipMissing: false }).then(resolve).catch(reject)
      })
    }
  } catch (e) {
    // fall through to CLI fallback
  }

  // fallback: run `npx depcheck --json`
  return await new Promise((resolve, reject) => {
    const cp = spawn('npx', ['depcheck', '--json'], { cwd: projectRoot })
    let out = ''
    let errbuf = ''
    let finished = false
    const to = setTimeout(() => {
      if (!finished) {
        try { cp.kill() } catch (e) { }
        finished = true
        reject(new Error('depcheck timeout'))
      }
    }, 2000)
    cp.stdout.on('data', (d) => (out += d.toString()))
    cp.stderr.on('data', (d) => (errbuf += d.toString()))
    cp.on('close', (code) => {
      if (finished) return
      finished = true
      clearTimeout(to)
      if (code !== 0) return reject(new Error('depcheck failed: ' + errbuf))
      try {
        const obj = JSON.parse(out)
        resolve(obj)
      } catch (err) {
        reject(err)
      }
    })
  })
}
// CLI mode with format and optional AI suggestions
; (async () => {
  const root = process.cwd()
  try {
    const opts = parseCliArgs(process.argv)
    const report = await checkDeps(root)
    // attach generated fix commands (preview-only)
    try {
      ;(report as any).fixCommands = generateFixCommands(report)
    } catch (err) {
      // ignore
    }
    if (opts.ai) {
      try {
        const model = opts.model
        const ai = await runOpenAI(report, model)
        ; (report as any).aiSuggestions = ai
        try {
          ;(report as any).integratedRecommendations = buildIntegratedRecommendations(report, ai)
        } catch (err) {
          // ignore
        }
      } catch (e) {
        ; (report as any).aiError = String(e)
      }
    }

    await outputReport(report, opts as any)
  } catch (e: any) {
    console.error('Error:', e.message || e)
    process.exit(2)
  }
})()


// keep a tiny default export for tests
export default checkDeps

async function readYamlIfExists(filePath: string) {
  try {
    const content = await fs.promises.readFile(filePath, 'utf8')
    // try optional yaml parse
    try {
      // @ts-ignore
      const YAML = await import('yaml')
      return YAML.parse(content)
    } catch (e) {
      // fallback simple parse for very small files
      return null
    }
  } catch (e) {
    return null
  }
}

async function expandSimplePattern(root: string, pattern: string): Promise<string[]> {
  // support two simple patterns: 'packages/*' and single folder 'playground'
  if (!pattern.includes('*')) {
    const p = path.join(root, pattern)
    try {
      const st = await fs.promises.stat(p)
      if (st.isDirectory()) return [p]
    } catch (e) {
      return []
    }
    return []
  }
  // pattern like 'examples/*' or 'packages/*'
  const parts = pattern.split('*')
  const prefix = parts[0]
  const dir = path.join(root, prefix)
  try {
    const entries = await fs.promises.readdir(dir)
    const out: string[] = []
    for (const e of entries) {
      const p = path.join(dir, e)
      try {
        const st = await fs.promises.stat(p)
        if (st.isDirectory()) out.push(p)
      } catch (err) {
        // ignore
      }
    }
    return out
  } catch (e) {
    return []
  }
}

export async function checkWorkspace(projectRoot = process.cwd()) {
  const wsPath = path.join(projectRoot, 'pnpm-workspace.yaml')
  const parsed = await readYamlIfExists(wsPath)
  const patterns: string[] = []
  if (parsed && parsed.packages && Array.isArray(parsed.packages)) {
    for (const p of parsed.packages) patterns.push(p)
  } else {
    // fallback: look for packages folder or direct children
    const fallback = ['packages/*']
    for (const f of fallback) patterns.push(f)
  }
  debugger
  const packageRoots: string[] = []
  for (const pat of patterns) {
    const expanded = await expandSimplePattern(projectRoot, pat)
    for (const e of expanded) packageRoots.push(e)
  }

  // if no workspace patterns matched any package roots, include the project root
  if (packageRoots.length === 0) {
    packageRoots.push(projectRoot)
  }

  const reports: Record<string, any> = {}
  for (const pr of packageRoots) {
    try {
      const r = await checkDeps(pr)
      reports[pr] = r
    } catch (e) {
      reports[pr] = { error: String(e) }
    }
  }
  return reports
}
