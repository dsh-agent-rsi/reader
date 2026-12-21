import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeLineDiff, parseUnifiedDiff } from '../src/diff.mjs'

test('parseUnifiedDiff handles empty input and multi-file added/modified/deleted/binary patches', () => {
  assert.deepEqual(parseUnifiedDiff(''), [])
  assert.deepEqual(parseUnifiedDiff(null), [])

  const patch = [
    'diff --git a/mod.js b/mod.js',
    'index 1111111..2222222 100644',
    '--- a/mod.js',
    '+++ b/mod.js',
    '@@ -1,2 +1,3 @@',
    ' const a = 1',
    '-const b = 2',
    '+const b = 20',
    '+const c = 3',
    '\\ No newline at end of file',
    'diff --git a/new.js b/new.js',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/new.js',
    '@@ -0,0 +1 @@',
    '+export default 42',
    'diff --git a/old.js b/old.js',
    'deleted file mode 100644',
    '--- a/old.js',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-gone',
    'diff --git a/img.png b/img.png',
    'Binary files a/img.png and b/img.png differ'
  ].join('\n')

  const files = parseUnifiedDiff(patch)
  assert.equal(files.length, 4)

  assert.equal(files[0].displayPath, 'mod.js')
  assert.equal(files[0].status, 'modified')
  assert.equal(files[0].additions, 2)
  assert.equal(files[0].deletions, 1)
  assert.deepEqual(
    files[0].hunks[0].lines.map(l => [l.kind, l.oldLine, l.newLine]),
    [
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['add', null, 3],
      ['meta', null, null]
    ]
  )

  assert.equal(files[1].status, 'added')
  assert.equal(files[1].additions, 1)
  assert.equal(files[1].deletions, 0)

  assert.equal(files[2].status, 'deleted')
  assert.equal(files[2].additions, 0)
  assert.equal(files[2].deletions, 1)

  assert.equal(files[3].status, 'binary')
})

test('computeLineDiff computes exact LCS diff and guards large inputs', () => {
  const diff = computeLineDiff('a\nb\nc', 'a\nx\nc\nd')
  assert.equal(diff.truncated, false)
  assert.deepEqual(
    diff.rows.map(r => [r.kind, r.leftText, r.rightText]),
    [
      ['ctx', 'a', 'a'],
      ['del', 'b', null],
      ['add', null, 'x'],
      ['ctx', 'c', 'c'],
      ['add', null, 'd']
    ]
  )

  const big = Array.from({ length: 600 }, (_, i) => `line ${i}`).join('\n')
  const bigMod = Array.from({ length: 600 }, (_, i) => (i === 5 ? 'CHANGED' : `line ${i}`)).join('\n')
  const guarded = computeLineDiff(big, bigMod)
  assert.equal(guarded.truncated, true)
  assert.equal(guarded.rows.length, 600)
  assert.equal(guarded.rows[5].kind, 'chg')
})
