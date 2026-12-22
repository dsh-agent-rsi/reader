import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { apply } from '../src/index.mjs'
import { resolveRel } from '../scripts/build-dsh-client.mjs'

const rootDir = fileURLToPath(new URL('..', import.meta.url))

function createMockReact() {
  const states = []
  const effectDeps = []
  let idx = 0
  let eIdx = 0
  return {
    reset() { idx = 0; eIdx = 0 },
    states,
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat() }
    },
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useRef: initial => ({ current: initial }),
    useState(initial) {
      const i = idx++
      if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial
      const setState = val => {
        states[i] = typeof val === 'function' ? val(states[i]) : val
      }
      return [states[i], setState]
    },
    useEffect(fn, deps) {
      const i = eIdx++
      const prev = effectDeps[i]
      const changed = !deps || !prev || deps.length !== prev.length || deps.some((d, k) => !Object.is(d, prev[k]))
      if (changed) {
        effectDeps[i] = deps
        fn()
      }
    }
  }
}

function loadClientBundle(React) {
  let loaded = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(spec) {
          loaded = spec
        }
      }
    },
    TextDecoder,
    AbortController,
    Uint8Array,
    atob,
    Error,
    console
  }
  const source = readFileSync(join(rootDir, 'lib', 'client.js'), 'utf8')
  vm.runInNewContext(source, sandbox, { filename: 'lib/client.js' })
  assert.ok(loaded, 'Expected window.__ModuleLoader__.load() to be called')
  const plugin = loaded.factory(spec => {
    if (spec === 'react') return React
    throw new Error(`Unexpected external require: ${spec}`)
  })
  return { loaded, plugin }
}

