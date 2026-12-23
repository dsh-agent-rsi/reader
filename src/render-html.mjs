import { escapeHtml, escapeJsonForScript } from './escape.mjs'
import { computeLineDiff } from './diff.mjs'
import {
  TOKEN_FIELDS,
  TOKEN_LABELS,
  buildReplayCommands,
  formatModel,
  formatMs,
  formatSignedDelta,
  formatToken,
  isMultiAgentData,
  orderDagNodes,
  summarizeVariant
} from './view.mjs'

const CSP_CONTENT = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;"

const STYLES = `
:root {
  color-scheme: light dark;
  --bg: #f6f7f9;
  --surface: #ffffff;
  --surface-2: #f0f2f5;
  --border: #d9dee6;
  --text: #17202a;
  --muted: #5a6675;
  --accent: #2f54eb;
  --accent-bg: #eef2ff;
  --ok: #137333;
  --ok-bg: #e6f4ea;
  --warn: #b06000;
  --warn-bg: #fef7e0;
  --err: #c5221f;
  --err-bg: #fce8e6;
  --info: #1967d2;
  --info-bg: #e8f0fe;
  --add-bg: #e6ffec;
  --add-fg: #116329;
  --del-bg: #ffebe9;
  --del-fg: #82071e;
  --hunk-bg: #eef2ff;
  --hunk-fg: #364fc7;
  --snap-bg: #e8f0fe;
  --snap-border: #8ab4f8;
  --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0e1116;
    --surface: #161b22;
    --surface-2: #1f2630;
    --border: #30363d;
    --text: #e6edf3;
    --muted: #8b949e;
    --accent: #7aa2ff;
    --accent-bg: #1a2440;
    --ok: #56d364;
    --ok-bg: #12261a;
    --warn: #e3b341;
    --warn-bg: #2b210e;
    --err: #ff7b72;
    --err-bg: #2e1619;
    --info: #79c0ff;
    --info-bg: #13253a;
    --add-bg: #122a1b;
    --add-fg: #7ee787;
    --del-bg: #321619;
    --del-fg: #ffa198;
    --hunk-bg: #1c233a;
    --hunk-fg: #a5b4fc;
    --snap-bg: #15253d;
    --snap-border: #3b6ea5;
  }
}
:root[data-theme="dark"] {
  --bg: #0e1116;
  --surface: #161b22;
  --surface-2: #1f2630;
  --border: #30363d;
  --text: #e6edf3;
  --muted: #8b949e;
  --accent: #7aa2ff;
  --accent-bg: #1a2440;
  --ok: #56d364;
  --ok-bg: #12261a;
  --warn: #e3b341;
  --warn-bg: #2b210e;
  --err: #ff7b72;
  --err-bg: #2e1619;
  --info: #79c0ff;
  --info-bg: #13253a;
  --add-bg: #122a1b;
  --add-fg: #7ee787;
  --del-bg: #321619;
  --del-fg: #ffa198;
  --hunk-bg: #1c233a;
  --hunk-fg: #a5b4fc;
  --snap-bg: #15253d;
  --snap-border: #3b6ea5;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--sans);
  font-size: 14px;
  line-height: 1.5;
  background: var(--bg);
  color: var(--text);
}
code, pre, .mono { font-family: var(--mono); }
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}
.topbar-left, .topbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.brand {
  font-weight: 700;
  font-size: 15px;
  letter-spacing: -0.01em;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  white-space: nowrap;
}
.badge.ok { background: var(--ok-bg); color: var(--ok); border-color: transparent; }
.badge.warn { background: var(--warn-bg); color: var(--warn); border-color: transparent; }
.badge.error { background: var(--err-bg); color: var(--err); border-color: transparent; }
.badge.info { background: var(--info-bg); color: var(--info); border-color: transparent; }
.badge.snap { background: var(--snap-bg); color: var(--info); border-color: var(--snap-border); }
.meta-pill {
  font-size: 12px;
  color: var(--muted);
  font-family: var(--mono);
}
button, select, input[type="search"] {
  font: inherit;
  font-size: 12px;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 4px 10px;
}
button { cursor: pointer; }
button:hover { background: var(--surface-2); }
button.active {
  background: var(--accent-bg);
  color: var(--accent);
  border-color: var(--accent);
  font-weight: 600;
}
.container {
  max-width: 1400px;
  margin: 0 auto;
  padding: 16px 20px 40px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.banner {
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid var(--border);
  font-size: 13px;
}
.banner.warn { background: var(--warn-bg); color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); }
.banner.error { background: var(--err-bg); color: var(--err); border-color: color-mix(in srgb, var(--err) 35%, transparent); }
.banner.info { background: var(--info-bg); color: var(--info); border-color: color-mix(in srgb, var(--info) 35%, transparent); }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
}
.card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
  font-weight: 600;
  font-size: 13px;
}
.card-body { padding: 14px; }
.kv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px 16px;
}
.kv-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.kv-value { font-family: var(--mono); font-size: 12.5px; word-break: break-all; }
.stability-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.stability-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.table-wrap { overflow-x: auto; }
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
th, td {
  text-align: left;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
th {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--muted);
  background: var(--surface-2);
  white-space: nowrap;
}
tr:last-child td { border-bottom: none; }
td.num, th.num { text-align: right; font-family: var(--mono); white-space: nowrap; }
.delta-tag {
  display: inline-block;
  margin-left: 4px;
  font-size: 11px;
  color: var(--muted);
  font-family: var(--mono);
}
.delta-pos { color: var(--warn); }
.delta-neg { color: var(--ok); }
.na { color: var(--muted); font-style: italic; }
.variant-chip {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--muted);
  max-width: 280px;
  word-break: break-word;
}
.split-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
@media (max-width: 900px) {
  .split-grid { grid-template-columns: 1fr; }
}
.pre-box {
  margin: 0;
  padding: 12px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  font-family: var(--mono);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-x: auto;
  max-height: 460px;
  overflow-y: auto;
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.diff-file {
  border: 1px solid var(--border);
  border-radius: 6px;
  margin-top: 10px;
  overflow: hidden;
}
.diff-file > summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  background: var(--surface-2);
  cursor: pointer;
  font-family: var(--mono);
  font-size: 12px;
  list-style: none;
}
.diff-file > summary::-webkit-details-marker { display: none; }
.diff-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.45;
}
.diff-table td {
  border: none;
  padding: 0 8px;
  white-space: pre;
}
.diff-ln {
  width: 48px;
  min-width: 48px;
  text-align: right;
  color: var(--muted);
  user-select: none;
  border-right: 1px solid var(--border);
}
.diff-sign { width: 18px; user-select: none; text-align: center; }
.diff-line-add { background: var(--add-bg); color: var(--add-fg); }
.diff-line-del { background: var(--del-bg); color: var(--del-fg); }
.diff-line-hunk { background: var(--hunk-bg); color: var(--hunk-fg); font-weight: 600; }
.diff-line-meta { color: var(--muted); font-style: italic; }
.line-diff-grid {
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: auto;
  max-height: 460px;
  font-family: var(--mono);
  font-size: 12px;
}
.line-diff-row {
  display: grid;
  grid-template-columns: 44px 1fr 44px 1fr;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 45%, transparent);
}
.line-diff-row:last-child { border-bottom: none; }
.line-diff-cell { padding: 1px 8px; white-space: pre-wrap; word-break: break-word; }
.line-diff-cell.ln { color: var(--muted); text-align: right; background: var(--surface-2); border-right: 1px solid var(--border); user-select: none; }
.line-diff-cell.del { background: var(--del-bg); color: var(--del-fg); }
.line-diff-cell.add { background: var(--add-bg); color: var(--add-fg); }
.line-diff-cell.chg-l { background: var(--del-bg); color: var(--del-fg); }
.line-diff-cell.chg-r { background: var(--add-bg); color: var(--add-fg); }
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.toolbar label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  cursor: pointer;
}
.turn-block {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  overflow: hidden;
  margin-bottom: 12px;
}
.turn-block > summary {
  padding: 9px 14px;
  background: var(--surface-2);
  cursor: pointer;
  font-weight: 600;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.turn-body { padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; }
.step-block {
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.step-block > summary {
  padding: 6px 10px;
  background: color-mix(in srgb, var(--surface-2) 60%, var(--surface));
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  display: flex;
  gap: 8px;
  align-items: center;
}
.event-row {
  border-top: 1px solid var(--border);
  padding: 7px 10px;
  display: grid;
  grid-template-columns: 64px 1fr;
  gap: 10px;
  align-items: start;
}
.event-row.is-snap { background: color-mix(in srgb, var(--snap-bg) 55%, var(--surface)); }
.event-row.is-failed { background: color-mix(in srgb, var(--err-bg) 65%, var(--surface)); }
.seq-gutter {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--muted);
  text-align: right;
  padding-top: 2px;
}
.event-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.event-type { font-family: var(--mono); font-weight: 600; font-size: 12.5px; }
.event-text { margin-top: 6px; }
.event-text summary { font-size: 12px; color: var(--muted); cursor: pointer; }
.file-chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.file-chip {
  font-family: var(--mono);
  font-size: 11.5px;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--surface-2);
}
.file-chip.add { background: var(--add-bg); color: var(--add-fg); border-color: transparent; }
.file-chip.del { background: var(--del-bg); color: var(--del-fg); border-color: transparent; }
.raw-drawer summary {
  padding: 10px 14px;
  cursor: pointer;
  font-weight: 600;
  font-size: 13px;
  background: var(--surface-2);
}
.hidden { display: none !important; }
.muted { color: var(--muted); font-size: 12px; }
.small-btn { padding: 2px 7px; font-size: 11px; }
`

