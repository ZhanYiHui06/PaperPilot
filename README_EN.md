<p align="center">
  <img src="src/assets/logo/PaperPilot_black.svg" alt="PaperPilot" width="220" />
</p>

<h3 align="center">Every step of writing a paper, on one desktop.</h3>

<p align="center">
  English &nbsp;·&nbsp; <a href="./README.md">简体中文</a>
  <br /><br />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-111111.svg" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-5B5A55.svg" />
  <img alt="Status" src="https://img.shields.io/badge/status-alpha-ca8a04.svg" />
</p>

<p align="center">
  <img src="./assets/readme/screenshots/overview.png" width="100%" alt="Project overview: the progress graph at the revision stage, with agent changes listed below, each one undoable." />
</p>

<details>
<summary><b>More screenshots</b> (demo data from <code>npm run seed:demo</code>; the UI is in Chinese)</summary>
<br />

| Projects | Experiments |
| --- | --- |
| <img src="./assets/readme/screenshots/projects.png" alt="Project list: one card per paper" /> | <img src="./assets/readme/screenshots/experiment-log.png" alt="Experiment log" /> |
| **LaTeX writing** | **Project overview** |
| <img src="./assets/readme/screenshots/writing.png" alt="LaTeX editor with PDF preview" /> | <img src="./assets/readme/screenshots/overview.png" alt="Progress graph and agent changes" /> |

</details>

## Why

Ideas live on sticky notes, code versions in folder names, results in spreadsheets, LaTeX in several editors, and reviews in your inbox. No single step is hard; the hard part is carrying things between tools.

PaperPilot keeps a paper's whole path, from idea to acceptance, in one desktop app. Each paper is a project with its own progress graph, code snapshots, experiments, LaTeX project and submission emails.

## From idea to acceptance

| Stage | Module | What it does |
| --- | --- | --- |
| Idea | **Projects · Notes** | Card-based home with tags; per-project Markdown notes for ideas, reading notes and meetings |
| Coding | **Code versions** | Snapshots with diffs and AI summaries; compare any two versions |
| Experiments | **Experiments** | Parameters, datasets, metrics and notes, edited as a table or key-value pairs |
| Writing | **LaTeX** | CodeMirror editor, multi-file projects, version history and PDF preview |
| Submission | **Submissions** | Fetches mail over IMAP, keeps what matches the paper title, AI sorts and summarizes reviews |
| Throughout | **Progress graph · Export** | See where the paper stands; branch off after a rejection; export everything as a backup |
| Throughout | **Agent access (MCP)** | Let Claude Code, Cursor and other AI agents read projects, log experiments and advance progress |

## Connect an AI agent

PaperPilot ships a local MCP server. Your agent starts it on your computer; no cloud server is involved.

1. Open **Settings → Agent 接入 (MCP)**, pick a client (Claude Code, Claude Desktop, Cursor, VS Code, Codex, Windsurf) and copy its config.
2. Read-only by default: the agent can see projects, experiments and submission emails.
3. Turn on **允许 agent 写入** (allow writes) to let it create and update experiments and advance progress. It cannot delete anything or mark a paper accepted or rejected; every change is listed on the project overview and can be undone.

## Where your data goes

- Everything is stored in a local SQLite database, never uploaded to a PaperPilot server.
- Notes are plain `.md` files under `notes/<project id>/` in the app data folder, with images in `assets/`; open them in Obsidian or Typora.
- Mail is fetched straight from your server over IMAP; credentials stay in the local database.
- LLM requests go from your device to the provider you configure (OpenAI-compatible API, DeepSeek by default).
- The MCP server runs only on your machine and talks to the agent over stdio.

## Getting started

Requires Node.js ≥ 18 and npm ≥ 9, on Windows, macOS or Linux.

```bash
npm install          # also builds native modules such as better-sqlite3
npm run dev          # start the desktop app
npm run seed:demo    # optional: add 5 demo projects
```

The demo data covers accepted, rejected-and-resubmitted, under-revision, experimenting and idea stages, with code versions, experiments, emails and LaTeX files.

For UI-only work, `npm run dev:web` runs the renderer in a browser with mock data. `npm test` runs the tests inside Electron's Node.

