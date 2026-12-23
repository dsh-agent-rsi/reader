<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/banner-dark.svg">
  <img alt="DSH Reader — 离线 HTML/Markdown 报告、多代理 DAG 视图与 XSS 隔离插件" src="./assets/banner-light.svg">
</picture>

<div align="center">
  <p>
    <a href="README.md">English</a> |
    <strong>简体中文</strong> |
    <a href="DESIGN.md">设计规范</a> |
    <a href="CHANGELOG.md">更新日志</a>
  </p>
  <p>
    <a href="https://www.npmjs.com/package/@dsh-agent-rsi/reader"><img src="https://img.shields.io/npm/v/%40dsh-agent-rsi%2Freader?style=flat&logo=npm&color=cb3837" alt="npm 版本"></a>
    <a href="https://github.com/dsh-agent-rsi/reader/actions/workflows/ci.yml"><img src="https://github.com/dsh-agent-rsi/reader/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI 状态"></a>
    <a href="https://github.com/dsh-agent-rsi/reader"><img src="https://img.shields.io/github/stars/dsh-agent-rsi/reader?style=flat&logo=github" alt="GitHub stars"></a>
    <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white" alt="Node.js 22+"></a>
    <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DSH-0.3.x-4D6BFE" alt="DeepSeek Harness 0.3.x"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/dsh-agent-rsi/reader" alt="MIT 许可"></a>
  </p>
</div>

# DSH Reader