// Pure DOM script: never writes untrusted strings into innerHTML.
const CLIENT_SCRIPT = `
(function () {
  var dataEl = document.getElementById('dsh-reader-data');
  if (!dataEl) return;
  var payload;
  try { payload = JSON.parse(dataEl.textContent || '{}'); } catch (e) { return; }

  var root = document.documentElement;
  function copyText(text, btn) {
    var orig = btn ? btn.textContent : '';
    function done(ok) {
      if (!btn) return;
      btn.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(function () { btn.textContent = orig; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, cb) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      cb(ok);
    } catch (e) {
      cb(false);
    }
  }

  var themeBtn = document.getElementById('toggle-theme');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var cur = root.getAttribute('data-theme');
      if (!cur) {
        var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        cur = dark ? 'dark' : 'light';
      }
      var next = cur === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      themeBtn.textContent = next === 'dark' ? 'Light theme' : 'Dark theme';
    });
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-copy-text], [data-copy-bash], [data-copy-ps]') : null;
    if (btn) {
      ev.preventDefault();
      var shellSel = document.getElementById('cmd-shell');
      var shellMode = shellSel ? shellSel.value : 'bash';
      var text = '';
      if (shellMode === 'ps' && btn.hasAttribute('data-copy-ps')) {
        text = btn.getAttribute('data-copy-ps') || '';
      } else if (btn.hasAttribute('data-copy-bash')) {
        text = btn.getAttribute('data-copy-bash') || '';
      } else {
        text = btn.getAttribute('data-copy-text') || '';
      }
      copyText(text, btn);
    }
  });

  var copyRawBtn = document.getElementById('copy-raw-json');
  if (copyRawBtn) {
    copyRawBtn.addEventListener('click', function (ev) {
      ev.preventDefault();
      copyText(JSON.stringify(payload.raw, null, 2), copyRawBtn);
    });
  }

  // Compare view interactive controls.
  if (payload.kind === 'compare') {
    var arms = payload.arms || [];
    var leftSel = document.getElementById('cmp-left-select');
    var rightSel = document.getElementById('cmp-right-select');
    var modePlain = document.getElementById('cmp-mode-plain');
    var modeDiff = document.getElementById('cmp-mode-diff');
    var textContainer = document.getElementById('cmp-text-container');
    var sameBadge = document.getElementById('cmp-same-badge');
    var textMode = 'plain';

    function makeEl(tag, cls, text) {
      var el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text !== undefined && text !== null) el.textContent = String(text);
      return el;
    }

    function splitLines(s) {
      return s ? String(s).replace(/\\r\\n/g, '\\n').split('\\n') : [];
    }

    function computeDiff(aText, bText) {
      var a = splitLines(aText);
      var b = splitLines(bText);
      if (a.length * b.length > 250000) {
        var rows = [];
        var max = Math.max(a.length, b.length);
        for (var k = 0; k < max; k++) {
          var ha = k < a.length, hb = k < b.length;
          if (ha && hb && a[k] === b[k]) rows.push({ kind: 'ctx', ll: k + 1, rl: k + 1, lt: a[k], rt: b[k] });
          else rows.push({ kind: ha && hb ? 'chg' : ha ? 'del' : 'add', ll: ha ? k + 1 : '', rl: hb ? k + 1 : '', lt: ha ? a[k] : '', rt: hb ? b[k] : '' });
        }
        return { truncated: true, rows: rows };
      }
      var m = a.length, n = b.length, cols = n + 1;
      var dp = new Uint32Array((m + 1) * cols);
      for (var i = m - 1; i >= 0; i--) {
        for (var j = n - 1; j >= 0; j--) {
          if (a[i] === b[j]) dp[i * cols + j] = dp[(i + 1) * cols + j + 1] + 1;
          else dp[i * cols + j] = dp[(i + 1) * cols + j] >= dp[i * cols + j + 1] ? dp[(i + 1) * cols + j] : dp[i * cols + j + 1];
        }
      }
      var out = [];
      var x = 0, y = 0;
      while (x < m && y < n) {
        if (a[x] === b[y]) { out.push({ kind: 'ctx', ll: x + 1, rl: y + 1, lt: a[x], rt: b[y] }); x++; y++; }
        else if (dp[(x + 1) * cols + y] >= dp[x * cols + y + 1]) { out.push({ kind: 'del', ll: x + 1, rl: '', lt: a[x], rt: '' }); x++; }
        else { out.push({ kind: 'add', ll: '', rl: y + 1, lt: '', rt: b[y] }); y++; }
      }
      while (x < m) { out.push({ kind: 'del', ll: x + 1, rl: '', lt: a[x], rt: '' }); x++; }
      while (y < n) { out.push({ kind: 'add', ll: '', rl: y + 1, lt: '', rt: b[y] }); y++; }
      return { truncated: false, rows: out };
    }

    function renderTextCompare() {
      if (!leftSel || !rightSel || !textContainer) return;
      var lArm = arms[Number(leftSel.value)] || arms[0];
      var rArm = arms[Number(rightSel.value)] || arms[1] || arms[0];
      if (!lArm || !rArm) return;
      var same = (lArm.finalText || '') === (rArm.finalText || '');
      if (sameBadge) {
        sameBadge.textContent = same ? 'sameFinalText: yes' : 'sameFinalText: no';
        sameBadge.className = 'badge ' + (same ? 'ok' : 'warn');
      }
      textContainer.textContent = '';
      if (textMode === 'plain') {
        var grid = makeEl('div', 'split-grid');
        var lc = makeEl('div');
        lc.appendChild(makeEl('div', 'muted', lArm.name));
        lc.appendChild(makeEl('pre', 'pre-box', lArm.finalText || '(empty)'));
        var rc = makeEl('div');
        rc.appendChild(makeEl('div', 'muted', rArm.name));
        rc.appendChild(makeEl('pre', 'pre-box', rArm.finalText || '(empty)'));
        grid.appendChild(lc);
        grid.appendChild(rc);
        textContainer.appendChild(grid);
      } else {
        var res = computeDiff(lArm.finalText || '', rArm.finalText || '');
        if (res.truncated) {
          textContainer.appendChild(makeEl('div', 'banner warn', 'Text too large for full LCS diff; showing line-index alignment.'));
        }
        var box = makeEl('div', 'line-diff-grid');
        for (var r = 0; r < res.rows.length; r++) {
          var row = res.rows[r];
          var el = makeEl('div', 'line-diff-row');
          el.appendChild(makeEl('div', 'line-diff-cell ln', row.ll));
          el.appendChild(makeEl('div', 'line-diff-cell ' + (row.kind === 'del' ? 'del' : row.kind === 'chg' ? 'chg-l' : ''), row.lt));
          el.appendChild(makeEl('div', 'line-diff-cell ln', row.rl));
          el.appendChild(makeEl('div', 'line-diff-cell ' + (row.kind === 'add' ? 'add' : row.kind === 'chg' ? 'chg-r' : ''), row.rt));
          box.appendChild(el);
        }
        if (!res.rows.length) box.appendChild(makeEl('div', 'card-body muted', '(both empty)'));
        textContainer.appendChild(box);
      }
    }

    if (leftSel) leftSel.addEventListener('change', renderTextCompare);
    if (rightSel) rightSel.addEventListener('change', renderTextCompare);
    if (modePlain && modeDiff) {
      modePlain.addEventListener('click', function () {
        textMode = 'plain';
        modePlain.classList.add('active');
        modeDiff.classList.remove('active');
        renderTextCompare();
      });
      modeDiff.addEventListener('click', function () {
        textMode = 'diff';
        modeDiff.classList.add('active');
        modePlain.classList.remove('active');
        renderTextCompare();
      });
    }
    renderTextCompare();

    // Diff tabs
    var tabButtons = Array.prototype.slice.call(document.querySelectorAll('[data-diff-tab]'));
    var tabPanels = Array.prototype.slice.call(document.querySelectorAll('[data-diff-panel]'));
    tabButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-diff-tab');
        tabButtons.forEach(function (b) { b.classList.toggle('active', b === btn); });
        tabPanels.forEach(function (p) { p.classList.toggle('hidden', p.getAttribute('data-diff-panel') !== target); });
      });
    });
  }

  // Inspect / replay timeline filters.
  if (payload.kind === 'inspect' || payload.kind === 'replay') {
    var fSnap = document.getElementById('flt-snap');
    var fTool = document.getElementById('flt-tool');
    var fErr = document.getElementById('flt-err');
    var fSearch = document.getElementById('flt-search');
    var btnExpand = document.getElementById('btn-expand-all');
    var btnCollapse = document.getElementById('btn-collapse-all');
    var fStatus = document.getElementById('flt-status');

    function applyFilters() {
      var onlySnap = fSnap && fSnap.checked;
      var onlyTool = fTool && fTool.checked;
      var onlyErr = fErr && fErr.checked;
      var q = fSearch ? fSearch.value.trim().toLowerCase() : '';
      var visible = 0;
      var total = 0;
      document.querySelectorAll('.event-row').forEach(function (row) {
        total++;
        var isSnap = row.getAttribute('data-snap') === '1';
        var isTool = row.getAttribute('data-tool') === '1';
        var isErr = row.getAttribute('data-err') === '1';
        var hay = (row.getAttribute('data-search') || '').toLowerCase();
        var show = (!onlySnap || isSnap) && (!onlyTool || isTool) && (!onlyErr || isErr) && (!q || hay.indexOf(q) !== -1);
        row.classList.toggle('hidden', !show);
        if (show) visible++;
      });
      document.querySelectorAll('.step-block').forEach(function (step) {
        var hasVisible = step.querySelector('.event-row:not(.hidden)') !== null;
        step.classList.toggle('hidden', !hasVisible);
      });
      document.querySelectorAll('.turn-block').forEach(function (turn) {
        var hasVisible = turn.querySelector('.step-block:not(.hidden)') !== null;
        turn.classList.toggle('hidden', !hasVisible);
      });
      if (fStatus) fStatus.textContent = 'Showing ' + visible + ' / ' + total + ' events';
    }

    [fSnap, fTool, fErr].forEach(function (el) { if (el) el.addEventListener('change', applyFilters); });
    if (fSearch) fSearch.addEventListener('input', applyFilters);
    if (btnExpand) {
      btnExpand.addEventListener('click', function () {
        document.querySelectorAll('.turn-block, .step-block, .event-text').forEach(function (d) { d.open = true; });
      });
    }
    if (btnCollapse) {
      btnCollapse.addEventListener('click', function () {
        document.querySelectorAll('.event-text').forEach(function (d) { d.open = false; });
      });
    }
    applyFilters();
  }
})();
`

function renderBadge(label, tone = '') {
  return `<span class="badge ${escapeHtml(tone)}">${escapeHtml(label)}</span>`
}

function renderNotRestoredBanner(notRestored) {
  if (!Array.isArray(notRestored) || !notRestored.length) return ''
  const items = notRestored.map(x => `<code>${escapeHtml(x)}</code>`).join(', ')
  return `<div class="banner warn"><strong>Not restored by Git snapshots:</strong> ${items}</div>`
}

function renderKvGrid(entries) {
  const cells = entries.map(([label, value]) =>
    `<div><div class="kv-label">${escapeHtml(label)}</div><div class="kv-value">${escapeHtml(value ?? '—')}</div></div>`
  ).join('')
  return `<div class="kv-grid">${cells}</div>`
}

