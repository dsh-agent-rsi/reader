# DSH Reader · v0.1 设计规范

> 面向人类审阅者的只读可视化报告器与静态阅读器，用于快速核验 `dsh-agent-rsi/replay`（及未来的 `dsh-agent-rsi/eval`）生成的 JSON 产物。

- 仓库：`dsh-agent-rsi/reader`
- 包名：`@dsh-agent-rsi/reader`
- CLI 入口：`dsh-reader`（兼容别名：`dsh-rsi-reader`）
- 当前状态：M1 核心引擎与 CLI 实现中（一核三入口架构）

---

## 1. 定位与硬边界（Positioning & Hard Boundaries）

1. **单向依赖 DAG**：
   - `replay`（v1 JSON）与未来的 `eval`（JSON）均只输出结构化协议数据；
   - `reader` 是纯只读消费层，只认协议契约，不反向侵入执行引擎。
   ```text
   replay (v1 JSON) ──┐
                      ├──▶ reader (纯只读展示层: CLI + 静态网页)
   eval   (JSON)    ──┘
   ```
2. **严格只读与零副作用**：
   - 永不调用 `dsh` 或 `git`；
   - 永不直接读取 `$DSH_HOME`、`replay-stores` 或工作区文件；
   - 永不发起任何网络请求（包括渲染后生成的离线单文件 HTML）。
3. **零运行时依赖、零前端构建工具链**：
   - 运行环境：Node.js `>= 22`，纯 ESM；
   - UI 层：原生 HTML / CSS / JS，无 React / Vite / bundler；
   - 确保 `npm install -g @dsh-agent-rsi/reader` 极速安装，且离线 HTML 可双击直接在浏览器中审阅。
4. **不破坏上游机器契约**：
   - `replay` 继续保持 stdout 纯 JSON 输出；`reader` 通过文件参数、stdin 管道或浏览器拖入消费 JSON。

---

## 2. 安全与不可信数据约束（Security Invariants）

所有输入 JSON 中的自由文本字段均为**不可信数据**，包括但不限于：`finalText`、`events[].text`、`workspaceDiff.patch`、`crossDiff`、`error.message`、`variant.prompt`、`variant.inject`、`variant.system`、`stat`、文件路径与会话 ID。

### 2.1 HTML 防 XSS
- 所有文本内容通过 `textContent` 或严格 HTML 实体转义函数（转义 `&`、`<`、`>`、`"`、`'`）插入，禁止把原始字段拼进 `innerHTML`。
- 单文件 HTML 内嵌 `<script type="application/json">` 数据块时，必须执行严格合法的 JSON 安全序列化转义：
  - `<` → `\u003c`（一次性阻断 `</`、`<!--` 与 `<script`）
  - `\u2028` → `\\u2028`
  - `\u2029` → `\\u2029`
- 生成的单文件 HTML 必须自带严格 Content-Security-Policy meta 标签：
  ```html
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:;">
  ```
- 一键复制命令（如 `dsh-replay run --id ... --event ...`）中的 `--id` / 路径参数须做 shell 安全引用或作为独立文本复制，避免将不可信文本拼入可执行片段。

### 2.2 Markdown 防注入
- 渲染代码块（`finalText`、unified diff、原始 JSON）时使用**动态反引号围栏长度**：扫描内容中最长连续反引号数量 `k`，围栏取 `max(3, k + 1)` 个反引号。
- 表格单元格统一转义 `|` → `\|`，并将换行折叠为 `<br>` 或空格，防止破坏表格结构。

---

## 3. 输入识别与扩展架构（Adapter Registry）

`src/detect.mjs` 负责解析单个 UTF-8 JSON 对象（自动去除首部 BOM），并通过轻量注册表分发到对应 Adapter：

```text
UTF-8 JSON ──▶ parseArtifact() ──▶ adapters[] 按匹配顺序探测 ──▶ 归一化 ViewModel ──▶ HTML / Markdown 渲染器
```

### 3.1 v0.1 内置 Adapter：`src/adapters/replay-v1.mjs`
匹配条件：`data.schemaVersion === 1`，若携带 `producer` 字段则须为 `"dsh-agent-rsi/replay"`（或 `"replay"`），排除包含 Eval 专属字段（`verdict`、`comparisons`）的产物，并对全部 7 类 action 做严格结构化校验（避免与 `dsh-agent-rsi/eval` 的 `action: "compare"` 撞名）：

