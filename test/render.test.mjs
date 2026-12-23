import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderArtifact } from '../src/index.mjs'
import { escapeHtml, escapeJsonForScript, mdCell, mdFence, psQuote, shellQuote } from '../src/escape.mjs'
import { buildReplayCommands, orderDagNodes } from '../src/view.mjs'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const fixturesDir = join(rootDir, 'fixtures')
const loadFixture = name => readFileSync(join(fixturesDir, name), 'utf8')

function collectFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(full))
    else out.push(full)
  }
  return out
}

test('src/ has zero node:* imports for browser portability', () => {
  const files = collectFiles(join(rootDir, 'src')).filter(f => f.endsWith('.mjs'))
  assert.ok(files.length >= 6)
  for (const file of files) {
    const content = readFileSync(file, 'utf8')
    assert.doesNotMatch(content, /from\s+['"]node:/, `Found node:* import in ${file}`)
    assert.doesNotMatch(content, /import\s*\(\s*['"]node:/, `Found dynamic node:* import in ${file}`)
  }
})

test('escape helpers safely neutralize HTML, JSON-in-script, Markdown, and shell payloads', () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert('1')">&`), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;')

  const jsonSafe = escapeJsonForScript({ s: '</script><!--\u2028\u2029' })
  assert.ok(!jsonSafe.includes('</'))
  assert.ok(!jsonSafe.includes('<!--'))
  assert.ok(!jsonSafe.includes('\u2028'))
  assert.ok(!jsonSafe.includes('\u2029'))
  assert.equal(JSON.parse(jsonSafe).s, '</script><!--\u2028\u2029')

  const fenced = mdFence('hello\n````js\ncode\n````\nworld', 'text')
  assert.ok(fenced.startsWith('`````text\n'))
  assert.ok(fenced.endsWith('\n`````'))

  assert.equal(mdCell('a | b\nc\r\nd'), 'a \\| b<br>c<br>d')
  assert.equal(shellQuote("abc'def\n"), "'abc'\\''def'")
})

test('HTML renderer includes strict CSP, valid inline script syntax, and blocks XSS across untrusted fields', () => {
  const xss = '</script><script>alert(1)</script><!--<img src=x onerror=alert(2)>\u2028\u2029'
  const compareRaw = JSON.parse(loadFixture('compare.replay.json'))
  compareRaw.arms[0].finalText = xss
  compareRaw.arms[1].variant.inject = xss
  compareRaw.comparison.deltas[0].crossDiff = `diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-${xss}\n+${xss}`

  const html = renderArtifact(compareRaw, { format: 'html', title: xss })
  assert.ok(html.includes('Content-Security-Policy'))
  assert.ok(html.includes("default-src 'none'"))
  assert.ok(!html.includes('<script>alert(1)</script>'))
  assert.ok(!html.includes('<img src=x onerror=alert(2)>'))
  assert.ok(html.includes('N/A')) // null token displayed as N/A
  assert.ok(html.includes('Repeat Stability'))
  assert.ok(html.includes('gitignored_files'))

  // Ensure embedded JSON script decodes cleanly and never breaks out
  const dataMatch = html.match(/<script type="application\/json" id="dsh-reader-data">([\s\S]*?)<\/script>/)
  assert.ok(dataMatch)
  assert.ok(!dataMatch[1].includes('</'))
  const decoded = JSON.parse(dataMatch[1])
  assert.equal(decoded.arms[0].finalText, xss)

  // Ensure the inline client JS parses cleanly
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  assert.equal(scriptMatches.length, 1)
  assert.doesNotThrow(() => new Function(scriptMatches[0][1]))
})

test('HTML and Markdown renderers handle truncation warnings, partial windows, and missing --text hint', () => {
  const cmp = JSON.parse(loadFixture('compare.replay.json'))
  cmp.arms[0].workspaceDiff.patchTruncated = true
  cmp.comparison.deltas[0].crossDiffTruncated = true
  assert.ok(renderArtifact(cmp, { format: 'html' }).includes('patchTruncated: true'))
  assert.ok(renderArtifact(cmp, { format: 'html' }).includes('crossDiffTruncated: true'))
  assert.ok(renderArtifact(cmp, { format: 'md' }).includes('TRUNCATED'))

  const partialNoText = {
    schemaVersion: 1,
    action: 'replay',
    id: 'sess-p',
    count: 10,
    at: 2,
    from: 0,
    unit: 'turn',
    returned: 1,
    requested: 3,
    partial: true,
    eventsRead: 3,
    events: [
      { seq: 0, type: 'turn/start', turn: 1 },
      { seq: 1, type: 'user/message', turn: 1, step: 1 },
      { seq: 2, type: 'turn/end', turn: 1, reason: 'completed' }
    ]
  }
  const partialHtml = renderArtifact(partialNoText, { format: 'html' })
  assert.ok(partialHtml.includes('partial: true'))
  assert.ok(partialHtml.includes('--text'))
  const partialMd = renderArtifact(partialNoText, { format: 'md' })
  assert.ok(partialMd.includes('partial: true'))
  assert.ok(partialMd.includes('--text'))
})

test('Markdown and HTML render cleanly for all remaining replay v1 kinds', () => {
  const samples = [
    loadFixture('inspect.replay.json'),
    loadFixture('run.replay.json'),
    loadFixture('record.replay.json'),
    JSON.stringify({
      schemaVersion: 1, action: 'fork', id: 'c1', parent: 'p1', cwd: '/c', store: '/s',
      at: 1, boundary: 'step/start', turn: 1, step: 1, inherited: 2,
      snapshot: { commit: 'deadbeef1234', scope: 'worktree-non-ignored' },
      notRestored: ['gitignored_files'], modelCalls: 0, status: 'forked'
    }),
    JSON.stringify({ schemaVersion: 1, action: 'recorder', patch: 'r.yml', store: '/s', root: '/r' }),
    JSON.stringify({ schemaVersion: 1, error: { message: 'boom\n```md```' } })
  ]
  for (const raw of samples) {
    const html = renderArtifact(raw, { format: 'html' })
    const md = renderArtifact(raw, { format: 'md' })
    assert.ok(html.startsWith('<!DOCTYPE html>'))
    assert.ok(md.startsWith('# DSH Replay'))
  }
  const recordMd = renderArtifact(loadFixture('record.replay.json'), { format: 'md' })
  assert.ok(recordMd.includes('Missing Checkpoints'))
  const inspectHtml = renderArtifact(loadFixture('inspect.replay.json'), { format: 'html' })
  assert.ok(inspectHtml.includes('Copy run cmd'))
  assert.ok(inspectHtml.includes('is-failed'))
})

test('Markdown renderer escapes dynamic backtick fences and table pipes in compare artifacts', () => {
  const cmp = JSON.parse(loadFixture('compare.replay.json'))
  cmp.arms[0].finalText = 'before\n```\ninside\n```\nafter'
  cmp.arms[1].variant.inject = 'pipe | here\nline2'
  const md = renderArtifact(cmp, { format: 'md' })
  assert.ok(md.includes('````text\n'))
  assert.ok(md.includes('pipe \\| here<br>line2'))
})

test('regression: rendered HTML and Markdown preserve exact seq order when events omit turn/step', () => {
  const events = [
    { seq: 0, type: 'turn/start', turn: 1 },
    { seq: 1, type: 'user/message' },
    { seq: 2, type: 'step/start', turn: 1, step: 1, hasSnapshot: true },
    { seq: 3, type: 'request/header' },
    { seq: 4, type: 'assistant/message' },
    { seq: 5, type: 'tool/call', tool: 'read_file' },
    { seq: 6, type: 'tool/result', failed: false },
    { seq: 7, type: 'step/end', turn: 1, step: 1, hasSnapshot: true },
    { seq: 8, type: 'turn/end', turn: 1, reason: 'completed' },
    { seq: 9, type: 'turn/start', turn: 2 },
    { seq: 10, type: 'step/start', turn: 2, step: 1, hasSnapshot: true },
    { seq: 11, type: 'assistant/message' },
    { seq: 12, type: 'step/end', turn: 2, step: 1, hasSnapshot: true },
    { seq: 13, type: 'turn/end', turn: 2, reason: 'completed' }
  ]
  const doc = {
    schemaVersion: 1,
    action: 'inspect',
    id: 'sess-order',
    store: "/tmp/it's store",
    count: events.length,
    at: events.length - 1,
    events
  }
  const html = renderArtifact(doc, { format: 'html' })
  const md = renderArtifact(doc, { format: 'md' })

  const htmlSeqs = [...html.matchAll(/<div class="seq-gutter">#(\d+)<\/div>/g)].map(m => Number(m[1]))
  assert.deepEqual(htmlSeqs, events.map(e => e.seq))

  const mdSeqs = [...md.matchAll(/^\| (\d+) \| /gm)].map(m => Number(m[1]))
  assert.deepEqual(mdSeqs, events.map(e => e.seq))

  // Ensure inline script parses cleanly with shell selector support
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(scriptMatch)
  assert.doesNotThrow(() => new Function(scriptMatch[1]))
})

test('regression: buildReplayCommands preserves --store with Bash and PowerShell quoting', () => {
  assert.equal(psQuote("it's a path\n"), "'it''s a path'")

  const noStore = buildReplayCommands('session-x', 21)
  assert.equal(noStore.run.includes('--store'), false)
  assert.equal(noStore.powershell.run.includes('--store'), false)

  const customStore = "/data/user's replay-store"
  const withStore = buildReplayCommands('session-x', 21, { store: customStore })
  assert.equal(withStore.run, "dsh-replay run --id 'session-x' --event 21 --store '/data/user'\\''s replay-store'")
  assert.equal(withStore.compare, "dsh-replay compare --id 'session-x' --event 21 --store '/data/user'\\''s replay-store' --name variant --inject \"Explain your reasoning concisely.\"")
  assert.equal(withStore.powershell.run, "dsh-replay run --id 'session-x' --event 21 --store '/data/user''s replay-store'")
  assert.equal(withStore.powershell.compare, "dsh-replay compare --id 'session-x' --event 21 --store '/data/user''s replay-store' --name variant --inject \"Explain your reasoning concisely.\"")

  const inspectDoc = JSON.parse(loadFixture('inspect.replay.json'))
  inspectDoc.store = customStore
  const html = renderArtifact(inspectDoc, { format: 'html' })
  assert.ok(html.includes('id="cmd-shell"'))
  assert.ok(html.includes('data-copy-bash='))
  assert.ok(html.includes('data-copy-ps='))
  assert.ok(html.includes('--store'))

  const md = renderArtifact(inspectDoc, { format: 'md' })
  assert.ok(md.includes("--store '/data/user'\\''s replay-store'"))
})

test('eval-v1 HTML and Markdown render validate, evaluate, compare, and error with strict escaping', () => {
  const xss = '</script><img src=x onerror=alert(1)>'
  const evalCmp = JSON.parse(loadFixture('eval-compare.eval.json'))
  evalCmp.verdict.explain = xss
  evalCmp.arms[0].evaluators[0].evidence.stdoutTail = `fail\n\`\`\`sh\necho hi\n\`\`\`\n${xss}`

  const cmpHtml = renderArtifact(evalCmp, { format: 'html' })
  assert.ok(cmpHtml.includes('Treatment Comparisons'))
  assert.ok(cmpHtml.includes('Resource Deltas'))
  assert.ok(cmpHtml.includes('improved_to_pass'))
  assert.ok(cmpHtml.includes('incomparable'))
  assert.ok(cmpHtml.includes('N/A'))
  assert.ok(!cmpHtml.includes('<img src=x onerror=alert(1)>'))
  assert.ok(cmpHtml.includes('Content-Security-Policy'))
  const scriptMatch = cmpHtml.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(scriptMatch)
  assert.doesNotThrow(() => new Function(scriptMatch[1]))

  const cmpMd = renderArtifact(evalCmp, { format: 'md' })
  assert.ok(cmpMd.startsWith('# DSH Eval · eval-compare'))
  assert.ok(cmpMd.includes('## Treatment Comparisons'))
  assert.ok(cmpMd.includes('## Resource Deltas'))
  assert.ok(cmpMd.includes('````text\n'))

  const evalEval = loadFixture('eval-evaluate.eval.json')
  assert.ok(renderArtifact(evalEval, { format: 'html' }).includes('unit-tests'))
  assert.ok(renderArtifact(evalEval, { format: 'md' }).startsWith('# DSH Eval · eval-evaluate'))

  const evalValidate = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/eval',
    action: 'validate',
    task: 'demo',
    valid: true,
    evaluatorCount: 1,
    evaluators: [{ id: 'judge', type: 'external', required: false, scope: 'pairwise' }],
    provenance: { specHash: 'sha256:123', specPath: 'eval.yaml' }
  }
  assert.ok(renderArtifact(evalValidate, { format: 'html' }).includes('Evaluation Spec Validation'))
  assert.ok(renderArtifact(evalValidate, { format: 'md' }).startsWith('# DSH Eval · eval-validate'))

  const evalErr = { schemaVersion: 1, producer: 'dsh-agent-rsi/eval', error: { message: 'spec invalid' } }
  assert.ok(renderArtifact(evalErr, { format: 'html' }).includes('Eval Error'))
  assert.ok(renderArtifact(evalErr, { format: 'md' }).startsWith('# DSH Eval · error'))
})

test('regression: Markdown escaping blocks HTML/newline/backtick breakouts outside fences', () => {
  const cmp = JSON.parse(loadFixture('compare.replay.json'))
  cmp.arms[0].name = 'arm</summary><img src=x onerror=alert(1)>\n# INJECTED'
  cmp.comparison.deltas[0].filesDifferent = ['a`b.js', 'c\n- injected']
  const cmpMd = renderArtifact(cmp, { format: 'md', title: 'Safe\n# Title <script>alert(1)</script>' })
  const cmpMdBody = cmpMd.split('<summary>Raw JSON</summary>')[0]
  assert.ok(!cmpMdBody.includes('<img src=x onerror=alert(1)>'))
  assert.ok(!cmpMdBody.includes('</summary><img'))
  assert.ok(!cmpMdBody.includes('<script>alert(1)</script>'))
  assert.ok(!cmpMdBody.includes('\n# INJECTED'))
  assert.ok(!cmpMdBody.includes('\n# Title'))
  assert.ok(cmpMdBody.includes('``a`b.js``'))

  const evalCmp = JSON.parse(loadFixture('eval-compare.eval.json'))
  evalCmp.verdict.explain = 'line1\n# SPOOFED <img src=x onerror=alert(1)>'
  evalCmp.comparisons[0].name = 'cand\n## Evil <script>x</script>'
  evalCmp.comparisons[0].pairwise[0].id = 'judge</summary><svg onload=1>'
  evalCmp.comparisons[0].pairwise[0].verdict.explain = '<details open>pipe|here'
  evalCmp.comparisons[0].pairwise[0].winner = 'treatment'

  const evalMd = renderArtifact(evalCmp, { format: 'md' })
  const evalMdBody = evalMd.split('<summary>Raw JSON</summary>')[0]
  assert.ok(!evalMdBody.includes('\n# SPOOFED'))
  assert.ok(!evalMdBody.includes('\n## Evil'))
  assert.ok(!evalMdBody.includes('<img src=x onerror=alert(1)>'))
  assert.ok(!evalMdBody.includes('<script>x</script>'))
  assert.ok(!evalMdBody.includes('<svg onload=1>'))
  assert.ok(!evalMdBody.includes('<details open>pipe'))
  assert.ok(evalMdBody.includes('&lt;details open&gt;pipe\\|here'))
  assert.ok(evalMdBody.includes('| Winner |'))
  assert.ok(evalMdBody.includes('| treatment |'))

  const evalHtml = renderArtifact(evalCmp, { format: 'html' })
  assert.ok(evalHtml.includes('<th>Winner</th>'))
  assert.ok(evalHtml.includes('>treatment<'))
})

test('regression: eval-aggregate renders Wilson CI, flaky badge, McNemar, gates, and dispersion stats with escaping', () => {
  const agg = JSON.parse(loadFixture('eval-aggregate.eval.json'))
  agg.verdict.explain = 'Summary <img src=x onerror=alert(1)>'
  const html = renderArtifact(agg, { format: 'html' })
  assert.ok(html.includes('Group Reliability'))
  assert.ok(html.includes('Wilson 95% CI'))
  assert.ok(html.includes('flaky'))
  assert.ok(html.includes('Treatment Comparisons (Task-level Exact One-sided McNemar)'))
  assert.ok(html.includes('underpowered'))
  assert.ok(html.includes('Aggregate Gates: concise (3)'))
  assert.ok(html.includes('latency-check'))
  assert.ok(html.includes('rel-check'))
  assert.ok(html.includes('Dispersion Stats: baseline'))
  assert.ok(html.includes('resources.durationMs') || html.includes('durationMs'))
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'))

  const md = renderArtifact(agg, { format: 'md' })
  const mdBody = md.split('<summary>Raw JSON</summary>')[0]
  assert.ok(mdBody.startsWith('# DSH Eval · eval-aggregate'))
  assert.ok(mdBody.includes('## Group Reliability'))
  assert.ok(mdBody.includes('Wilson 95% CI'))
  assert.ok(mdBody.includes('| flaky |'))
  assert.ok(mdBody.includes('## Treatment Comparisons'))
  assert.ok(mdBody.includes('Aggregate Gates: concise'))
  assert.ok(mdBody.includes('Dispersion Stats: concise'))
  assert.ok(mdBody.includes('latency-check'))
  assert.ok(!mdBody.includes('<img src=x onerror=alert(1)>'))
})

test('multi-agent replay and eval views render DAGs, full-tree metrics/deltas, null preservation, escaping, and stay hidden for single-agent', () => {
  // Single-agent run/compare with zero subagents and 1-node graph stays uncluttered
  const singleRun = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'run',
    id: 'run-single',
    parent: 'root-0',
    mode: 'branch',
    status: 'completed',
    reason: 'completed',
    steps: 1,
    modelCalls: 1,
    toolCalls: 0,
    toolErrors: 0,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, reasoningTokens: 2 },
    subagents: { count: 0, activations: 0, maxDepth: 0, failed: 0, accountingComplete: true, concurrentWriters: false, steps: 0, modelCalls: 0, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0 }, items: [] },
    tree: { steps: 1, modelCalls: 1, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, reasoningTokens: 2 } },
    graph: { rootId: 'run-single', nodes: [{ id: 'run-single', role: 'root', depth: 0, status: 'completed', steps: 1, modelCalls: 1, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, reasoningTokens: 2 } }], edges: [] }
  }
  assert.ok(!renderArtifact(singleRun, { format: 'html' }).includes('Agent Execution DAG'))
  assert.ok(!renderArtifact(singleRun, { format: 'md' }).includes('## Agent Execution DAG'))

  // Multi-agent run with XSS/Markdown payloads, cyclic edges, null usage, and isolated subagent metadata
  const xssId = 'sub-<script>alert(1)</script>|`w`'
  const multiRun = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'run',
    id: 'run-multi',
    parent: 'root-0',
    mode: 'branch',
    status: 'step_limit',
    reason: 'tree_step_limit',
    maxSteps: 10,
    maxTreeSteps: 6,
    limitScope: 'tree',
    sourceOrigin: 'subagent',
    sourceParent: 'parent-9',
    sourceDepth: 1,
    validity: 'isolated_subagent_start',
    steps: 2,
    modelCalls: 2,
    toolCalls: 1,
    toolErrors: 0,
    usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4, reasoningTokens: 3 },
    subagents: {
      count: 2,
      activations: 2,
      maxDepth: 1,
      failed: 1,
      accountingComplete: false,
      concurrentWriters: true,
      steps: null,
      modelCalls: null,
      toolCalls: 1,
      toolErrors: 0,
      usage: { inputTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: null, reasoningTokens: 5 },
      items: [
        { id: xssId, parentId: 'run-multi', depth: 1, provider: 'spawn|bad', mode: 'continuable', hasLog: true, status: 'completed', startTree: 'a'.repeat(40), endTree: 'b'.repeat(40), concurrentWriters: true, steps: 2, modelCalls: 2, toolCalls: 1, toolErrors: 0, usage: { inputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 3, reasoningTokens: 5 } },
        { id: 'ext-child', parentId: 'run-multi', depth: 1, mode: 'external', hasLog: false, status: 'incomplete', steps: null, modelCalls: null, toolCalls: null, toolErrors: null, usage: { inputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, outputTokens: null, reasoningTokens: null } }
      ]
    },
    tree: { steps: null, modelCalls: null, toolCalls: 2, toolErrors: 0, usage: { inputTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: null, reasoningTokens: 8 } },
    graph: {
      rootId: 'run-multi',
      nodes: [
        { id: 'run-multi', role: 'root', depth: 0, status: 'step_limit', steps: 2, modelCalls: 2, toolCalls: 1, toolErrors: 0, usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4, reasoningTokens: 3 } },
        { id: xssId, parentId: 'run-multi', depth: 1, provider: 'spawn|bad', mode: 'continuable', hasLog: true, status: 'completed', startTree: 'a'.repeat(40), endTree: 'b'.repeat(40), concurrentWriters: true, steps: 2, modelCalls: 2, toolCalls: 1, toolErrors: 0, usage: { inputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 3, reasoningTokens: 5 } },
        { id: 'ext-child', parentId: 'run-multi', depth: 1, mode: 'external', hasLog: false, status: 'incomplete', steps: null, modelCalls: null, toolCalls: null, toolErrors: null, usage: { inputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, outputTokens: null, reasoningTokens: null } }
      ],
      edges: [
        { from: 'run-multi', to: xssId, kind: 'spawn', parentSeq: 4, runId: 'runid123456', activationIndex: 0 },
        { from: xssId, to: 'run-multi', kind: 'spawn', parentSeq: 9, activationIndex: 1 }, // cycle guard test
        { from: 'run-multi', to: 'ext-child', kind: 'spawn', parentSeq: 6, activationIndex: 2 }
      ]
    }
  }
  const runHtml = renderArtifact(multiRun, { format: 'html' })
  assert.ok(runHtml.includes('Agent Execution DAG'))
  assert.ok(runHtml.includes('Max Tree Steps / Limit Scope'))
  assert.ok(runHtml.includes('Source Origin'))
  assert.ok(runHtml.includes('Full-Tree'))
  assert.ok(runHtml.includes('concurrentWriters'))
  assert.ok(runHtml.includes('incomplete accounting'))
  assert.ok(runHtml.includes('failed: 1'))
  assert.ok(runHtml.includes('<td class="mono"><strong>Full-Tree</strong></td><td class="num"><span class="na">N/A</span></td><td class="num">0</td><td class="num">0</td><td class="num"><span class="na">N/A</span></td><td class="num">8</td>'))
  assert.ok(runHtml.includes('aaaaaaaaaa'))
  assert.ok(runHtml.includes('bbbbbbbbbb'))
  assert.ok(!runHtml.includes('<script>alert(1)</script>'))
  assert.ok(runHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))

  const runMd = renderArtifact(multiRun, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(runMd.includes('## Agent Execution DAG'))
  assert.ok(runMd.includes('| Full-Tree | N/A | 0 | 0 | N/A | 8 |'))
  assert.ok(runMd.includes('concurrentWriters: true'))
  assert.ok(runMd.includes('accountingComplete: false'))
  assert.ok(runMd.includes('spawn\\|bad'))
  assert.ok(runMd.includes('└─ [sub]'))
  assert.ok(!runMd.includes('<script>alert(1)</script>'))

  // Multi-agent record with subagentCheckpoints & subagent missingCheckpoints
  const rec = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'record',
    id: 'root-rec',
    root: '/repo',
    store: '/store',
    status: 'completed',
    reason: 'completed',
    checkpoints: [{ seq: 1, type: 'step/start', turn: 1, step: 1, commit: 'c'.repeat(40), untracked: 0, ignored: 0, scope: 'worktree-non-ignored' }],
    subagentCheckpoints: [{ id: 'sub-1', parentSession: 'root-rec', depth: 1, seq: 2, type: 'step/start', turn: 1, step: 1, commit: 'd'.repeat(40), scope: 'worktree-non-ignored' }],
    missingCheckpoints: [{ id: 'sub-2', seq: 2, error: 'git failed' }]
  }
  const recHtml = renderArtifact(rec, { format: 'html' })
  assert.ok(recHtml.includes('Subagent Start Checkpoints'))
  assert.ok(recHtml.includes('data-copy-bash='))
  assert.ok(recHtml.includes('data-copy-ps='))
  assert.ok(recHtml.includes('id="cmd-shell"'))
  assert.ok(recHtml.includes('<th>session</th>'))
  assert.ok(recHtml.includes('sub-2'))
  const recMd = renderArtifact(rec, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(recMd.includes('## Subagent Start Checkpoints'))
  assert.match(recMd, /dsh-replay run --id '?sub-1'? --event 2/)
  assert.ok(recMd.includes('| session | seq | error |'))

  // Multi-agent inspect offline tree
  const trace = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'inspect',
    id: 'root-ins',
    count: 2,
    at: 1,
    events: [{ seq: 0, type: 'turn/start', turn: 1 }, { seq: 1, type: 'turn/end', turn: 1, reason: 'completed' }],
    subagents: multiRun.subagents,
    graph: multiRun.graph
  }
  assert.ok(renderArtifact(trace, { format: 'html' }).includes('Agent Execution Tree (Offline)'))
  assert.ok(renderArtifact(trace, { format: 'md' }).includes('## Agent Execution Tree (Offline)'))

  // Multi-agent replay compare & eval compare
  const cmp = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'compare',
    parent: 'root-0',
    at: 1,
    boundary: 'step/end',
    turn: 1,
    step: 1,
    arms: [
      { ...singleRun, name: 'baseline', workspaceDiff: { hasChanges: false, changedFiles: [], addedFiles: [], deletedFiles: [], patch: '' } },
      { ...multiRun, name: 'delegated', workspaceDiff: { hasChanges: false, changedFiles: [], addedFiles: [], deletedFiles: [], patch: '' } }
    ],
    comparison: {
      baseline: 'baseline',
      deltas: [{
        name: 'delegated',
        sameStatus: false,
        sameFinalText: false,
        sameWorkspace: true,
        usageDelta: { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, reasoningTokens: 0 },
        treeDelta: { stepsDelta: null, modelCallsDelta: null, toolCallsDelta: 2, toolErrorsDelta: 0, subagentCountDelta: 2, usageDelta: { inputTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: null, reasoningTokens: 6 } }
      }]
    }
  }
  const cmpHtml = renderArtifact(cmp, { format: 'html' })
  assert.ok(cmpHtml.includes('Full-Tree Metrics &amp; Deltas'))
  assert.ok(cmpHtml.includes('Execution DAG: delegated'))
  assert.ok(cmpHtml.includes('Δ N/A'))
  const cmpMd = renderArtifact(cmp, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(cmpMd.includes('## Full-Tree Metrics & Deltas'))
  assert.ok(cmpMd.includes('Execution DAG: delegated'))
  assert.ok(cmpMd.includes('Δ N/A'))

  const evalCmp = JSON.parse(loadFixture('eval-compare.eval.json'))
  evalCmp.comparisons[0].resourceDeltas.subagentCount = 1
  evalCmp.comparisons[0].resourceDeltas.tree = {
    steps: 3, modelCalls: 2, toolCalls: 1, toolErrors: 0,
    usage: { inputTokens: null, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7, reasoningTokens: 4 }
  }
  const evalHtml = renderArtifact(evalCmp, { format: 'html' })
  assert.ok(evalHtml.includes('Full-Tree Resource Deltas (treatment - baseline)'))
  assert.ok(evalHtml.includes('+7'))
  assert.ok(evalHtml.includes('+4'))
  assert.ok(evalHtml.includes('N/A'))
  const evalMd = renderArtifact(evalCmp, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(evalMd.includes('## Full-Tree Resource Deltas (treatment - baseline)'))
  assert.ok(evalMd.includes('| +1 | +3 | +2 | +1 | 0 | N/A | 0 | 0 | +7 | +4 |'))
})

