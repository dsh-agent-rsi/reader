import { evalV1Adapter } from './adapters/eval-v1.mjs'
import { replayV1Adapter } from './adapters/replay-v1.mjs'

export class ReaderError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'ReaderError'
    this.code = code
  }
}

export const defaultAdapters = Object.freeze([replayV1Adapter, evalV1Adapter])

export function parseArtifactJson(rawText) {
  if (typeof rawText !== 'string') {
    throw new ReaderError('INVALID_JSON', 'Expected UTF-8 JSON text input')
  }
  const stripped = rawText.replace(/^\uFEFF/, '')
  let parsed
  try {
    parsed = JSON.parse(stripped)
  } catch (err) {
    throw new ReaderError('INVALID_JSON', `Failed to parse JSON: ${err.message}`, { cause: err })
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ReaderError('INVALID_JSON', 'Expected a single JSON object at the root')
  }
  return parsed
}

export function detectArtifact(doc, { adapters = defaultAdapters } = {}) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new ReaderError('INVALID_JSON', 'Expected a single JSON object at the root')
  }
  for (const adapter of adapters) {
    if (adapter.match(doc)) {
      return adapter.normalize(doc)
    }
  }
  const producer = doc.producer === undefined ? 'missing' : String(doc.producer)
  const schema = doc.schemaVersion === undefined ? 'missing' : String(doc.schemaVersion)
  const action = doc.action === undefined ? 'missing' : String(doc.action)
  throw new ReaderError(
    'UNSUPPORTED_ARTIFACT',
    `Unsupported artifact format (producer=${producer}, schemaVersion=${schema}, action=${action}). Supported: replay/eval schemaVersion=1.`
  )
}
