import { mdCell, mdCode, mdFence, mdInline } from './escape.mjs'
import {
  TOKEN_FIELDS,
  TOKEN_LABELS,
  buildReplayCommands,
  formatModel,
  formatMs,
  formatSignedDelta,
  formatToken,
  isMultiAgentData,
  orderDagNodes,
  summarizeVariant
} from './view.mjs'

function heading(artifact, title) {
  if (title) return `# ${mdInline(title)}`
  const prefix = artifact.producer === 'eval' ? 'DSH Eval' : 'DSH Replay'
  const idPart = artifact.sessionId ? ` · ${mdInline(artifact.sessionId)}` : ''
  return `# ${prefix} · ${mdInline(artifact.kind)}${idPart}`
}

function renderNotRestoredMd(notRestored) {
  if (!Array.isArray(notRestored) || !notRestored.length) return ''
  return `> **Not restored by Git snapshots:** ${notRestored.map(x => mdCode(x)).join(', ')}\n`
}

function renderRawJsonDetails(raw) {
  return [
    '<details>',
    '<summary>Raw JSON</summary>',
    '',
    mdFence(JSON.stringify(raw, null, 2), 'json'),
    '',
    '</details>'
  ].join('\n')
}

function renderAgentDagMd(graph, subagents, headingText = '## Agent Execution DAG') {
  const ordered = graph ? orderDagNodes(graph) : []
  const rowsData = ordered.length
    ? ordered
    : (Array.isArray(subagents?.items) ? subagents.items.map(node => ({ node, depth: Number.isFinite(node.depth) && node.depth >= 0 ? node.depth : 1, parentEdge: null })) : [])

  const lines = [headingText, '']
  if (subagents) {
    const summaryParts = []
    if (subagents.count !== null) summaryParts.push(`subagents: ${subagents.count}`)
    if (subagents.activations !== null) summaryParts.push(`activations: ${subagents.activations}`)
    if (subagents.maxDepth !== null) summaryParts.push(`maxDepth: ${subagents.maxDepth}`)
    if ((subagents.failed ?? 0) > 0) summaryParts.push(`failed: ${subagents.failed}`)
    if (subagents.accountingComplete === false) summaryParts.push('accountingComplete: false')
    if (subagents.concurrentWriters) summaryParts.push('concurrentWriters: true')
    if (summaryParts.length) lines.push(`> ${summaryParts.map(mdInline).join(' · ')}`, '')
  }

  if (!rowsData.length) {
    lines.push('_No agent nodes recorded._', '')
    return lines
  }

  const fmtNum = v => (v === null || v === undefined ? 'N/A' : String(v))
  lines.push(`| Agent | Provider / Mode | Status | Spawn | Steps | Calls | Tools / Err | ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} | Trees |`)
  lines.push(`| --- | --- | --- | --- | --- | --- | --- | ${TOKEN_FIELDS.map(() => '---').join(' | ')} | --- |`)
  for (const { node, depth, parentEdge } of rowsData) {
    const indent = depth > 0 ? `${'\u00a0\u00a0'.repeat(Math.min(depth - 1, 8))}└─ ` : ''
    const roleLabel = node.role === 'root' ? 'root' : (node.hasLog === false ? 'ext' : 'sub')
    const nameExtra = node.name ? ` (${node.name})` : ''
    const cwExtra = node.concurrentWriters ? ' [cw]' : ''
    const agentCell = `${indent}[${roleLabel}] ${node.id}${nameExtra}${cwExtra}`
    const pm = [node.provider, node.mode].filter(Boolean).join(' / ') || '—'
    const spawnParts = []
    if (parentEdge?.parentSeq !== null && parentEdge?.parentSeq !== undefined) spawnParts.push(`@${parentEdge.parentSeq}`)
    if (parentEdge?.runId) spawnParts.push(parentEdge.runId.slice(0, 8))
    if (parentEdge?.activationIndex !== null && parentEdge?.activationIndex !== undefined) spawnParts.push(`#${parentEdge.activationIndex}`)
    const trees = (node.startTree || node.endTree)
      ? `${node.startTree ? node.startTree.slice(0, 10) : '—'} → ${node.endTree ? node.endTree.slice(0, 10) : '—'}`
      : '—'
    const tokCols = TOKEN_FIELDS.map(f => mdCell(formatToken(node.usage?.[f]))).join(' | ')
    lines.push(`| ${mdCell(agentCell)} | ${mdCell(pm)} | ${mdCell(node.status ?? 'unknown')} | ${mdCell(spawnParts.join(' · ') || '—')} | ${mdCell(fmtNum(node.steps))} | ${mdCell(fmtNum(node.modelCalls))} | ${mdCell(`${fmtNum(node.toolCalls)} / ${fmtNum(node.toolErrors)}`)} | ${tokCols} | ${mdCell(trees)} |`)
  }
  lines.push('')
  return lines
}

