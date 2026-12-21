import { ReaderError, defaultAdapters, detectArtifact, parseArtifactJson } from './detect.mjs'
import { replayV1Adapter } from './adapters/replay-v1.mjs'
import { computeLineDiff, parseUnifiedDiff } from './diff.mjs'
import { renderHtml } from './render-html.mjs'
import { renderMarkdown } from './render-md.mjs'

export {
  ReaderError,
  defaultAdapters,
  detectArtifact,
  parseArtifactJson,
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