test('orderDagNodes breaks cycles, preserves DFS child order, handles orphans, and uses nbsp for depth >= 2 in Markdown', () => {
  const ordered = orderDagNodes({
    rootId: 'a',
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'orphan', depth: 0 }],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' }
    ]
  })
  assert.deepEqual(ordered.map(x => [x.node.id, x.depth]), [
    ['a', 0],
    ['b', 1],
    ['c', 2],
    ['orphan', 0]
  ])

  const deepMd = renderArtifact({
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'inspect',
    id: 'a',
    count: 1,
    at: 0,
    events: [{ seq: 0, type: 'turn/start', turn: 1 }],
    graph: {
      rootId: 'a',
      nodes: [
        { id: 'a', role: 'root', depth: 0, status: 'completed', steps: 1, modelCalls: 1, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1, reasoningTokens: 0 } },
        { id: 'b', parentId: 'a', depth: 1, status: 'completed', steps: 1, modelCalls: 1, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1, reasoningTokens: 0 } },
        { id: 'c', parentId: 'b', depth: 2, status: 'completed', steps: 1, modelCalls: 1, toolCalls: 0, toolErrors: 0, usage: { inputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1, reasoningTokens: 0 } }
      ],
      edges: [{ from: 'a', to: 'b', kind: 'spawn' }, { from: 'b', to: 'c', kind: 'spawn' }]
    }
  }, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(deepMd.includes('\u00a0\u00a0└─ [sub] c'))
})