function renderDiffFiles(files, emptyLabel) {
  if (!files.length) return `<p class="muted">${escapeHtml(emptyLabel)}</p>`
  return files.map(file => {
    const statusTone = file.status === 'added' ? 'ok' : file.status === 'deleted' ? 'error' : file.status === 'binary' ? 'warn' : 'info'
    const stats = file.status === 'binary' ? 'binary' : `+${file.additions} -${file.deletions}`
    const rows = []
    for (const hunk of file.hunks) {
      if (hunk.header) {
        rows.push(`<tr class="diff-line-hunk"><td class="diff-ln"></td><td class="diff-ln"></td><td class="diff-sign"></td><td>${escapeHtml(hunk.header)}</td></tr>`)
      }
      for (const line of hunk.lines) {
        const cls = line.kind === 'add' ? 'diff-line-add'
          : line.kind === 'del' ? 'diff-line-del'
            : line.kind === 'meta' ? 'diff-line-meta' : ''
        const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : line.kind === 'meta' ? '' : ' '
        rows.push(
          `<tr class="${cls}">` +
          `<td class="diff-ln">${line.oldLine ?? ''}</td>` +
          `<td class="diff-ln">${line.newLine ?? ''}</td>` +
          `<td class="diff-sign">${escapeHtml(sign)}</td>` +
          `<td>${escapeHtml(line.text)}</td>` +
          `</tr>`
        )
      }
    }
    return [
      '<details class="diff-file" open>',
      `<summary><span>${escapeHtml(file.displayPath)} ${renderBadge(file.status, statusTone)}</span><span class="mono">${escapeHtml(stats)}</span></summary>`,
      `<div class="table-wrap"><table class="diff-table"><tbody>${rows.join('')}</tbody></table></div>`,
      '</details>'
    ].join('')
  }).join('')
}

function renderFileChips(files, cls = '') {
  if (!files.length) return ''
  return `<div class="file-chip-list">${files.map(f => `<span class="file-chip ${cls}">${escapeHtml(f)}</span>`).join('')}</div>`
}

function renderAgentDagHtml(graph, subagents, { title = 'Agent Execution DAG', collapsible = false, open = true } = {}) {
  const ordered = graph ? orderDagNodes(graph) : []
  const rowsData = ordered.length
    ? ordered
    : (Array.isArray(subagents?.items) ? subagents.items.map(node => ({ node, depth: Number.isFinite(node.depth) && node.depth >= 0 ? node.depth : 1, parentEdge: null })) : [])

  const badges = []
  if (subagents) {
    if (subagents.count !== null) badges.push(renderBadge(`subagents: ${subagents.count}`, 'info'))
    if (subagents.activations !== null) badges.push(renderBadge(`activations: ${subagents.activations}`, ''))
    if (subagents.maxDepth !== null) badges.push(renderBadge(`maxDepth: ${subagents.maxDepth}`, ''))
    if ((subagents.failed ?? 0) > 0) badges.push(renderBadge(`failed: ${subagents.failed}`, 'error'))
    if (subagents.accountingComplete === false) badges.push(renderBadge('incomplete accounting', 'warn'))
    if (subagents.concurrentWriters) badges.push(renderBadge('concurrentWriters', 'warn'))
  }

  const fmtNum = v => (v === null || v === undefined ? '<span class="na">N/A</span>' : escapeHtml(v))
  const fmtTreeSha = sha => sha ? `<span title="${escapeHtml(sha)}">${escapeHtml(sha.slice(0, 10))}</span>` : '<span class="muted">—</span>'
  const tbody = rowsData.length
    ? rowsData.map(({ node, depth, parentEdge }) => {
      const indent = depth > 0 ? `${'\u00a0\u00a0'.repeat(Math.min(depth - 1, 8))}└─ ` : ''
      const roleTone = node.role === 'root' ? 'info' : node.hasLog === false ? 'warn' : ''
      const roleLabel = node.role === 'root' ? 'root' : (node.hasLog === false ? 'ext' : 'sub')
      const pm = [node.provider, node.mode].filter(Boolean).join(' / ') || '—'
      const spawnParts = []
      if (parentEdge?.parentSeq !== null && parentEdge?.parentSeq !== undefined) spawnParts.push(`@${parentEdge.parentSeq}`)
      if (parentEdge?.runId) spawnParts.push(parentEdge.runId.slice(0, 8))
      if (parentEdge?.activationIndex !== null && parentEdge?.activationIndex !== undefined) spawnParts.push(`#${parentEdge.activationIndex}`)
      const spawnText = spawnParts.length ? spawnParts.join(' · ') : '—'
      const trees = (node.startTree || node.endTree)
        ? `${fmtTreeSha(node.startTree)} → ${fmtTreeSha(node.endTree)}`
        : '<span class="muted">—</span>'
      const nameExtra = node.name ? ` <span class="muted">${escapeHtml(node.name)}</span>` : ''
      const cwBadge = node.concurrentWriters ? ` ${renderBadge('cw', 'warn')}` : ''
      const tokCells = TOKEN_FIELDS.map(f => `<td class="num">${node.usage?.[f] === null || node.usage?.[f] === undefined ? '<span class="na">N/A</span>' : escapeHtml(formatToken(node.usage[f]))}</td>`).join('')
      return [
        '<tr>',
        `<td class="mono">${escapeHtml(indent)}${renderBadge(roleLabel, roleTone)} ${escapeHtml(node.id)}${nameExtra}${cwBadge}</td>`,
        `<td class="mono">${escapeHtml(pm)}</td>`,
        `<td>${renderBadge(node.status ?? 'unknown', node.statusTone)}</td>`,
        `<td class="mono">${escapeHtml(spawnText)}</td>`,
        `<td class="num">${fmtNum(node.steps)}</td>`,
        `<td class="num">${fmtNum(node.modelCalls)}</td>`,
        `<td class="num">${fmtNum(node.toolCalls)} / ${fmtNum(node.toolErrors)}</td>`,
        tokCells,
        `<td class="mono">${trees}</td>`,
        '</tr>'
      ].join('')
    }).join('')
    : `<tr><td colspan="${8 + TOKEN_FIELDS.length}" class="muted">No agent nodes recorded.</td></tr>`

  const tableHtml = `<div class="table-wrap"><table><thead><tr><th>Agent</th><th>Provider / Mode</th><th>Status</th><th>Spawn</th><th class="num">Steps</th><th class="num">Calls</th><th class="num">Tools / Err</th>${TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join('')}<th>Trees (start → end)</th></tr></thead><tbody>${tbody}</tbody></table></div>`
  const headerContent = `<span>${escapeHtml(title)}</span><span style="display:flex;flex-wrap:wrap;gap:6px">${badges.join('')}</span>`

  if (collapsible) {
    return `<details class="card raw-drawer"${open ? ' open' : ''}><summary style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">${headerContent}</summary>${tableHtml}</details>`
  }
  return `<section class="card"><div class="card-header">${headerContent}</div>${tableHtml}</section>`
}

