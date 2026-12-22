import { ReaderError, defaultAdapters, detectArtifact, parseArtifactJson } from './detect.mjs'
import { evalV1Adapter } from './adapters/eval-v1.mjs'
import { replayV1Adapter } from './adapters/replay-v1.mjs'
import { computeLineDiff, parseUnifiedDiff } from './diff.mjs'
import { renderHtml } from './render-html.mjs'
import { renderMarkdown } from './render-md.mjs'

// No-op Host companion so DSH can mount @dsh-agent-rsi/reader and serve its browser client bundle.
export function apply() {}

export {
  ReaderError,
  defaultAdapters,
  detectArtifact,
  parseArtifactJson,
  evalV1Adapter,
  replayV1Adapter,
  computeLineDiff,
  parseUnifiedDiff,
  renderHtml,
  renderMarkdown
}

export function renderArtifact(rawInput, { format = 'html', title, adapters } = {}) {
  const doc = typeof rawInput === 'string' ? parseArtifactJson(rawInput) : rawInput
  const artifact = detectArtifact(doc, adapters ? { adapters } : undefined)
  if (format === 'html') return renderHtml(artifact, { title })
  if (format === 'md' || format === 'markdown') return renderMarkdown(artifact, { title })
  throw new ReaderError('INVALID_FORMAT', `Unsupported output format "${String(format)}". Use "html" or "md".`)
}