| 输入类型 | 结构化匹配特征 | 视图 |
| --- | --- | --- |
| `compare` | `action === 'compare'` 且含 `parent`、`arms[]`、`comparison.deltas[]` | 视图 A：A/B & A/A 对比工作台（核心） |
| `inspect` | `action === 'inspect'` 且含 `id`、`events[]`、整数 `count` | 视图 B：顺序状态机轨迹时间轴（核心） |
| `replay` | `action === 'replay'` 且含 `id`、`events[]`、整数 `count`、`unit` | 视图 B：顺序状态机轨迹时间轴（核心） |
| `run` | `action === 'run'` 且含 `id`、`parent`、`status`、`mode === 'branch'` | 视图 C1：单分支执行摘要 |
| `record` | `action === 'record'` 且含 `id`、`checkpoints[]`、`status` | 视图 C2：录制摘要与 checkpoint 表 |
| `fork` | `action === 'fork'` 且含 `id`、`parent`、`status === 'forked'`、整数 `inherited` | 视图 C3：分叉快照元信息 |
| `recorder` | `action === 'recorder'` 且含 `patch`、`store`、`root` | 视图 C4：录制补丁配置摘要 |
| `error` | `!data.action && typeof data.error?.message === 'string'` | 视图 C5：错误报告卡 |

### 3.2 跨仓库 `producer` 约定与未来扩展点
- 推荐 `replay` / `eval` / `reader` 后续统一携带显式 `producer` 字段（例如 `"producer": "dsh-agent-rsi/replay"` 与 `"producer": "dsh-agent-rsi/eval"`），`reader` 对旧产物保留结构化识别兼容。
- 预留 `src/adapters/eval-v1.mjs` 注册位置；M1 遇到 Eval 报告时明确拒绝为不支持的产物，绝不误识别为 Replay 成功报告。
- 无法匹配任何 Adapter 时，不静默吞错：返回明确的格式不匹配提示（CLI 模式下以非零退出码报错并输出诊断信息）。

### 3.3 通用「原始 JSON」抽屉
- 所有视图底部均保留默认折叠的「原始 JSON」面板（HTML 支持一键复制与格式化缩进展示），便于人类随时核对协议原始字段。

---

## 4. 核心视图设计（View Specifications）

### 4.1 公共顶栏与恢复边界提示
- **顶栏要素**：
  - 产物类型徽章（`compare` / `inspect` / `replay` / `run` / `record` / `fork` / `recorder` / `error`）
  - 会话 ID（`id` 或 `parent`，支持一键复制）
  - `engineVersion`（存在时展示）
  - 起止时间（`startedAt` / `finishedAt`，存在时展示）
  - 状态徽章：
    - `completed`：绿色
    - `step_limit`：琥珀色
    - `incomplete`：红色
    - `forked`：蓝色
  - 深浅色主题切换（默认跟随 `prefers-color-scheme`，支持手动切换）
- **恢复边界提示条**：当产物包含 `notRestored`（`fork` / `run` / `compare`）时，在顶栏下方清晰提示未由 Git 快照恢复的环境边界：`gitignored_files`、`env_vars`、`external_side_effects`。

### 4.2 视图 A：`compare`（A/B & A/A 对比工作台）

面向“30 秒内肉眼复核 AI 的优化结论是否真实有效”：

1. **实验元信息条**：
   - `parent` 会话、`at`（切点序号）、`boundary`（`step/start` / `step/end`）、`turn`、`step`、`repeats`（存在时）、`store`、`out`（存在时）。
   - 端到端耗时拆分：`timing.forkMs` / `timing.runMs` / `timing.diffMs` / `timing.totalMs`。
2. **稳定性分组卡片**（仅当 `comparison.stability` 非空，即 `--repeats > 1` 时渲染）：
   - 按 `group` 展示每组 `runs` 次数，以及 `allSameStatus`、`allSameFinalText`、`allSameWorkspace` 的布尔状态标识，帮助肉眼区分模型随机波动与变体真实收益。
