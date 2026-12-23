<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/banner-dark.svg">
  <img alt="DSH Reader — Offline HTML/Markdown reports, DAG views & XSS-safe plugin" src="./assets/banner-light.svg">
</picture>

<div align="center">
  <p>
    <strong>English</strong> |
    <a href="README.zh-CN.md">简体中文</a> |
    <a href="DESIGN.md">Design Spec</a> |
    <a href="CHANGELOG.md">Changelog</a>
  </p>
  <p>
    <a href="https://www.npmjs.com/package/@dsh-agent-rsi/reader"><img src="https://img.shields.io/npm/v/%40dsh-agent-rsi%2Freader?style=flat&logo=npm&color=cb3837" alt="npm version"></a>
    <a href="https://github.com/dsh-agent-rsi/reader/actions/workflows/ci.yml"><img src="https://github.com/dsh-agent-rsi/reader/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
    <a href="https://github.com/dsh-agent-rsi/reader"><img src="https://img.shields.io/github/stars/dsh-agent-rsi/reader?style=flat&logo=github" alt="GitHub stars"></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white" alt="Node.js 22+"></a>
    <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DSH-0.3.x-4D6BFE" alt="DeepSeek Harness 0.3.x"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/dsh-agent-rsi/reader" alt="MIT License"></a>
  </p>
</div>

# DSH Reader