function renderCompareMd(artifact, title) {
  const d = artifact.data
  const lines = [heading(artifact, title), '']

  const metaRows = [
    ['parent', d.parent],
    ['cut-point', d.at !== null ? `seq ${d.at} (${d.boundary ?? 'unknown'})` : null],
    ['turn / step', `${d.turn ?? '—'} / ${d.step ?? '—'}`],
    ['repeats', d.repeats ?? '—'],
    ['engineVersion', artifact.engineVersion ?? '—'],
    ['startedAt', artifact.startedAt ?? '—'],
    ['finishedAt', artifact.finishedAt ?? '—'],
    ['store', d.store ?? '—'],
    ['out', d.out ?? '—'],
    ['timing', d.timing ? `fork ${formatMs(d.timing.forkMs)} · run ${formatMs(d.timing.runMs)} · diff ${formatMs(d.timing.diffMs)} · total ${formatMs(d.timing.totalMs)}` : '—']
  ]
  lines.push('| Field | Value |', '| --- | --- |')
  for (const [k, v] of metaRows) {
    lines.push(`| ${mdCell(k)} | ${mdCell(v)} |`)
  }
  lines.push('')

  const boundaryNote = renderNotRestoredMd(artifact.notRestored)
  if (boundaryNote) lines.push(boundaryNote)

  if (d.stability.length) {
    lines.push('## Stability', '')
    lines.push('| Group | Runs | Same Status | Same Final Text | Same Workspace |', '| --- | --- | --- | --- | --- |')
    for (const s of d.stability) {
      lines.push(`| ${mdCell(s.group)} | ${mdCell(s.runs)} | ${s.allSameStatus ? 'yes' : 'no'} | ${s.allSameFinalText ? 'yes' : 'no'} | ${s.allSameWorkspace ? 'yes' : 'no'} |`)
    }
    lines.push('')
  }

  lines.push('## Arms & Metrics', '')
  lines.push('> Token fields are kept strictly separate (`reasoning` is never added to `output`). `N/A` indicates missing counts or incomplete retries.', '')
  lines.push('| Arm | Status | Variant | Steps | Model Calls | Tools / Err | Duration | input | cacheRead | cacheWrite | output | reasoning |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const arm of d.arms) {
    const delta = arm.delta
    const fmtMetric = (val, dv, unit = '') => {
      const base = val === null || val === undefined ? 'N/A' : `${val}${unit}`
      if (!delta || dv === null || dv === undefined) return base
      return `${base} (${formatSignedDelta(dv, { unit })})`
    }
    const fmtTok = field => {
      const base = formatToken(arm.usage[field])
      if (!delta) return base
      const dv = delta.usageDelta[field]
      if (dv === null || dv === undefined) return `${base} (Δ N/A)`
      return `${base} (${formatSignedDelta(dv)})`
    }
    const groupLabel = arm.group ? `${arm.name} [${arm.group}#${arm.repeat}]` : arm.name
    const isBase = arm.name === d.baselineName
    const label = isBase ? `${groupLabel} (baseline)` : groupLabel
    const modelCalls = fmtMetric(arm.modelCalls, delta?.modelCallsDelta)
      + (arm.attemptsWithoutMessage ? ` [${arm.attemptsWithoutMessage} retries]` : '')
    const tools = `${fmtMetric(arm.toolCalls, delta?.toolCallsDelta)} / ${fmtMetric(arm.toolErrors, delta?.toolErrorsDelta)}`
    lines.push(`| ${mdCell(label)} | ${mdCell(arm.status)} | ${mdCell(summarizeVariant(arm.variant))} | ${mdCell(fmtMetric(arm.steps, delta?.stepsDelta))} | ${mdCell(modelCalls)} | ${mdCell(tools)} | ${mdCell(fmtMetric(arm.durationMs, delta?.durationMsDelta, ' ms'))} | ${mdCell(fmtTok('inputTokens'))} | ${mdCell(fmtTok('cacheReadTokens'))} | ${mdCell(fmtTok('cacheWriteTokens'))} | ${mdCell(fmtTok('outputTokens'))} | ${mdCell(fmtTok('reasoningTokens'))} |`)
  }
  lines.push('')

  const multiArms = d.arms.filter(isMultiAgentData)
  if (multiArms.length) {
    const fmtTreeVal = (val, dv) => {
      const base = val === null || val === undefined ? 'N/A' : String(val)
      if (dv === undefined) return base
      if (dv === null) return `${base} (Δ N/A)`
      return `${base} (${formatSignedDelta(dv)})`
    }
    lines.push('## Full-Tree Metrics & Deltas', '')
    lines.push('> Root + all descendants (`N/A` propagates on incomplete logs or retries).', '')
    lines.push(`| Arm | Subagents | Tree Steps | Tree Calls | Tree Tools / Err | ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} |`)
    lines.push(`| --- | --- | --- | --- | --- | ${TOKEN_FIELDS.map(() => '---').join(' | ')} |`)
    for (const arm of d.arms) {
      const td = arm.delta?.treeDelta
      const t = arm.tree
      const label = arm.name === d.baselineName ? `${arm.name} (baseline)` : arm.name
      const flags = [
        arm.subagents?.accountingComplete === false ? 'incomplete' : '',
        arm.subagents?.concurrentWriters ? 'cw' : '',
        arm.limitScope === 'tree' ? 'tree cap' : ''
      ].filter(Boolean)
      const nameCell = flags.length ? `${label} [${flags.join(', ')}]` : label
      const tokCols = TOKEN_FIELDS.map(field => {
        const base = formatToken(t?.usage?.[field])
        if (!td) return mdCell(base)
        const dv = td.usageDelta[field]
        return mdCell(dv === null || dv === undefined ? `${base} (Δ N/A)` : `${base} (${formatSignedDelta(dv)})`)
      }).join(' | ')
      lines.push(`| ${mdCell(nameCell)} | ${mdCell(fmtTreeVal(arm.subagents?.count, td?.subagentCountDelta))} | ${mdCell(fmtTreeVal(t?.steps, td?.stepsDelta))} | ${mdCell(fmtTreeVal(t?.modelCalls, td?.modelCallsDelta))} | ${mdCell(`${fmtTreeVal(t?.toolCalls, td?.toolCallsDelta)} / ${fmtTreeVal(t?.toolErrors, td?.toolErrorsDelta)}`)} | ${tokCols} |`)
    }
    lines.push('')
    for (const arm of multiArms) {
      if (arm.graph || arm.subagents) {
        lines.push('<details>', `<summary>Execution DAG: ${mdInline(arm.name)}</summary>`, '', ...renderAgentDagMd(arm.graph, arm.subagents, `### DAG: ${mdInline(arm.name)}`), '</details>', '')
      }
    }
  }

  lines.push('## Final Text', '')
  for (const arm of d.arms) {
    const sameNote = arm.delta ? ` · sameFinalText: ${arm.delta.sameFinalText ? 'yes' : 'no'}` : ' · baseline'
    lines.push('<details>', `<summary>${mdInline(arm.name)}${sameNote}</summary>`, '', mdFence(arm.finalText || '(empty)', 'text'), '', '</details>', '')
  }

  lines.push('## Workspace Diffs (vs snapshot)', '')
  for (const arm of d.arms) {
    const wd = arm.workspaceDiff
    const counts = `A:${wd.addedFiles.length} M:${wd.changedFiles.length} D:${wd.deletedFiles.length}`
    lines.push('<details>', `<summary>${mdInline(arm.name)} · ${counts}${wd.patchTruncated ? ' · TRUNCATED' : ''}</summary>`, '')
    if (wd.patchTruncated) {
      lines.push('> **Warning:** Patch was truncated by `replay` (`patchTruncated: true`).', '')
    }
    if (wd.stat) lines.push(mdFence(wd.stat, 'text'), '')
    lines.push(mdFence(wd.patch || '(no changes)', 'diff'), '', '</details>', '')
  }

  if (d.deltas.length) {
    lines.push('## Cross-Arm Diffs (vs baseline)', '')
    for (const delta of d.deltas) {
      lines.push('<details>', `<summary>${mdInline(delta.name)} · sameWorkspace: ${delta.sameWorkspace ? 'yes' : 'no'} · ${delta.filesDifferent.length} file(s) different${delta.crossDiffTruncated ? ' · TRUNCATED' : ''}</summary>`, '')
      if (delta.crossDiffTruncated) {
        lines.push('> **Warning:** Cross-arm diff was truncated (`crossDiffTruncated: true`).', '')
      }
      if (delta.changedFilesOnlyInBaseline.length) lines.push(`- Only in baseline: ${delta.changedFilesOnlyInBaseline.map(f => mdCode(f)).join(', ')}`)
      if (delta.changedFilesOnlyInVariant.length) lines.push(`- Only in variant: ${delta.changedFilesOnlyInVariant.map(f => mdCode(f)).join(', ')}`)
      if (delta.changedFilesInBoth.length) lines.push(`- In both: ${delta.changedFilesInBoth.map(f => mdCode(f)).join(', ')}`)
      if (delta.filesDifferent.length) lines.push(`- Files different: ${delta.filesDifferent.map(f => mdCode(f)).join(', ')}`)
      lines.push('', mdFence(delta.crossDiff || '(identical workspace)', 'diff'), '', '</details>', '')
    }
  }

  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderTraceMd(artifact, title) {
  const d = artifact.data
  const lines = [heading(artifact, title), '']
  const rangeLabel = d.isReplay ? `${d.from}..${d.at ?? d.from}` : `0..${d.at ?? 0}`

  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| session | ${mdCell(d.id)} |`)
  lines.push(`| total persisted | ${mdCell(d.count)} |`)
  lines.push(`| window | ${mdCell(rangeLabel)} |`)
  if (d.isReplay) {
    lines.push(`| unit / returned | ${mdCell(`${d.unit} · ${d.returned} / ${d.requested ?? '—'} (eventsRead: ${d.eventsRead})`)} |`)
  }
  lines.push(`| snapshots / tool calls / tool errors | ${d.snapshotsCount} / ${d.toolCallsCount} / ${d.toolErrorsCount} |`)
  if (d.store) lines.push(`| store | ${mdCell(d.store)} |`)
  lines.push('')

  if (d.partial) {
    lines.push('> **Partial window:** Fewer items were returned than requested (`partial: true`).', '')
  }
  if (!d.hasAnyText && d.textEligibleCount > 0) {
    lines.push('> Message/tool text was not exported. Re-run with `--text` to include visible text.', '')
  }

  if (d.graph || d.subagents) {
    lines.push(...renderAgentDagMd(d.graph, d.subagents, '## Agent Execution Tree (Offline)'))
  }

  for (const turn of d.turns) {
    const turnNote = turn.reason ? ` (${mdInline(turn.reason)})` : ''
    lines.push(`## ${mdInline(turn.label)}${turnNote}`, '')
    for (const step of turn.steps) {
      lines.push(`### ${mdInline(step.label)}`, '')
      lines.push('| seq | type | detail | snapshot |', '| --- | --- | --- | --- |')
      for (const ev of step.events) {
        const parts = []
        if (ev.tool) parts.push(`tool: ${ev.tool}`)
        if (ev.failed === true) parts.push('FAILED')
        else if (ev.failed === false) parts.push('ok')
        if (ev.reason) parts.push(`reason: ${ev.reason}`)
        const hasText = Object.hasOwn(ev, 'text') && typeof ev.text === 'string'
        if (hasText) {
          parts.push(`text: ${ev.text.length > 80 ? `${ev.text.slice(0, 79)}…` : ev.text}`)
        }
        const snap = ev.hasSnapshot === true ? 'yes' : ev.hasSnapshot === false ? 'no' : '—'
        lines.push(`| ${mdCell(ev.seq)} | ${mdCell(ev.type)} | ${mdCell(parts.join(' · ') || '—')} | ${snap} |`)
      }
      lines.push('')

      for (const ev of step.events) {
        if (ev.hasSnapshot === true && d.id) {
          const cmds = buildReplayCommands(d.id, ev.seq, { store: d.store })
          lines.push(`- Snapshot at ${mdCode(`seq ${ev.seq}`)}: ${mdCode(cmds.run)}`)
        }
        if (Object.hasOwn(ev, 'text') && typeof ev.text === 'string') {
          lines.push('', '<details>', `<summary>seq ${mdInline(ev.seq)} · ${mdInline(ev.type)}${ev.failed ? ' (FAILED)' : ''}</summary>`, '', mdFence(ev.text, 'text'), '', '</details>')
        }
      }
      lines.push('')
    }
  }

  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderRunMd(artifact, title) {
  const d = artifact.data
  const isMulti = isMultiAgentData(d)
  const lines = [heading(artifact, title), '']
  const rows = [
    ['id', d.id],
    ['parent', d.parent],
    ['status / reason', `${d.status} / ${d.reason ?? '—'}`],
    ['cut-point', `seq ${d.at ?? '—'} (${d.boundary ?? '—'}) · turn ${d.turn ?? '—'} step ${d.step ?? '—'}`],
    ['replay mode', d.replay ?? '—'],
    ['variant', summarizeVariant(d.variant)],
    ['model', formatModel(d.model)],
    ['steps / maxSteps', `${d.steps ?? '—'} / ${d.maxSteps ?? '—'}`],
    ...(d.maxTreeSteps != null || d.limitScope
      ? [['maxTreeSteps / limitScope', `${d.maxTreeSteps ?? '—'} / ${d.limitScope ?? '—'}`]]
      : []),
    ...(d.sourceOrigin
      ? [['sourceOrigin', `${d.sourceOrigin}${d.sourceParent ? ` (parent: ${d.sourceParent})` : ''}${d.sourceDepth != null ? ` · depth ${d.sourceDepth}` : ''}`]]
      : []),
    ['modelCalls (retries)', `${d.modelCalls ?? '—'} (${d.attemptsWithoutMessage ?? 0})`],
    ['toolCalls / toolErrors', `${d.toolCalls ?? '—'} / ${d.toolErrors ?? '—'}`],
    ...(isMulti && d.tree
      ? [['full-tree steps / calls / tools (err)', `${d.tree.steps ?? 'N/A'} / ${d.tree.modelCalls ?? 'N/A'} / ${d.tree.toolCalls ?? 'N/A'} (${d.tree.toolErrors ?? 'N/A'})`]]
      : []),
    ['durationMs', formatMs(d.durationMs)],
    ['timing', d.timing ? `fork ${formatMs(d.timing.forkMs)} · run ${formatMs(d.timing.runMs)} · total ${formatMs(d.timing.totalMs)}` : '—'],
    ['validity / scope', `${d.validity ?? '—'} / ${d.scope ?? '—'}`],
    ['cwd', d.cwd ?? '—'],
    ['store', d.store ?? '—']
  ]
  lines.push('| Field | Value |', '| --- | --- |')
  for (const [k, v] of rows) lines.push(`| ${mdCell(k)} | ${mdCell(v)} |`)
  lines.push('')

  const boundaryNote = renderNotRestoredMd(artifact.notRestored)
  if (boundaryNote) lines.push(boundaryNote)

  lines.push('## Usage', '')
  if (isMulti && d.tree) {
    lines.push(`| Scope | ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} |`)
    lines.push(`| --- | ${TOKEN_FIELDS.map(() => '---').join(' | ')} |`)
    lines.push(`| Root | ${TOKEN_FIELDS.map(f => mdCell(formatToken(d.usage[f]))).join(' | ')} |`)
    lines.push(`| Full-Tree | ${TOKEN_FIELDS.map(f => mdCell(formatToken(d.tree.usage[f]))).join(' | ')} |`, '')
  } else {
    lines.push(`| ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} |`)
    lines.push(`| ${TOKEN_FIELDS.map(() => '---').join(' | ')} |`)
    lines.push(`| ${TOKEN_FIELDS.map(f => mdCell(formatToken(d.usage[f]))).join(' | ')} |`, '')
  }

  if (isMulti && (d.graph || d.subagents)) {
    lines.push(...renderAgentDagMd(d.graph, d.subagents))
  }

  if (d.error) {
    lines.push('## Error', '', mdFence(d.error, 'text'), '')
  }

  lines.push('## Final Text', '', mdFence(d.finalText || '(empty)', 'text'), '')
  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderRecordMd(artifact, title) {
  const d = artifact.data
  const lines = [heading(artifact, title), '']
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| id | ${mdCell(d.id)} |`)
  if (d.task) lines.push(`| task | ${mdCell(d.task)} |`)
  lines.push(`| status / reason | ${mdCell(`${d.status} / ${d.reason ?? '—'}`)} |`)
  lines.push(`| root | ${mdCell(d.root)} |`)
  lines.push(`| store | ${mdCell(d.store)} |`)
  lines.push(`| timing | ${mdCell(d.timing ? formatMs(d.timing.totalMs) : '—')} |`)
  lines.push('')

  if (d.missingCheckpoints.length) {
    const hasMissingId = d.missingCheckpoints.some(m => m?.id)
    lines.push('## Missing Checkpoints', '')
    if (hasMissingId) {
      lines.push('| session | seq | error |', '| --- | --- | --- |')
      for (const m of d.missingCheckpoints) lines.push(`| ${mdCell(m.id ?? d.id ?? '—')} | ${mdCell(m.seq)} | ${mdCell(m.error)} |`)
    } else {
      lines.push('| seq | error |', '| --- | --- |')
      for (const m of d.missingCheckpoints) lines.push(`| ${mdCell(m.seq)} | ${mdCell(m.error)} |`)
    }
    lines.push('')
  }

  lines.push('## Checkpoints', '')
  if (d.checkpoints.length) {
    lines.push('| seq | type | turn | step | commit | untracked | ignored | scope |', '| --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const c of d.checkpoints) {
      lines.push(`| ${mdCell(c.seq)} | ${mdCell(c.type)} | ${mdCell(c.turn)} | ${mdCell(c.step)} | ${mdCell(c.commit ? String(c.commit).slice(0, 10) : '—')} | ${mdCell(c.untracked)} | ${mdCell(c.ignored)} | ${mdCell(c.scope)} |`)
    }
  } else {
    lines.push('_No checkpoints recorded._')
  }

  const subCpList = Array.isArray(d.subagentCheckpoints) ? d.subagentCheckpoints : []
  if (subCpList.length) {
    lines.push('', '## Subagent Start Checkpoints', '')
    lines.push('| id | parentSession | depth | seq | turn / step | commit | scope |', '| --- | --- | --- | --- | --- | --- | --- |')
    for (const c of subCpList) {
      lines.push(`| ${mdCell(c.id)} | ${mdCell(c.parentSession ?? '—')} | ${mdCell(c.depth ?? '—')} | ${mdCell(c.seq)} | ${mdCell(`${c.turn ?? '—'} / ${c.step ?? '—'}`)} | ${mdCell(c.commit ? String(c.commit).slice(0, 10) : '—')} | ${mdCell(c.scope ?? '—')} |`)
    }
    lines.push('')
    for (const c of subCpList) {
      const cmds = buildReplayCommands(c.id, c.seq, { store: d.store })
      lines.push(`- Subagent ${mdCode(c.id)} at ${mdCode(`seq ${c.seq}`)}: ${mdCode(cmds.run)}`)
    }
  }

  lines.push('', '## Final Text', '', mdFence(d.finalText || '(empty)', 'text'), '')
  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderForkMd(artifact, title) {
  const d = artifact.data
  const lines = [heading(artifact, title), '']
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| id | ${mdCell(d.id)} |`)
  lines.push(`| parent | ${mdCell(d.parent)} |`)
  lines.push(`| status | ${mdCell(d.status)} |`)
  lines.push(`| cut-point | ${mdCell(`seq ${d.at ?? '—'} (${d.boundary ?? '—'}) · turn ${d.turn ?? '—'} step ${d.step ?? '—'}`)} |`)
  lines.push(`| inherited | ${mdCell(d.inherited)} |`)
  lines.push(`| modelCalls | ${mdCell(d.modelCalls ?? 0)} |`)
  lines.push(`| cwd | ${mdCell(d.cwd)} |`)
  lines.push(`| store | ${mdCell(d.store)} |`)
  lines.push(`| snapshot | ${mdCell(d.snapshot ? `${d.snapshot.commit?.slice(0, 10) ?? '—'} (${d.snapshot.scope ?? '—'})` : '—')} |`)
  lines.push('')
  const boundaryNote = renderNotRestoredMd(artifact.notRestored)
  if (boundaryNote) lines.push(boundaryNote)
  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderRecorderMd(artifact, title) {
  const d = artifact.data
  return [
    heading(artifact, title),
    '',
    '| Field | Value |',
    '| --- | --- |',
    `| patch | ${mdCell(d.patch)} |`,
    `| store | ${mdCell(d.store)} |`,
    `| root | ${mdCell(d.root)} |`,
    '',
    renderRawJsonDetails(artifact.raw)
  ].join('\n') + '\n'
}

function renderErrorMd(artifact, title) {
  return [
    heading(artifact, title),
    '',
    mdFence(artifact.data.message, 'text'),
    '',
    renderRawJsonDetails(artifact.raw)
  ].join('\n') + '\n'
}

function renderEvalEvaluatorsMd(evaluators) {
  if (!evaluators.length) return ['_No evaluators._', '']
  const hasWinner = evaluators.some(ev => ev.winner !== null && ev.winner !== undefined)
  const header = hasWinner
    ? '| Evaluator | Type | Required | Status | Winner | Score | Duration | Explain |'
    : '| Evaluator | Type | Required | Status | Score | Duration | Explain |'
  const sep = hasWinner
    ? '| --- | --- | --- | --- | --- | --- | --- | --- |'
    : '| --- | --- | --- | --- | --- | --- | --- |'
  const lines = [header, sep]
  for (const ev of evaluators) {
    const score = ev.verdict.score === null ? 'N/A' : String(ev.verdict.score)
    const winnerPart = hasWinner ? ` ${mdCell(ev.winner)} |` : ''
    lines.push(`| ${mdCell(ev.id)} | ${mdCell(ev.type)} | ${ev.required ? 'yes' : 'no'} | ${mdCell(ev.verdict.status)} |${winnerPart} ${mdCell(score)} | ${mdCell(formatMs(ev.durationMs))} | ${mdCell(ev.verdict.explain)} |`)
  }
  lines.push('')
  for (const ev of evaluators) {
    if (ev.evidence && Object.keys(ev.evidence).length) {
      lines.push('<details>', `<summary>Evidence: ${mdInline(ev.id)}</summary>`, '')
      if (typeof ev.evidence.stdoutTail === 'string' && ev.evidence.stdoutTail) {
        lines.push('**stdoutTail:**', '', mdFence(ev.evidence.stdoutTail, 'text'), '')
      }
      if (typeof ev.evidence.stderrTail === 'string' && ev.evidence.stderrTail) {
        lines.push('**stderrTail:**', '', mdFence(ev.evidence.stderrTail, 'text'), '')
      }
      lines.push(mdFence(JSON.stringify(ev.evidence, null, 2), 'json'), '', '</details>', '')
    }
  }
  return lines
}

function renderEvalValidateMd(artifact, title) {
  const d = artifact.data
  const lines = [heading(artifact, title), '']
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| task | ${mdCell(d.task)} |`)
  lines.push(`| valid | ${d.valid ? 'true' : 'false'} |`)
  lines.push(`| evaluatorCount | ${mdCell(d.evaluatorCount)} |`)
  lines.push(`| specHash | ${mdCell(d.provenance?.specHash)} |`)
  lines.push(`| specPath | ${mdCell(d.provenance?.specPath)} |`)
  lines.push('', '## Evaluators', '')
  if (d.evaluators.length) {
    lines.push('| ID | Type | Required | Scope |', '| --- | --- | --- | --- |')
    for (const e of d.evaluators) {
      lines.push(`| ${mdCell(e.id)} | ${mdCell(e.type)} | ${e.required ? 'yes' : 'no'} | ${mdCell(e.scope)} |`)
    }
  } else {
    lines.push('_No evaluators._')
  }
  lines.push('', renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderEvalEvaluateMd(artifact, title) {
  const d = artifact.data
  const scoreStr = d.verdict.score === null ? 'N/A' : String(d.verdict.score)
  const lines = [heading(artifact, title), '']
  lines.push(`> **Verdict:** ${mdCode(d.verdict.status)} · **Score:** ${mdInline(scoreStr)}${d.verdict.explain ? ` — ${mdInline(d.verdict.explain)}` : ''}`, '')
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| task | ${mdCell(d.task)} |`)
  lines.push(`| resultId | ${mdCell(d.provenance?.resultId)} |`)
  lines.push(`| resultStatus | ${mdCell(d.provenance?.resultStatus)} |`)
  lines.push(`| durationMs | ${mdCell(formatMs(d.provenance?.durationMs))} |`)
  lines.push(`| specHash | ${mdCell(d.provenance?.specHash)} |`)
  lines.push(`| specPath | ${mdCell(d.provenance?.specPath)} |`)
  lines.push('', '## Evaluators', '', ...renderEvalEvaluatorsMd(d.evaluators))
  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderEvalCompareMd(artifact, title) {
  const d = artifact.data
  const scoreStr = d.verdict.score === null ? 'N/A' : String(d.verdict.score)
  const lines = [heading(artifact, title), '']
  lines.push(`> **Verdict:** ${mdCode(d.verdict.status)} · **Score:** ${mdInline(scoreStr)}${d.verdict.explain ? ` — ${mdInline(d.verdict.explain)}` : ''}`, '')
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| task | ${mdCell(d.task)} |`)
  lines.push(`| baseline | ${mdCell(d.baseline)} |`)
  lines.push(`| parent | ${mdCell(d.provenance?.parent)} |`)
  lines.push(`| armCount | ${mdCell(d.provenance?.armCount)} |`)
  lines.push(`| durationMs | ${mdCell(formatMs(d.provenance?.durationMs))} |`)
  lines.push(`| specHash | ${mdCell(d.provenance?.specHash)} |`)
  lines.push(`| specPath | ${mdCell(d.provenance?.specPath)} |`)
  lines.push('')

  lines.push('## Arms Verdicts', '')
  lines.push('| Arm | Result ID | Result Status | Verdict | Score | Explain |', '| --- | --- | --- | --- | --- | --- |')
  for (const arm of d.arms) {
    const label = arm.name === d.baseline ? `${arm.name} (baseline)` : arm.name
    const sc = arm.verdict.score === null ? 'N/A' : String(arm.verdict.score)
    lines.push(`| ${mdCell(label)} | ${mdCell(arm.resultId)} | ${mdCell(arm.resultStatus)} | ${mdCell(arm.verdict.status)} | ${mdCell(sc)} | ${mdCell(arm.verdict.explain)} |`)
  }
  lines.push('')

  if (d.comparisons.length) {
    lines.push('## Treatment Comparisons', '')
    lines.push('| Treatment | Single | Pairwise | Admission | Gate Change | Pareto | Observed Pareto |', '| --- | --- | --- | --- | --- | --- | --- |')
    for (const cmp of d.comparisons) {
      lines.push(`| ${mdCell(cmp.name)} | ${mdCell(cmp.singleVerdict?.status)} | ${mdCell(cmp.pairwiseVerdict?.status)} | ${mdCell(cmp.admissionVerdict?.status)} | ${mdCell(cmp.gateChange)} | ${mdCell(cmp.pareto?.relation)} | ${mdCell(cmp.pareto?.observedRelation)} |`)
    }
    lines.push('')

    lines.push('## Resource Deltas (treatment - baseline)', '')
    lines.push('> Token fields are kept strictly separate (`reasoning` is never added to `output`). `N/A` indicates non-finite or missing counts.', '')
    lines.push(`| Treatment | Steps | Model Calls | Tool Calls | Tool Errors | Duration | ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} |`)
    lines.push(`| --- | --- | --- | --- | --- | --- | ${TOKEN_FIELDS.map(() => '---').join(' | ')} |`)
    for (const cmp of d.comparisons) {
      const rd = cmp.resourceDeltas
      lines.push(`| ${mdCell(cmp.name)} | ${mdCell(formatSignedDelta(rd.steps))} | ${mdCell(formatSignedDelta(rd.modelCalls))} | ${mdCell(formatSignedDelta(rd.toolCalls))} | ${mdCell(formatSignedDelta(rd.toolErrors))} | ${mdCell(formatSignedDelta(rd.durationMs, { unit: ' ms' }))} | ${TOKEN_FIELDS.map(f => mdCell(formatSignedDelta(rd.usage[f]))).join(' | ')} |`)
    }
    lines.push('')

    if (d.comparisons.some(cmp => cmp.resourceDeltas.tree || cmp.resourceDeltas.subagentCount !== null)) {
      lines.push('## Full-Tree Resource Deltas (treatment - baseline)', '')
      lines.push('> Root + all descendants (`N/A` indicates non-finite or missing counts).', '')
      lines.push(`| Treatment | Subagents | Tree Steps | Tree Calls | Tree Tool Calls | Tree Tool Err | ${TOKEN_FIELDS.map(f => TOKEN_LABELS[f]).join(' | ')} |`)
      lines.push(`| --- | --- | --- | --- | --- | --- | ${TOKEN_FIELDS.map(() => '---').join(' | ')} |`)
      for (const cmp of d.comparisons) {
        const rd = cmp.resourceDeltas
        const tr = rd.tree
        lines.push(`| ${mdCell(cmp.name)} | ${mdCell(formatSignedDelta(rd.subagentCount))} | ${mdCell(formatSignedDelta(tr?.steps))} | ${mdCell(formatSignedDelta(tr?.modelCalls))} | ${mdCell(formatSignedDelta(tr?.toolCalls))} | ${mdCell(formatSignedDelta(tr?.toolErrors))} | ${TOKEN_FIELDS.map(f => mdCell(formatSignedDelta(tr?.usage?.[f]))).join(' | ')} |`)
      }
      lines.push('')
    }

    for (const cmp of d.comparisons) {
      if (cmp.pairwise.length) {
        lines.push(`### Pairwise: ${mdInline(cmp.name)}`, '', ...renderEvalEvaluatorsMd(cmp.pairwise))
      }
    }
  }

  for (const arm of d.arms) {
    if (arm.evaluators.length) {
      lines.push('<details>', `<summary>Evaluators: ${mdInline(arm.name)}</summary>`, '', ...renderEvalEvaluatorsMd(arm.evaluators), '</details>', '')
    }
  }

  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function formatRateMd(val) {
  return Number.isFinite(val) ? `${(val * 100).toFixed(1)}%` : 'N/A'
}

