import { parseUnifiedDiff } from '../diff.mjs'
import { TOKEN_FIELDS } from '../view.mjs'

const SUPPORTED_ACTIONS = new Set([
  'compare',
  'inspect',
  'replay',
  'run',
  'record',
  'fork',
  'recorder'
])

function statusToTone(status) {
  switch (status) {
    case 'completed': return 'ok'
    case 'step_limit': return 'warn'
    case 'incomplete': return 'error'
    case 'error': return 'error'
    case 'forked': return 'info'
    default: return 'neutral'
  }
}

function normalizeUsage(usage) {
  // Never sum reasoningTokens into outputTokens; keep null distinct from 0.
  const out = {}
  for (const field of TOKEN_FIELDS) {
    const val = usage?.[field]
    out[field] = Number.isFinite(val) ? val : null
  }
  return out
}

function finiteOrNull(val) {
  return Number.isFinite(val) ? val : null
}

function normalizeTreeNode(node) {
  const safe = node && typeof node === 'object' ? node : {}
  return {
    id: typeof safe.id === 'string' ? safe.id : '',
    parentId: typeof safe.parentId === 'string' ? safe.parentId : null,
    depth: finiteOrNull(safe.depth),
    role: typeof safe.role === 'string' ? safe.role : null,
    name: typeof safe.name === 'string' ? safe.name : null,
    label: typeof safe.label === 'string' ? safe.label : null,
    provider: typeof safe.provider === 'string' ? safe.provider : null,
    mode: typeof safe.mode === 'string' ? safe.mode : null,
    local: safe.local === true ? true : safe.local === false ? false : null,
    hasLog: safe.hasLog === true ? true : safe.hasLog === false ? false : null,
    status: typeof safe.status === 'string' ? safe.status : 'unknown',
    statusTone: statusToTone(safe.status),
    reason: typeof safe.reason === 'string' ? safe.reason : null,
    stopReason: typeof safe.stopReason === 'string' ? safe.stopReason : null,
    startTree: typeof safe.startTree === 'string' ? safe.startTree : null,
    endTree: typeof safe.endTree === 'string' ? safe.endTree : null,
    concurrentWriters: Boolean(safe.concurrentWriters),
    steps: finiteOrNull(safe.steps),
    modelCalls: finiteOrNull(safe.modelCalls),
    attemptsWithoutMessage: finiteOrNull(safe.attemptsWithoutMessage),
    toolCalls: finiteOrNull(safe.toolCalls),
    toolErrors: finiteOrNull(safe.toolErrors),
    usage: normalizeUsage(safe.usage)
  }
}

function normalizeSubagents(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return {
    count: finiteOrNull(raw.count),
    activations: finiteOrNull(raw.activations),
    maxDepth: finiteOrNull(raw.maxDepth),
    failed: finiteOrNull(raw.failed),
    accountingComplete: raw.accountingComplete === true ? true : raw.accountingComplete === false ? false : null,
    concurrentWriters: Boolean(raw.concurrentWriters),
    steps: finiteOrNull(raw.steps),
    modelCalls: finiteOrNull(raw.modelCalls),
    attemptsWithoutMessage: finiteOrNull(raw.attemptsWithoutMessage),
    toolCalls: finiteOrNull(raw.toolCalls),
    toolErrors: finiteOrNull(raw.toolErrors),
    usage: normalizeUsage(raw.usage),
    items: Array.isArray(raw.items) ? raw.items.map(normalizeTreeNode) : []
  }
}

function normalizeTree(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return {
    steps: finiteOrNull(raw.steps),
    modelCalls: finiteOrNull(raw.modelCalls),
    attemptsWithoutMessage: finiteOrNull(raw.attemptsWithoutMessage),
    toolCalls: finiteOrNull(raw.toolCalls),
    toolErrors: finiteOrNull(raw.toolErrors),
    usage: normalizeUsage(raw.usage)
  }
}