function renderCompareHtml(artifact) {
  const d = artifact.data
  const sections = []

  // Metadata
  const timingStr = d.timing
    ? `fork ${formatMs(d.timing.forkMs)} · run ${formatMs(d.timing.runMs)} · diff ${formatMs(d.timing.diffMs)} · total ${formatMs(d.timing.totalMs)}`
    : '—'
  sections.push(
    '<section class="card">',
    '<div class="card-header"><span>Experiment Metadata</span></div>',
    '<div class="card-body">',
    renderKvGrid([
      ['Parent Session', d.parent],
      ['Cut-point', d.at !== null ? `seq ${d.at} (${d.boundary ?? 'unknown'})` : '—'],
      ['Turn / Step', `${d.turn ?? '—'} / ${d.step ?? '—'}`],
      ['Repeats', d.repeats ?? '1'],
      ['Baseline', d.baselineName],
      ['Timing', timingStr],
      ['Store', d.store],
      ['Out', d.out]
    ]),
    '</div></section>'
  )

  // Stability cards
  if (d.stability.length) {
    const cards = d.stability.map(s => [
      '<div class="stability-card">',
      `<div style="display:flex;justify-content:space-between;align-items:center"><strong class="mono">${escapeHtml(s.group)}</strong>${renderBadge(`${s.runs} runs`, 'info')}</div>`,
      `<div style="display:flex;flex-wrap:wrap;gap:6px">` +
      renderBadge(`status: ${s.allSameStatus ? 'same' : 'varies'}`, s.allSameStatus ? 'ok' : 'warn') +
      renderBadge(`finalText: ${s.allSameFinalText ? 'same' : 'varies'}`, s.allSameFinalText ? 'ok' : 'warn') +
      renderBadge(`workspace: ${s.allSameWorkspace ? 'same' : 'varies'}`, s.allSameWorkspace ? 'ok' : 'warn') +
      `</div></div>`
    ].join('')).join('')
    sections.push(
      '<section class="card">',
      '<div class="card-header"><span>Repeat Stability</span></div>',
      `<div class="card-body"><div class="stability-grid">${cards}</div></div></section>`
    )
  }

  // Arms metrics & deltas table
  const fmtDeltaTag = (dv, unit = '') => {
    if (dv === null || dv === undefined || !Number.isFinite(dv)) return '<span class="delta-tag">Δ N/A</span>'
    const cls = dv > 0 ? 'delta-pos' : dv < 0 ? 'delta-neg' : ''
    return `<span class="delta-tag ${cls}">${escapeHtml(formatSignedDelta(dv, { unit }))}</span>`
  }

  const rowsHtml = d.arms.map(arm => {
    const isBase = arm.name === d.baselineName
    const delta = arm.delta
    const nameHtml = `<strong>${escapeHtml(arm.name)}</strong>`
      + (isBase ? ` ${renderBadge('baseline', 'info')}` : '')
      + (arm.group ? `<div class="muted mono">${escapeHtml(arm.group)} #${escapeHtml(arm.repeat)}</div>` : '')
    const variantText = summarizeVariant(arm.variant)
    const patchHint = arm.variant?.patchSha256 ? `title="${escapeHtml(arm.variant.patchSha256)}"` : ''
    const tokenCells = TOKEN_FIELDS.map(field => {
      const val = arm.usage[field]
      const valHtml = val === null ? '<span class="na">N/A</span>' : escapeHtml(formatToken(val))
      const dHtml = delta ? fmtDeltaTag(delta.usageDelta[field]) : ''
      return `<td class="num">${valHtml}${dHtml}</td>`
    }).join('')
    const retries = arm.attemptsWithoutMessage ? `<div class="muted">${escapeHtml(arm.attemptsWithoutMessage)} retries</div>` : ''
    return [
      '<tr>',
      `<td>${nameHtml}</td>`,
      `<td>${renderBadge(arm.status ?? 'unknown', arm.statusTone)}</td>`,
      `<td><div class="variant-chip" ${patchHint}>${escapeHtml(variantText)}</div></td>`,
      `<td class="num">${escapeHtml(arm.steps ?? 'N/A')}${delta ? fmtDeltaTag(delta.stepsDelta) : ''}</td>`,
      `<td class="num">${escapeHtml(arm.modelCalls ?? 'N/A')}${delta ? fmtDeltaTag(delta.modelCallsDelta) : ''}${retries}</td>`,
      `<td class="num">${escapeHtml(arm.toolCalls ?? 'N/A')}${delta ? fmtDeltaTag(delta.toolCallsDelta) : ''} / ${escapeHtml(arm.toolErrors ?? 'N/A')}${delta ? fmtDeltaTag(delta.toolErrorsDelta) : ''}</td>`,
      `<td class="num">${escapeHtml(formatMs(arm.durationMs))}${delta ? fmtDeltaTag(delta.durationMsDelta, ' ms') : ''}</td>`,
      tokenCells,
      '</tr>'
    ].join('')
  }).join('')

  sections.push(
    '<section class="card">',
    '<div class="card-header"><span>Arms &amp; Metrics</span><span class="muted">Token columns kept strictly separate (reasoning is never summed into output).</span></div>',
    '<div class="table-wrap"><table><thead><tr>',
    '<th>Arm</th><th>Status</th><th>Variant</th><th class="num">Steps</th><th class="num">Model Calls</th><th class="num">Tools / Err</th><th class="num">Duration</th>',
    TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join(''),
    `</tr></thead><tbody>${rowsHtml}</tbody></table></div></section>`
  )

  const multiArms = d.arms.filter(isMultiAgentData)
  if (multiArms.length) {
    const fmtTreeCell = (val, dv) => {
      const base = val === null || val === undefined ? '<span class="na">N/A</span>' : escapeHtml(val)
      return `${base}${dv !== undefined ? fmtDeltaTag(dv) : ''}`
    }
    const treeRows = d.arms.map(arm => {
      const td = arm.delta?.treeDelta
      const t = arm.tree
      const isBase = arm.name === d.baselineName
      const nameHtml = `<strong>${escapeHtml(arm.name)}</strong>${isBase ? ` ${renderBadge('baseline', 'info')}` : ''}`
      const flags = [
        arm.subagents?.accountingComplete === false ? renderBadge('incomplete', 'warn') : '',
        arm.subagents?.concurrentWriters ? renderBadge('cw', 'warn') : '',
        arm.limitScope === 'tree' ? renderBadge('tree cap', 'warn') : ''
      ].filter(Boolean).join(' ')
      const tokCells = TOKEN_FIELDS.map(field => {
        const val = t?.usage?.[field]
        const base = val === null || val === undefined ? '<span class="na">N/A</span>' : escapeHtml(formatToken(val))
        const dHtml = td ? fmtDeltaTag(td.usageDelta[field]) : ''
        return `<td class="num">${base}${dHtml}</td>`
      }).join('')
      return [
        '<tr>',
        `<td>${nameHtml}${flags ? ` ${flags}` : ''}</td>`,
        `<td class="num">${fmtTreeCell(arm.subagents?.count, td?.subagentCountDelta)}</td>`,
        `<td class="num">${fmtTreeCell(t?.steps, td?.stepsDelta)}</td>`,
        `<td class="num">${fmtTreeCell(t?.modelCalls, td?.modelCallsDelta)}</td>`,
        `<td class="num">${fmtTreeCell(t?.toolCalls, td?.toolCallsDelta)} / ${fmtTreeCell(t?.toolErrors, td?.toolErrorsDelta)}</td>`,
        tokCells,
        '</tr>'
      ].join('')
    }).join('')
    sections.push(
      '<section class="card">',
      '<div class="card-header"><span>Full-Tree Metrics &amp; Deltas</span><span class="muted">Root + all descendants (null propagates on incomplete logs or retries).</span></div>',
      '<div class="table-wrap"><table><thead><tr>',
      '<th>Arm</th><th class="num">Subagents</th><th class="num">Tree Steps</th><th class="num">Tree Calls</th><th class="num">Tree Tools / Err</th>',
      TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join(''),
      `</tr></thead><tbody>${treeRows}</tbody></table></div></section>`
    )
    for (const arm of multiArms) {
      if (arm.graph || arm.subagents) {
        sections.push(renderAgentDagHtml(arm.graph, arm.subagents, {
          title: `Execution DAG: ${arm.name}`,
          collapsible: true,
          open: false
        }))
      }
    }
  }

  // Side-by-side finalText comparator
  const armOptionsLeft = d.arms.map((a, idx) => `<option value="${idx}"${a.name === d.baselineName ? ' selected' : ''}>${escapeHtml(a.name)}</option>`).join('')
  const defaultRight = d.arms.findIndex(a => a.name !== d.baselineName)
  const rightIdx = defaultRight >= 0 ? defaultRight : 0
  const armOptionsRight = d.arms.map((a, idx) => `<option value="${idx}"${idx === rightIdx ? ' selected' : ''}>${escapeHtml(a.name)}</option>`).join('')
  sections.push(
    '<section class="card">',
    '<div class="card-header">',
    '<span>Final Text Comparison</span>',
    '<div class="toolbar">',
    `<label>Left <select id="cmp-left-select">${armOptionsLeft}</select></label>`,
    `<label>Right <select id="cmp-right-select">${armOptionsRight}</select></label>`,
    '<span id="cmp-same-badge" class="badge"></span>',
    '<button type="button" id="cmp-mode-plain" class="active">Plain</button>',
    '<button type="button" id="cmp-mode-diff">Line diff</button>',
    '</div></div>',
    '<div class="card-body"><div id="cmp-text-container"></div></div></section>'
  )

  // Workspace & cross diffs
  const diffTabs = []
  const diffPanels = []
  d.arms.forEach((arm, idx) => {
    const key = `ws-${idx}`
    const active = idx === 0
    const wd = arm.workspaceDiff
    const badge = wd.patchTruncated ? ' [trunc]' : ''
    diffTabs.push(`<button type="button" data-diff-tab="${escapeHtml(key)}" class="${active ? 'active' : ''}">workspace: ${escapeHtml(arm.name)}${escapeHtml(badge)}</button>`)
    const banner = wd.patchTruncated ? '<div class="banner warn">This patch was truncated by <code>replay</code> (<code>patchTruncated: true</code>).</div>' : ''
    const stat = wd.stat ? `<pre class="pre-box" style="margin-top:8px">${escapeHtml(wd.stat)}</pre>` : ''
    const chips = [
      renderFileChips(wd.addedFiles, 'add'),
      renderFileChips(wd.changedFiles, ''),
      renderFileChips(wd.deletedFiles, 'del')
    ].join('')
    diffPanels.push(
      `<div data-diff-panel="${escapeHtml(key)}" class="${active ? '' : 'hidden'}">`,
      banner,
      chips,
      stat,
      renderDiffFiles(wd.parsedFiles, 'No workspace changes relative to checkpoint snapshot.'),
      '</div>'
    )
  })
  d.deltas.forEach((delta, idx) => {
    const key = `cross-${idx}`
    const badge = delta.crossDiffTruncated ? ' [trunc]' : ''
    diffTabs.push(`<button type="button" data-diff-tab="${escapeHtml(key)}">cross: ${escapeHtml(delta.name)} vs ${escapeHtml(d.baselineName)}${escapeHtml(badge)}</button>`)
    const banner = delta.crossDiffTruncated ? '<div class="banner warn">This cross-arm diff was truncated (<code>crossDiffTruncated: true</code>).</div>' : ''
    const meta = [
      renderBadge(`sameWorkspace: ${delta.sameWorkspace ? 'yes' : 'no'}`, delta.sameWorkspace ? 'ok' : 'warn'),
      delta.filesDifferent.length ? `<span class="muted">${escapeHtml(delta.filesDifferent.length)} file(s) different</span>` : ''
    ].join(' ')
    const lists = [
      delta.changedFilesOnlyInBaseline.length ? `<div class="muted" style="margin-top:6px">Only in baseline: ${renderFileChips(delta.changedFilesOnlyInBaseline)}</div>` : '',
      delta.changedFilesOnlyInVariant.length ? `<div class="muted" style="margin-top:6px">Only in variant: ${renderFileChips(delta.changedFilesOnlyInVariant, 'add')}</div>` : '',
      delta.changedFilesInBoth.length ? `<div class="muted" style="margin-top:6px">In both: ${renderFileChips(delta.changedFilesInBoth)}</div>` : '',
      delta.filesDifferent.length ? `<div class="muted" style="margin-top:6px">Different final content: ${renderFileChips(delta.filesDifferent, 'del')}</div>` : ''
    ].join('')
    diffPanels.push(
      `<div data-diff-panel="${escapeHtml(key)}" class="hidden">`,
      banner,
      `<div>${meta}</div>`,
      lists,
      renderDiffFiles(delta.parsedCrossDiffFiles, 'Workspaces are identical.'),
      '</div>'
    )
  })

  sections.push(
    '<section class="card">',
    `<div class="card-header"><span>Diff Viewer</span><div class="tabs">${diffTabs.join('')}</div></div>`,
    `<div class="card-body">${diffPanels.join('')}</div></section>`
  )

  return sections.join('\n')
}