function formatWilsonMd(w) {
  if (!w || !Number.isFinite(w.low) || !Number.isFinite(w.high)) return 'N/A'
  return `[${(w.low * 100).toFixed(1)}%, ${(w.high * 100).toFixed(1)}%]`
}

function formatStatMd(val) {
  if (!Number.isFinite(val)) return 'N/A'
  if (Math.abs(val) >= 100 || Number.isInteger(val)) return String(Math.round(val * 100) / 100)
  return val.toFixed(3).replace(/\.?0+$/, '')
}

function formatPValueMd(p) {
  if (!Number.isFinite(p)) return 'N/A'
  return p < 0.0001 ? p.toExponential(2) : p.toFixed(4)
}

function renderNumericSummaryMd(label, seriesObj) {
  const entries = seriesObj && typeof seriesObj === 'object' ? Object.entries(seriesObj) : []
  if (!entries.length) return []
  const lines = [
    `**${mdInline(label)}**`,
    '',
    '| Metric | n | Missing | Mean | Median | Min | Max | SD | SE | MAD | IQR |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ]
  for (const [metric, s] of entries) {
    const st = s && typeof s === 'object' ? s : {}
    lines.push(`| ${mdCell(metric)} | ${mdCell(st.n ?? 0)} | ${mdCell(st.missing ?? 0)} | ${mdCell(formatStatMd(st.mean))} | ${mdCell(formatStatMd(st.median))} | ${mdCell(formatStatMd(st.min))} | ${mdCell(formatStatMd(st.max))} | ${mdCell(formatStatMd(st.sd))} | ${mdCell(formatStatMd(st.se))} | ${mdCell(formatStatMd(st.mad))} | ${mdCell(formatStatMd(st.iqr))} |`)
  }
  lines.push('')
  return lines
}

function renderEvalAggregateMd(artifact, title) {
  const d = artifact.data
  const scoreStr = d.verdict.score === null ? 'N/A' : String(d.verdict.score)
  const lines = [heading(artifact, title), '']
  lines.push(`> **Verdict:** ${mdCode(d.verdict.status)} · **Score:** ${mdInline(scoreStr)}${d.verdict.explain ? ` — ${mdInline(d.verdict.explain)}` : ''}`, '')
  lines.push('| Field | Value |', '| --- | --- |')
  lines.push(`| baseline | ${mdCell(d.baseline)} |`)
  lines.push(`| taskCount | ${mdCell(d.taskCount)} |`)
  lines.push(`| taskPassRule | ${mdCell(d.taskPassRule)} |`)
  lines.push(`| configHash | ${mdCell(d.provenance?.configHash)} |`)
  lines.push(`| configPath | ${mdCell(d.provenance?.configPath)} |`)
  lines.push(`| durationMs | ${mdCell(formatMs(d.provenance?.durationMs))} |`)
  lines.push('')

  lines.push('## Group Reliability', '')
  lines.push('| Group | Tasks | Runs | Pass/Total | Pass Rate | Strict Rate | Wilson 95% CI | Flaky | Task Pass/Total |')
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const g of d.groups) {
    const label = g.name === d.baseline ? `${g.name} (baseline)` : g.name
    const b = g.binary ?? {}
    const tb = g.taskBinary ?? {}
    const errCount = b.error ?? 0
    const incCount = (b.inconclusive ?? 0) + (b.skipped ?? 0)
    const statusParts = [
      b.flaky ? 'flaky' : 'stable',
      errCount > 0 ? `err:${errCount}` : '',
      incCount > 0 ? `inc:${incCount}` : ''
    ].filter(Boolean).join(', ')
    lines.push(`| ${mdCell(label)} | ${mdCell(g.taskCount)} | ${mdCell(g.repeatCount)} | ${mdCell(`${b.pass ?? 0}/${b.total ?? 0}`)} | ${mdCell(formatRateMd(b.passRate))} | ${mdCell(formatRateMd(b.strictPassRate))} | ${mdCell(formatWilsonMd(b.wilson95))} | ${mdCell(statusParts)} | ${mdCell(`${tb.pass ?? 0}/${tb.total ?? 0}`)} |`)
  }
  lines.push('')

  if (d.comparisons.length) {
    const hasRegression = d.comparisons.some(cmp => cmp.regression !== null && cmp.regression !== undefined)
    lines.push('## Treatment Comparisons', '')
    lines.push(
      hasRegression
        ? '| Treatment | Verdict | McNemar | Discordant | p-value | Power | Regression | Explain |'
        : '| Treatment | Verdict | McNemar | Discordant | p-value | Power | Explain |'
    )
    lines.push(
      hasRegression
        ? '| --- | --- | --- | --- | --- | --- | --- | --- |'
        : '| --- | --- | --- | --- | --- | --- | --- |'
    )
    for (const cmp of d.comparisons) {
      const m = cmp.mcnemar
      const mStatus = m ? m.status : '—'
      const mCounts = m ? `b=${m.b ?? 0}, c=${m.c ?? 0} (d=${m.discordant ?? 0})` : '—'
      const mP = m ? formatPValueMd(m.pValue) : '—'
      const mPower = m ? (m.underpowered ? 'underpowered' : (m.significant ? 'significant' : 'not sig')) : '—'
      let regCell = ''
      if (hasRegression) {
        const reg = cmp.regression
        if (!reg) {
          regCell = ' — |'
        } else {
          const rate = formatRateMd(reg.regressionRate)
          const main = `${rate} (${reg.regressedCount}/${reg.baselinePassCount})`
          const strictDiff = reg.strictRegressionRate !== null && reg.strictRegressionRate !== reg.regressionRate
          const strictPart = strictDiff ? ` · strict: ${formatRateMd(reg.strictRegressionRate)}` : ''
          const hintIds = reg.regressedTaskIds.length
            ? reg.regressedTaskIds
            : (strictDiff && reg.nonPassFromPassTaskIds?.length ? reg.nonPassFromPassTaskIds : [])
          const taskHint = hintIds.length ? ` [${hintIds.join(', ')}]` : ''
          regCell = ` ${mdCell(main + strictPart + taskHint)} |`
        }
      }
      lines.push(`| ${mdCell(cmp.name)} | ${mdCell(cmp.verdict.status)} | ${mdCell(mStatus)} | ${mdCell(mCounts)} | ${mdCell(mP)} | ${mdCell(mPower)} |${regCell} ${mdCell(cmp.verdict.explain)} |`)
    }
    lines.push('')

    for (const cmp of d.comparisons) {
      if (cmp.gates.length) {
        lines.push('<details>', `<summary>Aggregate Gates: ${mdInline(cmp.name)}</summary>`, '', ...renderEvalEvaluatorsMd(cmp.gates), '</details>', '')
      }
    }
  }

  for (const g of d.groups) {
    const scoreLines = renderNumericSummaryMd('Scores', g.scores)
    const resourceLines = renderNumericSummaryMd('Resources', g.resources)
    if (scoreLines.length || resourceLines.length) {
      lines.push('<details>', `<summary>Dispersion Stats: ${mdInline(g.name)}</summary>`, '', ...scoreLines, ...resourceLines, '</details>', '')
    }
  }

  lines.push(renderRawJsonDetails(artifact.raw))
  return lines.join('\n') + '\n'
}

