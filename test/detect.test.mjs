import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ReaderError, detectArtifact, parseArtifactJson } from '../src/index.mjs'

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url))
const loadFixture = name => readFileSync(join(fixturesDir, name), 'utf8')

test('parseArtifactJson strips UTF-8 BOM and rejects non-object or malformed JSON', () => {
  const withBom = '\uFEFF{"schemaVersion":1,"action":"recorder","patch":"a.yml","store":"/s","root":"/r"}'
  const parsed = parseArtifactJson(withBom)
  assert.equal(parsed.action, 'recorder')

  for (const bad of ['[]', '"str"', '123', 'null', '{bad json', '']) {
    assert.throws(() => parseArtifactJson(bad), err => err instanceof ReaderError && err.code === 'INVALID_JSON')
  }
})

test('detectArtifact rejects unknown schemas and unsupported actions', () => {
  assert.throws(
    () => detectArtifact({ schemaVersion: 2, action: 'compare' }),
    err => err instanceof ReaderError && err.code === 'UNSUPPORTED_ARTIFACT'
  )
  assert.throws(
    () => detectArtifact({ schemaVersion: 1, action: 'unknown' }),
    err => err instanceof ReaderError && err.code === 'UNSUPPORTED_ARTIFACT'
  )
  assert.throws(
    () => detectArtifact({ foo: 'bar' }),
    err => err instanceof ReaderError && err.code === 'UNSUPPORTED_ARTIFACT'
  )
})

test('detectArtifact supports all 7 replay v1 actions plus error envelope', () => {
  const compare = detectArtifact(parseArtifactJson(loadFixture('compare.replay.json')))
  assert.equal(compare.kind, 'compare')
  assert.equal(compare.data.arms.length, 2)
  assert.equal(compare.data.stability.length, 1)

  const inspect = detectArtifact(parseArtifactJson(loadFixture('inspect.replay.json')))
  assert.equal(inspect.kind, 'inspect')
  assert.equal(inspect.data.snapshotsCount, 2)
  assert.equal(inspect.data.toolCallsCount, 2)
  assert.equal(inspect.data.toolErrorsCount, 1)

  const replay = detectArtifact({
    schemaVersion: 1,
    action: 'replay',
    id: 's1',
    count: 5,
    at: 2,
    from: 0,
    unit: 'turn',
    returned: 1,
    requested: 2,
    partial: true,
    eventsRead: 3,
    events: [
      { seq: 0, type: 'turn/start', turn: 1 },
      { seq: 1, type: 'step/start', turn: 1, step: 1, hasSnapshot: true },
      { seq: 2, type: 'turn/end', turn: 1, reason: 'completed' }
    ]
  })
  assert.equal(replay.kind, 'replay')
  assert.equal(replay.status, 'partial')
  assert.equal(replay.statusTone, 'warn')
  assert.equal(replay.data.partial, true)

  const run = detectArtifact(parseArtifactJson(loadFixture('run.replay.json')))
  assert.equal(run.kind, 'run')
  assert.equal(run.status, 'step_limit')
  assert.equal(run.statusTone, 'warn')

  const record = detectArtifact(parseArtifactJson(loadFixture('record.replay.json')))
  assert.equal(record.kind, 'record')
  assert.equal(record.statusTone, 'warn') // completed with missingCheckpoints
  assert.equal(record.data.missingCheckpoints.length, 1)

  const fork = detectArtifact({
    schemaVersion: 1,
    action: 'fork',
    id: 'child-1',
    parent: 'parent-1',
    cwd: '/tmp/b',
    store: '/tmp/s',
    at: 3,
    boundary: 'step/end',
    turn: 1,
    step: 1,
    inherited: 4,
    snapshot: { commit: 'abc', scope: 'worktree-non-ignored' },
    notRestored: ['gitignored_files', 'env_vars', 'external_side_effects'],
    modelCalls: 0,
    status: 'forked'
  })
  assert.equal(fork.kind, 'fork')
  assert.equal(fork.statusTone, 'info')

  const recorder = detectArtifact({ schemaVersion: 1, action: 'recorder', patch: 'p.yml', store: '/s', root: '/r' })
  assert.equal(recorder.kind, 'recorder')

  const error = detectArtifact({ schemaVersion: 1, error: { message: 'boom' } })
  assert.equal(error.kind, 'error')
  assert.equal(error.statusTone, 'error')
  assert.equal(error.data.message, 'boom')
})

test('token accounting preserves null vs 0 and keeps reasoningTokens separate from outputTokens', () => {
  const compare = detectArtifact(parseArtifactJson(loadFixture('compare.replay.json')))
  const baseUsage = compare.data.arms[0].usage
  assert.deepEqual(baseUsage, {
    inputTokens: 420,
    cacheReadTokens: 120,
    cacheWriteTokens: 0,
    outputTokens: 85,
    reasoningTokens: 40
  })
  assert.equal(baseUsage.outputTokens, 85) // NOT 125

  const variantUsage = compare.data.arms[1].usage
  assert.equal(variantUsage.inputTokens, null)
  assert.equal(variantUsage.outputTokens, null)
  assert.equal(variantUsage.reasoningTokens, null)
})

test('trace grouping keeps multiple distinct turns and steps with exact seq order', () => {
  const trace = detectArtifact({
    schemaVersion: 1,
    action: 'inspect',
    id: 'multi',
    count: 6,
    at: 5,
    events: [
      { seq: 0, type: 'turn/start', turn: 1 },
      { seq: 1, type: 'step/start', turn: 1, step: 1, hasSnapshot: true },
      { seq: 2, type: 'step/end', turn: 1, step: 1, hasSnapshot: true },
      { seq: 3, type: 'turn/end', turn: 1, reason: 'completed' },
      { seq: 4, type: 'turn/start', turn: 2 },
      { seq: 5, type: 'step/start', turn: 2, step: 1, hasSnapshot: true }
    ]
  })
  assert.equal(trace.data.turns.length, 2)
  assert.equal(trace.data.turns[0].turn, 1)
  assert.equal(trace.data.turns[0].events.length, 4)
  assert.equal(trace.data.turns[0].snapshotsCount, 2)
  assert.equal(trace.data.turns[1].turn, 2)
  assert.equal(trace.data.turns[1].events.map(e => e.seq).join(','), '4,5')
})
