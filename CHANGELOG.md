# Changelog

All notable changes to `@dsh-agent-rsi/reader` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-23

### Added
- Render optional paired `regression` rates/counts (including `strictRegressionRate` when it differs and escaped `regressedTaskIds`) as a conditional `Regression` column in `eval-aggregate` HTML and Markdown reports.
- Display evaluation integrity badges (`err:N`, `inc:N`) in the `Group Reliability` table when error, inconclusive, or skipped runs are present, and rebuild `lib/client.js`.

## [0.2.1] - 2026-12-23

### Added
- Extract and display optional `project` (plus `projects[]` / `untaggedTaskCount` on mixed `eval aggregate` outputs and `task` on `replay record`) across HTML topbars, Markdown headers, and the rebuilt DSH Web/Desktop plugin (`lib/client.js`), with strict HTML and Markdown escaping.

## [0.2.0] - 2026-12-22

### Added
- Multi-agent DAG graph views, full-tree metrics and comparison deltas, and `subagentCheckpoints` tables across HTML, Markdown, and the rebuilt DSH Web/Desktop plugin (`lib/client.js`).
- Support for `@dsh-agent-rsi/eval` multi-agent `resourceDeltas.tree` and `subagentCount` in `eval` compare reports.
- Adaptive light/dark SVG cover banners (`assets/banner-light.svg`, `assets/banner-dark.svg`) and aligned README navigation and Shields.io status badges, bundled in npm tarballs.

## [0.1.0] - 2026-12-22

### Added
- Zero-dependency ESM core (`src/`, zero `node:*` imports) and dual CLI (`dsh-reader` and `dsh-rsi-reader`) supporting file input, async chunked stdin piping (avoiding non-blocking `EAGAIN`), offline single-file HTML / Markdown output, atomic temp-file writes, and input-overwrite / `--force` protection (including symlink/hardlink checks).
- `@dsh-agent-rsi/replay` JSON v1 views (`compare`, `inspect`, `replay`, `run`, `record`, `fork`, `recorder`, and error envelope):
  - Sequential `Turn -> Step` state-machine timeline preserving exact `seq` order even when events omit `turn`/`step` or start mid-step.
  - 5 strictly separate token fields (`inputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `outputTokens`, `reasoningTokens`) with `reasoningTokens` never summed into `outputTokens` and `null` preserved as `N/A`.
  - Side-by-side `finalText` diff, `workspaceDiff` & `crossDiff` unified diff viewers with truncation alerts, and Bash/PowerShell copyable `dsh-replay` commands preserving custom `--store`.
- `@dsh-agent-rsi/eval` JSON v1 views (`validate`, `evaluate`, `compare`, `aggregate`, and error envelope):
  - `compare`: verdict banner, provenance, arms verdicts, treatment comparison matrix (`single` / `pairwise` / `admission` / `gateChange` / `pareto`), `resourceDeltas`, collapsible evaluator evidence, and pairwise `winner` column.
  - `aggregate`: group reliability table (pass rate, strict pass rate, Wilson 95% CI, `flaky` flag, task-level pass rate), task-level exact one-sided McNemar comparisons, collapsible noise/reliability gates, and numeric dispersion stats (`mean`, `median`, `min`, `max`, `sd`, `se`, `mad`, `iqr`).
- DSH Web/Desktop plugin (`@dsh-agent-rsi/reader/client`, `cordis.patch.yml`, `lib/client.js`):
  - Claims dedicated `*.replay.json` / `*.eval.json` workspace files and adds a sidebar Guide tab to drop, pick, or paste any `.json` report.
  - Renders inside `<iframe sandbox="allow-scripts" srcdoc="...">` (strictly omitting `allow-same-origin`) for XSS isolation.
  - Supports both Base64 string (`0.3.0-rc.4`) and `Uint8Array` `workspaceFiles.readBytes` payloads with strict Base64 validation, 2 MiB paged reads stitching multi-byte UTF-8 boundaries, and `workspace-file/too-large` retry.
  - Cross-platform POSIX module ID resolution in `scripts/build-dsh-client.mjs`.
- Security hardening across HTML and Markdown outputs: strict HTML entity escaping, safe JSON-in-`<script>` escaping (`<` → `\u003c`, `\u2028`, `\u2029`), strict CSP (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;`), DOM `textContent`-only client script, dynamic backtick fences (`mdFence`), and complete inline/cell/code Markdown escaping (`mdCell`, `mdInline`, `mdCode`).
- Automated GitHub Actions CI (`ci.yml`) on `ubuntu-latest` and `windows-latest`, and tag-driven release workflow (`release.yml`) with `CHANGELOG.md`-driven GitHub Release notes, tarball checksums, and npm OIDC Trusted Publishing with provenance.