function normalizeGraph(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return {
    rootId: typeof raw.rootId === 'string' ? raw.rootId : null,
    nodes: Array.isArray(raw.nodes) ? raw.nodes.map(normalizeTreeNode) : [],
    edges: Array.isArray(raw.edges)
      ? raw.edges
        .filter(e => e && typeof e === 'object')
        .map(e => ({
          from: typeof e.from === 'string' ? e.from : '',
          to: typeof e.to === 'string' ? e.to : '',
          kind: typeof e.kind === 'string' ? e.kind : 'spawn',
          runId: typeof e.runId === 'string' ? e.runId : null,
          parentSeq: finiteOrNull(e.parentSeq),
          activationIndex: finiteOrNull(e.activationIndex)
        }))
      : []
  }
}

function normalizeTreeDelta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return {
    stepsDelta: finiteOrNull(raw.stepsDelta),
    modelCallsDelta: finiteOrNull(raw.modelCallsDelta),
    toolCallsDelta: finiteOrNull(raw.toolCallsDelta),
    toolErrorsDelta: finiteOrNull(raw.toolErrorsDelta),
    subagentCountDelta: finiteOrNull(raw.subagentCountDelta),
    usageDelta: normalizeUsage(raw.usageDelta)
  }
}

function normalizeWorkspaceDiff(diff) {
  const safe = diff && typeof diff === 'object' ? diff : {}
  const patch = typeof safe.patch === 'string' ? safe.patch : ''
  return {
    hasChanges: Boolean(safe.hasChanges),
    changedFiles: Array.isArray(safe.changedFiles) ? safe.changedFiles : [],
    addedFiles: Array.isArray(safe.addedFiles) ? safe.addedFiles : [],
    deletedFiles: Array.isArray(safe.deletedFiles) ? safe.deletedFiles : [],
    stat: typeof safe.stat === 'string' ? safe.stat : '',
    patch,
    patchTruncated: Boolean(safe.patchTruncated),
    parsedFiles: parseUnifiedDiff(patch)
  }
}

function buildTraceHierarchy(events) {
  const list = Array.isArray(events) ? events : []
  const turns = []
  let currentTurn = null
  let currentStep = null
  let snapshotsCount = 0
  let toolCallsCount = 0
  let toolErrorsCount = 0
  let hasAnyText = false
  let textEligibleCount = 0

  const openTurn = (turnNum, label) => {
    const turnGroup = {
      key: `turn-${turns.length}`,
      turn: turnNum,
      label,
      events: [],
      steps: [],
      snapshotsCount: 0,
      toolErrorsCount: 0,
      reason: null
    }
    turns.push(turnGroup)
    currentTurn = turnGroup
    currentStep = null
    return turnGroup
  }

  const openStep = (turnGroup, stepNum, label) => {
    const stepGroup = {
      key: `${turnGroup.key}/step-${turnGroup.steps.length}`,
      step: stepNum,
      label,
      events: [],
      snapshotsCount: 0,
      toolErrorsCount: 0
    }
    turnGroup.steps.push(stepGroup)
    currentStep = stepGroup
    return stepGroup
  }

  for (const ev of list) {
    if (ev?.hasSnapshot === true) snapshotsCount++
    if (ev?.type === 'tool/call') toolCallsCount++
    if (ev?.type === 'tool/result' && ev?.failed === true) toolErrorsCount++
    const textEligible = ev?.type === 'user/message' || ev?.type === 'assistant/message' || ev?.type === 'tool/result'
    if (textEligible) {
      textEligibleCount++
      if (Object.hasOwn(ev, 'text') && typeof ev.text === 'string') hasAnyText = true
    }

    const evTurn = ev?.turn ?? null
    const evStep = ev?.step ?? null

    if (ev?.type === 'turn/start') {
      openTurn(evTurn, evTurn !== null ? `Turn ${evTurn}` : 'Turn')
      openStep(currentTurn, null, 'Turn events')
    } else if (ev?.type === 'step/start') {
      if (!currentTurn || (evTurn !== null && currentTurn.turn !== null && evTurn !== currentTurn.turn)) {
        openTurn(evTurn, evTurn !== null ? `Turn ${evTurn}` : 'Partial Turn')
      }
      openStep(currentTurn, evStep, evStep !== null ? `Step ${evStep}` : 'Step')
    } else {
      if (evTurn !== null && currentTurn && currentTurn.turn !== null && evTurn !== currentTurn.turn) {
        openTurn(evTurn, `Turn ${evTurn}`)
      }
      if (!currentTurn) {
        openTurn(evTurn, evTurn !== null ? `Turn ${evTurn}` : 'Ungrouped')
      }
      if (evStep !== null && currentStep && currentStep.step !== null && evStep !== currentStep.step) {
        openStep(currentTurn, evStep, `Step ${evStep}`)
      }
      if (!currentStep) {
        if (evStep !== null) {
          openStep(currentTurn, evStep, `Step ${evStep}`)
        } else {
          openStep(currentTurn, null, ev?.type === 'turn/end' ? 'Turn end' : 'Turn events')
        }
      }
    }

    currentTurn.events.push(ev)
    currentStep.events.push(ev)
    if (ev?.hasSnapshot === true) {
      currentTurn.snapshotsCount++
      currentStep.snapshotsCount++
    }
    if (ev?.type === 'tool/result' && ev?.failed === true) {
      currentTurn.toolErrorsCount++
      currentStep.toolErrorsCount++
    }
    if (ev?.type === 'turn/end' && ev?.reason) {
      currentTurn.reason = ev.reason
    }

    if (ev?.type === 'step/end') {
      currentStep = null
    }
    if (ev?.type === 'turn/end') {
      currentStep = null
      currentTurn = null
    }
  }

  return {
    turns,
    snapshotsCount,
    toolCallsCount,
    toolErrorsCount,
    hasAnyText,
    textEligibleCount
  }
}