The **shared human and AI review layer** of [DSH Agent RSI](https://github.com/dsh-agent-rsi) — an AI-first, agent-native experimental infrastructure for recursive self-improvement ([Design Philosophy](https://dsh-agent-rsi.github.io/introduction/design-philosophy.html)).

Read-only viewer and report generator for [`@dsh-agent-rsi/replay`](https://github.com/dsh-agent-rsi/replay) and [`@dsh-agent-rsi/eval`](https://github.com/dsh-agent-rsi/eval) JSON v1 artifacts — including multi-agent DAGs, full-tree metrics, and `subagentCheckpoints` views. Reader renders human-readable HTML/Markdown for supervision and debugging; machine-readable experimental data comes directly from `replay`, `eval`, and `orchestrator`.

> Zero runtime dependencies (`node:*`-free ESM core in `src/`). Strictly read-only: never invokes `dsh` or `git`, never touches `$DSH_HOME`, and never makes network requests. Web/Desktop previews render inside an XSS-isolated `<iframe sandbox="allow-scripts" srcdoc="...">`.

One core, three entrypoints:
1. **CLI (`dsh-reader` / `dsh-rsi-reader`)** — pipe or read JSON files into offline single-file HTML or Markdown (**ready**).
2. **DSH Web/Desktop Plugin** — right-sidebar / floating tab viewer for `*.replay.json` and `*.eval.json` plus a sidebar Guide tab to drop or paste any `.json` (**ready**).
3. **Static Web** — drag-and-drop local viewer suitable for GitHub Pages (**planned**).

## Install

Requires Node.js 22+.

### Recommended: standalone CLI

Install once to put `dsh-reader` (and `dsh-rsi-reader`) directly on `PATH`:

```bash
npm install -g @dsh-agent-rsi/reader
dsh-reader --help
```

Or run from a local checkout:

```bash
node bin/cli.mjs --help
```

### Optional: install as a DSH Web/Desktop plugin

```bash
dsh plugin --profile web add @dsh-agent-rsi/reader
# or from GitHub:
dsh plugin --profile web add github:dsh-agent-rsi/reader
```

- Automatically claims `*.replay.json` and `*.eval.json` inside the session workspace (never hijacks `package.json`, `tsconfig.json`, or generic `*.json`).
- Opens any `.json` artifact (via drag-and-drop, file picker, or paste) from the **DSH Reader** Guide card in the right sidebar.
- Renders into `<iframe sandbox="allow-scripts" srcdoc="...">` (strictly omitting `allow-same-origin`) for full XSS isolation from the DSH host.

## Quick start

```bash
# Pipe from dsh-replay directly into an offline HTML report
dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "Be concise." \
  | dsh-reader --out compare.html

# Read a replay or eval JSON file and write a Markdown summary (inferred from .md extension)
dsh-reader fixtures/compare.replay.json --out compare.md
dsh-reader fixtures/eval-compare.eval.json --out eval.md

# Emit Markdown to stdout for PR / Issue pasting
dsh-replay inspect --id "$ID" --text | dsh-reader --format md

# Custom title
dsh-reader fixtures/inspect.replay.json --title "Session Investigation" --out trace.html
```

Options: `dsh-reader [FILE] [--format html|md] [--out PATH] [--force] [--title TEXT]`, `--help`, `--version`.

Output safety: `dsh-reader` refuses to overwrite its input file (even with `--force`, including symlink/hardlink aliases), requires `--force` / `-f` to replace an existing `--out` file, and writes atomically via a sibling temp file.

## Supported artifacts

### `dsh-agent-rsi/replay` (v1)

| `action` | View |
| --- | --- |
| `compare` | A/B & A/A workbench: metadata (including optional `project` badge), timing, stability cards, root & full-tree metrics/deltas (5 separate token fields, `null` shown as `N/A`), multi-agent DAG views, side-by-side `finalText` diff, `workspaceDiff` & `crossDiff` unified diff viewer with truncation alerts |
| `inspect` / `replay` | Sequential `Turn -> Step` timeline preserving exact `seq` order, multi-agent DAG & `subagentCheckpoints` views, filter bar (snapshots / tools / errors / keyword), Bash/PowerShell copyable `dsh-replay` commands (preserving `--store` when present), auto-expanded failed tool results, `--text` hint |
| `run` | Single-branch summary, 5 separate token fields, full-tree metrics & subagent DAG, `timing`, `notRestored` banner, `finalText` |
| `record` | Recording summary (with optional `project` and `task` tags), `checkpoints` and `subagentCheckpoints` tables, highlighted `missingCheckpoints` table |
| `fork` | Child session metadata, snapshot info, `notRestored` banner (`modelCalls: 0`) |
| `recorder` | Generated patch path, store, and root |
| error envelope | Formatted error card (`schemaVersion: 1`, `error.message`) |

### `dsh-agent-rsi/eval` (v1)

| `action` | View |
| --- | --- |
| `aggregate` | Multi-repeat reliability summary: verdict banner, metadata (`project`, `projects[]` & `untaggedTaskCount` badges on mixed runs), group reliability table (pass rate, strict rate, `err:N` / `inc:N` integrity badges, Wilson 95% CI, flaky flag, task-level pass rate), treatment comparisons with exact one-sided McNemar and conditional escaped `Regression` column (`regression` rate/count, `strictRegressionRate` when different, and `regressedTaskIds`), collapsible noise/reliability gates and dispersion stats |
| `compare` | Verdict banner, provenance (with optional `project` badge), arms verdicts table, treatment comparison matrix (`single` / `pairwise` / `admission` / `gateChange` / `pareto`), `resourceDeltas` table (including `resourceDeltas.tree` & `subagentCount`, 5 separate token fields, `null` shown as `N/A`), collapsible evaluator & pairwise evidence (including `winner` column) |
| `evaluate` | Verdict banner, provenance (with optional `project` badge), evaluators table with collapsible `evidence` (`stdoutTail` / `stderrTail` / JSON) |
| `validate` | Spec validation summary & evaluators table |
| error envelope | Formatted Eval error card (`producer: "dsh-agent-rsi/eval"`, `error.message`) |

All views include a collapsible **Raw JSON** drawer (and the DSH Web/Desktop plugin bundle mirrors HTML rendering).

## Security model

All text coming from JSON artifacts (`finalText`, `events[].text`, diffs, variant prompts, errors, file paths, IDs) is treated as untrusted:

- HTML output uses strict entity escaping, safe JSON-in-`<script>` escaping (`<` → `\u003c`, `\u2028`, `\u2029`), a strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;`), and DOM `textContent` updates only (never `innerHTML` with untrusted strings).
- Markdown output uses dynamic backtick fences longer than any backtick run inside the content, and escapes table pipes and newlines.
- Token accounting follows `replay`'s `PROTOCOL.md`: `reasoningTokens` is never summed into `outputTokens`, and `null` is preserved as `N/A` rather than `0`.

## Test from source

```bash
npm test
```

## License

[MIT](./LICENSE)
