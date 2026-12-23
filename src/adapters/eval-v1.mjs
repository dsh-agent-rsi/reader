import { TOKEN_FIELDS } from '../view.mjs'

const ALLOWED_PRODUCERS = new Set(['dsh-agent-rsi/eval', 'eval'])

const VERDICT_STATUSES = new Set(['pass', 'fail', 'inconclusive', 'error', 'skipped'])

function verdictToTone(status) {
  switch (status) {
    case 'pass': return 'ok'
    case 'fail': return 'error'
    case 'error': return 'error'
    case 'inconclusive': return 'warn'
    case 'skipped': return 'warn'
    default: return 'neutral'
  }
}

function isVerdict(obj) {
  return Boolean(
    obj &&
    typeof obj === 'object' &&
    !Array.isArray(obj) &&
    typeof obj.status === 'string' &&
    VERDICT_STATUSES.has(obj.status)
  )
}

function normalizeVerdict(v) {
  const safe = v && typeof v === 'object' ? v : {}
  const status = typeof safe.status === 'string' ? safe.status : 'inconclusive'
  const score = Number.isFinite(safe.score) ? safe.score : null
  const explain = typeof safe.explain === 'string' ? safe.explain : ''
  return {
    status,
    tone: verdictToTone(status),
    score,
    explain
  }
}

function normalizeEvaluatorRow(row) {
  const safe = row && typeof row === 'object' ? row : {}
  return {
    id: safe.id ?? '(unknown)',
    type: safe.type ?? 'unknown',
    scope: safe.scope ?? null,
    required: Boolean(safe.required),
    winner: typeof safe.winner === 'string' ? safe.winner : null,
    durationMs: Number.isFinite(safe.durationMs) ? safe.durationMs : null,
    verdict: normalizeVerdict(safe.verdict),
    evidence: safe.evidence && typeof safe.evidence === 'object' ? safe.evidence : null
  }
}

function normalizeResourceDeltas(rd) {
  const safe = rd && typeof rd === 'object' ? rd : {}
  const usageRaw = safe.usage && typeof safe.usage === 'object' ? safe.usage : {}
  // Never sum reasoningTokens into outputTokens; keep null distinct from 0.
  const usage = {}
  for (const field of TOKEN_FIELDS) {
    usage[field] = Number.isFinite(usageRaw[field]) ? usageRaw[field] : null
  }
  const treeRaw = safe.tree && typeof safe.tree === 'object' && !Array.isArray(safe.tree) ? safe.tree : null
  const tree = treeRaw
    ? {
        steps: Number.isFinite(treeRaw.steps) ? treeRaw.steps : null,
        modelCalls: Number.isFinite(treeRaw.modelCalls) ? treeRaw.modelCalls : null,
        toolCalls: Number.isFinite(treeRaw.toolCalls) ? treeRaw.toolCalls : null,
        toolErrors: Number.isFinite(treeRaw.toolErrors) ? treeRaw.toolErrors : null,
        usage: Object.fromEntries(TOKEN_FIELDS.map(field => [
          field,
          Number.isFinite(treeRaw.usage?.[field]) ? treeRaw.usage[field] : null
        ]))
      }
    : null
  return {
    steps: Number.isFinite(safe.steps) ? safe.steps : null,
    modelCalls: Number.isFinite(safe.modelCalls) ? safe.modelCalls : null,
    toolCalls: Number.isFinite(safe.toolCalls) ? safe.toolCalls : null,
    toolErrors: Number.isFinite(safe.toolErrors) ? safe.toolErrors : null,
    durationMs: Number.isFinite(safe.durationMs) ? safe.durationMs : null,
    usage,
    subagentCount: Number.isFinite(safe.subagentCount) ? safe.subagentCount : null,
    tree
  }
}

function gateChangeTone(gateChange) {
  switch (gateChange) {
    case 'improved_to_pass':
    case 'maintained_pass': return 'ok'
    case 'regressed_from_pass':
    case 'still_failing': return 'error'
    case 'error_or_inconclusive': return 'warn'
    default: return 'neutral'
  }
}

function paretoTone(relation) {
  switch (relation) {
    case 'dominates': return 'ok'
    case 'dominated': return 'error'
    case 'tradeoff':
    case 'incomparable': return 'warn'
    case 'equal': return 'info'
    default: return 'neutral'
  }
}

function normalizeProjectMeta(raw) {
  const project = typeof raw?.project === 'string' && raw.project.trim() ? raw.project.trim() : null
  const projects = Array.isArray(raw?.projects)
    ? raw.projects.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim())
    : []
  const untaggedTaskCount = Number.isInteger(raw?.untaggedTaskCount) && raw.untaggedTaskCount >= 0
    ? raw.untaggedTaskCount
    : null
  return { project, projects, untaggedTaskCount }
}

