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
