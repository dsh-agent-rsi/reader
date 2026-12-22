/**
 * DSH Web/Desktop client plugin entry for @dsh-agent-rsi/reader.
 * Packaged into lib/client.js by scripts/build-dsh-client.mjs using only
 * React from DSH's shared module table and the zero-dependency reader core.
 */
export function createDshReaderClient(React, core) {
  const { createElement: h, useCallback, useEffect, useMemo, useRef, useState } = React
  const { renderArtifact } = core

  const PLUGIN_ID = '@dsh-agent-rsi/reader'
  const TAB_KIND = 'dsh-reader'
  const LOCALE_NS = 'dshReader'
  const FILE_ADDRESS_PREFIX = 'dsh-resource://file/'

  const MESSAGES = {
    zh: {
      tabTitle: 'DSH Reader',
      guideTitle: 'DSH Reader',
      guideDesc: '可视化阅读 replay / eval JSON 报告',
      loading: '正在读取报告文件…',
      refresh: '刷新',
      openAnother: '打开其他文件',
      dropPrompt: '拖拽任意 .json 文件到此处，或选择本地文件',
      pickFile: '选择 JSON 文件',
      pasteLabel: '或直接粘贴 JSON 内容',
      pastePlaceholder: '{"schemaVersion":1,"producer":"dsh-agent-rsi/replay",...}',
      renderBtn: '打开报告',
      emptyInput: '请先选择文件或粘贴 JSON 内容。',
      readFailed: '读取文件失败：',
      renderFailed: '无法渲染报告：',
      unsupportedAddress: '不支持的文件地址（需要当前会话工作区内的文件地址）。',
      frameTitle: 'DSH Reader 报告视图'
    },
    en: {
      tabTitle: 'DSH Reader',
      guideTitle: 'DSH Reader',
      guideDesc: 'Inspect replay and eval JSON artifacts visually',
      loading: 'Loading artifact…',
      refresh: 'Refresh',
      openAnother: 'Open another',
      dropPrompt: 'Drop any .json file here, or pick a local file',
      pickFile: 'Choose JSON file',
      pasteLabel: 'Or paste JSON directly',
      pastePlaceholder: '{"schemaVersion":1,"producer":"dsh-agent-rsi/replay",...}',
      renderBtn: 'Open report',
      emptyInput: 'Select a file or paste JSON first.',
      readFailed: 'Failed to read file: ',
      renderFailed: 'Failed to render artifact: ',
      unsupportedAddress: 'Unsupported file address (requires a session workspace file address).',
      frameTitle: 'DSH Reader report view'
    }
  }

  function parseFileAddress(address) {
    try {
      if (typeof address !== 'string' || !address.startsWith(FILE_ADDRESS_PREFIX)) return undefined
      const end = address.search(/[?#]/)
      const body = address.slice(FILE_ADDRESS_PREFIX.length, end === -1 ? undefined : end)
      const [scope, ...rest] = body.split('/')
      if (scope === 'session') {
        const [id, ...segments] = rest
        if (!id || segments.length === 0) return undefined
        return {
          scope,
          sessionId: decodeURIComponent(id),
          path: segments.map(decodeURIComponent).join('/')
        }
      }
      return undefined
    } catch {
      return undefined
    }
  }

  function basenameOf(address) {
    if (typeof address !== 'string') return 'DSH Reader'
    const end = address.search(/[?#]/)
    const clean = end === -1 ? address : address.slice(0, end)
    const name = clean.slice(clean.lastIndexOf('/') + 1)
    if (!name) return address
    try {
      return decodeURIComponent(name)
    } catch {
      return name
    }
  }

  const DEFAULT_CHUNK_BYTES = 2 * 1024 * 1024
  const MAX_TOTAL_BYTES = 32 * 1024 * 1024
  const MAX_CHUNKS = 64

  function decodeBase64Bytes(base64) {
    const cleaned = base64.replace(/\s+/g, '')
    if (!cleaned) return new Uint8Array(0)
    if (cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
      throw new Error('Invalid base64 payload from workspaceFiles.readBytes')
    }
    const binary = atob(cleaned)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }

  function chunkToBytes(data) {
    if (typeof data === 'string') return decodeBase64Bytes(data)
    if (data instanceof Uint8Array) return data
    if (data && data.buffer && Number.isInteger(data.byteLength)) {
      return new Uint8Array(data.buffer, data.byteOffset ?? 0, data.byteLength)
    }
    if (data && data.buffer) return new Uint8Array(data.buffer)
    throw new Error('Unexpected file payload type')
  }

  function concatByteChunks(chunks, totalLength) {
    if (chunks.length === 1) return chunks[0]
    const merged = new Uint8Array(totalLength)
    let pos = 0
    for (const chunk of chunks) {
      merged.set(chunk, pos)
      pos += chunk.byteLength
    }
    return merged
  }

  async function readAllFileBytes(readBytes, sessionId, path, signal) {
    const chunks = []
    let offset = 0
    let totalLength = 0
    let chunkSize = DEFAULT_CHUNK_BYTES

    for (let page = 0; page < MAX_CHUNKS; page++) {
      if (signal.aborted) throw new Error('Aborted')
      const res = await readBytes(sessionId, path, { range: { offset, length: chunkSize } }, signal)
      if (!res || res.ok === false) {
        const err = res?.error
        const limit = Number(err?.details?.limit ?? err?.limit)
        if (page === 0 && err?.code === 'workspace-file/too-large' && Number.isFinite(limit) && limit >= 1 && limit < chunkSize) {
          chunkSize = Math.floor(limit)
          continue
        }
        return { ok: false, error: err }
      }

      const payload = res.ok === true ? res.value : res
      const bytes = chunkToBytes(payload?.data)
      if (bytes.byteLength > 0) {
        totalLength += bytes.byteLength
        if (totalLength > MAX_TOTAL_BYTES) {
          throw new Error(`Artifact exceeds maximum supported size (${MAX_TOTAL_BYTES} bytes)`)
        }
        chunks.push(bytes)
        offset = (Number.isFinite(payload?.offset) ? payload.offset : offset) + bytes.byteLength
      }

      const explicitEof = typeof payload?.eof === 'boolean' ? payload.eof : null
      const reportedSize = Number.isFinite(payload?.bytes) ? payload.bytes : null
      if (explicitEof === true) break
      if (bytes.byteLength === 0) {
        if (explicitEof === false && reportedSize !== null && offset < reportedSize) {
          throw new Error('Unexpected empty chunk before EOF from workspaceFiles.readBytes')
        }
        break
      }
      if (explicitEof === null) {
        if (reportedSize !== null) {
          if (offset >= reportedSize) break
        } else if (bytes.byteLength < chunkSize) {
          break
        }
      }
      if (page === MAX_CHUNKS - 1) {
        throw new Error(`Artifact exceeded maximum chunk count (${MAX_CHUNKS})`)
      }
    }

    const merged = concatByteChunks(chunks, totalLength)
    return {
      ok: true,
      text: new TextDecoder('utf-8', { fatal: false }).decode(merged)
    }
  }

  function formatRemoteError(err) {
    if (!err) return 'Unknown error'
    if (typeof err === 'string') return err
    if (typeof err.message === 'string') return err.message
    if (err.code) return String(err.code)
    return String(err)
  }

  function ReaderTitle({ useTabInfo, t }) {
    const info = useTabInfo()
    const id = info?.tab?.contentId || ''
    const label = id.startsWith('sidebar://') ? t('tabTitle') : basenameOf(id)
    return h('span', { className: 'dsh-reader-tab-title', title: label }, label)
  }

  function SandboxedFrame({ html, title }) {
    // Strictly omit allow-same-origin so untrusted artifact output can never access the DSH host.
    return h('iframe', {
      className: 'dsh-reader-frame',
      srcDoc: html,
      sandbox: 'allow-scripts',
      title,
      'data-dsh-reader-frame': ''
    })
  }

  function ResourceViewer({ address, tab, readBytes, t }) {
    const [state, setState] = useState({ status: 'loading', html: '', error: '' })
    const [reloadTick, setReloadTick] = useState(0)

    const refresh = useCallback(() => {
      setReloadTick(n => n + 1)
    }, [])

    useEffect(() => {
      if (!tab?.actions?.bindCommands) return undefined
      return tab.actions.bindCommands({ refresh })
    }, [tab, refresh])

    useEffect(() => {
      const file = parseFileAddress(address)
      if (!file) {
        setState({ status: 'error', html: '', error: t('unsupportedAddress') })
        return undefined
      }
      const controller = new AbortController()
      const onParentAbort = () => controller.abort()
      if (tab?.signal) {
        if (tab.signal.aborted) controller.abort()
        else tab.signal.addEventListener('abort', onParentAbort, { once: true })
      }
      setState({ status: 'loading', html: '', error: '' })

      void (async () => {
        try {
          const loaded = await readAllFileBytes(readBytes, file.sessionId, file.path, controller.signal)
          if (controller.signal.aborted) return
          if (!loaded.ok) {
            setState({ status: 'error', html: '', error: `${t('readFailed')}${formatRemoteError(loaded.error)}` })
            return
          }
          const html = renderArtifact(loaded.text, { format: 'html', title: basenameOf(address) })
          setState({ status: 'ready', html, error: '' })
        } catch (err) {
          if (controller.signal.aborted) return
          setState({ status: 'error', html: '', error: `${t('renderFailed')}${formatRemoteError(err)}` })
        }
      })()

      return () => {
        controller.abort()
        if (tab?.signal) tab.signal.removeEventListener('abort', onParentAbort)
      }
    }, [address, reloadTick, readBytes, tab?.signal, t])

    return h('div', { className: 'dsh-reader-shell' },
      h('div', { className: 'dsh-reader-toolbar' },
        h('span', { className: 'dsh-reader-path', title: address }, basenameOf(address)),
        h('button', { type: 'button', className: 'dsh-reader-btn', onClick: refresh }, t('refresh'))
      ),
      state.status === 'loading'
        ? h('div', { className: 'dsh-reader-status' }, t('loading'))
        : state.status === 'error'
          ? h('div', { className: 'dsh-reader-error', role: 'alert' }, state.error)
          : h(SandboxedFrame, { html: state.html, title: `${t('frameTitle')}: ${basenameOf(address)}` })
    )
  }

  function LocalPickerViewer({ t }) {
    const fileInputRef = useRef(null)
    const [rawText, setRawText] = useState('')
    const [error, setError] = useState('')
    const [dragging, setDragging] = useState(false)
    const [active, setActive] = useState(null)

    const openJsonText = useCallback((text, title) => {
      if (!text || !text.trim()) {
        setError(t('emptyInput'))
        return
      }
      try {
        const html = renderArtifact(text, { format: 'html', title: title || 'DSH Reader' })
        setError('')
        setActive({ title: title || 'DSH Reader', html })
      } catch (err) {
        setError(`${t('renderFailed')}${formatRemoteError(err)}`)
      }
    }, [t])

    const handleFile = useCallback(file => {
      if (!file) return
      file.text().then(
        text => openJsonText(text, file.name),
        err => setError(`${t('readFailed')}${formatRemoteError(err)}`)
      )
    }, [openJsonText, t])

    if (active) {
      return h('div', { className: 'dsh-reader-shell' },
        h('div', { className: 'dsh-reader-toolbar' },
          h('span', { className: 'dsh-reader-path', title: active.title }, active.title),
          h('button', { type: 'button', className: 'dsh-reader-btn', onClick: () => setActive(null) }, t('openAnother'))
        ),
        h(SandboxedFrame, { html: active.html, title: `${t('frameTitle')}: ${active.title}` })
      )
    }

    return h('div', { className: 'dsh-reader-picker' },
      h('div', {
        className: `dsh-reader-dropzone${dragging ? ' is-dragging' : ''}`,
        onDragOver: ev => { ev.preventDefault(); setDragging(true) },
        onDragLeave: () => setDragging(false),
        onDrop: ev => {
          ev.preventDefault()
          setDragging(false)
          const file = ev.dataTransfer?.files?.[0]
          handleFile(file)
        }
      },
      h('p', { className: 'dsh-reader-drop-text' }, t('dropPrompt')),
      h('input', {
        ref: fileInputRef,
        type: 'file',
        accept: '.json,application/json',
        style: { display: 'none' },
        onChange: ev => {
          handleFile(ev.target.files?.[0])
          ev.target.value = ''
        }
      }),
      h('button', {
        type: 'button',
        className: 'dsh-reader-btn dsh-reader-btn-primary',
        onClick: () => fileInputRef.current?.click()
      }, t('pickFile'))
      ),
      h('label', { className: 'dsh-reader-paste-label' }, t('pasteLabel')),
      h('textarea', {
        className: 'dsh-reader-textarea',
        value: rawText,
        placeholder: t('pastePlaceholder'),
        onChange: ev => setRawText(ev.target.value)
      }),
      h('div', { className: 'dsh-reader-actions' },
        h('button', {
          type: 'button',
          className: 'dsh-reader-btn dsh-reader-btn-primary',
          onClick: () => openJsonText(rawText, 'Pasted JSON')
        }, t('renderBtn'))
      ),
      error ? h('div', { className: 'dsh-reader-error', role: 'alert' }, error) : null
    )
  }

  function ReaderBody({ useTabInfo, readBytes, t }) {
    const info = useTabInfo()
    const tab = info?.tab
    const address = tab?.contentId || ''
    const isResource = useMemo(() => address.startsWith(FILE_ADDRESS_PREFIX), [address])
    if (isResource) {
      return h(ResourceViewer, { address, tab, readBytes, t })
    }
    return h(LocalPickerViewer, { t })
  }

  return {
    inject: ['slots', 'locale', 'sidebarRightTabs', 'remote', 'remote.workspaceFiles'],
    apply(ctx) {
      ctx.effect(() => ctx.locale.register(LOCALE_NS, MESSAGES), 'dsh-reader: locale')
      const t = ctx.locale.bind(LOCALE_NS)

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: PLUGIN_ID,
        kind: TAB_KIND,
        priority: 'extension',
        // Only auto-claim dedicated extensions; never hijack package.json or generic *.json.
        patterns: ['*.replay.json', '*.eval.json'],
        canOpen: address => parseFileAddress(address)?.scope === 'session',
        title: address => address.startsWith('sidebar://') ? t('tabTitle') : basenameOf(address),
        guide: [{
          id: 'open',
          order: 60,
          title: () => t('guideTitle'),
          description: () => t('guideDesc')
        }]
      }), 'dsh-reader: tab type')

      const readBytes = (sessionId, path, options, signal) =>
        ctx.remote.workspaceFiles.readBytes(sessionId, path, options ?? {}, signal)

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
        {
          name: 'sidebar.right.pane.tab',
          key: PLUGIN_ID,
          locale: LOCALE_NS,
          inject: () => ({ readBytes })
        },
        ReaderBody
      )), 'dsh-reader: tab body')

      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register(
        { name: 'sidebar.right.pane.tab.title', key: PLUGIN_ID, locale: LOCALE_NS },
        ReaderTitle
      )), 'dsh-reader: tab title')
    }
  }
}

