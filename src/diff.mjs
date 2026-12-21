function stripDiffPrefix(path) {
  if (!path || path === '/dev/null') return null
  if (path.startsWith('a/') || path.startsWith('b/')) return path.slice(2)
  return path
}

function unquoteGitPath(raw) {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\([\\"])/g, '$1')
  }
  return trimmed
}

function parseHeaderPaths(headerLine) {
  const rest = headerLine.slice('diff --git '.length).trim()
  // Handle standard unquoted "a/path b/path" and quoted paths.
  const quoted = rest.match(/^"(a\/(?:\\.|[^"])*)"\s+"(b\/(?:\\.|[^"])*)"$/)
  if (quoted) {
    return {
      oldPath: stripDiffPrefix(unquoteGitPath(`"${quoted[1]}"`)),
      newPath: stripDiffPrefix(unquoteGitPath(`"${quoted[2]}"`))
    }
  }
  const simple = rest.match(/^a\/(.+)\s+b\/(.+)$/)
  if (simple) {
    return { oldPath: simple[1], newPath: simple[2] }
  }
  return { oldPath: null, newPath: null }
}

function createEmptyFile(oldPath = null, newPath = null) {
  return {
    oldPath,
    newPath,
    displayPath: newPath || oldPath || '(unknown)',
    status: 'modified',
    additions: 0,
    deletions: 0,
    hunks: []
  }
}

function finalizeFile(file) {
  if (file.status !== 'binary') {
    if (file.oldPath === null && file.newPath !== null) file.status = 'added'
    else if (file.oldPath !== null && file.newPath === null) file.status = 'deleted'
  }
  file.displayPath = file.newPath || file.oldPath || file.displayPath || '(unknown)'
  return file
}

export function parseUnifiedDiff(patchText) {
  if (!patchText || typeof patchText !== 'string') return []
  const normalized = patchText.replace(/\r\n/g, '\n')
  const rawLines = normalized.split('\n')
  if (rawLines.length && rawLines.at(-1) === '') rawLines.pop()
  if (!rawLines.length) return []

  const files = []
  let currentFile = null
  let currentHunk = null
  let oldLine = 0
  let newLine = 0

  const pushCurrent = () => {
    if (currentFile) {
      files.push(finalizeFile(currentFile))
      currentFile = null
      currentHunk = null
    }
  }

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      pushCurrent()
      const { oldPath, newPath } = parseHeaderPaths(line)
      currentFile = createEmptyFile(oldPath, newPath)
      continue
    }

    if (line.startsWith('--- ') && (!currentHunk || (!currentFile?.oldPath && !currentFile?.newPath))) {
      if (!currentFile) currentFile = createEmptyFile()
      const rawOld = unquoteGitPath(line.slice(4).split('\t')[0])
      currentFile.oldPath = stripDiffPrefix(rawOld)
      if (rawOld === '/dev/null') currentFile.status = 'added'
      continue
    }

    if (line.startsWith('+++ ') && !currentHunk) {
      if (!currentFile) currentFile = createEmptyFile()
      const rawNew = unquoteGitPath(line.slice(4).split('\t')[0])
      currentFile.newPath = stripDiffPrefix(rawNew)
      if (rawNew === '/dev/null') currentFile.status = 'deleted'
      currentFile.displayPath = currentFile.newPath || currentFile.oldPath || '(unknown)'
      continue
    }

    if (!currentFile) {
      currentFile = createEmptyFile()
    }

    if (!currentHunk) {
      if (line.startsWith('new file mode ')) {
        currentFile.status = 'added'
        continue
      }
      if (line.startsWith('deleted file mode ')) {
        currentFile.status = 'deleted'
        continue
      }
      if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
        currentFile.status = 'binary'
        currentFile.hunks.push({
          header: line,
          oldStart: 0,
          oldCount: 0,
          newStart: 0,
          newCount: 0,
          lines: [{ kind: 'meta', oldLine: null, newLine: null, text: line }]
        })
        continue
      }
      if (line.startsWith('index ') || line.startsWith('old mode ') || line.startsWith('new mode ') ||
          line.startsWith('similarity index ') || line.startsWith('rename from ') || line.startsWith('rename to ')) {
        continue
      }
    }

    const hunkMatch = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/)
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1])
      const oldCount = hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2])
      newLine = Number(hunkMatch[3])
      const newCount = hunkMatch[4] === undefined ? 1 : Number(hunkMatch[4])
      currentHunk = {
        header: line,
        oldStart: oldLine,
        oldCount,
        newStart: newLine,
        newCount,
        lines: []
      }
      currentFile.hunks.push(currentHunk)
      continue
    }

    if (currentHunk) {
      if (line.startsWith('\\ ')) {
        currentHunk.lines.push({ kind: 'meta', oldLine: null, newLine: null, text: line })
      } else if (line.startsWith('+')) {
        currentHunk.lines.push({ kind: 'add', oldLine: null, newLine: newLine++, text: line.slice(1) })
        currentFile.additions++
      } else if (line.startsWith('-')) {
        currentHunk.lines.push({ kind: 'del', oldLine: oldLine++, newLine: null, text: line.slice(1) })
        currentFile.deletions++
      } else if (line.startsWith(' ')) {
        currentHunk.lines.push({ kind: 'ctx', oldLine: oldLine++, newLine: newLine++, text: line.slice(1) })
      } else {
        currentHunk.lines.push({ kind: 'meta', oldLine: null, newLine: null, text: line })
      }
      continue
    }

    // Fallback for truncated or malformed trailing header fragments.
    currentFile.hunks.push({
      header: '',
      oldStart: 0,
      oldCount: 0,
      newStart: 0,
      newCount: 0,
      lines: [{ kind: 'meta', oldLine: null, newLine: null, text: line }]
    })
    currentHunk = currentFile.hunks.at(-1)
  }

  pushCurrent()
  return files
}