function renderTraceHtml(artifact) {
  const d = artifact.data
  const sections = []
  const rangeLabel = d.isReplay ? `${d.from}..${d.at ?? d.from}` : `0..${d.at ?? 0}`

  sections.push(
    '<section class="card">',
    '<div class="card-header"><span>Trace Summary</span></div>',
    '<div class="card-body">',
    renderKvGrid([
      ['Session ID', d.id],
      ['Total Persisted', d.count],
      ['Window Range', rangeLabel],
      ['Unit / Returned', d.isReplay ? `${d.unit} · ${d.returned} / ${d.requested ?? '—'} (eventsRead: ${d.eventsRead})` : `event · ${d.events.length}`],
      ['Snapshots', d.snapshotsCount],
      ['Tool Calls / Errors', `${d.toolCallsCount} / ${d.toolErrorsCount}`],
      ['Store', d.store]
    ]),
    '</div></section>'
  )

  if (d.partial) {
    sections.push('<div class="banner warn"><strong>Partial window:</strong> Fewer items were returned than requested (<code>partial: true</code>).</div>')
  }
  if (!d.hasAnyText && d.textEligibleCount > 0) {
    sections.push('<div class="banner info">Visible message and tool text was not exported. Re-run with <code>--text</code> to inspect content.</div>')
  }

  if (d.graph || d.subagents) {
    sections.push(renderAgentDagHtml(d.graph, d.subagents, { title: 'Agent Execution Tree (Offline)' }))
  }

  sections.push(
    '<section class="card"><div class="card-header"><span>Filters</span><span id="flt-status" class="muted mono"></span></div>',
    '<div class="card-body"><div class="toolbar">',
    '<label><input type="checkbox" id="flt-snap"> Snapshots only</label>',
    '<label><input type="checkbox" id="flt-tool"> Tools only</label>',
    '<label><input type="checkbox" id="flt-err"> Errors only</label>',
    '<input type="search" id="flt-search" placeholder="Search type, tool, or text…">',
    '<label>Shell <select id="cmd-shell"><option value="bash">Bash</option><option value="ps">PowerShell</option></select></label>',
    '<button type="button" id="btn-expand-all">Expand all</button>',
    '<button type="button" id="btn-collapse-all">Collapse text</button>',
    '</div></div></section>'
  )

  const turnsHtml = d.turns.map(turn => {
    const stepsHtml = turn.steps.map(step => {
      const evHtml = step.events.map(ev => {
        const isSnap = ev.hasSnapshot === true
        const isTool = ev.type === 'tool/call' || ev.type === 'tool/result'
        const isFailed = ev.type === 'tool/result' && ev.failed === true
        const hasText = Object.hasOwn(ev, 'text') && typeof ev.text === 'string'
        const textEligible = ev.type === 'user/message' || ev.type === 'assistant/message' || ev.type === 'tool/result'
        const searchText = [ev.seq, ev.type, ev.tool, ev.reason, ev.text].filter(Boolean).join(' ')
        const rowCls = `event-row${isSnap ? ' is-snap' : ''}${isFailed ? ' is-failed' : ''}`
        const badges = []
        if (ev.tool) badges.push(renderBadge(ev.tool, 'info'))
        if (isFailed) badges.push(renderBadge('FAILED', 'error'))
        else if (ev.type === 'tool/result' && ev.failed === false) badges.push(renderBadge('ok', 'ok'))
        if (ev.reason) badges.push(renderBadge(`reason: ${ev.reason}`, ''))
        if (isSnap) {
          badges.push(renderBadge(`Snapshot · seq ${ev.seq}`, 'snap'))
          if (d.id) {
            const cmds = buildReplayCommands(d.id, ev.seq, { store: d.store })
            badges.push(`<button type="button" class="small-btn" data-copy-text="${escapeHtml(cmds.run)}" data-copy-bash="${escapeHtml(cmds.run)}" data-copy-ps="${escapeHtml(cmds.powershell.run)}">Copy run cmd</button>`)
            badges.push(`<button type="button" class="small-btn" data-copy-text="${escapeHtml(cmds.compare)}" data-copy-bash="${escapeHtml(cmds.compare)}" data-copy-ps="${escapeHtml(cmds.powershell.compare)}">Copy compare cmd</button>`)
          }
        } else if (ev.hasSnapshot === false) {
          badges.push('<span class="muted">no snapshot</span>')
        }

        let bodyHtml = ''
        if (hasText) {
          bodyHtml = `<details class="event-text"${isFailed ? ' open' : ''}><summary>${isFailed ? 'Tool error output' : 'Text content'} (${escapeHtml(ev.text.length)} chars)</summary><pre class="pre-box" style="margin-top:6px">${escapeHtml(ev.text)}</pre></details>`
        } else if (textEligible) {
          bodyHtml = '<div class="muted" style="margin-top:4px">Text not exported — use <code>--text</code> to include.</div>'
        }

        return [
          `<div class="${rowCls}" data-snap="${isSnap ? '1' : '0'}" data-tool="${isTool ? '1' : '0'}" data-err="${isFailed ? '1' : '0'}" data-search="${escapeHtml(searchText)}">`,
          `<div class="seq-gutter">#${escapeHtml(ev.seq)}</div>`,
          `<div><div class="event-head"><span class="event-type">${escapeHtml(ev.type)}</span>${badges.join('')}</div>${bodyHtml}</div>`,
          '</div>'
        ].join('')
      }).join('')

      const stepBadges = [
        step.snapshotsCount ? renderBadge(`${step.snapshotsCount} snap`, 'snap') : '',
        step.toolErrorsCount ? renderBadge(`${step.toolErrorsCount} err`, 'error') : ''
      ].join(' ')
      return `<details class="step-block" open><summary>${escapeHtml(step.label)} ${stepBadges}</summary>${evHtml}</details>`
    }).join('')

    const turnBadges = [
      turn.reason ? renderBadge(turn.reason, turn.reason === 'completed' ? 'ok' : 'neutral') : '',
      turn.snapshotsCount ? renderBadge(`${turn.snapshotsCount} snap`, 'snap') : '',
      turn.toolErrorsCount ? renderBadge(`${turn.toolErrorsCount} err`, 'error') : ''
    ].join(' ')
    return `<details class="turn-block" open><summary><span>${escapeHtml(turn.label)}</span><span>${turnBadges}</span></summary><div class="turn-body">${stepsHtml}</div></details>`
  }).join('')

  sections.push(turnsHtml || '<div class="card"><div class="card-body muted">No events in this window.</div></div>')
  return sections.join('\n')
}

function renderRunHtml(artifact) {
  const d = artifact.data
  const timingStr = d.timing ? `fork ${formatMs(d.timing.forkMs)} · run ${formatMs(d.timing.runMs)} · total ${formatMs(d.timing.totalMs)}` : '—'
  const tokenCells = usage => TOKEN_FIELDS.map(f => {
    const v = usage?.[f]
    return `<td class="num">${v === null || v === undefined ? '<span class="na">N/A</span>' : escapeHtml(formatToken(v))}</td>`
  }).join('')
  const isMulti = isMultiAgentData(d)
  const kvEntries = [
    ['Child Session', d.id],
    ['Parent Session', d.parent],
    ['Status / Reason', `${d.status} / ${d.reason ?? '—'}`],
    ['Cut-point', `seq ${d.at ?? '—'} (${d.boundary ?? '—'}) · turn ${d.turn ?? '—'} step ${d.step ?? '—'}`],
    ['Inherited Events', d.inherited],
    ['Replay Mode', d.replay],
    ['Variant', summarizeVariant(d.variant)],
    ['Model', formatModel(d.model)],
    ['Steps / Max Steps', `${d.steps ?? '—'} / ${d.maxSteps ?? '—'}`],
    ...(d.maxTreeSteps != null || d.limitScope
      ? [['Max Tree Steps / Limit Scope', `${d.maxTreeSteps ?? '—'} / ${d.limitScope ?? '—'}`]]
      : []),
    ...(d.sourceOrigin
      ? [['Source Origin', `${d.sourceOrigin}${d.sourceParent ? ` (parent: ${d.sourceParent})` : ''}${d.sourceDepth != null ? ` · depth ${d.sourceDepth}` : ''}`]]
      : []),
    ['Model Calls (retries)', `${d.modelCalls ?? '—'} (${d.attemptsWithoutMessage ?? 0})`],
    ['Tool Calls / Errors', `${d.toolCalls ?? '—'} / ${d.toolErrors ?? '—'}`],
    ...(isMulti && d.tree
      ? [['Full-Tree Steps / Calls / Tools (Err)', `${d.tree.steps ?? 'N/A'} / ${d.tree.modelCalls ?? 'N/A'} / ${d.tree.toolCalls ?? 'N/A'} (${d.tree.toolErrors ?? 'N/A'})`]]
      : []),
    ['Duration (DSH)', formatMs(d.durationMs)],
    ['Timing (wall-clock)', timingStr],
    ['Validity / Scope', `${d.validity ?? '—'} / ${d.scope ?? '—'}`],
    ['CWD', d.cwd],
    ['Store', d.store]
  ]
  const usageRows = isMulti && d.tree
    ? `<tr><td class="mono"><strong>Root</strong></td>${tokenCells(d.usage)}</tr>` +
      `<tr><td class="mono"><strong>Full-Tree</strong></td>${tokenCells(d.tree.usage)}</tr>`
    : `<tr>${tokenCells(d.usage)}</tr>`
  const usageHead = isMulti && d.tree
    ? `<th>Scope</th>${TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join('')}`
    : TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join('')

  return [
    '<section class="card"><div class="card-header"><span>Branch Run Summary</span></div><div class="card-body">',
    renderKvGrid(kvEntries),
    '</div></section>',
    '<section class="card"><div class="card-header"><span>Token Usage</span><span class="muted">Independent fields (reasoning is never summed into output).</span></div>',
    `<div class="table-wrap"><table><thead><tr>${usageHead}</tr></thead><tbody>${usageRows}</tbody></table></div></section>`,
    isMulti && (d.graph || d.subagents) ? renderAgentDagHtml(d.graph, d.subagents) : '',
    d.error ? `<div class="banner error"><strong>Error:</strong> ${escapeHtml(d.error)}</div>` : '',
    `<section class="card"><div class="card-header"><span>Final Text</span></div><div class="card-body"><pre class="pre-box">${escapeHtml(d.finalText || '(empty)')}</pre></div></section>`
  ].join('\n')
}

