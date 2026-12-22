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

test('regression: timeline state machine preserves exact seq order when events omit turn/step', () => {
  const events = [
    { seq: 0, type: 'turn/start', turn: 1 },
    { seq: 1, type: 'user/message' },
    { seq: 2, type: 'step/start', turn: 1, step: 1, hasSnapshot: true },
    { seq: 3, type: 'request/header' },
    { seq: 4, type: 'assistant/message' },
    { seq: 5, type: 'tool/call', tool: 'read_file' },
    { seq: 6, type: 'tool/result', failed: false },
    { seq: 7, type: 'step/end', turn: 1, step: 1, hasSnapshot: true },
    { seq: 8, type: 'step/start', turn: 1, step: 2, hasSnapshot: false },
    { seq: 9, type: 'request/header' },
    { seq: 10, type: 'assistant/message' },
    { seq: 11, type: 'tool/call', tool: 'edit_file' },
    { seq: 12, type: 'tool/result', failed: true },
    { seq: 13, type: 'step/end', turn: 1, step: 2, hasSnapshot: true },
    { seq: 14, type: 'step/start', turn: 1, step: 3, hasSnapshot: false },
    { seq: 15, type: 'request/header' },
    { seq: 16, type: 'assistant/message' },
    { seq: 17, type: 'step/end', turn: 1, step: 3, hasSnapshot: true },
    { seq: 18, type: 'turn/end', turn: 1, reason: 'completed' },
    { seq: 19, type: 'turn/start', turn: 2 },
    { seq: 20, type: 'user/message' },
    { seq: 21, type: 'step/start', turn: 2, step: 1, hasSnapshot: true },
    { seq: 22, type: 'request/header' },
    { seq: 23, type: 'assistant/message' },
    { seq: 24, type: 'tool/call', tool: 'bash' },
    { seq: 25, type: 'step/end', turn: 2, step: 1, hasSnapshot: true },
    { seq: 26, type: 'turn/end', turn: 2, reason: 'completed' }
  ]
  const trace = detectArtifact({
    schemaVersion: 1,
    action: 'inspect',
    id: 'session-order-regression',
    count: events.length,
    at: events.length - 1,
    events
  })
  const flattened = trace.data.turns.flatMap(t => t.steps.flatMap(s => s.events))
  assert.deepEqual(flattened.map(e => e.seq), events.map(e => e.seq))
  assert.equal(trace.data.turns.length, 2)
  assert.equal(trace.data.turns[0].reason, 'completed')
  assert.equal(trace.data.turns[1].reason, 'completed')
  assert.equal(trace.data.snapshotsCount, 6)
  assert.equal(trace.data.toolErrorsCount, 1)
})

test('regression: partial mid-step replay preserves exact seq order', () => {
  const events = [
    { seq: 10, type: 'tool/result', failed: false },
    { seq: 11, type: 'step/end', turn: 1, step: 2, hasSnapshot: true },
    { seq: 12, type: 'step/start', turn: 1, step: 3, hasSnapshot: false },
    { seq: 13, type: 'assistant/message' },
    { seq: 14, type: 'step/end', turn: 1, step: 3, hasSnapshot: true },
    { seq: 15, type: 'turn/end', turn: 1, reason: 'completed' }
  ]
  const trace = detectArtifact({
    schemaVersion: 1,
    action: 'replay',
    id: 'session-partial-midstep',
    count: 20,
    from: 10,
    at: 15,
    unit: 'event',
    returned: 6,
    requested: 6,
    partial: false,
    eventsRead: 6,
    events
  })
  const flattened = trace.data.turns.flatMap(t => t.steps.flatMap(s => s.events))
  assert.deepEqual(flattened.map(e => e.seq), events.map(e => e.seq))
})