function renderProjectMetaMd(artifact) {
  if (artifact.project) {
    return `> **Project:** ${mdCode(artifact.project)}`
  }
  if (Array.isArray(artifact.projects) && artifact.projects.length) {
    const extra = artifact.untaggedTaskCount > 0 ? ` (+${artifact.untaggedTaskCount} untagged)` : ''
    return `> **Projects:** ${artifact.projects.map(mdCode).join(', ')}${extra}`
  }
  return ''
}

export function renderMarkdown(artifact, { title } = {}) {
  let out
  switch (artifact.kind) {
    case 'compare': out = renderCompareMd(artifact, title); break
    case 'inspect':
    case 'replay': out = renderTraceMd(artifact, title); break
    case 'run': out = renderRunMd(artifact, title); break
    case 'record': out = renderRecordMd(artifact, title); break
    case 'fork': out = renderForkMd(artifact, title); break
    case 'recorder': out = renderRecorderMd(artifact, title); break
    case 'eval-validate': out = renderEvalValidateMd(artifact, title); break
    case 'eval-evaluate': out = renderEvalEvaluateMd(artifact, title); break
    case 'eval-compare': out = renderEvalCompareMd(artifact, title); break
    case 'eval-aggregate': out = renderEvalAggregateMd(artifact, title); break
    case 'error': out = renderErrorMd(artifact, title); break
    default:
      throw new Error(`Unsupported artifact kind: ${String(artifact.kind)}`)
  }
  const projectLine = renderProjectMetaMd(artifact)
  if (!projectLine) return out
  const nl = out.indexOf('\n')
  if (nl < 0) return `${out}\n\n${projectLine}\n`
  return `${out.slice(0, nl)}\n\n${projectLine}${out.slice(nl)}`
}