test('DSH package manifest, cordis patch, host companion, and built client bundle match contract', () => {
  const pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(existsSync(join(rootDir, 'lib', 'client.js')))
  assert.ok(existsSync(join(rootDir, 'cordis.patch.yml')))
  assert.equal(typeof apply, 'function')
  assert.doesNotThrow(() => apply({}))

  const patch = readFileSync(join(rootDir, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /@dsh-agent-rsi\/reader/)
})

test('DSH client bundle registers sidebarRightTabs (dedicated suffixes only), guide, locale, and sandboxed iframe', async () => {
  const React = createMockReact()
  const { loaded, plugin } = loadClientBundle(React)
  assert.equal(loaded.id, '@dsh-agent-rsi/reader')
  const css = loaded.meta().stylesheets['reader.css'].text()
  assert.ok(css.includes('.dsh-reader-frame'))
  assert.deepEqual([...plugin.inject], ['slots', 'locale', 'sidebarRightTabs', 'remote', 'remote.workspaceFiles'])

  const locales = new Map()
  const tabs = []
  const slots = []
  const disposers = []
  const fixtureBytes = readFileSync(join(rootDir, 'fixtures', 'eval-compare.eval.json'))
  const readCalls = []

  const ctx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    locale: {
      register(ns, dict) {
        locales.set(ns, dict)
        return () => locales.delete(ns)
      },
      bind(ns) {
        return key => locales.get(ns)?.en?.[key] ?? key
      }
    },
    sidebarRightTabs: {
      register(def) {
        tabs.push(def)
        return () => {
          const idx = tabs.indexOf(def)
          if (idx >= 0) tabs.splice(idx, 1)
        }
      }
    },
    slots: {
      inject(_name, fn) {
        return fn()
      },
      register(meta, component) {
        const entry = { meta, component }
        slots.push(entry)
        return () => {
          const idx = slots.indexOf(entry)
          if (idx >= 0) slots.splice(idx, 1)
        }
      }
    },
    remote: {
      workspaceFiles: {
        async readBytes(sessionId, path, opts, signal) {
          readCalls.push({ sessionId, path, opts, signal })
          return { ok: true, value: { data: new Uint8Array(fixtureBytes) } }
        }
      }
    }
  }

  plugin.apply(ctx)

  assert.equal(tabs.length, 1)
  const def = tabs[0]
  assert.equal(def.id, '@dsh-agent-rsi/reader')
  assert.equal(def.kind, 'dsh-reader')
  assert.equal(def.priority, 'extension')
  // Only claims dedicated suffixes, never generic *.json
  assert.deepEqual([...def.patterns], ['*.replay.json', '*.eval.json'])
  assert.equal(def.canOpen('dsh-resource://file/session/s1/out/run.replay.json'), true)
  assert.equal(def.canOpen('dsh-resource://file/session/s1/my%20eval.eval.json'), true)
  assert.equal(def.canOpen('dsh-resource://file/absolute/etc/passwd.replay.json'), false)
  assert.equal(def.title('sidebar://dsh-reader'), 'DSH Reader')
  assert.equal(def.title('dsh-resource://file/session/s1/my%20report.eval.json?v=1'), 'my report.eval.json')
  assert.equal(def.guide.length, 1)
  assert.equal(def.guide[0].title(), 'DSH Reader')

  const bodySlot = slots.find(s => s.meta.name === 'sidebar.right.pane.tab')
  const titleSlot = slots.find(s => s.meta.name === 'sidebar.right.pane.tab.title')
  assert.ok(bodySlot && titleSlot)
  assert.equal(bodySlot.meta.key, '@dsh-agent-rsi/reader')
  assert.equal(titleSlot.meta.key, '@dsh-agent-rsi/reader')

  const t = ctx.locale.bind('dshReader')
  const injected = bodySlot.meta.inject()

  // Verify title renders clean basename
  const titleTree = titleSlot.component({
    useTabInfo: () => ({ tab: { contentId: 'dsh-resource://file/session/s1/eval-compare.eval.json' } }),
    t
  })
  assert.equal(titleTree.children[0], 'eval-compare.eval.json')

  // Verify ResourceViewer reads bytes via workspaceFiles.readBytes and renders sandboxed iframe WITHOUT allow-same-origin
  React.reset()
  const useTabInfoRes = () => ({
    tab: {
      contentId: 'dsh-resource://file/session/s1/dir/eval-compare.eval.json',
      signal: new AbortController().signal,
      actions: { bindCommands: () => () => {} }
    }
  })
  const outerRes = bodySlot.component({ useTabInfo: useTabInfoRes, ...injected, t })
  // Invoke inner ResourceViewer component and wait for async readBytes promise
  outerRes.type(outerRes.props)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(readCalls.length, 1)
  assert.equal(readCalls[0].sessionId, 's1')
  assert.equal(readCalls[0].path, 'dir/eval-compare.eval.json')

  // Re-render to observe loaded iframe state
  React.reset()
  const loadedShell = outerRes.type(outerRes.props)
  const frameEl = loadedShell.children[1]
  assert.equal(typeof frameEl.type, 'function')
  const iframe = frameEl.type(frameEl.props)
  assert.equal(iframe.type, 'iframe')
  assert.equal(iframe.props.sandbox, 'allow-scripts')
  assert.ok(!String(iframe.props.sandbox).includes('allow-same-origin'))
  assert.ok(iframe.props.srcDoc.startsWith('<!DOCTYPE html>'))
  assert.ok(iframe.props.srcDoc.includes('Treatment Comparisons'))

  // Verify Guide / LocalPickerViewer renders dropzone + file input + paste textarea
  const pickerOuter = bodySlot.component({
    useTabInfo: () => ({ tab: { contentId: 'sidebar://dsh-reader' } }),
    ...injected,
    t
  })
  React.reset()
  const pickerTree = pickerOuter.type(pickerOuter.props)
  assert.equal(pickerTree.props.className, 'dsh-reader-picker')

  // Verify disposers clean up cleanly
  for (const d of disposers) d()
  assert.equal(tabs.length, 0)
  assert.equal(slots.length, 0)
  assert.equal(locales.size, 0)
})

async function renderResourceWithMockReadBytes(readBytesImpl, contentId = 'dsh-resource://file/session/s1/report.eval.json') {
  const React = createMockReact()
  const { plugin } = loadClientBundle(React)
  const slots = []
  const ctx = {
    effect(fn) { fn() },
    locale: {
      register() { return () => {} },
      bind() { return key => key }
    },
    sidebarRightTabs: { register() { return () => {} } },
    slots: {
      inject(_name, fn) { return fn() },
      register(meta, component) { slots.push({ meta, component }); return () => {} }
    },
    remote: { workspaceFiles: { readBytes: readBytesImpl } }
  }
  plugin.apply(ctx)
  const bodySlot = slots.find(s => s.meta.name === 'sidebar.right.pane.tab')
  const injected = bodySlot.meta.inject()
  const useTabInfo = () => ({
    tab: {
      contentId,
      signal: new AbortController().signal,
      actions: { bindCommands: () => () => {} }
    }
  })
  React.reset()
  const outer = bodySlot.component({ useTabInfo, ...injected, t: key => key })
  outer.type(outer.props)
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))
  React.reset()
  return outer.type(outer.props)
}

