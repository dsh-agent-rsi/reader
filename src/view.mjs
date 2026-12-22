import { psQuote, shellQuote } from './escape.mjs'

export const TOKEN_FIELDS = Object.freeze([
  'inputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'outputTokens',
  'reasoningTokens'
])

export const TOKEN_LABELS = Object.freeze({
  inputTokens: 'input',
  cacheReadTokens: 'cacheRead',
  cacheWriteTokens: 'cacheWrite',
  outputTokens: 'output',
  reasoningTokens: 'reasoning'
})

export function formatMs(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'N/A'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function formatToken(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A'
  return String(value)
}

export function formatSignedDelta(value, { unit = '' } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A'
  if (value === 0) return `0${unit}`
  const sign = value > 0 ? '+' : ''
  return `${sign}${value}${unit}`
}

export function formatModel(model) {
  if (!model || typeof model !== 'object') return '—'
  const base = [model.provider, model.model].filter(Boolean).join('/')
  if (!base && !model.reasoningEffort) return '—'
  return model.reasoningEffort ? `${base} (${model.reasoningEffort})` : base
}

export function summarizeVariant(variant) {
  if (!variant || typeof variant !== 'object') return 'baseline'
  const parts = []
  if (variant.inject) parts.push(`inject: ${variant.inject}`)
  if (variant.prompt) parts.push(`prompt: ${variant.prompt}`)
  if (variant.system) parts.push(`system: ${variant.system}`)
  if (variant.provider || variant.model) {
    parts.push(`model: ${[variant.provider, variant.model].filter(Boolean).join('/')}`)
  }
  if (variant.reasoningEffort) parts.push(`effort: ${variant.reasoningEffort}`)
  if (variant.patch) {
    const sha = typeof variant.patchSha256 === 'string' ? ` (${variant.patchSha256.slice(0, 8)})` : ''
    parts.push(`patch: ${variant.patch}${sha}`)
  }
  return parts.length ? parts.join(' | ') : 'baseline'
}

export function buildReplayCommands(sessionId, seq, { store } = {}) {
  const rawId = sessionId ?? '<session-id>'
  const safeSeq = Number.isInteger(seq) && seq >= 0 ? String(seq) : '0'
  const hasStore = typeof store === 'string' && store.trim().length > 0
  const bashStore = hasStore ? ` --store ${shellQuote(store)}` : ''
  const psStore = hasStore ? ` --store ${psQuote(store)}` : ''
  const safeId = shellQuote(rawId)
  const psId = psQuote(rawId)
  return {
    run: `dsh-replay run --id ${safeId} --event ${safeSeq}${bashStore}`,
    compare: `dsh-replay compare --id ${safeId} --event ${safeSeq}${bashStore} --name variant --inject "Explain your reasoning concisely."`,
    powershell: {
      run: `dsh-replay run --id ${psId} --event ${safeSeq}${psStore}`,
      compare: `dsh-replay compare --id ${psId} --event ${safeSeq}${psStore} --name variant --inject "Explain your reasoning concisely."`
    }
  }
}

export function isMultiAgentData(d) {
  if (!d || typeof d !== 'object') return false
  return (d.subagents?.count ?? 0) > 0 ||
    (d.graph?.nodes?.length ?? 0) > 1 ||
    (d.graph?.edges?.length ?? 0) > 0 ||
    d.subagents?.concurrentWriters === true ||
    d.maxTreeSteps != null ||
    d.limitScope === 'tree'
}

export function orderDagNodes(graph) {
  if (!graph || typeof graph !== 'object' || !Array.isArray(graph.nodes) || !graph.nodes.length) return []
  const nodeById = new Map()
  for (const node of graph.nodes) {
    if (node && typeof node.id === 'string' && !nodeById.has(node.id)) {
      nodeById.set(node.id, node)
    }
  }
  const childrenByParent = new Map()
  for (const edge of Array.isArray(graph.edges) ? graph.edges : []) {
    if (!edge || typeof edge.from !== 'string' || typeof edge.to !== 'string') continue
    if (!childrenByParent.has(edge.from)) childrenByParent.set(edge.from, [])
    childrenByParent.get(edge.from).push(edge)
  }
  const ordered = []
  const visited = new Set()
  const visit = (startId, startDepth) => {
    const stack = [{ id: startId, depth: startDepth, parentEdge: null }]
    while (stack.length) {
      const { id, depth, parentEdge } = stack.pop()
      if (visited.has(id)) continue
      const node = nodeById.get(id)
      if (!node) continue
      visited.add(id)
      ordered.push({ node, depth, parentEdge })
      const children = childrenByParent.get(id) ?? []
      for (let i = children.length - 1; i >= 0; i--) {
        const edge = children[i]
        stack.push({ id: edge.to, depth: depth + 1, parentEdge: edge })
      }
    }
  }
  if (typeof graph.rootId === 'string' && nodeById.has(graph.rootId)) {
    visit(graph.rootId, 0)
  }
  for (const node of graph.nodes) {
    if (node && typeof node.id === 'string' && !visited.has(node.id)) {
      visit(node.id, Number.isFinite(node.depth) && node.depth >= 0 ? node.depth : 0)
    }
  }
  return ordered
}

