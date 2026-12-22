import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderArtifact } from '../src/index.mjs'
import { escapeHtml, escapeJsonForScript, mdCell, mdFence, psQuote, shellQuote } from '../src/escape.mjs'
import { buildReplayCommands } from '../src/view.mjs'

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