function normalizeProject(raw) {
  return typeof raw?.project === 'string' && raw.project.trim() ? raw.project.trim() : null
}

function normalizeCompare(raw) {
  const armsRaw = Array.isArray(raw.arms) ? raw.arms : []
  const deltasRaw = Array.isArray(raw.comparison?.deltas) ? raw.comparison.deltas : []
  const deltaByName = new Map()
  for (const d of deltasRaw) {
    if (!d || typeof d !== 'object') continue
    const crossDiff = typeof d.crossDiff === 'string' ? d.crossDiff : ''
    deltaByName.set(d.name, {
      ...d,
      usageDelta: normalizeUsage(d.usageDelta),
      treeDelta: normalizeTreeDelta(d.treeDelta),
      changedFilesOnlyInBaseline: Array.isArray(d.changedFilesOnlyInBaseline) ? d.changedFilesOnlyInBaseline : [],
      changedFilesOnlyInVariant: Array.isArray(d.changedFilesOnlyInVariant) ? d.changedFilesOnlyInVariant : [],
      changedFilesInBoth: Array.isArray(d.changedFilesInBoth) ? d.changedFilesInBoth : [],
      filesDifferent: Array.isArray(d.filesDifferent) ? d.filesDifferent : [],
      crossDiff,
      crossDiffTruncated: Boolean(d.crossDiffTruncated),
      parsedCrossDiffFiles: parseUnifiedDiff(crossDiff)
    })
  }

  const baselineName = raw.comparison?.baseline ?? armsRaw[0]?.name ?? 'baseline'
  const arms = armsRaw.map(arm => ({
    ...arm,
    usage: normalizeUsage(arm.usage),
    subagents: normalizeSubagents(arm.subagents),
    tree: normalizeTree(arm.tree),
    graph: normalizeGraph(arm.graph),
    statusTone: statusToTone(arm.status),
    finalText: typeof arm.finalText === 'string' ? arm.finalText : '',
    workspaceDiff: normalizeWorkspaceDiff(arm.workspaceDiff),
    delta: arm.name === baselineName ? null : (deltaByName.get(arm.name) ?? null)
  }))

  const anyIncomplete = arms.some(a => a.status === 'incomplete')
  const anyLimited = arms.some(a => a.status === 'step_limit')
  const allCompleted = arms.length > 0 && arms.every(a => a.status === 'completed')
  const summaryStatus = arms.length === 0
    ? 'unknown'
    : anyIncomplete ? 'incomplete' : anyLimited ? 'step_limit' : allCompleted ? 'completed' : 'unknown'

  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'compare',
    status: summaryStatus,
    statusTone: statusToTone(summaryStatus),
    sessionId: raw.parent ?? null,
    project: normalizeProject(raw),
    engineVersion: raw.engineVersion ?? null,
    startedAt: raw.startedAt ?? null,
    finishedAt: raw.finishedAt ?? null,
    notRestored: Array.isArray(raw.notRestored) ? raw.notRestored : [],
    data: {
      parent: raw.parent ?? null,
      at: raw.at ?? null,
      boundary: raw.boundary ?? null,
      turn: raw.turn ?? null,
      step: raw.step ?? null,
      store: raw.store ?? null,
      out: raw.out ?? null,
      repeats: raw.repeats ?? null,
      timing: raw.timing ?? null,
      baselineName,
      arms,
      deltas: [...deltaByName.values()],
      stability: Array.isArray(raw.comparison?.stability) ? raw.comparison.stability : []
    },
    raw
  }
}