3. **指标与差值总表**：
   - 行：基线臂（`comparison.baseline`）及各变体臂（`arms[]`，带 `group` / `repeat` 标记）。
   - 变体摘要列：紧凑展示 `variant` 中的 `inject` / `prompt` / `system` / `provider` / `model` / `reasoningEffort` / `patch`（含 `patchSha256` 前缀与完整悬浮值）。
   - 指标列：`status`、`steps`、`modelCalls`（含 `attemptsWithoutMessage` 提醒）、`toolCalls` / `toolErrors`、`durationMs`，并在变体行内附带 `comparison.deltas` 中对应的增减差值（`stepsDelta`、`modelCallsDelta`、`toolCallsDelta`、`toolErrorsDelta`、`durationMsDelta`）。
   - **Token 五列独立展示**：严格分离 `inputTokens`、`cacheReadTokens`、`cacheWriteTokens`、`outputTokens`、`reasoningTokens`，绝不把 `reasoningTokens` 累加进 `outputTokens`（遵循 `replay` `PROTOCOL.zh-CN.md`）；任何值为 `null` 时显式渲染为 `N/A`，并附带 `usageDelta`。
4. **`finalText` 并排对照区**：
   - 左侧固定 `baseline`（或任意选定基准），右侧下拉切换待比对的处理臂；
   - 顶部显示 `sameFinalText` 状态标签，支持切换「纯文本对照 / 行级差异高亮」。
5. **代码 Diff 阅读器**：
   - 视图模式切换：
     - **相对快照的 `workspaceDiff`**：按臂查看 `stat`、`addedFiles` / `changedFiles` / `deletedFiles` 列表及 `patch`；
     - **组间 `crossDiff`**：对比处理臂与 baseline 的工作区差异，展示 `sameWorkspace`、`filesDifferent`、`changedFilesOnlyInBaseline` / `changedFilesOnlyInVariant` / `changedFilesInBoth` 及 `crossDiff`。
   - Unified Diff 解析器（`src/diff.mjs`）按文件拆分展示，支持增（绿）/删（红）/上下文/hunk header 高亮、双侧行号与按文件折叠。
   - 若 `patchTruncated` 或 `crossDiffTruncated` 为 `true`，在对应 diff 顶部渲染显眼截断告警（提示原始输出已被 `replay` 的 `maxPatchBytes` 截断）。

### 4.3 视图 B：`inspect` / `replay`（Turn → Step 轨迹时间轴）

面向“长轨迹快速定位跑偏步骤、报错工具与可分叉切点”：

1. **摘要条**：
   - 已持久化总事件数 `count`；
   - 当前窗口范围：`inspect` 显示 `0..at`，`replay` 显示 `from..at` 与 `unit`（`event` / `turn`）、`returned` / `requested`、`eventsRead`；
   - 当 `replay` 返回 `partial: true` 时显示窗口不完整提醒；
   - 统计徽章：快照点数量（`hasSnapshot === true`）、`tool/call` 数、`failed === true` 的工具结果数。
2. **交互过滤栏（HTML 版）**：
   - 快捷开关：`仅看快照点`、`仅看工具调用/结果`、`仅看错误`；
   - 文本关键词搜索（实时过滤事件类型、工具名、文本内容）；
   - `全部展开` / `全部折叠`。
3. **Turn → Step 顺序状态机时间轴**：
   - 使用顺序状态机只向当前尾部 Turn/Step 追加事件，绝不按可能缺失的 `turn`/`step` 做全局 `Map` 聚合，严格保证展开后的 `seq` 顺序与原始 `events[]` 完全一致（兼容从 Step 中间开始的 Partial Replay）；
   - 每行左侧保留精确的原始 `seq` 序号，不重排、不丢失任何事件。
   - `tool/call` 显示工具名 `tool`；`tool/result` 若 `failed: true`，标红且默认展开；`turn/end` 显示 `reason`。
4. **切点高亮与快捷命令**：
   - 任何带 `hasSnapshot: true` 的 `step/start` 或 `step/end` 显示醒目快照徽章；
   - 提供一键复制按钮，自动携带产物中的 `--store`（存在时），并支持切换 Bash / PowerShell 引号格式，生成 `dsh-replay run --id <id> --event <seq> [--store <dir>]` 与 `compare` 命令。
5. **未导出文本提示**：
   - 若某条 `user/message` / `assistant/message` / `tool/result` 不含 `text` 字段（即上游未传 `--text`），显示温和提示：“文本未导出，可用 `--text` 重新查看”。

### 4.4 视图 C：`run` / `record` / `fork` / `recorder` / `error`