function renderRecordHtml(artifact) {
  const d = artifact.data
  const hasMissingId = d.missingCheckpoints.some(m => m?.id)
  const missingHtml = d.missingCheckpoints.length
    ? [
      '<section class="card"><div class="card-header"><span>Missing Checkpoints</span>' + renderBadge(`${d.missingCheckpoints.length} failed`, 'error') + '</div>',
      `<div class="table-wrap"><table><thead><tr>${hasMissingId ? '<th>session</th>' : ''}<th class="num">seq</th><th>error</th></tr></thead><tbody>`,
      d.missingCheckpoints.map(m => `<tr>${hasMissingId ? `<td class="mono">${escapeHtml(m.id ?? d.id ?? '—')}</td>` : ''}<td class="num">${escapeHtml(m.seq)}</td><td class="mono">${escapeHtml(m.error)}</td></tr>`).join(''),
      '</tbody></table></div></section>'
    ].join('')
    : ''

  const cpRows = d.checkpoints.length
    ? d.checkpoints.map(c =>
      `<tr><td class="num">${escapeHtml(c.seq)}</td><td class="mono">${escapeHtml(c.type)}</td><td class="num">${escapeHtml(c.turn)}</td><td class="num">${escapeHtml(c.step)}</td>` +
      `<td class="mono" title="${escapeHtml(c.commit ?? '')}">${escapeHtml(c.commit ? String(c.commit).slice(0, 10) : '—')}</td>` +
      `<td class="num">${escapeHtml(c.untracked ?? '—')}</td><td class="num">${escapeHtml(c.ignored ?? '—')}</td><td class="mono">${escapeHtml(c.scope ?? '—')}</td></tr>`
    ).join('')
    : '<tr><td colspan="8" class="muted">No checkpoints recorded.</td></tr>'

  const subCpList = Array.isArray(d.subagentCheckpoints) ? d.subagentCheckpoints : []
  const subCpHtml = subCpList.length
    ? [
      '<section class="card"><div class="card-header"><span>Subagent Start Checkpoints</span>' +
      '<div class="toolbar"><label>Shell <select id="cmd-shell"><option value="bash">Bash</option><option value="ps">PowerShell</option></select></label></div></div>',
      '<div class="table-wrap"><table><thead><tr><th>id</th><th>parentSession</th><th class="num">depth</th><th class="num">seq</th><th class="num">turn / step</th><th>commit</th><th>scope</th><th>actions</th></tr></thead><tbody>',
      subCpList.map(c => {
        const cmds = buildReplayCommands(c.id, c.seq, { store: d.store })
        const actions = `<button type="button" class="small-btn" data-copy-text="${escapeHtml(cmds.run)}" data-copy-bash="${escapeHtml(cmds.run)}" data-copy-ps="${escapeHtml(cmds.powershell.run)}">Copy run cmd</button> ` +
          `<button type="button" class="small-btn" data-copy-text="${escapeHtml(cmds.compare)}" data-copy-bash="${escapeHtml(cmds.compare)}" data-copy-ps="${escapeHtml(cmds.powershell.compare)}">Copy compare cmd</button>`
        return `<tr><td class="mono">${escapeHtml(c.id)}</td><td class="mono">${escapeHtml(c.parentSession ?? '—')}</td><td class="num">${escapeHtml(c.depth ?? '—')}</td>` +
          `<td class="num">${escapeHtml(c.seq)}</td><td class="num">${escapeHtml(c.turn ?? '—')} / ${escapeHtml(c.step ?? '—')}</td>` +
          `<td class="mono" title="${escapeHtml(c.commit ?? '')}">${escapeHtml(c.commit ? String(c.commit).slice(0, 10) : '—')}</td>` +
          `<td class="mono">${escapeHtml(c.scope ?? '—')}</td><td>${actions}</td></tr>`
      }).join(''),
      '</tbody></table></div></section>'
    ].join('')
    : ''

  return [
    '<section class="card"><div class="card-header"><span>Recording Summary</span></div><div class="card-body">',
    renderKvGrid([
      ['Session ID', d.id],
      ...(d.task ? [['Task', d.task]] : []),
      ['Status / Reason', `${d.status} / ${d.reason ?? '—'}`],
      ['Root', d.root],
      ['Store', d.store],
      ['Total Timing', d.timing ? formatMs(d.timing.totalMs) : '—']
    ]),
    '</div></section>',
    missingHtml,
    '<section class="card"><div class="card-header"><span>Checkpoints</span></div>',
    `<div class="table-wrap"><table><thead><tr><th class="num">seq</th><th>type</th><th class="num">turn</th><th class="num">step</th><th>commit</th><th class="num">untracked</th><th class="num">ignored</th><th>scope</th></tr></thead><tbody>${cpRows}</tbody></table></div></section>`,
    subCpHtml,
    `<section class="card"><div class="card-header"><span>Final Text</span></div><div class="card-body"><pre class="pre-box">${escapeHtml(d.finalText || '(empty)')}</pre></div></section>`
  ].join('\n')
}

function renderForkHtml(artifact) {
  const d = artifact.data
  return [
    '<section class="card"><div class="card-header"><span>Fork Summary</span></div><div class="card-body">',
    renderKvGrid([
      ['Child Session', d.id],
      ['Parent Session', d.parent],
      ['Status', d.status],
      ['Cut-point', `seq ${d.at ?? '—'} (${d.boundary ?? '—'}) · turn ${d.turn ?? '—'} step ${d.step ?? '—'}`],
      ['Inherited Events', d.inherited],
      ['Model Calls', d.modelCalls ?? 0],
      ['Snapshot', d.snapshot ? `${d.snapshot.commit?.slice(0, 10) ?? '—'} (${d.snapshot.scope ?? '—'})` : '—'],
      ['CWD', d.cwd],
      ['Store', d.store]
    ]),
    '</div></section>'
  ].join('\n')
}

function renderRecorderHtml(artifact) {
  const d = artifact.data
  return [
    '<section class="card"><div class="card-header"><span>Recorder Patch Configuration</span></div><div class="card-body">',
    renderKvGrid([
      ['Patch File', d.patch],
      ['Store', d.store],
      ['Root', d.root]
    ]),
    '</div></section>'
  ].join('\n')
}

function renderEvalVerdictBanner(verdict) {
  const tone = verdict.tone === 'ok' ? 'ok' : verdict.tone === 'error' ? 'error' : 'warn'
  const scoreHtml = verdict.score === null
    ? '<span class="na">N/A</span>'
    : `<strong>${escapeHtml(verdict.score)}</strong>`
  const explainHtml = verdict.explain
    ? `<div style="margin-top:4px">${escapeHtml(verdict.explain)}</div>`
    : ''
  const cls = tone === 'ok' ? 'banner' : `banner ${tone}`
  const style = tone === 'ok' ? ' style="background:var(--ok-bg);color:var(--ok);border-color:color-mix(in srgb,var(--ok) 35%,transparent)"' : ''
  return `<div class="${cls}"${style}><strong>Verdict:</strong> ${renderBadge(verdict.status, verdict.tone)} &nbsp; <strong>Score:</strong> ${scoreHtml}${explainHtml}</div>`
}

function winnerTone(winner) {
  switch (winner) {
    case 'treatment': return 'ok'
    case 'baseline': return 'info'
    case 'tie': return 'warn'
    default: return 'neutral'
  }
}

function renderEvalEvaluatorsTable(evaluators) {
  if (!evaluators.length) return '<p class="muted">No evaluators.</p>'
  const hasWinner = evaluators.some(ev => ev.winner !== null && ev.winner !== undefined)
  const rows = evaluators.map(ev => {
    const scoreHtml = ev.verdict.score === null ? '<span class="na">N/A</span>' : escapeHtml(ev.verdict.score)
    const winnerCell = hasWinner
      ? `<td>${ev.winner ? renderBadge(ev.winner, winnerTone(ev.winner)) : '<span class="muted">—</span>'}</td>`
      : ''
    let evBlock = ''
    if (ev.evidence && Object.keys(ev.evidence).length) {
      const parts = []
      if (typeof ev.evidence.stdoutTail === 'string' && ev.evidence.stdoutTail) {
        parts.push(`<div class="muted" style="margin-top:6px">stdoutTail</div><pre class="pre-box">${escapeHtml(ev.evidence.stdoutTail)}</pre>`)
      }
      if (typeof ev.evidence.stderrTail === 'string' && ev.evidence.stderrTail) {
        parts.push(`<div class="muted" style="margin-top:6px">stderrTail</div><pre class="pre-box">${escapeHtml(ev.evidence.stderrTail)}</pre>`)
      }
      parts.push(`<pre class="pre-box" style="margin-top:6px">${escapeHtml(JSON.stringify(ev.evidence, null, 2))}</pre>`)
      evBlock = `<details class="event-text"><summary>Evidence</summary>${parts.join('')}</details>`
    }
    return [
      '<tr>',
      `<td class="mono"><strong>${escapeHtml(ev.id)}</strong></td>`,
      `<td>${renderBadge(ev.type, 'info')}</td>`,
      `<td>${ev.required ? renderBadge('required', 'warn') : '<span class="muted">advisory</span>'}</td>`,
      `<td>${renderBadge(ev.verdict.status, ev.verdict.tone)}</td>`,
      winnerCell,
      `<td class="num">${scoreHtml}</td>`,
      `<td class="num">${escapeHtml(formatMs(ev.durationMs))}</td>`,
      `<td>${escapeHtml(ev.verdict.explain)}${evBlock}</td>`,
      '</tr>'
    ].join('')
  }).join('')
  const winnerHead = hasWinner ? '<th>Winner</th>' : ''
  return `<div class="table-wrap"><table><thead><tr><th>Evaluator</th><th>Type</th><th>Gate</th><th>Status</th>${winnerHead}<th class="num">Score</th><th class="num">Duration</th><th>Explain &amp; Evidence</th></tr></thead><tbody>${rows}</tbody></table></div>`
}

function renderEvalValidateHtml(artifact) {
  const d = artifact.data
  const rows = d.evaluators.length
    ? d.evaluators.map(e =>
      `<tr><td class="mono">${escapeHtml(e.id)}</td><td>${renderBadge(e.type, 'info')}</td><td>${e.required ? renderBadge('required', 'warn') : '<span class="muted">advisory</span>'}</td><td class="mono">${escapeHtml(e.scope ?? '—')}</td></tr>`
    ).join('')
    : '<tr><td colspan="4" class="muted">No evaluators.</td></tr>'
  return [
    '<section class="card"><div class="card-header"><span>Evaluation Spec Validation</span></div><div class="card-body">',
    renderKvGrid([
      ['Task', d.task],
      ['Valid', d.valid ? 'true' : 'false'],
      ['Evaluator Count', d.evaluatorCount],
      ['Spec Hash', d.provenance?.specHash],
      ['Spec Path', d.provenance?.specPath]
    ]),
    '</div></section>',
    '<section class="card"><div class="card-header"><span>Evaluators</span></div>',
    `<div class="table-wrap"><table><thead><tr><th>ID</th><th>Type</th><th>Gate</th><th>Scope</th></tr></thead><tbody>${rows}</tbody></table></div></section>`
  ].join('\n')
}

function renderEvalEvaluateHtml(artifact) {
  const d = artifact.data
  return [
    renderEvalVerdictBanner(d.verdict),
    '<section class="card"><div class="card-header"><span>Evaluation Provenance</span></div><div class="card-body">',
    renderKvGrid([
      ['Task', d.task],
      ['Result ID', d.provenance?.resultId],
      ['Result Status', d.provenance?.resultStatus],
      ['Duration', formatMs(d.provenance?.durationMs)],
      ['Spec Hash', d.provenance?.specHash],
      ['Spec Path', d.provenance?.specPath]
    ]),
    '</div></section>',
    '<section class="card"><div class="card-header"><span>Evaluators</span></div>',
    renderEvalEvaluatorsTable(d.evaluators),
    '</section>'
  ].join('\n')
}

