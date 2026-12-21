# DSH Reader

**English** | [简体中文](README.zh-CN.md) | [Design Spec](DESIGN.md)

Read-only human viewer and report generator for [`@dsh-agent-rsi/replay`](https://github.com/dsh-agent-rsi/replay) JSON v1 artifacts (and future `dsh-agent-rsi/eval` artifacts).

- **Zero runtime dependencies** — pure ESM on Node.js `>= 22`, zero `node:*` imports inside `src/`.
- **Strictly read-only** — never invokes `dsh` or `git`, never touches `$DSH_HOME`, never makes network requests.
- **One core, three entrypoints**:
  1. **CLI (`dsh-reader` / `dsh-rsi-reader`)** — pipe or read JSON files into offline single-file HTML or Markdown (**M1, ready**).
  2. **Static Web** — drag-and-drop local viewer suitable for GitHub Pages (**M2, planned**).
  3. **DSH Web/Desktop Plugin** — right-sidebar/floating tab viewer using `<iframe sandbox="allow-scripts" srcdoc="...">` for `*.replay.json` / `*.eval.json` and `/view <file>` (**M2, planned**).

## Usage (CLI)

Run directly from source or after installing globally (`npm install -g @dsh-agent-rsi/reader`):

```bash
# Pipe from dsh-replay directly into an offline HTML report
dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "Be concise." | dsh-reader --out compare.html

# Read a JSON file and write a Markdown summary (inferred from .md extension)
dsh-reader fixtures/compare.replay.json --out compare.md

# Emit Markdown to stdout for PR / Issue pasting
dsh-replay inspect --id "$ID" --text | dsh-reader --format md

# Custom title
dsh-reader fixtures/inspect.replay.json --title "Session Investigation" --out trace.html
```

Options: `dsh-reader [FILE] [--format html|md] [--out PATH] [--force] [--title TEXT]`, `--help`, `--version`.

Output safety: `dsh-reader` refuses to overwrite its input file (even with `--force`, including symlink/hardlink aliases), requires `--force` / `-f` to replace an existing `--out` file, and writes atomically via a sibling temp file.

## Supported `replay` v1 Artifacts

| `action` | View |
| --- | --- |
| `compare` | A/B & A/A workbench: metadata, timing, stability cards, metrics & deltas table (5 separate token fields, `null` shown as `N/A`), side-by-side `finalText` diff, `workspaceDiff` & `crossDiff` unified diff viewer with truncation alerts |
| `inspect` / `replay` | Sequential `Turn -> Step` timeline preserving exact `seq` order, filter bar (snapshots / tools / errors / keyword), Bash/PowerShell copyable `dsh-replay` commands (preserving `--store` when present), auto-expanded failed tool results, `--text` hint |
| `run` | Single-branch summary, 5 separate token fields, `timing`, `notRestored` banner, `finalText` |
| `record` | Recording summary, `checkpoints` table, highlighted `missingCheckpoints` table |
| `fork` | Child session metadata, snapshot info, `notRestored` banner (`modelCalls: 0`) |
| `recorder` | Generated patch path, store, and root |
| error envelope | Formatted error card (`schemaVersion: 1`, `error.message`) |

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