test('regression: resolveRel emits POSIX module ids across relative, nested, and backslash paths', () => {
  assert.equal(resolveRel('index.mjs', './detect.mjs'), 'detect.mjs')
  assert.equal(resolveRel('adapters/eval-v1.mjs', '../view.mjs'), 'view.mjs')
  assert.equal(resolveRel('detect.mjs', './adapters/replay-v1.mjs'), 'adapters/replay-v1.mjs')
  assert.equal(resolveRel('dsh\\client-entry.js', '..\\src\\index.mjs'), 'src/index.mjs')
  assert.equal(resolveRel('index.mjs', '/detect.mjs'), 'detect.mjs')
})

test('regression: DSH readBytes decodes Base64 strings and stitches multi-chunk UTF-8 boundaries', async () => {
  const aggObj = JSON.parse(readFileSync(join(rootDir, 'fixtures', 'eval-aggregate.eval.json'), 'utf8'))
  aggObj.verdict.explain = '中文边界测试 ✅ passed'
  const fullBuf = Buffer.from(JSON.stringify(aggObj), 'utf8')
  const markerByte = fullBuf.indexOf(Buffer.from('中', 'utf8'))
  assert.ok(markerByte > 0)
  // Split right inside the 3-byte UTF-8 sequence for '中'
  const splitAt = markerByte + 1
  const chunk0 = fullBuf.subarray(0, splitAt)
  const chunk1 = fullBuf.subarray(splitAt)

  const calls = []
  const tree = await renderResourceWithMockReadBytes(async (sessionId, path, opts) => {
    calls.push({ sessionId, path, opts })
    const offset = opts?.range?.offset ?? 0
    if (offset === 0) {
      return {
        ok: true,
        value: {
          absolutePath: '/ws/report.eval.json',
          version: '1',
          bytes: fullBuf.length,
          offset: 0,
          data: chunk0.toString('base64'),
          eof: false
        }
      }
    }
    assert.equal(offset, splitAt)
    return {
      ok: true,
      value: {
        absolutePath: '/ws/report.eval.json',
        version: '1',
        bytes: fullBuf.length,
        offset: splitAt,
        data: chunk1.toString('base64'),
        eof: true
      }
    }
  })

  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].opts.range.offset, 0)
  assert.deepEqual(calls[0].opts.range.length, 2 * 1024 * 1024)
  assert.deepEqual(calls[1].opts.range.offset, splitAt)
  assert.deepEqual(calls[1].opts.range.length, 2 * 1024 * 1024)
  const frameEl = tree.children[1]
  const iframe = frameEl.type(frameEl.props)
  assert.equal(iframe.props.sandbox, 'allow-scripts')
  assert.ok(iframe.props.srcDoc.includes('中文边界测试 ✅ passed'))
  assert.ok(iframe.props.srcDoc.includes('Group Reliability'))
})

test('regression: DSH readBytes retries once when page 0 fails with workspace-file/too-large and smaller limit', async () => {
  const fixtureBuf = readFileSync(join(rootDir, 'fixtures', 'eval-evaluate.eval.json'))
  const calls = []
  const tree = await renderResourceWithMockReadBytes(async (_sid, _path, opts) => {
    calls.push(opts)
    if (calls.length === 1) {
      return { ok: false, error: { code: 'workspace-file/too-large', message: 'too large', details: { limit: 1024 } } }
    }
    const offset = opts?.range?.offset ?? 0
    const len = opts?.range?.length ?? fixtureBuf.length
    const slice = fixtureBuf.subarray(offset, offset + len)
    return {
      ok: true,
      value: {
        offset,
        bytes: fixtureBuf.length,
        data: slice.toString('base64'),
        eof: offset + slice.length >= fixtureBuf.length
      }
    }
  })

  assert.equal(calls[0].range.length, 2 * 1024 * 1024)
  assert.equal(calls[1].range.length, 1024)
  const frameEl = tree.children[1]
  const iframe = frameEl.type(frameEl.props)
  assert.ok(iframe.props.srcDoc.includes('unit-tests'))
})

test('regression: DSH readBytes rejects invalid Base64 strings with an alert instead of parsing raw JSON', async () => {
  const rawJson = readFileSync(join(rootDir, 'fixtures', 'eval-evaluate.eval.json'), 'utf8')
  const tree = await renderResourceWithMockReadBytes(async () => ({
    ok: true,
    value: { offset: 0, bytes: rawJson.length, data: rawJson, eof: true }
  }))

  const body = tree.children[1]
  assert.equal(body.props.role, 'alert')
  assert.match(String(body.children.join(' ')), /Invalid base64 payload/)
})