function renderEvalCompareHtml(artifact) {
  const d = artifact.data
  const sections = [
    renderEvalVerdictBanner(d.verdict),
    '<section class="card"><div class="card-header"><span>Eval Comparison Metadata</span></div><div class="card-body">',
    renderKvGrid([
      ['Task', d.task],
      ['Baseline', d.baseline],
      ['Parent Session', d.provenance?.parent],
      ['Arm Count', d.provenance?.armCount ?? d.arms.length],
      ['Duration', formatMs(d.provenance?.durationMs)],
      ['Spec Hash', d.provenance?.specHash],
      ['Spec Path', d.provenance?.specPath]
    ]),
    '</div></section>'
  ]

  const armRows = d.arms.map(arm => {
    const isBase = arm.name === d.baseline
    const scoreHtml = arm.verdict.score === null ? '<span class="na">N/A</span>' : escapeHtml(arm.verdict.score)
    return [
      '<tr>',
      `<td><strong>${escapeHtml(arm.name)}</strong>${isBase ? ` ${renderBadge('baseline', 'info')}` : ''}</td>`,
      `<td class="mono">${escapeHtml(arm.resultId ?? '—')}</td>`,
      `<td>${escapeHtml(arm.resultStatus ?? '—')}</td>`,
      `<td>${renderBadge(arm.verdict.status, arm.verdict.tone)}</td>`,
      `<td class="num">${scoreHtml}</td>`,
      `<td>${escapeHtml(arm.verdict.explain)}</td>`,
      '</tr>'
    ].join('')
  }).join('')
  sections.push(
    '<section class="card"><div class="card-header"><span>Arms Verdicts</span></div>',
    `<div class="table-wrap"><table><thead><tr><th>Arm</th><th>Result ID</th><th>Result Status</th><th>Verdict</th><th class="num">Score</th><th>Explain</th></tr></thead><tbody>${armRows}</tbody></table></div></section>`
  )

  if (d.comparisons.length) {
    const cmpRows = d.comparisons.map(cmp => {
      const sv = cmp.singleVerdict ? renderBadge(cmp.singleVerdict.status, cmp.singleVerdict.tone) : '<span class="muted">—</span>'
      const pv = cmp.pairwiseVerdict ? renderBadge(cmp.pairwiseVerdict.status, cmp.pairwiseVerdict.tone) : '<span class="muted">—</span>'
      const av = cmp.admissionVerdict ? renderBadge(cmp.admissionVerdict.status, cmp.admissionVerdict.tone) : '<span class="muted">—</span>'
      const gc = cmp.gateChange ? renderBadge(cmp.gateChange, cmp.gateChangeTone) : '<span class="muted">—</span>'
      const pr = cmp.pareto ? renderBadge(cmp.pareto.relation, cmp.pareto.tone) : '<span class="muted">—</span>'
      const opr = cmp.pareto?.observedRelation ? renderBadge(cmp.pareto.observedRelation, cmp.pareto.observedTone) : '<span class="muted">—</span>'
      return `<tr><td><strong>${escapeHtml(cmp.name)}</strong></td><td>${sv}</td><td>${pv}</td><td>${av}</td><td>${gc}</td><td>${pr}</td><td>${opr}</td></tr>`
    }).join('')
    sections.push(
      '<section class="card"><div class="card-header"><span>Treatment Comparisons</span></div>',
      `<div class="table-wrap"><table><thead><tr><th>Treatment</th><th>Single</th><th>Pairwise</th><th>Admission</th><th>Gate Change</th><th>Pareto</th><th>Observed</th></tr></thead><tbody>${cmpRows}</tbody></table></div></section>`
    )

    const fmtDeltaCell = (val, unit = '') => {
      if (val === null || val === undefined || !Number.isFinite(val)) return '<td class="num"><span class="na">N/A</span></td>'
      const cls = val > 0 ? 'delta-pos' : val < 0 ? 'delta-neg' : ''
      return `<td class="num"><span class="${cls}">${escapeHtml(formatSignedDelta(val, { unit }))}</span></td>`
    }
    const rdRows = d.comparisons.map(cmp => {
      const rd = cmp.resourceDeltas
      return [
        '<tr>',
        `<td><strong>${escapeHtml(cmp.name)}</strong></td>`,
        fmtDeltaCell(rd.steps),
        fmtDeltaCell(rd.modelCalls),
        fmtDeltaCell(rd.toolCalls),
        fmtDeltaCell(rd.toolErrors),
        fmtDeltaCell(rd.durationMs, ' ms'),
        ...TOKEN_FIELDS.map(f => fmtDeltaCell(rd.usage[f])),
        '</tr>'
      ].join('')
    }).join('')
    sections.push(
      '<section class="card"><div class="card-header"><span>Resource Deltas (treatment - baseline)</span><span class="muted">Token columns kept strictly separate (reasoning is never summed into output).</span></div>',
      `<div class="table-wrap"><table><thead><tr><th>Treatment</th><th class="num">Steps</th><th class="num">Model Calls</th><th class="num">Tool Calls</th><th class="num">Tool Err</th><th class="num">Duration</th>${TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join('')}</tr></thead><tbody>${rdRows}</tbody></table></div></section>`
    )

    if (d.comparisons.some(cmp => cmp.resourceDeltas.tree || cmp.resourceDeltas.subagentCount !== null)) {
      const trdRows = d.comparisons.map(cmp => {
        const rd = cmp.resourceDeltas
        const tr = rd.tree
        return [
          '<tr>',
          `<td><strong>${escapeHtml(cmp.name)}</strong></td>`,
          fmtDeltaCell(rd.subagentCount),
          fmtDeltaCell(tr?.steps),
          fmtDeltaCell(tr?.modelCalls),
          fmtDeltaCell(tr?.toolCalls),
          fmtDeltaCell(tr?.toolErrors),
          ...TOKEN_FIELDS.map(f => fmtDeltaCell(tr?.usage?.[f])),
          '</tr>'
        ].join('')
      }).join('')
      sections.push(
        '<section class="card"><div class="card-header"><span>Full-Tree Resource Deltas (treatment - baseline)</span><span class="muted">Root + all descendants (N/A on incomplete logs or retries).</span></div>',
        `<div class="table-wrap"><table><thead><tr><th>Treatment</th><th class="num">Subagents</th><th class="num">Tree Steps</th><th class="num">Tree Calls</th><th class="num">Tree Tool Calls</th><th class="num">Tree Tool Err</th>${TOKEN_FIELDS.map(f => `<th class="num">${escapeHtml(TOKEN_LABELS[f])}</th>`).join('')}</tr></thead><tbody>${trdRows}</tbody></table></div></section>`
      )
    }

    for (const cmp of d.comparisons) {
      if (cmp.pairwise.length) {
        sections.push(
          `<details class="card raw-drawer" open><summary>Pairwise Evaluators: ${escapeHtml(cmp.name)}</summary>`,
          renderEvalEvaluatorsTable(cmp.pairwise),
          '</details>'
        )
      }
    }
  }

  for (const arm of d.arms) {
    if (arm.evaluators.length) {
      sections.push(
        `<details class="card raw-drawer"><summary>Evaluators: ${escapeHtml(arm.name)} (${escapeHtml(arm.evaluators.length)})</summary>`,
        renderEvalEvaluatorsTable(arm.evaluators),
        '</details>'
      )
    }
  }

  return sections.join('\n')
}

function formatRate(val) {
  return Number.isFinite(val) ? `${(val * 100).toFixed(1)}%` : null
}

function formatWilson(w) {
  if (!w || !Number.isFinite(w.low) || !Number.isFinite(w.high)) return null
  return `[${(w.low * 100).toFixed(1)}%, ${(w.high * 100).toFixed(1)}%]`
}

function formatStat(val) {
  if (!Number.isFinite(val)) return null
  if (Math.abs(val) >= 100 || Number.isInteger(val)) return String(Math.round(val * 100) / 100)
  return val.toFixed(3).replace(/\.?0+$/, '')
}

function formatPValue(p) {
  if (!Number.isFinite(p)) return null
  return p < 0.0001 ? p.toExponential(2) : p.toFixed(4)
}

function renderNumericSummaryTable(label, seriesObj) {
  const entries = seriesObj && typeof seriesObj === 'object' ? Object.entries(seriesObj) : []
  if (!entries.length) return ''
  const statCell = val => {
    const s = formatStat(val)
    return s === null ? '<td class="num"><span class="na">N/A</span></td>' : `<td class="num">${escapeHtml(s)}</td>`
  }
  const rows = entries.map(([metric, s]) => {
    const st = s && typeof s === 'object' ? s : {}
    return [
      '<tr>',
      `<td class="mono">${escapeHtml(metric)}</td>`,
      `<td class="num">${escapeHtml(st.n ?? 0)}</td>`,
      `<td class="num">${escapeHtml(st.missing ?? 0)}</td>`,
      statCell(st.mean),
      statCell(st.median),
      statCell(st.min),
      statCell(st.max),
      statCell(st.sd),
      statCell(st.se),
      statCell(st.mad),
      statCell(st.iqr),
      '</tr>'
    ].join('')
  }).join('')
  return `<div class="muted" style="margin:8px 0 4px">${escapeHtml(label)}</div>` +
    `<div class="table-wrap"><table><thead><tr><th>Metric</th><th class="num">n</th><th class="num">Missing</th><th class="num">Mean</th><th class="num">Median</th><th class="num">Min</th><th class="num">Max</th><th class="num">SD</th><th class="num">SE</th><th class="num">MAD</th><th class="num">IQR</th></tr></thead><tbody>${rows}</tbody></table></div>`
}