- **`run`**：复用单臂摘要卡片（`id`, `parent`, `cwd`, `at`, `boundary`, `turn`, `step`, `inherited`, `replay`, `variant`, `maxSteps`, `steps`, `modelCalls`, `attemptsWithoutMessage`, `toolCalls`, `toolErrors`, `model`, 五列独立 `usage`, `durationMs`, `timing`, `validity`, `scope`, `snapshot`），下方格式化展示 `finalText`（及可选 `error`）。
- **`record`**：展示 `id`、`store`、`root`、`status`、`reason`、`timing.totalMs`、`finalText`，列出全部 `checkpoints[]`（`seq`, `type`, `turn`, `step`, `commit`, `tree`, `untracked`, `ignored`, `scope`）；若 `missingCheckpoints[]` 非空，置顶红色告警表（`seq`, `error`）。
- **`fork`**：展示子会话 `id`、`parent`、`cwd`、`store`、`at`、`boundary`、`turn`、`step`、`inherited`、`snapshot` 及 `notRestored` 边界提示，标注 `modelCalls: 0`。
- **`recorder`**：展示生成的 `patch` 路径、`store` 和 `root`。
- **`error`**：醒目错误卡片展示 `error.message`。

---

## 5. 三入口形态与代码共享（CLI + 静态网页 + DSH 插件）

同一套**零 `node:*` 依赖的纯 ESM 渲染核心**同时驱动三个薄壳入口：

### 5.1 渲染核心（纯浏览器 + Node 双端兼容）
- `src/detect.mjs`：BOM 处理、JSON 解析与 Adapter 注册表分发。
- `src/adapters/replay-v1.mjs`：`replay` v1 协议归一化为统一 ViewModel（含顺序状态机时间轴与严格结构校验）。
- `src/diff.mjs`：标准 unified diff 解析器（文件块、hunk、行号与增删标记）与受限行级 diff。
- `src/escape.mjs`：HTML 转义、`<script type="application/json">` 安全序列化、动态 Markdown 围栏、表格转义与 Bash/PowerShell 安全引用。
- `src/view.mjs`：视图格式化与命令生成辅助函数。
- `src/render-html.mjs`：生成自包含单文件 HTML（内联 CSS、CSP、安全内嵌 JSON 与交互脚本）。
- `src/render-md.mjs`：生成适合粘贴进 GitHub PR / Issue 的精简 Markdown 摘要（指标表 + `<details>` 折叠 `finalText` 与 diff）。
- `src/index.mjs`：统一 ESM 导出入口。

### 5.2 入口一：CLI（`bin/cli.mjs`，M1）
```bash
# 管道直连
dsh-replay compare --id "$ID" --event "$CUT" --name concise --inject "简洁回答。" | dsh-reader --out compare.html

# 读取文件并输出 Markdown 摘要
dsh-reader trace.json --format md --out trace.md

# 覆盖已存在的输出文件（仍拒绝覆盖输入文件本身）
dsh-reader trace.json --out trace.html --force

# 从 stdin 管道输出 Markdown 到 stdout
dsh-replay inspect --id "$ID" --text | dsh-reader --format md
```
- 命令行签名：`dsh-reader [FILE] [--format html|md] [--out PATH] [--force] [--title TEXT]`
- 输入源：提供 `FILE` 则读文件，否则从 `stdin` 读取。
- 格式推断规则：显式 `--format` 优先；否则若 `--out` 以 `.md` / `.markdown` 结尾则用 `md`；其余默认 `html`。
- 输出安全：始终禁止输入与输出指向同一文件（按真实路径与 `dev`/`ino` 校验，覆盖符号链接与硬链接，即使传 `--force` 也拒绝）；输出文件已存在时需显式 `--force` / `-f`；写入采用同目录临时文件 + 原子 `rename`。
- 输出目标：提供 `--out` 则写入文件并提示路径，否则写入 `stdout`。

### 5.3 入口二：零安装静态网页（`web/index.html` → `dist/index.html`，M2）
- 通过 `scripts/build-web.mjs` 将 `src/` 纯 ESM 模块与 `web/index.html` 打包为单个离线静态页面 `dist/index.html`（无第三方构建工具），可直接部署到 GitHub Pages。
- 功能：
  - 拖拽 `.json` 文件 / 点击选择文件 / 直接粘贴 JSON 文本；
  - 内置脱敏样例（`compare` 与 `inspect`）一键预览；
  - 100% 本地浏览器解析与渲染，数据不上传服务器；
  - 多文件标签页切换；
  - 一键「导出离线单文件 HTML」下载当前报告。