test('regression: recognizes eval v1 validate/evaluate/compare/error without confusing them with replay', () => {
  const evalCompareFail = {
    schemaVersion: 1,
    action: 'compare',
    task: 'fix-login',
    baseline: 'baseline',
    verdict: { status: 'fail', score: null, explain: '0/2 treatment arm(s) passed admission gates' },
    arms: [{ name: 'baseline', verdict: { status: 'pass', score: null, explain: 'ok' }, evaluators: [] }],
    comparisons: [{ name: 'cand-1', admissionVerdict: { status: 'fail', score: null, explain: 'failed' } }],
    provenance: { specHash: 'abc', parent: 'p1', armCount: 2, durationMs: 100 }
  }
  const parsedEvalFail = detectArtifact(evalCompareFail)
  assert.equal(parsedEvalFail.producer, 'eval')
  assert.equal(parsedEvalFail.kind, 'eval-compare')
  assert.equal(parsedEvalFail.status, 'fail')
  assert.equal(parsedEvalFail.statusTone, 'error')

  const evalFixture = detectArtifact(parseArtifactJson(loadFixture('eval-compare.eval.json')))
  assert.equal(evalFixture.producer, 'eval')
  assert.equal(evalFixture.kind, 'eval-compare')
  assert.equal(evalFixture.status, 'pass')
  assert.equal(evalFixture.data.comparisons[0].resourceDeltas.usage.inputTokens, null)
  assert.equal(evalFixture.data.comparisons[1].resourceDeltas.usage.outputTokens, 120)
  assert.equal(evalFixture.data.comparisons[1].resourceDeltas.usage.reasoningTokens, 80)

  const evalEval = detectArtifact(parseArtifactJson(loadFixture('eval-evaluate.eval.json')))
  assert.equal(evalEval.producer, 'eval')
  assert.equal(evalEval.kind, 'eval-evaluate')
  assert.equal(evalEval.status, 'fail')
  assert.equal(evalEval.data.verdict.score, 0.5)

  const evalValidate = detectArtifact({
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/eval',
    action: 'validate',
    task: 't',
    valid: true,
    evaluatorCount: 1,
    evaluators: [{ id: 'st', type: 'metric', required: true }]
  })
  assert.equal(evalValidate.producer, 'eval')
  assert.equal(evalValidate.kind, 'eval-validate')
  assert.equal(evalValidate.statusTone, 'ok')

  const evalErr = detectArtifact({
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/eval',
    error: { message: 'bad spec' }
  })
  assert.equal(evalErr.producer, 'eval')
  assert.equal(evalErr.kind, 'error')
  assert.equal(evalErr.data.message, 'bad spec')

  for (const doc of [
    { ...JSON.parse(loadFixture('compare.replay.json')), producer: 'dsh-agent-rsi/eval' },
    { ...JSON.parse(loadFixture('eval-compare.eval.json')), producer: 'dsh-agent-rsi/replay' },
    { schemaVersion: 1, action: 'compare' },
    { schemaVersion: 1, action: 'evaluate', task: 't' }
  ]) {
    assert.throws(
      () => detectArtifact(doc),
      err => err instanceof ReaderError && err.code === 'UNSUPPORTED_ARTIFACT'
    )
  }

  const withReplayProducer = detectArtifact({
    ...JSON.parse(loadFixture('compare.replay.json')),
    producer: 'dsh-agent-rsi/replay'
  })
  assert.equal(withReplayProducer.producer, 'replay')
  assert.equal(withReplayProducer.kind, 'compare')
  assert.equal(withReplayProducer.status, 'completed')
})

test('regression: compare with missing/unknown arm status never defaults to completed', () => {
  const cmp = JSON.parse(loadFixture('compare.replay.json'))
  delete cmp.arms[1].status
  const artifact = detectArtifact(cmp)
  assert.equal(artifact.status, 'unknown')
  assert.equal(artifact.statusTone, 'neutral')
})

test('regression: detects eval-aggregate and preserves pairwise winner field', () => {
  const agg = detectArtifact(parseArtifactJson(loadFixture('eval-aggregate.eval.json')))
  assert.equal(agg.producer, 'eval')
  assert.equal(agg.kind, 'eval-aggregate')
  assert.equal(agg.status, 'pass')
  assert.equal(agg.statusTone, 'ok')
  assert.equal(agg.data.baseline, 'baseline')
  assert.equal(agg.data.taskCount, 2)
  assert.equal(agg.data.groups.length, 2)
  assert.equal(agg.data.comparisons.length, 1)
  assert.equal(agg.data.comparisons[0].gates.length, 3)

  const cmp = JSON.parse(loadFixture('eval-compare.eval.json'))
  cmp.comparisons[0].pairwise[0].winner = 'treatment'
  const parsedCmp = detectArtifact(cmp)
  assert.equal(parsedCmp.data.comparisons[0].pairwise[0].winner, 'treatment')

  for (const badAgg of [
    { schemaVersion: 1, producer: 'dsh-agent-rsi/eval', action: 'aggregate', verdict: { status: 'pass' }, groups: [], comparisons: [] },
    { schemaVersion: 1, producer: 'dsh-agent-rsi/replay', action: 'aggregate', verdict: { status: 'pass' }, groups: {}, comparisons: [] },
    { schemaVersion: 1, action: 'aggregate', groups: {}, comparisons: [] }
  ]) {
    assert.throws(
      () => detectArtifact(badAgg),
      err => err instanceof ReaderError && err.code === 'UNSUPPORTED_ARTIFACT'
    )
  }
})
