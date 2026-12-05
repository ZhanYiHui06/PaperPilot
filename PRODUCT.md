# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

主要用户是计算机与 AI 方向的硕博研究生和科研人员：自己写论文、自己投稿，目标是 CVPR、NeurIPS 这类会议。仓库里的演示数据与截图都以这类论文为例（用户确认）。

## Product Purpose

PaperPilot 把一篇论文从选题到录用的全过程收进一个桌面应用。每篇论文是一个项目，项目里有自己的进度图、代码快照、实验记录、LaTeX 工程和投稿邮件。它不替用户思考，只是不让用户在多个工具之间搬运。成功意味着用户不用再到处找东西。

## Positioning

以下三条机制构成定位，用户确认在界面重做时都不能丢：

1. 一项目一论文：选题、编码、实验、撰写、投稿、导出都在同一个桌面应用里。
2. 本地优先：所有数据存在本机 SQLite，不上传任何 PaperPilot 服务器。
3. 进度图谱：一张图看清论文走到哪一步，被拒稿时可以长出旁生分支转投。

AI 摘要与邮件归类是已实现的能力，但用户没有把它列为定位核心。

## Operating Context

- 桌面应用，支持 Windows / macOS / Linux（Electron 33 + React 19 渲染层）。
- 数据保存在本机 SQLite（better-sqlite3）。
- 邮件通过 IMAP 从用户自己的邮箱拉取，凭据只存本地数据库。
- LLM 请求从用户设备直连其配置的 OpenAI 兼容服务商（默认 DeepSeek）；生产构建不打包 API Key。
- LaTeX 引擎：内置 tectonic（首次使用自动下载），可选系统 pdflatex / xelatex / lualatex。
- 代码版本与 git 仓库路径相关；`npm run seed:demo` 可写入 5 个演示项目。
- 受限环境可显式开启沙箱模式（`PAPER_PILOT_SANDBOX=1`），把用户数据改写到项目下的 `.data/electron/`。

## Capabilities and Constraints

已实现能力（仓库证据）：项目管理（进行中 / 已归档）、项目总览与进度图谱、代码版本（快照、diff、AI 摘要）、实验记录（表格与键值两种编辑方式）、LaTeX 多文件工程与版本记录和 PDF 预览、投稿邮件追踪（IMAP 拉取、按标题筛选、AI 归类与摘要）、数据导出、设置中心（LLM、邮箱、LaTeX 引擎、Git、主题）、归档、关于页。

约束：

- alpha 阶段，部分接口还会调整。
- MIT 许可。

未确认（用户没有把这两项列为不可动承诺）：

- 功能范围与数据契约（SQLite schema、IPC 契约）在重做中是否可以变更。
- 桌面端形态与现有技术栈（Electron / React / @lobehub/ui / Ant Design）是否可以更换。

## Brand Commitments

- 产品名 PaperPilot 保留。
- 现有应用图标与 README 中的视觉资源（`resources/`、`assets/readme/`）保留。
- 隐私承诺：数据不出本机，不上传任何 PaperPilot 服务器。
- 语气："不替你思考，只是让你不用再到处找东西"；文案不夸大 AI 能力。

## Evidence on Hand

- 真实界面截图：`assets/readme/showcase.png` 与 `assets/readme/screenshots/*.png`（来自 `npm run seed:demo` 的演示数据）。
- 说明性图示：`assets/readme/hero.svg`、`assets/readme/data-flow.svg`。
- 演示数据覆盖已录用、拒稿转投、待返修、实验中、选题中五种状态，并附带代码版本、实验记录、邮件和 LaTeX 工程文件。
- 没有真实用户证言、客户案例、基准数据或定价信息；后续工作不得编造。

## Product Principles

1. 一篇论文一个项目，全流程在一处。
2. 本地优先，数据不出本机。
3. 进度可见，被拒稿也能继续走（转投分支）。
4. 不替用户思考：AI 只做摘要与归类，不做决策。