function splitLines(text) {
  if (!text) return []
  return String(text).replace(/\r\n/g, '\n').split('\n')
}

const MAX_LCS_CELLS = 250_000

export function computeLineDiff(baseText, varText) {
  const a = splitLines(baseText)
  const b = splitLines(varText)

  if (a.length * b.length > MAX_LCS_CELLS) {
    const rows = []
    const maxLen = Math.max(a.length, b.length)
    for (let i = 0; i < maxLen; i++) {
      const hasA = i < a.length
      const hasB = i < b.length
      if (hasA && hasB && a[i] === b[i]) {
        rows.push({ kind: 'ctx', leftLine: i + 1, rightLine: i + 1, leftText: a[i], rightText: b[i] })
      } else {
        rows.push({
          kind: hasA && hasB ? 'chg' : hasA ? 'del' : 'add',
          leftLine: hasA ? i + 1 : null,
          rightLine: hasB ? i + 1 : null,
          leftText: hasA ? a[i] : null,
          rightText: hasB ? b[i] : null
        })
      }
    }
    return { truncated: true, rows }
  }

  const m = a.length
  const n = b.length
  const cols = n + 1
  const dp = new Uint32Array((m + 1) * cols)
  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * cols
    const nextRowOffset = (i + 1) * cols
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1
      } else {
        const down = dp[nextRowOffset + j]
        const right = dp[rowOffset + j + 1]
        dp[rowOffset + j] = down >= right ? down : right
      }
    }
  }

  const rows = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rows.push({ kind: 'ctx', leftLine: i + 1, rightLine: j + 1, leftText: a[i], rightText: b[j] })
      i++
      j++
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      rows.push({ kind: 'del', leftLine: i + 1, rightLine: null, leftText: a[i], rightText: null })
      i++
    } else {
      rows.push({ kind: 'add', leftLine: null, rightLine: j + 1, leftText: null, rightText: b[j] })
      j++
    }
  }
  while (i < m) {
    rows.push({ kind: 'del', leftLine: i + 1, rightLine: null, leftText: a[i], rightText: null })
    i++
  }
  while (j < n) {
    rows.push({ kind: 'add', leftLine: null, rightLine: j + 1, leftText: null, rightText: b[j] })
    j++
  }

  return { truncated: false, rows }
}