export const DSH_READER_CLIENT_CSS = `
.dsh-reader-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
}
.dsh-reader-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.25);
  font-size: 12px;
  flex-shrink: 0;
}
.dsh-reader-path {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-reader-frame {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
}
.dsh-reader-status {
  padding: 16px;
  font-size: 13px;
  opacity: 0.75;
}
.dsh-reader-error {
  margin: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  color: #b42318;
  background: #fef3f2;
  border: 1px solid #fecdca;
  white-space: pre-wrap;
  word-break: break-word;
}
.dsh-reader-picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  height: 100%;
  box-sizing: border-box;
  overflow: auto;
}
.dsh-reader-dropzone {
  border: 1.5px dashed rgba(128, 128, 128, 0.45);
  border-radius: 10px;
  padding: 20px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.dsh-reader-dropzone.is-dragging {
  border-color: #2f54eb;
  background: rgba(47, 84, 235, 0.06);
}
.dsh-reader-drop-text {
  margin: 0;
  font-size: 13px;
  opacity: 0.85;
}
.dsh-reader-paste-label {
  font-size: 12px;
  opacity: 0.8;
}
.dsh-reader-textarea {
  flex: 1 1 160px;
  min-height: 120px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(128, 128, 128, 0.35);
  background: transparent;
  color: inherit;
  resize: vertical;
}
.dsh-reader-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.dsh-reader-btn {
  font: inherit;
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(128, 128, 128, 0.35);
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.dsh-reader-btn-primary {
  background: #2f54eb;
  border-color: #2f54eb;
  color: #ffffff;
}
.dsh-reader-tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`