### 5.4 入口三：DSH Web/Desktop 插件（M2，`dsh plugin --profile web add @dsh-agent-rsi/reader`）
- 声明 `dsh.bundle`（`cordis.patch.yml`）+ `dsh.client`，注册右侧栏 / 浮窗查看器：
  - 使用 `ctx.sidebarRightTabs.register(...)` + `sidebar.right.pane.tab` slot 渲染；
  - 提供 `guide` 引导页入口框（可手动选文件/拖入任意 `.json`）以及可选的 `/view <file>` 斜杠命令。
- **文件匹配边界（不抢占普通 JSON）**：
  - `patterns` **仅**自动认领专用后缀（`*.replay.json`、`*.eval.json`），绝不劫持 `package.json`、`tsconfig.json` 等通用 `*.json`；
  - 普通 `.json` 仅通过侧栏引导页或 `/view <path>` 显式打开。
- **渲染与强隔离（极薄外壳）**：
  - 读取目标 JSON 后直接调用核心 `renderHtml()`，写入 `<iframe sandbox="allow-scripts" srcdoc="...">`（**严格省略 `allow-same-origin`**）；
  - 与 DSH 宿主框架/CSS 零耦合，且对不可信输出形成天然 XSS 沙箱，绝对隔离宿主 DOM、会话与凭据。

---

## 6. 仓库目录结构

```text
reader/
├── DESIGN.md                 # 本设计规范
├── LICENSE                   # MIT License
├── README.md                 # 英文说明文档
├── README.zh-CN.md           # 中文说明文档
├── package.json              # @dsh-agent-rsi/reader (type: module, zero deps, Node >=22)
├── .github/workflows/ci.yml  # Ubuntu + Windows Node 22 CI
├── bin/
│   └── cli.mjs               # dsh-reader / dsh-rsi-reader CLI 入口（M1）
├── src/                      # 零 node:* 依赖的纯 ESM 核心（Node + 浏览器双端兼容）
│   ├── index.mjs             # 公共导出入口
│   ├── detect.mjs            # JSON 解析 + Adapter 注册表
│   ├── escape.mjs            # HTML / JSON-in-script / Markdown / shell 安全转义
│   ├── diff.mjs              # Unified diff 解析器 + 受限行级 diff
│   ├── view.mjs              # 格式化与快捷命令辅助
│   ├── render-html.mjs       # 单文件 HTML 渲染器
│   ├── render-md.mjs         # Markdown 摘要渲染器
│   └── adapters/
│       └── replay-v1.mjs     # replay v1 产物适配器（预留 eval-v1.mjs）
├── web/                      # 静态网页壳（M2：拖拽 / 粘贴 / 多标签 / 导出）
├── dsh/                      # DSH Web/Desktop 插件薄壳（M2：cordis.patch.yml + client）
├── scripts/
│   └── build-web.mjs         # 零依赖生成 dist/index.html（M2）
├── fixtures/                 # 脱敏的 replay v1 样例 JSON（供演示与测试）
└── test/                     # node:test 单元测试、diff 测试、XSS 与 CLI 测试
```

---

## 7. v0.1 里程碑计划

| 里程碑 | 目标范围 | 完成标准 |
| --- | --- | --- |
| **M1（核心引擎 + CLI）** | `detect`、`replay-v1`、`diff`、`escape`、`view`、`render-html`、`render-md`、`index`、`bin/cli.mjs` + 样例与测试 | `npm test` 全通过（含 XSS、`<\/script>`、动态围栏、null Token、截断 diff、`partial` 边界、无 `node:*` 导入、CLI 测试）；真实管道输出可用 |
| **M2（静态网页 + DSH 插件）** | 静态网页壳（`web/index.html`、`scripts/build-web.mjs`、GitHub Pages 工作流）与 DSH Web/Desktop 插件壳（`dsh.bundle` + `dsh.client` + `sidebarRightTabs` + `sandbox="allow-scripts"` iframe） | 本地构建单文件 `dist/index.html` 可离线使用；DSH 插件仅自动认领 `*.replay.json`/`*.eval.json` 并通过 `/view` 或引导页打开任意 `.json` |
| **M3（生态联动）** | 发布 `@dsh-agent-rsi/reader` 并在 `replay` README 补充阅读器链接 | 外部用户可通过 `npx` / 全局安装、Pages 或 `dsh plugin add` 使用；后续等 `eval` 协议稳定后接入 `src/adapters/eval-v1.mjs` |