test('replay and eval views render project/projects metadata with strict HTML and Markdown escaping', () => {
  const recDoc = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/replay',
    action: 'record',
    project: 'synth-speed',
    task: 'speed-01',
    id: 'session-1',
    store: '/tmp/store',
    root: '/tmp/repo',
    status: 'completed',
    reason: 'completed',
    finalText: 'ok',
    checkpoints: [],
    missingCheckpoints: []
  }
  const recHtml = renderArtifact(recDoc, { format: 'html' })
  assert.ok(recHtml.includes('project: synth-speed'))
  assert.ok(recHtml.includes('Task'))
  assert.ok(recHtml.includes('speed-01'))

  const recMd = renderArtifact(recDoc, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(recMd.includes('> **Project:** `synth-speed`'))
  assert.ok(recMd.includes('| task | speed-01 |'))

  const mixedAgg = {
    schemaVersion: 1,
    producer: 'dsh-agent-rsi/eval',
    action: 'aggregate',
    projects: ['proj-a', '<img src=x onerror=alert(1)>'],
    untaggedTaskCount: 2,
    baseline: 'baseline',
    taskCount: 4,
    taskPassRule: 'all',
    verdict: { status: 'pass', score: null, explain: 'ok' },
    groups: {
      baseline: {
        name: 'baseline',
        taskCount: 4,
        repeatCount: 4,
        binary: { pass: 4, fail: 0, total: 4, passRate: 1, strictPassRate: 1, flaky: false },
        taskBinary: { pass: 4, total: 4 },
        scores: {},
        resources: {},
        perTask: []
      }
    },
    comparisons: [],
    provenance: { configHash: null, configPath: null, durationMs: 1 }
  }
  const aggHtml = renderArtifact(mixedAgg, { format: 'html' })
  assert.ok(aggHtml.includes('projects: proj-a, &lt;img src=x onerror=alert(1)&gt; (+2 untagged)'))
  assert.equal(aggHtml.includes('<img src=x onerror=alert(1)>'), false)

  const aggMd = renderArtifact(mixedAgg, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(aggMd.includes('> **Projects:** `proj-a`, `<img src=x onerror=alert(1)>` (+2 untagged)'))
})

test('eval-aggregate renders regression column and integrity badges with strict escaping and stays hidden when absent', () => {
  const agg = JSON.parse(loadFixture('eval-aggregate.eval.json'))
  // Legacy artifact without regression omits the column
  const legacyHtml = renderArtifact(agg, { format: 'html' })
  assert.equal(legacyHtml.includes('<th>Regression</th>'), false)
  const legacyMd = renderArtifact(agg, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.equal(legacyMd.includes('| Regression |'), false)

  agg.groups.concise.binary.error = 2
  agg.groups.concise.binary.inconclusive = 1
  agg.comparisons[0].regression = {
    pairedTasks: 4,
    excludedTasks: 1,
    completePairs: false,
    baselinePassCount: 2,
    strictBaselinePassCount: 3,
    regressedCount: 1,
    nonPassFromPassCount: 2,
    fixedCount: 1,
    regressionRate: 0.5,
    strictRegressionRate: 2 / 3,
    regressedTaskIds: ['t-bad', '<script>xss()</script>'],
    nonPassFromPassTaskIds: ['t-bad', '<script>xss()</script>', 't-err']
  }

  const html = renderArtifact(agg, { format: 'html' })
  assert.ok(html.includes('<th>Regression</th>'))
  assert.ok(html.includes('50.0% (1/2)'))
  assert.ok(html.includes('strict: 66.7%'))
  assert.ok(html.includes('err:2'))
  assert.ok(html.includes('inc:1'))
  assert.ok(html.includes('&lt;script&gt;xss()&lt;/script&gt;'))
  assert.equal(html.includes('<script>xss()</script>'), false)

  const md = renderArtifact(agg, { format: 'md' }).split('<summary>Raw JSON</summary>')[0]
  assert.ok(md.includes('| Regression |'))
  assert.ok(md.includes('50.0% (1/2) · strict: 66.7%'))
  assert.ok(md.includes('err:2, inc:1'))
  assert.equal(md.includes('<script>xss()</script>'), false)
})