[DSH Agent RSI](https://github.com/dsh-agent-rsi)（AI-first、Agent-native 递归自我改进实验基础设施）的**AI 与人类共享的实验结果审查层**（详见[设计理念](https://dsh-agent-rsi.github.io/zh-CN/introduction/design-philosophy.html)）。

只读可视化报告器与静态阅读器，用于渲染 [`@dsh-agent-rsi/replay`](https://github.com/dsh-agent-rsi/replay) 和 [`@dsh-agent-rsi/eval`](https://github.com/dsh-agent-rsi/eval) 生成的 JSON v1 产物（含多代理 DAG、全树指标与 `subagentCheckpoints` 视图）。Reader 服务于监督、调试与结果理解；机器可读原始实验数据由 `replay`、`eval` 与 `orchestrator` 直接提供。

> 零运行时依赖（`src/` 核心不依赖任何 `node:*` 内置模块）。严格只读：永不调用 `dsh` / `git`，永不直接读取 `$DSH_HOME`，不发起任何网络请求。Web/Desktop 预览通过 `<iframe sandbox="allow-scripts" srcdoc="...">` 实现 XSS 隔离。

一核三入口：
1. **CLI（`dsh-reader` / `dsh-rsi-reader`）**：文件或管道输入，输出离线单文件 HTML 或 Markdown（**已完成**）。
2. **DSH Web/Desktop 插件**：右侧栏 / 浮窗查看器，渲染 `*.replay.json` / `*.eval.json` 并提供引导页拖入或粘贴任意 `.json`（**已完成**）。
3. **静态网页**：可挂 GitHub Pages，拖入本地 JSON 即可浏览（**规划中**）。

## 安装

需要 Node.js 22+。

### 推荐：独立安装 CLI

全局安装一次即可直接使用 `dsh-reader`（及兼容命令 `dsh-rsi-reader`）：

```bash
npm install -g @dsh-agent-rsi/reader
dsh-reader --help
```

也可以从源码目录直接运行：

```bash
node bin/cli.mjs --help
```

### 可选：作为 DSH Web/Desktop 插件安装

```bash
dsh plugin --profile web add @dsh-agent-rsi/reader
# 或从 GitHub 安装：
dsh plugin --profile web add github:dsh-agent-rsi/reader
```

- 仅自动认领会话工作区内的 `*.replay.json` 与 `*.eval.json`（绝不劫持 `package.json`、`tsconfig.json` 或普通 `*.json`）。
- 可从右侧栏引导页的 **DSH Reader** 卡片打开，拖拽、选择或粘贴**任意** `.json` 报告。
- 通过 `<iframe sandbox="allow-scripts" srcdoc="...">`（**严格省略 `allow-same-origin`**）强隔离渲染，与 DSH 宿主完全解耦。

## 快速开始

```bash
# 从 dsh-replay 管道直接生成离线单文件 HTML 报告
dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "简洁回答。" \
  | dsh-reader --out compare.html

# 读取 replay / eval JSON 文件并输出 Markdown 摘要（根据 .md 后缀自动推断格式）
dsh-reader fixtures/compare.replay.json --out compare.md
dsh-reader fixtures/eval-compare.eval.json --out eval.md

# 通过 stdin 输出 Markdown 到 stdout（适合粘贴到 PR / Issue）
dsh-replay inspect --id "$ID" --text | dsh-reader --format md

# 自定义标题
dsh-reader fixtures/inspect.replay.json --title "会话排查记录" --out trace.html
```

参数：`dsh-reader [FILE] [--format html|md] [--out PATH] [--force] [--title TEXT]`、`--help`、`--version`。

输出安全：始终拒绝覆盖输入文件本身（含符号链接/硬链接，即使传 `--force`）；目标 `--out` 已存在时须显式传 `--force` / `-f`；写入采用同目录临时文件 + 原子替换。

## 支持的产物

### `dsh-agent-rsi/replay`（v1）

| `action` | 视图 |
| --- | --- |
| `compare` | A/B & A/A 对比工作台：实验元信息（含可选 `project` 徽标）、耗时拆分、稳定性卡片、根与全树指标及差值总表（Token 五列独立、`null` 显示 `N/A`）、多代理 DAG 视图、`finalText` 并排对照与行级差异、`workspaceDiff` 与 `crossDiff` 高亮查看器（含截断告警） |
| `inspect` / `replay` | 严格保持原始 `seq` 顺序的 `Turn -> Step` 时间轴、多代理 DAG 与 `subagentCheckpoints` 视图、过滤栏（仅快照 / 仅工具 / 仅错误 / 关键词）、支持 Bash/PowerShell 切换并自动携带 `--store` 的复制命令、失败工具默认展开标红、`--text` 未导出提示 |
| `run` | 单分支执行摘要、五列独立 Token、全树指标与子代理 DAG、`timing`、`notRestored` 边界提示与 `finalText` |
| `record` | 录制摘要（含可选 `project` 与 `task` 标签）、`checkpoints` 与 `subagentCheckpoints` 列表及置顶 `missingCheckpoints` 告警表 |
| `fork` | 子会话信息、快照元数据、`notRestored` 边界提示（`modelCalls: 0`） |
| `recorder` | 生成的 patch 路径、`store` 与 `root` |
| error envelope | 醒目错误卡片（`schemaVersion: 1`，`error.message`） |

### `dsh-agent-rsi/eval`（v1）

| `action` | 视图 |
| --- | --- |
| `aggregate` | 多次重复实验可靠性汇总：顶层判定横幅、元信息（混跑时展示 `project` / `projects[]` / `untaggedTaskCount` 徽标）、分组可靠性表（通过率、严格通过率、`err:N` / `inc:N` 完整性徽标、Wilson 95% 置信区间、`flaky` 标记与任务级通过率）、任务级单侧 McNemar 对比与条件显示的转义 `Regression` 列（展示退化率/计数、不同值时的 `strictRegressionRate` 与 `regressedTaskIds`）、可折叠噪声/可靠性门禁与离散度统计 |
| `compare` | 顶层判定横幅、溯源信息（含可选 `project` 徽标）、各臂判定表、候选对比矩阵（`single` / `pairwise` / `admission` / `gateChange` / `pareto`）、`resourceDeltas` 表（含 `resourceDeltas.tree` 与 `subagentCount`，Token 五列独立、`null` 显示 `N/A`）及可折叠评测器/Pairwise 证据（含 `winner` 列） |
| `evaluate` | 顶层判定横幅、溯源信息（含可选 `project` 徽标）与评测器详情表（可展开 `evidence` / `stdoutTail` / `stderrTail`） |
| `validate` | 评测规范校验摘要与评测器列表 |
| error envelope | Eval 错误卡片（`producer: "dsh-agent-rsi/eval"`，`error.message`） |

所有视图底部均附带默认折叠的「原始 JSON」抽屉（DSH Web/Desktop 插件产物同步支持上述渲染）。

## 安全模型

所有来自 JSON 的文本均按不可信数据处理：

- HTML 输出严格转义实体，内嵌 JSON `<script>` 转义 `<` → `\u003c`、`\u2028`、`\u2029`，自带严格 CSP（`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;`），交互脚本仅使用 `textContent` 更新 DOM。
- Markdown 输出使用动态反引号围栏长度，表格单元格转义 `|` 与换行。
- Token 统计严格遵循 `replay` 的 `PROTOCOL.zh-CN.md`：绝不将 `reasoningTokens` 累加进 `outputTokens`，`null` 显式显示为 `N/A`。

## 本地测试

```bash
npm test
```

## 许可

[MIT](./LICENSE)
