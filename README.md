# DSH Reader

**English** | [简体中文](README.zh-CN.md) | [Design Spec](DESIGN.md)

Read-only human viewer and report generator for [`@dsh-agent-rsi/replay`](https://github.com/dsh-agent-rsi/replay) JSON v1 artifacts (and future `dsh-agent-rsi/eval` artifacts).

- **Zero runtime dependencies** — pure ESM on Node.js `>= 22`, zero `node:*` imports inside `src/`.
- **Strictly read-only** — never invokes `dsh` or `git`, never touches `$DSH_HOME`, never makes network requests.
- **One core, three entrypoints**:
  1. **CLI (`dsh-reader` / `dsh-rsi-reader`)** — pipe or read JSON files into offline single-file HTML or Markdown (**ready**).
  2. **DSH Web/Desktop Plugin** — right-sidebar/floating tab viewer using `<iframe sandbox="allow-scripts" srcdoc="...">` for `*.replay.json` / `*.eval.json` plus a sidebar Guide tab to drop/paste any `.json` (**ready**).
  3. **Static Web** — drag-and-drop local viewer suitable for GitHub Pages (**planned**).

## Install as a DSH Web/Desktop Plugin

```bash
dsh plugin --profile web add @dsh-agent-rsi/reader
# or from GitHub:
dsh plugin --profile web add github:dsh-agent-rsi/reader
```

- Automatically claims `*.replay.json` and `*.eval.json` inside the session workspace (never hijacks `package.json`, `tsconfig.json`, or generic `*.json`).
- Opens any `.json` artifact (via drag-and-drop, file picker, or paste) from the **DSH Reader** Guide card in the right sidebar.
- Renders into `<iframe sandbox="allow-scripts" srcdoc="...">` (strictly omitting `allow-same-origin`) for full XSS isolation from the DSH host.

## Usage (CLI)

Run directly from source or after installing globally (`npm install -g @dsh-agent-rsi/reader`):

```bash
# Pipe from dsh-replay directly into an offline HTML report
dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "Be concise." | dsh-reader --out compare.html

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

## Supported Artifacts

### `dsh-agent-rsi/replay` (v1)

| `action` | View |
| --- | --- |
| `compare` | A/B & A/A workbench: metadata, timing, stability cards, metrics & deltas table (5 separate token fields, `null` shown as `N/A`), side-by-side `finalText` diff, `workspaceDiff` & `crossDiff` unified diff viewer with truncation alerts |
| `inspect` / `replay` | Sequential `Turn -> Step` timeline preserving exact `seq` order, filter bar (snapshots / tools / errors / keyword), Bash/PowerShell copyable `dsh-replay` commands (preserving `--store` when present), auto-expanded failed tool results, `--text` hint |
| `run` | Single-branch summary, 5 separate token fields, `timing`, `notRestored` banner, `finalText` |
| `record` | Recording summary, `checkpoints` table, highlighted `missingCheckpoints` table |
| `fork` | Child session metadata, snapshot info, `notRestored` banner (`modelCalls: 0`) |
| `recorder` | Generated patch path, store, and root |
| error envelope | Formatted error card (`schemaVersion: 1`, `error.message`) |

### `dsh-agent-rsi/eval` (v1)

| `action` | View |
| --- | --- |
| `aggregate` | Multi-repeat reliability summary: verdict banner, metadata, group reliability table (pass rate, strict rate, Wilson 95% CI, flaky flag, task-level pass rate), treatment comparisons with exact one-sided McNemar, collapsible noise/reliability gates and dispersion stats |
| `compare` | Verdict banner, provenance, arms verdicts table, treatment comparison matrix (`single` / `pairwise` / `admission` / `gateChange` / `pareto`), `resourceDeltas` table (5 separate token fields, `null` shown as `N/A`), collapsible evaluator & pairwise evidence (including `winner` column) |
| `evaluate` | Verdict banner, provenance, evaluators table with collapsible `evidence` (`stdoutTail` / `stderrTail` / JSON) |
| `validate` | Spec validation summary & evaluators table |
| error envelope | Formatted Eval error card (`producer: "dsh-agent-rsi/eval"`, `error.message`) |

All views include a collapsible **Raw JSON** drawer.

## Security Model

All text coming from JSON artifacts (`finalText`, `events[].text`, diffs, variant prompts, errors, file paths, IDs) is treated as untrusted:

- HTML output uses strict entity escaping, safe JSON-in-`<script>` escaping (`<` → `\u003c`, `\u2028`, `\u2029`), a strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;`), and DOM `textContent` updates only (never `innerHTML` with untrusted strings).
- Markdown output uses dynamic backtick fences longer than any backtick run inside the content, and escapes table pipes and newlines.
- Token accounting follows `replay`'s `PROTOCOL.md`: `reasoningTokens` is never summed into `outputTokens`, and `null` is preserved as `N/A` rather than `0`.

## Development & Tests

```bash
npm test
```

## License

[MIT](LICENSE)
