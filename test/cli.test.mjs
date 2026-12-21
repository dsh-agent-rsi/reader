import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const cliPath = join(rootDir, 'bin', 'cli.mjs')
const compareFixture = join(rootDir, 'fixtures', 'compare.replay.json')
const inspectFixture = join(rootDir, 'fixtures', 'inspect.replay.json')

function runCli(args, { input } = {}) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...(input !== undefined && { input })
  })
}

test('CLI supports --help, --version, file input, stdin pipe, and format inference', () => {
  const help = runCli(['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /dsh-reader/)

  const ver = runCli(['--version'])
  assert.equal(ver.status, 0)
  assert.equal(ver.stdout.trim(), '0.1.0')

  const tmp = mkdtempSync(join(tmpdir(), 'dsh-reader-test-'))
  try {
    const outHtml = join(tmp, 'compare.html')
    const resHtml = runCli([compareFixture, '--out', outHtml, '--title', 'Custom Title'])
    assert.equal(resHtml.status, 0, resHtml.stderr)
    const htmlContent = readFileSync(outHtml, 'utf8')
    assert.ok(htmlContent.startsWith('<!DOCTYPE html>'))
    assert.ok(htmlContent.includes('Custom Title'))

    const outMd = join(tmp, 'trace.md')
    const resMd = runCli([inspectFixture, '--out', outMd])
    assert.equal(resMd.status, 0, resMd.stderr)
    const mdContent = readFileSync(outMd, 'utf8')
    assert.ok(mdContent.startsWith('# DSH Replay · inspect'))

    const piped = runCli(['--format', 'md'], { input: readFileSync(compareFixture, 'utf8') })
    assert.equal(piped.status, 0, piped.stderr)
    assert.ok(piped.stdout.includes('## Arms & Metrics'))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('CLI fails with non-zero exit code on invalid JSON, unsupported format, or bad flags', () => {
  const badJson = runCli([], { input: '{not json' })
  assert.equal(badJson.status, 1)
  assert.match(badJson.stderr, /Failed to parse JSON/)

  const badSchema = runCli([], { input: '{"schemaVersion":99}' })
  assert.equal(badSchema.status, 1)
  assert.match(badSchema.stderr, /Unsupported artifact format/)

  const badFmt = runCli([inspectFixture, '--format', 'pdf'])
  assert.equal(badFmt.status, 1)
  assert.match(badFmt.stderr, /Unsupported format/)

  const badFlag = runCli(['--unknown'])
  assert.equal(badFlag.status, 1)
  assert.match(badFlag.stderr, /Unknown option/)
})
