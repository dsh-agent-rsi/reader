#!/usr/bin/env node
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { renderArtifact } from '../src/index.mjs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

const HELP_TEXT = `dsh-reader (dsh-rsi-reader) ${pkg.version}
Read-only viewer and report generator for DeepSeek Harness replay JSON artifacts.

Usage:
  dsh-reader [FILE] [--format html|md] [--out PATH] [--force] [--title TEXT]
  dsh-reader --help
  dsh-reader --version

Examples:
  dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "Be concise." | dsh-reader --out compare.html
  dsh-reader trace.replay.json --out trace.md
  dsh-replay inspect --id "$ID" --text | dsh-reader --format md

Format resolution:
  1. Explicit --format (html | md | markdown)
  2. Inferred from --out extension (.md / .markdown -> md)
  3. Default: html

Output safety:
  Refuses to overwrite the input file (even with --force).
  Refuses to overwrite an existing --out file unless --force / -f is passed.`

function canonicalPath(p) {
  const full = resolve(p)
  const resolved = existsSync(full) ? (realpathSync.native ?? realpathSync)(full) : full
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function isSameFile(pathA, pathB) {
  if (canonicalPath(pathA) === canonicalPath(pathB)) return true
  if (existsSync(pathA) && existsSync(pathB)) {
    const stA = statSync(pathA, { bigint: true })
    const stB = statSync(pathB, { bigint: true })
    if (stA.ino !== 0n && stB.ino !== 0n && stA.dev === stB.dev && stA.ino === stB.ino) {
      return true
    }
  }
  return false
}

function writeAtomic(target, content) {
  const tmp = join(dirname(target), `.dsh-reader-${randomUUID()}.tmp`)
  try {
    writeFileSync(tmp, content, { flag: 'wx', encoding: 'utf8' })
    renameSync(tmp, target)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw err
  }
}

export function parseCliArgs(argv) {
  const opts = { file: null, format: null, out: null, title: null, force: false, help: false, version: false }
  const args = [...argv]
  while (args.length) {
    const token = args.shift()
    if (token === '--') {
      if (args.length > 1) throw new Error('Expected at most one input file')
      if (args.length === 1) {
        if (opts.file !== null) throw new Error('Specify only one input file')
        opts.file = args.shift()
      }
      break
    }
    if (token === '--help' || token === '-h') {
      opts.help = true
      continue
    }
    if (token === '--version' || token === '-v') {
      opts.version = true
      continue
    }
    if (token === '--force' || token === '-f') {
      opts.force = true
      continue
    }
    if (token === '--format' || token === '--out' || token === '--title') {
      if (!args.length) throw new Error(`Missing value for ${token}`)
      const key = token.slice(2)
      if (opts[key] !== null) throw new Error(`Duplicate option ${token}`)
      opts[key] = args.shift()
      continue
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown option: ${token}`)
    }
    if (opts.file !== null) {
      throw new Error(`Unexpected extra positional argument: ${token}`)
    }
    opts.file = token
  }
  return opts
}

export function resolveFormat(formatOpt, outPath) {
  if (formatOpt !== null && formatOpt !== undefined) {
    const norm = String(formatOpt).toLowerCase()
    if (norm === 'html') return 'html'
    if (norm === 'md' || norm === 'markdown') return 'md'
    throw new Error(`Unsupported format "${formatOpt}". Use "html" or "md".`)
  }
  if (outPath && /\.(md|markdown)$/i.test(outPath)) return 'md'
  return 'html'
}

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function readInput(filePath) {
  if (filePath !== null) {
    return readFileSync(resolve(filePath), 'utf8')
  }
  if (process.stdin.isTTY) {
    throw new Error('No input provided. Pass a JSON file path or pipe JSON via stdin. Use --help for usage.')
  }
  return readStdin()
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))
  if (opts.help) {
    console.log(HELP_TEXT)
    return
  }
  if (opts.version) {
    console.log(pkg.version)
    return
  }
  const format = resolveFormat(opts.format, opts.out)
  const target = opts.out !== null ? resolve(opts.out) : null
  if (target !== null) {
    if (opts.file !== null && isSameFile(resolve(opts.file), target)) {
      throw new Error('Refusing to overwrite the input file. Choose a different --out path.')
    }
    if (existsSync(target)) {
      if (statSync(target).isDirectory()) {
        throw new Error(`Output path is a directory: ${target}`)
      }
      if (!opts.force) {
        throw new Error(`Output file already exists: ${target}. Pass --force to overwrite.`)
      }
    }
  }
  const rawText = await readInput(opts.file)
  const output = renderArtifact(rawText, {
    format,
    ...(opts.title !== null && { title: opts.title })
  })
  if (target !== null) {
    writeAtomic(target, output)
    console.error(`Wrote ${format} report to ${target}`)
  } else {
    process.stdout.write(output)
  }
}

main().catch(err => {
  console.error(`dsh-reader error: ${err.message}`)
  process.exitCode = 1
})