function normalizeValidate(raw) {
  const evaluators = Array.isArray(raw.evaluators)
    ? raw.evaluators.map(e => ({
      id: e?.id ?? '(unknown)',
      type: e?.type ?? 'unknown',
      required: Boolean(e?.required),
      scope: e?.scope ?? null
    }))
    : []
  return {
    producer: 'eval',
    schemaVersion: 1,
    kind: 'eval-validate',
    status: raw.valid ? 'valid' : 'invalid',
    statusTone: raw.valid ? 'ok' : 'error',
    sessionId: raw.task ?? null,
    project: null,
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: {
      task: raw.task ?? null,
      valid: Boolean(raw.valid),
      evaluatorCount: raw.evaluatorCount ?? evaluators.length,
      evaluators,
      provenance: raw.provenance ?? null
    },
    raw
  }
}

function normalizeEvaluate(raw) {
  const verdict = normalizeVerdict(raw.verdict)
  const evaluators = Array.isArray(raw.evaluators) ? raw.evaluators.map(normalizeEvaluatorRow) : []
  const { project } = normalizeProjectMeta(raw)
  return {
    producer: 'eval',
    schemaVersion: 1,
    kind: 'eval-evaluate',
    status: verdict.status,
    statusTone: verdict.tone,
    sessionId: raw.provenance?.resultId ?? raw.task ?? null,
    project,
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: {
      task: raw.task ?? null,
      verdict,
      evaluators,
      provenance: raw.provenance ?? null
    },
    raw
  }
}

function normalizeEvalCompare(raw) {
  const verdict = normalizeVerdict(raw.verdict)
  const { project } = normalizeProjectMeta(raw)
  const arms = Array.isArray(raw.arms)
    ? raw.arms.map(arm => ({
      name: arm?.name ?? '(unknown)',
      resultId: arm?.resultId ?? null,
      resultStatus: arm?.resultStatus ?? null,
      verdict: normalizeVerdict(arm?.verdict),
      evaluators: Array.isArray(arm?.evaluators) ? arm.evaluators.map(normalizeEvaluatorRow) : []
    }))
    : []

  const comparisons = Array.isArray(raw.comparisons)
    ? raw.comparisons.map(cmp => {
      const pareto = cmp?.pareto && typeof cmp.pareto === 'object'
        ? {
          relation: cmp.pareto.relation ?? 'incomparable',
          tone: paretoTone(cmp.pareto.relation),
          observedRelation: cmp.pareto.observedRelation ?? null,
          observedTone: paretoTone(cmp.pareto.observedRelation)
        }
        : null
      const pairwise = Array.isArray(cmp?.pairwise) ? cmp.pairwise.map(normalizeEvaluatorRow) : []
      const evaluatorDeltas = Array.isArray(cmp?.evaluatorDeltas) ? cmp.evaluatorDeltas : []
      return {
        name: cmp?.name ?? '(unknown)',
        singleVerdict: cmp?.singleVerdict ? normalizeVerdict(cmp.singleVerdict) : null,
        pairwiseVerdict: cmp?.pairwiseVerdict ? normalizeVerdict(cmp.pairwiseVerdict) : null,
        admissionVerdict: cmp?.admissionVerdict ? normalizeVerdict(cmp.admissionVerdict) : null,
        gateChange: cmp?.gateChange ?? null,
        gateChangeTone: gateChangeTone(cmp?.gateChange),
        pareto,
        resourceDeltas: normalizeResourceDeltas(cmp?.resourceDeltas),
        evaluatorDeltas,
        pairwise
      }
    })
    : []

  return {
    producer: 'eval',
    schemaVersion: 1,
    kind: 'eval-compare',
    status: verdict.status,
    statusTone: verdict.tone,
    sessionId: raw.provenance?.parent ?? raw.task ?? null,
    project,
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: {
      task: raw.task ?? null,
      baseline: raw.baseline ?? arms[0]?.name ?? 'baseline',
      verdict,
      arms,
      comparisons,
      provenance: raw.provenance ?? null
    },
    raw
  }
}