function renderEvalAggregateHtml(artifact) {
  const d = artifact.data
  const sections = [
    renderEvalVerdictBanner(d.verdict),
    '<section class="card"><div class="card-header"><span>Aggregate Metadata</span></div><div class="card-body">',
    renderKvGrid([
      ['Baseline', d.baseline],
      ['Task Count', d.taskCount],
      ['Task Pass Rule', d.taskPassRule],
      ['Duration', formatMs(d.provenance?.durationMs)],
      ['Config Hash', d.provenance?.configHash],
      ['Config Path', d.provenance?.configPath]
    ]),
    '</div></section>'
  ]

  const fmtOpt = s => s === null ? '<span class="na">N/A</span>' : escapeHtml(s)
  const groupRows = d.groups.map(g => {
    const isBase = g.name === d.baseline
    const b = g.binary ?? {}
    const tb = g.taskBinary ?? {}
    const errCount = b.error ?? 0
    const incCount = (b.inconclusive ?? 0) + (b.skipped ?? 0)
    const statusBadges = [
      b.flaky ? renderBadge('flaky', 'warn') : renderBadge('stable', 'ok'),
      errCount > 0 ? renderBadge(`err:${errCount}`, 'error') : '',
      incCount > 0 ? renderBadge(`inc:${incCount}`, 'warn') : ''
    ].filter(Boolean).join(' ')
    return [
      '<tr>',
      `<td><strong>${escapeHtml(g.name)}</strong>${isBase ? ` ${renderBadge('baseline', 'info')}` : ''}</td>`,
      `<td class="num">${escapeHtml(g.taskCount)}</td>`,
      `<td class="num">${escapeHtml(g.repeatCount)}</td>`,
      `<td class="num">${escapeHtml(`${b.pass ?? 0}/${b.total ?? 0}`)}</td>`,
      `<td class="num">${fmtOpt(formatRate(b.passRate))}</td>`,
      `<td class="num">${fmtOpt(formatRate(b.strictPassRate))}</td>`,
      `<td class="mono">${fmtOpt(formatWilson(b.wilson95))}</td>`,
      `<td>${statusBadges}</td>`,
      `<td class="num">${escapeHtml(`${tb.pass ?? 0}/${tb.total ?? 0}`)}</td>`,
      '</tr>'
    ].join('')
  }).join('')
  sections.push(
    '<section class="card"><div class="card-header"><span>Group Reliability</span></div>',
    `<div class="table-wrap"><table><thead><tr><th>Group</th><th class="num">Tasks</th><th class="num">Runs</th><th class="num">Pass/Total</th><th class="num">Pass Rate</th><th class="num">Strict Rate</th><th>Wilson 95% CI</th><th>Flaky</th><th class="num">Task Pass/Total</th></tr></thead><tbody>${groupRows}</tbody></table></div></section>`
  )

  if (d.comparisons.length) {
    const hasRegression = d.comparisons.some(cmp => cmp.regression !== null && cmp.regression !== undefined)
    const formatRegressionCell = reg => {
      if (!reg) return '<span class="muted">—</span>'
      const rate = formatRate(reg.regressionRate)
      const main = rate === null ? `N/A (${reg.regressedCount}/${reg.baselinePassCount})` : `${rate} (${reg.regressedCount}/${reg.baselinePassCount})`
      const strictDiff = reg.strictRegressionRate !== null && reg.strictRegressionRate !== reg.regressionRate
      const strictPart = strictDiff ? ` · strict: ${formatRate(reg.strictRegressionRate)}` : ''
      const hintIds = reg.regressedTaskIds.length
        ? reg.regressedTaskIds
        : (strictDiff && reg.nonPassFromPassTaskIds?.length ? reg.nonPassFromPassTaskIds : [])
      const taskHint = hintIds.length ? ` [${hintIds.join(', ')}]` : ''
      const tone = reg.regressedCount > 0 ? 'error' : (reg.nonPassFromPassCount > 0 || reg.completePairs === false ? 'warn' : (rate === null ? 'neutral' : 'ok'))
      return `${renderBadge(main + strictPart, tone)}${taskHint ? ` <span class="mono muted">${escapeHtml(taskHint)}</span>` : ''}`
    }
    const cmpRows = d.comparisons.map(cmp => {
      const m = cmp.mcnemar
      const mStatus = m ? renderBadge(m.status, m.tone) : '<span class="muted">—</span>'
      const mCounts = m ? escapeHtml(`b=${m.b ?? 0}, c=${m.c ?? 0} (d=${m.discordant ?? 0})`) : '<span class="muted">—</span>'
      const mP = m ? fmtOpt(formatPValue(m.pValue)) : '<span class="muted">—</span>'
      const mPower = m
        ? (m.underpowered ? renderBadge('underpowered', 'warn') : (m.significant ? renderBadge('significant', 'ok') : '<span class="muted">not sig</span>'))
        : '<span class="muted">—</span>'
      const regTd = hasRegression ? `<td>${formatRegressionCell(cmp.regression)}</td>` : ''
      return [
        '<tr>',
        `<td><strong>${escapeHtml(cmp.name)}</strong></td>`,
        `<td>${renderBadge(cmp.verdict.status, cmp.verdict.tone)}</td>`,
        `<td>${mStatus}</td>`,
        `<td class="mono">${mCounts}</td>`,
        `<td class="mono">${mP}</td>`,
        `<td>${mPower}</td>`,
        regTd,
        `<td>${escapeHtml(cmp.verdict.explain)}</td>`,
        '</tr>'
      ].join('')
    }).join('')
    const regTh = hasRegression ? '<th>Regression</th>' : ''
    sections.push(
      '<section class="card"><div class="card-header"><span>Treatment Comparisons (Task-level Exact One-sided McNemar)</span></div>',
      `<div class="table-wrap"><table><thead><tr><th>Treatment</th><th>Verdict</th><th>McNemar</th><th>Discordant</th><th class="num">p-value</th><th>Power</th>${regTh}<th>Explain</th></tr></thead><tbody>${cmpRows}</tbody></table></div></section>`
    )

    for (const cmp of d.comparisons) {
      if (cmp.gates.length) {
        sections.push(
          `<details class="card raw-drawer" open><summary>Aggregate Gates: ${escapeHtml(cmp.name)} (${escapeHtml(cmp.gates.length)})</summary>`,
          renderEvalEvaluatorsTable(cmp.gates),
          '</details>'
        )
      }
    }
  }

  for (const g of d.groups) {
    const scoreTable = renderNumericSummaryTable('Scores', g.scores)
    const resourceTable = renderNumericSummaryTable('Resources', g.resources)
    if (scoreTable || resourceTable) {
      sections.push(
        `<details class="card raw-drawer"><summary>Dispersion Stats: ${escapeHtml(g.name)}</summary>`,
        `<div class="card-body">${scoreTable}${resourceTable}</div>`,
        '</details>'
      )
    }
  }

  return sections.join('\n')
}

function renderErrorHtml(artifact) {
  const label = artifact.producer === 'eval' ? 'Eval Error' : 'Replay Error'
  return `<div class="banner error"><strong>${escapeHtml(label)}</strong><pre class="pre-box" style="margin-top:8px">${escapeHtml(artifact.data.message)}</pre></div>`
}

function buildClientPayload(artifact) {
  const base = { kind: artifact.kind, raw: artifact.raw }
  if (artifact.kind === 'compare') {
    base.baselineName = artifact.data.baselineName
    base.arms = artifact.data.arms.map(a => ({ name: a.name, finalText: a.finalText }))
    base.deltas = artifact.data.deltas.map(d => ({ name: d.name, sameFinalText: d.sameFinalText }))
  }
  return base
}

export function renderHtml(artifact, { title } = {}) {
  const docTitle = title || `DSH Reader · ${artifact.kind}${artifact.sessionId ? ` · ${artifact.sessionId}` : ''}`
  let body = ''
  switch (artifact.kind) {
    case 'compare': body = renderCompareHtml(artifact); break
    case 'inspect':
    case 'replay': body = renderTraceHtml(artifact); break
    case 'run': body = renderRunHtml(artifact); break
    case 'record': body = renderRecordHtml(artifact); break
    case 'fork': body = renderForkHtml(artifact); break
    case 'recorder': body = renderRecorderHtml(artifact); break
    case 'eval-validate': body = renderEvalValidateHtml(artifact); break
    case 'eval-evaluate': body = renderEvalEvaluateHtml(artifact); break
    case 'eval-compare': body = renderEvalCompareHtml(artifact); break
    case 'eval-aggregate': body = renderEvalAggregateHtml(artifact); break
    case 'error': body = renderErrorHtml(artifact); break
    default:
      throw new Error(`Unsupported artifact kind: ${String(artifact.kind)}`)
  }

  const projectPill = artifact.project
    ? `<span class="meta-pill">project: ${escapeHtml(artifact.project)}</span>`
    : (Array.isArray(artifact.projects) && artifact.projects.length
        ? `<span class="meta-pill">projects: ${escapeHtml(artifact.projects.join(', '))}${artifact.untaggedTaskCount > 0 ? ` (+${escapeHtml(artifact.untaggedTaskCount)} untagged)` : ''}</span>`
        : '')
  const sessionPill = artifact.sessionId
    ? `<span class="meta-pill">${escapeHtml(artifact.sessionId)}</span><button type="button" class="small-btn" data-copy-text="${escapeHtml(artifact.sessionId)}">Copy ID</button>`
    : ''
  const enginePill = artifact.engineVersion ? `<span class="meta-pill">v${escapeHtml(artifact.engineVersion)}</span>` : ''
  const timeRange = artifact.startedAt || artifact.finishedAt
    ? `<span class="meta-pill">${escapeHtml(artifact.startedAt ?? '')}${artifact.finishedAt ? ` → ${escapeHtml(artifact.finishedAt)}` : ''}</span>`
    : ''

  const rawJsonPretty = JSON.stringify(artifact.raw, null, 2)
  const embeddedPayload = escapeJsonForScript(buildClientPayload(artifact))

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP_CONTENT}">`,
    `<title>${escapeHtml(docTitle)}</title>`,
    `<style>${STYLES}</style>`,
    '</head>',
    '<body>',
    '<header class="topbar">',
    '<div class="topbar-left">',
    `<span class="brand">${escapeHtml(title || 'DSH Reader')}</span>`,
    renderBadge(artifact.kind, 'info'),
    renderBadge(artifact.status, artifact.statusTone),
    projectPill,
    sessionPill,
    enginePill,
    '</div>',
    '<div class="topbar-right">',
    timeRange,
    '<button type="button" id="toggle-theme">Toggle theme</button>',
    '</div>',
    '</header>',
    '<main class="container">',
    renderNotRestoredBanner(artifact.notRestored),
    body,
    '<details class="card raw-drawer">',
    '<summary style="display:flex;justify-content:space-between;align-items:center"><span>Raw JSON</span><button type="button" id="copy-raw-json" class="small-btn">Copy JSON</button></summary>',
    `<div class="card-body"><pre class="pre-box">${escapeHtml(rawJsonPretty)}</pre></div>`,
    '</details>',
    '</main>',
    `<script type="application/json" id="dsh-reader-data">${embeddedPayload}</script>`,
    `<script>${CLIENT_SCRIPT}</script>`,
    '</body>',
    '</html>'
  ].join('\n') + '\n'
}
