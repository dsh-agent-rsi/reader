const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeHtml(value) {
  if (value === null || value === undefined) return ''
  return String(value).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch])
}

export function escapeJsonForScript(value) {
  const json = JSON.stringify(value)
  if (json === undefined) return 'null'
  return json
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

export function mdFence(text, lang = '') {
  const body = text === null || text === undefined ? '' : String(text)
  let maxRun = 0
  const matches = body.match(/`+/g)
  if (matches) {
    for (const run of matches) {
      if (run.length > maxRun) maxRun = run.length
    }
  }
  const fence = '`'.repeat(Math.max(3, maxRun + 1))
  const suffix = body.endsWith('\n') ? '' : '\n'
  return `${fence}${lang}\n${body}${suffix}${fence}`
}

export function mdCell(value) {
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('|', '\\|')
    .replace(/\r\n|\r|\n/g, '<br>')
}

export function mdInline(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/\r\n|\r|\n/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function mdCode(value) {
  const body = String(value ?? '').replace(/\r\n|\r|\n/g, ' ')
  let maxRun = 0
  const matches = body.match(/`+/g)
  if (matches) {
    for (const run of matches) {
      if (run.length > maxRun) maxRun = run.length
    }
  }
  const tick = '`'.repeat(maxRun + 1)
  const pad = body.startsWith('`') || body.endsWith('`') || (body.startsWith(' ') && body.endsWith(' ') && body.trim().length > 0)
    ? ' '
    : ''
  return `${tick}${pad}${body}${pad}${tick}`
}

export function shellQuote(value) {
  const cleaned = String(value ?? '').replace(/[\0\r\n]/g, '')
  return `'${cleaned.replaceAll("'", "'\\''")}'`
}

export function psQuote(value) {
  const cleaned = String(value ?? '').replace(/[\0\r\n]/g, '')
  return `'${cleaned.replaceAll("'", "''")}'`
}
