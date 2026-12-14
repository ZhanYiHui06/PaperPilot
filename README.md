<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="PaperPilot：写论文的每一步，收进同一个桌面。进度图谱从选题、编码、实验、撰写、待投稿、已投稿走到已录用，被拒稿时可以长出旁生分支转投。" />
</p>

<p align="center">
  <a href="./README_EN.md">English</a> &nbsp;·&nbsp; 简体中文
  <br /><br />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-111111.svg" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-5B5A55.svg" />
  <img alt="Status" src="https://img.shields.io/badge/status-alpha-ca8a04.svg" />
</p>

<p align="center">
  <img src="./assets/readme/screenshots/overview.png" width="100%" alt="项目概览：进度图谱走到待返修，下方列出 agent 的改动，每条都可以撤销。" />
</p>

<details>
<summary><b>更多截图</b>（演示数据来自 <code>npm run seed:demo</code>）</summary>
<br />

| 项目首页 | 实验记录 |
| --- | --- |
| <img src="./assets/readme/screenshots/projects.png" alt="项目首页：每篇论文一张卡片" /> | <img src="./assets/readme/screenshots/experiment-log.png" alt="实验记录" /> |
| **LaTeX 撰写** | **项目概览** |
| <img src="./assets/readme/screenshots/writing.png" alt="LaTeX 编辑器与 PDF 预览" /> | <img src="./assets/readme/screenshots/overview.png" alt="进度图谱与 agent 改动" /> |

</details>

## 它解决什么

选题记在便签里，代码版本靠文件夹名区分，实验数据塞在表格里，LaTeX 在几个编辑器之间来回粘，投稿邮件淹没在收件箱。每一步都不难，难的是你成了这些工具之间的搬运工。

PaperPilot 把一篇论文从选题到录用的全过程收进一个桌面应用。每篇论文是一个项目，项目里有它自己的进度图、代码快照、实验记录、LaTeX 工程和投稿邮件。它不替你思考，只是让你不用再到处找东西。

## 一篇论文，一路走下来

| 阶段 | 用到的模块 | 它帮你做什么 |
| --- | --- | --- |
| 选题 | **项目管理 · 笔记** | 卡片式首页，标签整理；每个项目自带 Markdown 笔记，记想法、文献摘录和组会讨论 |
| 编码 | **代码版本** | 记录每次代码快照，自动生成 diff 和 AI 摘要，按版本对比回溯 |
| 实验 | **实验记录** | 结构化登记参数、数据集、指标和笔记，表格与键值两种编辑方式 |
| 撰写 | **LaTeX 撰写** | 内置 CodeMirror 编辑器、多文件工程、版本记录和 PDF 预览 |
| 投稿 | **投稿追踪** | IMAP 拉取邮件，按论文标题筛出相关往来，AI 归类并摘要审稿意见 |
| 全程 | **进度图谱 · 数据导出** | 一张图看清论文走到哪一步，拒稿可转投；一键导出全部数据备份 |
| 全程 | **Agent 接入（MCP）** | 让 Claude Code、Cursor 等 AI agent 读取项目、登记实验、推进进度 |

## 让 AI agent 接入

PaperPilot 自带一个本地 MCP 服务，agent 在你的电脑上直接启动它，不经过任何云端服务器。

1. 打开「设置 → Agent 接入 (MCP)」，选择客户端（Claude Code、Claude Desktop、Cursor、VS Code、Codex、Windsurf），复制配置。
2. 默认只读：agent 可以查看项目、实验和投稿邮件。
3. 打开「允许 agent 写入」后，agent 可以新建、更新实验和推进投稿进度。它不能删除内容，也不能标记录用或拒稿；每处改动都列在项目概览里，可以一键撤销。

## 数据去哪了

<p align="center">
  <img src="./assets/readme/data-flow.svg" width="100%" alt="项目、代码快照、实验、LaTeX 工程和邮件凭据都保存在本机。只有三类请求会离开设备：IMAP 拉取你的邮箱、调用你配置的 LLM 生成摘要、tectonic 首次使用时下载引擎与宏包。" />
</p>

- 所有数据存在本地 SQLite 数据库里，不上传到任何 PaperPilot 服务器。
- 笔记是普通的 `.md` 文件，放在应用数据目录的 `notes/<项目 ID>/` 下，图片在同目录的 `assets/` 里，可以直接用 Obsidian、Typora 等编辑器打开。
- 邮件通过 IMAP 直接从你的邮箱服务器拉取，凭据只存在本地数据库。
- LLM 请求从你的设备直接发给你配置的服务商（OpenAI 兼容接口，默认 DeepSeek）。
- MCP 服务只在本机运行，agent 通过标准输入输出和它通信。

## 快速开始

需要 Node.js ≥ 18、npm ≥ 9，Windows / macOS / Linux 均可。

```bash
npm install          # 会自动编译 better-sqlite3 等原生模块
npm run dev          # 启动桌面应用
npm run seed:demo    # 可选：写入 5 个演示项目，体验完整流程
```

