#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderArtifact } from '../src/index.mjs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

const HELP_TEXT = `dsh-reader (dsh-rsi-reader) ${pkg.version}
Read-only viewer and report generator for DeepSeek Harness replay JSON artifacts.

Usage:
  dsh-reader [FILE] [--format html|md] [--out PATH] [--title TEXT]
  dsh-reader --help
  dsh-reader --version

Examples:
  dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "Be concise." | dsh-reader --out compare.html
  dsh-reader trace.replay.json --out trace.md
  dsh-replay inspect --id "$ID" --text | dsh-reader --format md

Format resolution:
  1. Explicit --format (html | md | markdown)
  2. Inferred from --out extension (.md / .markdown -> md)
  3. Default: html`

export function parseCliArgs(argv) {
  const opts = { file: null, format: null, out: null, title: null, help: false, version: false }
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

function readInput(filePath) {
  if (filePath !== null) {
    return readFileSync(resolve(filePath), 'utf8')
  }
  if (process.stdin.isTTY) {
    throw new Error('No input provided. Pass a JSON file path or pipe JSON via stdin. Use --help for usage.')
  }
  return readFileSync(0, 'utf8')
}

function main() {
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
  const rawText = readInput(opts.file)
  const output = renderArtifact(rawText, {
    format,
    ...(opts.title !== null && { title: opts.title })
  })
  if (opts.out !== null) {
    const target = resolve(opts.out)
    writeFileSync(target, output, 'utf8')
    console.error(`Wrote ${format} report to ${target}`)
  } else {
    process.stdout.write(output)
  }
}

try {
  main()
} catch (err) {
  console.error(`dsh-reader error: ${err.message}`)
  process.exitCode = 1
}