function normalizeTrace(raw) {
  const events = Array.isArray(raw.events) ? raw.events : []
  const hierarchy = buildTraceHierarchy(events)
  const isReplay = raw.action === 'replay'
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: raw.action,
    status: raw.partial ? 'partial' : 'history',
    statusTone: raw.partial ? 'warn' : 'info',
    sessionId: raw.id ?? null,
    project: normalizeProject(raw),
    engineVersion: raw.engineVersion ?? null,
    startedAt: raw.startedAt ?? null,
    finishedAt: raw.finishedAt ?? null,
    notRestored: [],
    data: {
      id: raw.id ?? null,
      count: raw.count ?? null,
      at: raw.at ?? null,
      store: raw.store ?? null,
      isReplay,
      mode: raw.mode ?? null,
      modelCalls: raw.modelCalls ?? 0,
      from: raw.from ?? 0,
      unit: raw.unit ?? 'event',
      returned: raw.returned ?? events.length,
      requested: raw.requested ?? null,
      partial: Boolean(raw.partial),
      eventsRead: raw.eventsRead ?? events.length,
      events,
      subagents: normalizeSubagents(raw.subagents),
      graph: normalizeGraph(raw.graph),
      ...hierarchy
    },
    raw
  }
}

function normalizeRun(raw) {
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'run',
    status: raw.status ?? 'unknown',
    statusTone: statusToTone(raw.status),
    sessionId: raw.id ?? null,
    project: normalizeProject(raw),
    engineVersion: raw.engineVersion ?? null,
    startedAt: raw.startedAt ?? null,
    finishedAt: raw.finishedAt ?? null,
    notRestored: Array.isArray(raw.notRestored) ? raw.notRestored : [],
    data: {
      ...raw,
      usage: normalizeUsage(raw.usage),
      subagents: normalizeSubagents(raw.subagents),
      tree: normalizeTree(raw.tree),
      graph: normalizeGraph(raw.graph),
      finalText: typeof raw.finalText === 'string' ? raw.finalText : ''
    },
    raw
  }
}

function normalizeRecord(raw) {
  const missing = Array.isArray(raw.missingCheckpoints)
    ? raw.missingCheckpoints.filter(x => x && typeof x === 'object' && !Array.isArray(x))
    : []
  const subagentCheckpoints = Array.isArray(raw.subagentCheckpoints)
    ? raw.subagentCheckpoints.filter(x => x && typeof x === 'object' && !Array.isArray(x))
    : []
  const status = raw.status ?? 'unknown'
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'record',
    status,
    statusTone: missing.length > 0 && status === 'completed' ? 'warn' : statusToTone(status),
    sessionId: raw.id ?? null,
    project: normalizeProject(raw),
    engineVersion: raw.engineVersion ?? null,
    startedAt: raw.startedAt ?? null,
    finishedAt: raw.finishedAt ?? null,
    notRestored: [],
    data: {
      ...raw,
      task: typeof raw.task === 'string' && raw.task.trim() ? raw.task.trim() : null,
      finalText: typeof raw.finalText === 'string' ? raw.finalText : '',
      checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints : [],
      subagentCheckpoints,
      missingCheckpoints: missing
    },
    raw
  }
}