只改界面时可以用 `npm run dev:web`，在浏览器里打开，数据来自 mock。测试用 `npm test`，在 Electron 自带的 Node 里运行。

演示数据覆盖已录用、拒稿转投、待返修、实验中、选题中五种状态，并附带代码版本、实验记录、邮件和 LaTeX 工程文件。

开发模式下 LLM 配置以空 API Key 初始化。想预填 DeepSeek Key，可以在启动前设置环境变量：

```bash
DEEPSEEK_API_KEY=your-key-here npm run dev                  # bash / zsh
$env:DEEPSEEK_API_KEY = "your-key-here"; npm run dev        # PowerShell
```

生产构建永远不会打包 API Key，用户需要在「设置 → AI 模型」里自己填写。

### 沙箱模式（可选）

如果运行环境禁止写入系统用户目录（例如受限的 IDE 沙箱），可以显式开启沙箱模式：用户数据改写到项目下的 `.data/electron/`，数据库使用 `paperpilot_dev.db`，并以 MEMORY 日志模式运行。

```bash
npm run dev:sandbox          # 等价于 PAPER_PILOT_SANDBOX=1 npm run dev，Windows 下同样可用
npm run seed:demo:sandbox    # 写入 .data/electron/paperpilot_dev.db
```

不设置该变量时，开发与生产行为一致：使用系统用户目录与 WAL 日志模式。

<details>
<summary><b>构建与打包</b></summary>

```bash
npm run build        # 编译主进程 + 渲染进程

npm run dist:win     # Windows x64 + arm64
npm run dist:mac     # macOS x64 + arm64
npm run dist:linux   # Linux x64 + arm64
```

</details>

## LaTeX 引擎

| 引擎 | 类型 | 说明 |
| --- | --- | --- |
| **tectonic** | 内置 | 默认引擎，无需额外安装，首次使用自动下载 |
| **pdflatex** | 系统 | 需要本地 TeX 发行版（TeX Live / MiKTeX） |
| **xelatex** | 系统 | 支持中文，需要本地 TeX 发行版 |
| **lualatex** | 系统 | 需要本地 TeX 发行版 |

系统引擎会编译 3 次以处理交叉引用，输出到 `.build/` 子目录。在「设置 → LaTeX 编译」里切换。

<details>
<summary><b>技术栈</b></summary>

- **运行时**：Electron 33 + Vite 6 + React 19 + TypeScript 5.7
- **UI**：自建组件库 `src/ui`（[Base UI](https://base-ui.com) 无样式原语 + Tailwind CSS 4，设计令牌见 `src/theme/tokens.ts`）+ lucide-react + Geist 字体
- **动画**：[motion](https://github.com/motiondivision/motion)（统一的进入 / 离开 / 移动过渡，见 `src/lib/motion.ts`）
- **数据库**：better-sqlite3（本地优先，数据不出设备）
- **AI**：LangChain + OpenAI 兼容接口（默认 DeepSeek）
- **Agent 接入**：@modelcontextprotocol/sdk（本地 stdio MCP 服务）
- **邮件**：imapflow + mailparser
- **图表**：@xyflow/react（进度节点图）
- **编辑器**：CodeMirror 5（LaTeX 语法高亮）
- **状态**：Zustand + React Router 7

</details>

<details>
<summary><b>项目结构</b></summary>

```
PaperPilot/
├── electron/              # Electron 主进程
│   ├── index.ts           # 主进程入口
│   ├── preload.ts         # 预加载脚本（IPC 桥）
│   └── ipc/               # IPC 处理器（db/email/git/latex/llm/mcp/notes/window）
├── mcp/                   # 本地 MCP 服务（供 AI agent 调用）
├── src/                   # 渲染进程（React）
│   ├── components/        # 布局与共享组件
│   ├── modules/           # 功能模块（按领域划分）
│   │   ├── project-list/  # 首页项目列表
│   │   ├── dashboard/     # 项目详情与进度图谱
│   │   ├── notes/         # Markdown 笔记
│   │   ├── code-manager/  # 代码版本管理
│   │   ├── experiment-manager/  # 实验记录
│   │   ├── latex-editor/  # LaTeX 编辑器
│   │   ├── submission-manager/  # 投稿与邮件追踪
│   │   ├── data-export/   # 数据导出
│   │   ├── settings/      # 设置中心
│   │   ├── archive/       # 归档
│   │   └── about/         # 关于
│   ├── stores/            # Zustand 状态
│   ├── lib/               # 工具与配置
│   └── assets/            # 静态资源
├── database/              # 数据库 schema 与访问层
├── shared/                # 主进程/渲染进程共享类型
├── scripts/               # 构建、图标、种子数据脚本
├── resources/             # 应用图标
└── package.json           # 依赖与脚本；"build" 字段是打包配置
```

</details>

## 参与

目前处于 alpha 阶段，部分接口还会调整。欢迎提 Issue 和 Pull Request。PR 请按 [模板](./.github/pull_request_template.md) 填写，架构上的取舍记录在 [DECISIONS.md](./DECISIONS.md)。

## 许可证

[MIT License](./LICENSE) © 2026 ZhanYiHui06
