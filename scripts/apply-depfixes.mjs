#!/usr/bin/env node
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import readline from 'readline'

function detectPackageManager(root) {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm'
  if (fs.existsSync(path.join(root, 'package-lock.json'))) return 'npm'
  if (fs.existsSync(path.join(root, 'yarn.lock'))) return 'yarn'
  return 'pnpm'
}

function parseArgs(argv) {
  const out = { report: 'reports/dependency-report.json', apply: false, yes: false, pm: null }
  for (const a of argv.slice(2)) {
    if (a.startsWith('--report=')) out.report = a.split('=')[1]
    if (a === '--apply') out.apply = true
    if (a === '--yes' || a === '-y') out.yes = true
    if (a.startsWith('--pm=')) out.pm = a.split('=')[1]
  }
  return out
}

function confirmPrompt(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(question, (ans) => {
      rl.close()
      resolve(/^y(es)?$/i.test(ans))
    })
  })
}

function translateCommand(cmd, pm) {
  if (!cmd) return cmd
  if (pm === 'pnpm') return cmd
  // simple translation: replace leading 'pnpm' with chosen package manager
  return cmd.replace(/^pnpm\b/, pm)
}

function runShellCommand(cmd, cwd) {
  console.log('> ', cmd)
  const res = spawnSync(cmd, { shell: true, stdio: 'inherit', cwd })
  return res.status === 0
}

async function main() {
  const root = process.cwd()
  const opts = parseArgs(process.argv)
  const reportPath = path.isAbsolute(opts.report) ? opts.report : path.join(root, opts.report)
  if (!fs.existsSync(reportPath)) {
    console.error('Report not found at', reportPath)
    process.exit(2)
  }

  let data
  try {
    data = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
  } catch (e) {
    console.error('Failed to read/parse report:', e.message || e)
    process.exit(2)
  }

  const cmds = Array.isArray(data.fixCommands) ? data.fixCommands : []
  if (cmds.length === 0) {
    console.log('No fixCommands found in report. Nothing to do.')
    process.exit(0)
  }

  const pm = opts.pm || detectPackageManager(root)

  console.log(`Detected package manager: ${pm}`)
  console.log('\nPlanned actions:')
  for (const c of cmds) {
    if (c.command) console.log(`- ${c.command}  # ${c.note ?? c.type}`)
    else console.log(`- ${c.type}${c.pkg ? ` ${c.pkg}` : ''}: ${c.note}`)
  }

  if (!opts.apply) {
    console.log('\nDry run only. To apply these commands, re-run with --apply')
    process.exit(0)
  }

  if (!opts.yes) {
    const ok = await confirmPrompt('\nApply the above commands? (y/N) ')
    if (!ok) {
      console.log('Aborted by user')
      process.exit(0)
    }
  }

  // Execute commands sequentially
  for (const c of cmds) {
    if (!c.command) {
      console.log(`# Skipping manual action: ${c.type} ${c.pkg || ''} - ${c.note}`)
      continue
    }
    const toRun = translateCommand(c.command, pm)
    const ok = runShellCommand(toRun, root)
    if (!ok) {
      console.error('Command failed:', toRun)
      process.exit(3)
    }
  }

  console.log('\nAll commands completed successfully.')
}

main().catch((e) => { console.error('Error:', e); process.exit(2) })