function normalizeEvalAggregate(raw) {
  const verdict = normalizeVerdict(raw.verdict)
  const { project, projects, untaggedTaskCount } = normalizeProjectMeta(raw)
  const rawGroups = raw.groups && typeof raw.groups === 'object' && !Array.isArray(raw.groups)
    ? raw.groups
    : {}
  const groups = Object.entries(rawGroups).map(([key, g]) => {
    const safe = g && typeof g === 'object' ? g : {}
    return {
      name: typeof safe.name === 'string' ? safe.name : key,
      taskCount: Number.isFinite(safe.taskCount) ? safe.taskCount : 0,
      repeatCount: Number.isFinite(safe.repeatCount) ? safe.repeatCount : 0,
      binary: safe.binary && typeof safe.binary === 'object' ? safe.binary : {},
      taskBinary: safe.taskBinary && typeof safe.taskBinary === 'object' ? safe.taskBinary : {},
      scores: safe.scores && typeof safe.scores === 'object' ? safe.scores : {},
      resources: safe.resources && typeof safe.resources === 'object' ? safe.resources : {},
      perTask: Array.isArray(safe.perTask) ? safe.perTask : []
    }
  })
  const comparisons = Array.isArray(raw.comparisons)
    ? raw.comparisons.map(cmp => {
      const m = cmp?.mcnemar && typeof cmp.mcnemar === 'object' ? cmp.mcnemar : null
      const r = cmp?.regression && typeof cmp.regression === 'object' && !Array.isArray(cmp.regression)
        ? cmp.regression
        : null
      const regression = r
        ? {
          pairedTasks: Number.isFinite(r.pairedTasks) ? r.pairedTasks : 0,
          excludedTasks: Number.isFinite(r.excludedTasks) ? r.excludedTasks : 0,
          completePairs: typeof r.completePairs === 'boolean' ? r.completePairs : null,
          baselinePassCount: Number.isFinite(r.baselinePassCount) ? r.baselinePassCount : 0,
          strictBaselinePassCount: Number.isFinite(r.strictBaselinePassCount) ? r.strictBaselinePassCount : 0,
          regressedCount: Number.isFinite(r.regressedCount) ? r.regressedCount : 0,
          nonPassFromPassCount: Number.isFinite(r.nonPassFromPassCount) ? r.nonPassFromPassCount : 0,
          fixedCount: Number.isFinite(r.fixedCount) ? r.fixedCount : 0,
          regressionRate: Number.isFinite(r.regressionRate) ? r.regressionRate : null,
          strictRegressionRate: Number.isFinite(r.strictRegressionRate) ? r.strictRegressionRate : null,
          regressedTaskIds: Array.isArray(r.regressedTaskIds) ? r.regressedTaskIds.filter(x => typeof x === 'string') : [],
          nonPassFromPassTaskIds: Array.isArray(r.nonPassFromPassTaskIds) ? r.nonPassFromPassTaskIds.filter(x => typeof x === 'string') : []
        }
        : null
      return {
        name: cmp?.name ?? '(unknown)',
        verdict: normalizeVerdict(cmp?.verdict),
        mcnemar: m
          ? {
            ...m,
            tone: verdictToTone(m.status)
          }
          : null,
        regression,
        gates: Array.isArray(cmp?.gates) ? cmp.gates.map(normalizeEvaluatorRow) : []
      }
    })
    : []

  return {
    producer: 'eval',
    schemaVersion: 1,
    kind: 'eval-aggregate',
    status: verdict.status,
    statusTone: verdict.tone,
    sessionId: raw.baseline ?? null,
    project,
    ...(projects.length > 0 && { projects }),
    ...(untaggedTaskCount !== null && { untaggedTaskCount }),
    engineVersion: null,
    startedAt: null,
    finishedAt: null,
    notRestored: [],
    data: {
      baseline: raw.baseline ?? groups[0]?.name ?? 'baseline',
      taskCount: Number.isFinite(raw.taskCount) ? raw.taskCount : 0,
      taskPassRule: raw.taskPassRule ?? 'all',
      verdict,
      groups,
      comparisons,
      provenance: raw.provenance ?? null
    },
    raw
  }
}

function normalizeEvalError(raw) {
  return {
    producer: 'eval',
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
      message: raw.error?.message ?? 'Unknown eval error'
    },
    raw
  }
}

export const evalV1Adapter = {
  id: 'eval-v1',
  match(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return false
    if (doc.schemaVersion !== 1) return false
    if (doc.producer !== undefined && !ALLOWED_PRODUCERS.has(doc.producer)) return false
    if (doc.action === undefined) {
      // Only claim error envelopes explicitly tagged as eval so legacy untagged errors fall back cleanly.
      return doc.producer !== undefined &&
        Boolean(doc.error) &&
        typeof doc.error === 'object' &&
        typeof doc.error.message === 'string'
    }
    switch (doc.action) {
      case 'validate':
        return typeof doc.valid === 'boolean' &&
          Number.isInteger(doc.evaluatorCount) &&
          Array.isArray(doc.evaluators)
      case 'evaluate':
        return isVerdict(doc.verdict) && Array.isArray(doc.evaluators)
      case 'compare':
        return isVerdict(doc.verdict) && Array.isArray(doc.arms) && Array.isArray(doc.comparisons)
      case 'aggregate':
        return isVerdict(doc.verdict) &&
          Boolean(doc.groups) &&
          typeof doc.groups === 'object' &&
          !Array.isArray(doc.groups) &&
          Array.isArray(doc.comparisons)
      default:
        return false
    }
  },
  normalize(doc) {
    if (doc.action === undefined && doc.error) return normalizeEvalError(doc)
    switch (doc.action) {
      case 'validate': return normalizeValidate(doc)
      case 'evaluate': return normalizeEvaluate(doc)
      case 'compare': return normalizeEvalCompare(doc)
      case 'aggregate': return normalizeEvalAggregate(doc)
      default:
        throw new Error(`Unsupported eval v1 action: ${String(doc.action)}`)
    }
  }
}