function normalizeFork(raw) {
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'fork',
    status: raw.status ?? 'forked',
    statusTone: statusToTone(raw.status ?? 'forked'),
    sessionId: raw.id ?? null,
    project: normalizeProject(raw),
    engineVersion: raw.engineVersion ?? null,
    startedAt: null,
    finishedAt: null,
    notRestored: Array.isArray(raw.notRestored) ? raw.notRestored : [],
    data: { ...raw },
    raw
  }
}

function normalizeRecorder(raw) {
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'recorder',
    status: 'configured',
    statusTone: 'info',
    sessionId: null,
    project: normalizeProject(raw),
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: { ...raw },
    raw
  }
}

function normalizeError(raw) {
  return {
    producer: 'replay',
    schemaVersion: 1,
    kind: 'error',
    status: 'error',
    statusTone: 'error',
    sessionId: null,
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: {
      message: raw.error?.message ?? 'Unknown replay error'
    },
    raw
  }
}

const ALLOWED_PRODUCERS = new Set(['dsh-agent-rsi/replay', 'replay'])

function matchesActionShape(doc) {
  switch (doc.action) {
    case 'compare':
      return typeof doc.parent === 'string' &&
        Array.isArray(doc.arms) &&
        Boolean(doc.comparison) &&
        typeof doc.comparison === 'object' &&
        Array.isArray(doc.comparison.deltas)
    case 'inspect':
      return typeof doc.id === 'string' && Array.isArray(doc.events) && Number.isInteger(doc.count)
    case 'replay':
      return typeof doc.id === 'string' && Array.isArray(doc.events) && Number.isInteger(doc.count) && typeof doc.unit === 'string'
    case 'run':
      return typeof doc.id === 'string' && typeof doc.parent === 'string' && typeof doc.status === 'string' && doc.mode === 'branch'
    case 'record':
      return typeof doc.id === 'string' && Array.isArray(doc.checkpoints) && typeof doc.status === 'string'
    case 'fork':
      return typeof doc.id === 'string' && typeof doc.parent === 'string' && doc.status === 'forked' && Number.isInteger(doc.inherited)
    case 'recorder':
      return typeof doc.patch === 'string' && typeof doc.store === 'string' && typeof doc.root === 'string'
    default:
      return false
  }
}

export const replayV1Adapter = {
  id: 'replay-v1',
  match(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false
    if (doc.schemaVersion !== 1) return false
    if (doc.producer !== undefined && !ALLOWED_PRODUCERS.has(doc.producer)) return false
    if (doc.action === undefined) {
      return Boolean(doc.error) && typeof doc.error === 'object' && typeof doc.error.message === 'string'
    }
    if (typeof doc.action !== 'string' || !SUPPORTED_ACTIONS.has(doc.action)) return false
    if (doc.verdict !== undefined || Array.isArray(doc.comparisons)) return false
    return matchesActionShape(doc)
  },
  normalize(doc) {
    if (doc.action === undefined && doc.error) return normalizeError(doc)
    switch (doc.action) {
      case 'compare': return normalizeCompare(doc)
      case 'inspect':
      case 'replay': return normalizeTrace(doc)
      case 'run': return normalizeRun(doc)
      case 'record': return normalizeRecord(doc)
      case 'fork': return normalizeFork(doc)
      case 'recorder': return normalizeRecorder(doc)
      default:
        throw new Error(`Unsupported replay v1 action: ${String(doc.action)}`)
    }
  }
}