In dev mode the LLM config starts with an empty API key. To pre-fill a DeepSeek key:

```bash
DEEPSEEK_API_KEY=your-key-here npm run dev                  # bash / zsh
$env:DEEPSEEK_API_KEY = "your-key-here"; npm run dev        # PowerShell
```

Production builds never bundle an API key; users enter it under **Settings → AI 模型** (AI model).

### Sandbox mode (optional)

If the environment can't write to the OS user directory (e.g. a restricted IDE sandbox), sandbox mode keeps user data in `.data/electron/` inside the project, uses `paperpilot_dev.db`, and runs SQLite in MEMORY journal mode.

```bash
npm run dev:sandbox          # same as PAPER_PILOT_SANDBOX=1 npm run dev, works on Windows too
npm run seed:demo:sandbox    # writes .data/electron/paperpilot_dev.db
```

Without it, development behaves like production: OS user directory and WAL journal mode.

<details>
<summary><b>Build and package</b></summary>

```bash
npm run build        # compile main + renderer

npm run dist:win     # Windows x64 + arm64
npm run dist:mac     # macOS x64 + arm64
npm run dist:linux   # Linux x64 + arm64
```

</details>

## LaTeX engines

| Engine | Type | Notes |
| --- | --- | --- |
| **tectonic** | Bundled | Default, nothing to install; downloads on first use |
| **pdflatex** | System | Needs a TeX distribution (TeX Live / MiKTeX) |
| **xelatex** | System | CJK support; needs a TeX distribution |
| **lualatex** | System | Needs a TeX distribution |

System engines run 3 passes for cross-references and write to `.build/`. Switch engines under **Settings → LaTeX 编译**.

<details>
<summary><b>Tech stack</b></summary>

- **Runtime**: Electron 33 + Vite 6 + React 19 + TypeScript 5.7
- **UI**: in-house kit in `src/ui` ([Base UI](https://base-ui.com) unstyled primitives + Tailwind CSS 4, tokens in `src/theme/tokens.ts`) + lucide-react + Geist fonts
- **Animation**: [motion](https://github.com/motiondivision/motion) (shared transitions in `src/lib/motion.ts`)
- **Database**: better-sqlite3 (local-first)
- **AI**: LangChain + OpenAI-compatible API (DeepSeek by default)
- **Agent access**: @modelcontextprotocol/sdk (local stdio MCP server)
- **Email**: imapflow + mailparser
- **Graph**: @xyflow/react (progress graph)
- **Editor**: CodeMirror 5 (LaTeX highlighting)
- **State**: Zustand + React Router 7

</details>

<details>
<summary><b>Project structure</b></summary>

```
PaperPilot/
├── electron/              # Electron main process
│   ├── index.ts           # Main entry
│   ├── preload.ts         # Preload script (IPC bridge)
│   └── ipc/               # IPC handlers (db/email/git/latex/llm/mcp/notes/window)
├── mcp/                   # Local MCP server for AI agents
├── src/                   # Renderer (React)
│   ├── components/        # Layout and shared components
│   ├── modules/           # Feature modules
│   │   ├── project-list/  # Home project list
│   │   ├── dashboard/     # Project overview and progress graph
│   │   ├── notes/         # Markdown notes
│   │   ├── code-manager/  # Code versions
│   │   ├── experiment-manager/  # Experiments
│   │   ├── latex-editor/  # LaTeX editor
│   │   ├── submission-manager/  # Submissions and email
│   │   ├── data-export/   # Data export
│   │   ├── settings/      # Settings
│   │   ├── archive/       # Archive
│   │   └── about/         # About
│   ├── stores/            # Zustand state
│   ├── lib/               # Utilities and config
│   └── assets/            # Static assets
├── database/              # Schema and data access
├── shared/                # Types shared by main and renderer
├── scripts/               # Build, icon and seed scripts
├── resources/             # App icon
└── package.json           # Deps and scripts; the "build" field is the packaging config
```

</details>

## Contributing

PaperPilot is in alpha and some interfaces will change. Issues and pull requests are welcome; please fill in the [PR template](./.github/pull_request_template.md). Architecture decisions are recorded in [DECISIONS.md](./DECISIONS.md).

## License

[MIT License](./LICENSE) © 2026 ZhanYiHui06
