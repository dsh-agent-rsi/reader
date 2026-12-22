import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

test('regression: CLI refuses overwriting input file (including symlink/hardlink) and requires --force for existing --out', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-reader-safe-'))
  try {
    const inputPath = join(tmp, 'same.json')
    const original = readFileSync(inspectFixture, 'utf8')
    writeFileSync(inputPath, original, 'utf8')

    // Same file without and with --force
    const sameRes = runCli([inputPath, '--out', inputPath])
    assert.equal(sameRes.status, 1)
    assert.match(sameRes.stderr, /Refusing to overwrite the input file/)
    assert.equal(readFileSync(inputPath, 'utf8'), original)

    const sameForceRes = runCli([inputPath, '--out', inputPath, '--force'])
    assert.equal(sameForceRes.status, 1)
    assert.match(sameForceRes.stderr, /Refusing to overwrite the input file/)
    assert.equal(readFileSync(inputPath, 'utf8'), original)

    // Hardlink alias to input file
    const hardlinkPath = join(tmp, 'hard.json')
    linkSync(inputPath, hardlinkPath)
    const hardRes = runCli([inputPath, '--out', hardlinkPath, '--force'])
    assert.equal(hardRes.status, 1)
    assert.match(hardRes.stderr, /Refusing to overwrite the input file/)
    assert.equal(readFileSync(inputPath, 'utf8'), original)

    // Symlink alias to input file (skip cleanly only if OS forbids symlinks)
    let symlinkCreated = false
    const symlinkPath = join(tmp, 'sym.json')
    try {
      symlinkSync(inputPath, symlinkPath)
      symlinkCreated = true
    } catch { /* Windows without symlink privileges */ }
    if (symlinkCreated) {
      const symRes = runCli([inputPath, '--out', symlinkPath, '--force'])
      assert.equal(symRes.status, 1)
      assert.match(symRes.stderr, /Refusing to overwrite the input file/)
      assert.equal(readFileSync(inputPath, 'utf8'), original)
    }

    // Existing unrelated output file requires --force
    const existingOut = join(tmp, 'report.html')
    writeFileSync(existingOut, 'sentinel', 'utf8')
    const noForceRes = runCli([inputPath, '--out', existingOut])
    assert.equal(noForceRes.status, 1)
    assert.match(noForceRes.stderr, /already exists/)
    assert.equal(readFileSync(existingOut, 'utf8'), 'sentinel')

    const forceRes = runCli([inputPath, '--out', existingOut, '--force'])
    assert.equal(forceRes.status, 0, forceRes.stderr)
    assert.ok(readFileSync(existingOut, 'utf8').startsWith('<!DOCTYPE html>'))

    // Directory target rejected
    const dirRes = runCli([inputPath, '--out', tmp, '--force'])
    assert.equal(dirRes.status, 1)
    assert.match(dirRes.stderr, /directory/)

    // No leftover temp files from atomic write
    const leftovers = readdirSync(tmp).filter(f => f.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('regression: CLI handles delayed chunked stdin pipe without EAGAIN', async () => {
  const payload = readFileSync(compareFixture)
  const mid = Math.floor(payload.length / 2)
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, '--format', 'md'], {
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({ code, stdout, stderr }))

    // Delay before first chunk and between chunks to trigger non-blocking EAGAIN on sync readFileSync(0)
    setTimeout(() => {
      child.stdin.write(payload.subarray(0, mid))
      setTimeout(() => {
        child.stdin.end(payload.subarray(mid))
      }, 80)
    }, 150)
  })
  assert.equal(result.code, 0, result.stderr)
  assert.ok(result.stdout.includes('## Arms & Metrics'))
})
