# PaperPilot 界面重构 · 页面规范设计

> 交付物：本文件（页面规范）+ `paperpilot-ui.design` 画布项目（14 个高保真页面）。
> 规范来源说明：本轮选定的 TraeWork 设计库准备超时、不可读取，因此**未使用任何设计库文件**；
> 本规范由 Main Agent 依据产品事实自建（单一品牌色相 + 暖纸灰中性色 + 4 级字号体系）。
> 设计库恢复后可按同一信息层级重新套用 token。

---

## 1. 产品事实基线（不可编造）

来源：`shared/types.ts`、`src/App.tsx`、`database/schema.sql`、`src/modules/*`。

| 实体 | 关键字段 | 枚举 / 说明 |
| --- | --- | --- |
| Project | `title` `description` `target_venue` `tags[]` `phase` `status` `created_at` `updated_at` | `status`: active / archived |
| ProgressNode | `phase` `label` `status` `order_index` `parent_branch_id` | `status`: pending / in_progress / done / skipped；`parent_branch_id` 用于拒稿后转投分支 |
| SubmissionBranch | `label` `target_venue` `status` | 一篇论文可有多条投稿分支 |
| CodeVersion | `version_label` `ai_summary` `timestamp` `git_commit_hash` `diff_text` `tags[]` `file_content` | AI 摘要由 LLM 生成 |
| Experiment | `name` `experiment_type` `dataset` `model` `hyperparameters{}` `metrics{}` `notes` `status` | `experiment_type`: comparison / ablation / sensitivity / other |
| LatexVersion | `version_label` `ai_summary` `timestamp` `git_commit_hash` | 与 LaTeX 工程文件树配套 |
| Email | `subject` `sender` `received_at` `email_type` `ai_summary` `is_read` `is_important` `raw_content` | `email_type`: review / decision / revision / other；IMAP 同步 + LLM 归类与摘要 |
| LLMConfig | `provider` `api_key` `model` `base_url` | 用于代码/实验/LaTeX/邮件摘要与邮件归类 |
| EmailConfig | `host` `port` `username` `password` `ssl` `sync_days` | IMAP；`sync_days`: 7/30/90/180/365 |
| GitConfig | `default_repo_path` | 代码版本读取 git status / diff / commits |
| AppConfig | `theme` | light / dark |
| LaTeX | 引擎 `tectonic`（内置）/ `pdflatex` / `xelatex` / `lualatex`；存储路径可自定义；支持 zip 导入、文件树、主文件设置、编译日志、PDF 预览 | |
| 导出 | 格式 `json` / `markdown`；范围按模块勾选；通过系统保存对话框写出文件 | |

**阶段枚举（中文术语，全站统一）**：选题 → 编码 → 实验 → 撰写 → 待投稿 → 已投稿 → 被拒稿 / 待返修 / 已返修 → 已录用。

**模块术语（中文，全站统一）**：项目库、总览、代码版本、实验记录、论文撰写、投稿追踪、数据导出、归档库、设置、关于。

**全局能力**：IMAP 邮件同步与 LLM 归类、LLM 摘要、Git 状态/差异/提交、LaTeX 编译与 PDF 预览、系统文件对话框、本地 SQLite、主题切换。

---

## 2. 信息架构重设计

### 2.1 重设计原则

1. **阶段优先于模块**：论文生命周期是唯一主轴。所有项目内页面先回答「现在处在哪个阶段、下一步做什么」，再展开模块内容。
2. **行动优先于陈列**：首屏第一层永远是「需要你处理的事」（截止、待返修、未读审稿邮件、待同步），而不是卡片墙。
3. **证据优先于描述**：每个模块先给可核验的事实（提交哈希、时间戳、指标数值、邮件时间），AI 摘要作为二级信息并标注来源。
4. **一篇论文一个上下文**：项目内所有页面共享同一「论文身份区」，避免在每个模块重复标题与目标会议。
5. **层级显式化**：每页固定三级——L1 焦点（当前阶段 / 下一步 / 最新结果）、L2 主工作面、L3 支撑事实（时间线、参数、原文）。

### 2.2 全站地图

```
项目库（首页）
├─ 行动队列（L1）           ← 跨论文：截止 / 待返修 / 未读审稿邮件 / 待同步
├─ 阶段泳道（L2）           ← 按阶段分组的论文
└─ 新建项目（弹窗态）

论文工作区（当前论文上下文）
├─ 总览      阶段轨道 + 进度图谱 + 下一步 + 关键事实
├─ 代码版本  最新快照 + AI 变更摘要 + 版本时间线 → 版本对比（浮层态）
├─ 实验记录  指标对比表 + 实验列表 + 参数/笔记
├─ 论文撰写  编辑器 + PDF 预览 + 文件树 + 版本快照
├─ 投稿追踪  投稿分支状态 + 邮件往来（AI 归类） → 审稿邮件详情（浮层态）
└─ 数据导出  导出范围 + 格式 + 完整性校验 + 历史记录

归档库 · 设置 · 关于 · 页面未找到
```

### 2.3 全局导航结构

- **左侧固定导航栏（全局）**：项目库、归档库、设置、关于。当前项 `data-active="true"`。
- **论文上下文区（项目内）**：返回项目库、论文标题、目标会议、当前阶段、更新时间 + 六个模块标签（总览 / 代码版本 / 实验记录 / 论文撰写 / 投稿追踪 / 数据导出）。
- **窗口标题栏**：产品名、全局搜索入口、同步状态、主题切换、窗口控制（最小化 / 最大化 / 关闭）。

---

## 3. 全局设计规范

### 3.1 色彩（`colors_and_type.css`）

- 品牌主色：**唯一色相** 墨蓝 `--pp-primary` `#1F4E9C`（含 50–900 明度阶）。禁止第二品牌色相，禁止 `--pp-secondary` / `--pp-accent`。
- 中性：暖纸灰。`--pp-background` `#F6F5F1`、`--pp-card` `#FFFFFF`、`--pp-muted` `#EFEDE7`、`--pp-surface-2` `#F2F0EA`、`--pp-border` `#E2DFD7`。
- 文本：`--pp-foreground` `#1A1917`（主）、`--pp-ink-2` `#57544D`（次）、`--pp-ink-3` `#8C887E`（三级/占位）。
- 状态色仅用于状态：`--state-success` `#2F7A54`、`--state-warning` `#A8710F`、`--state-error` `#B3261E`、`--state-info` `#2E6E9E`。不得用于分类、标签装饰、卡片着色。
- 页面内**只允许**使用 `var(--pp-*)` 与 `var(--state-*)`，禁止硬编码 hex / rgb / Tailwind 具名色（`bg-blue-500` 等）。
- 深色模式：`<html class="dark">` 下的同名变量覆盖（已在 CSS 中定义），不得出现纯黑 `#000` / 纯白 `#FFF` 大面积底色。

### 3.2 字号（全项目仅 4 级）

| 角色 | 字号 | 行高 | 字重 | 类名 |
| --- | --- | --- | --- | --- |
| 页面标题 | 24px | 1.25 | 600 | `.pp-title` |
| 区块标题 | 18px | 1.3 | 600 | `.pp-section` |
| 正文 / 卡片标题 | 14px | 1.6 / 1.5 | 400 / 600 | `.pp-body` / `.pp-strong` |
| 辅助说明 | 12px | 1.5 | 400 | `.pp-caption` |
| 等宽（代码/哈希/路径） | 14px | 1.6 | 500 | `.pp-mono` |

禁止出现 13px / 15px / 16px 字号；禁止同屏超过 4 个字号。数字统一 `font-variant-numeric: tabular-nums`（`.pp-num`）。
中文标题必须 `text-wrap: balance` + `word-break: keep-all`；标题是名词短语，≤ 8 个汉字。

### 3.3 间距 / 圆角 / 阴影 / 边框

- 间距只用 `--pp-space-1..6`（4 / 8 / 12 / 16 / 24 / 32px）。区块内 16–24px，区块间 24–32px。
- 圆角：`--pp-radius-sm` 4px（标签、密集控件）、`--pp-radius-md` 8px（按钮、输入、卡片）、`--pp-radius-lg` 12px（大面板/浮层）。同屏不超过 2 级圆角；中文超过 4 字的标签不得用胶囊圆角。
- 阴影：静态层只用 `--pp-shadow-static`（alpha ≤ 0.05）；浮层（弹窗/抽屉/下拉）用 `--pp-shadow-popover` / `--pp-shadow-modal`。静态卡片优先「边框或表面分层」，不叠加阴影。
- 边框：统一 `1px solid var(--pp-line)`。禁止彩色边框、浏览器默认边框、左侧色条装饰。

### 3.4 组件与交互

- 图标：仅 Lucide（`<i data-lucide="...">`），统一 1.5px 线宽，尺寸只用 16 / 20 / 24。禁止 emoji 充当图标。
- 按钮：每屏最多 1 个主按钮（`--pp-primary` 填充）；次按钮为描边；文字按钮无底色。主按钮文案 2–6 字。
- 卡片：必须承载信息价值，禁止三层嵌套卡片；同组卡片高度对齐。
- 表格：表头 `--pp-ink-3`、行高 ≥ 44px、数字右对齐并用 `.pp-num`、行分隔用 `--pp-line`。
- 状态覆盖：任何动态区块在规范中必须写明「加载 / 空 / 错误 / 有数据 / 边界」五种状态的呈现方式（页面稿展示「有数据」态，其余在本文档中定义）。
- 动效：只过渡 `transform` / `opacity`；`transition: all` 禁用；必须提供 `@media (prefers-reduced-motion: reduce)` 降级。
- 可访问性：正文对比度 ≥ 4.5:1；可点击元素为 `<button>` / `<a href>`；表单控件必须有 `<label>`；焦点可见（`.pp-focus`）。
- 禁止：渐变背景、彩色图标方块墙、霓虹光晕、装饰性几何粒子、编造的无来源指标、Lorem 文案。

### 3.5 布局

- 桌面端：内容列 `max-width: 1180px`，左右内边距 32px；主工作面用 CSS Grid / Flex（12 列，gap 24px）。
- 应用框架为 app-shell：标题栏 + 左导航 + 内容列；主滚动区为 `.pp-scroll`（`overflow-y-auto`）。
- 禁止用 `position: absolute` 排布常规行/列表/卡片/表单；仅允许用于浮层、角标、装饰层。
- 首屏必须完整呈现 L1 与 L2 的关键区域，禁止把主内容推到折叠线以下。

---

## 4. 应用框架契约（`partials/project-shell.html`）

所有 14 个页面共享同一框架片段。页面 Sub-Agent **必须原样内联**该片段，只允许替换下列 slot。

```html
<!-- SLOT: contextHeader   页面上下文区（项目页：论文身份 + 模块标签；全局页：页面标题区） -->
<!-- SLOT: pageBody        页面主体（页面私有区域，允许 page-critical-layout 样式块） -->
<!-- SLOT: activeNavItem   全局导航当前项：把当前项的 data-dom-id="nav-xxx" 替换为 data-active="true" -->
```

框架结构（由 project-shell 节点生成，页面不得改动其结构与类名）：

```
div.pp-app[data-viewport-mode="app-shell"]
├─ header.pp-titlebar        产品名 / 全局搜索 / 同步状态 / 主题切换 / 窗口控制
└─ div.pp-body
   ├─ nav.pp-rail            全局导航：项目库 / 归档库 / 设置 / 关于
   └─ div.pp-content
      ├─ (SLOT contextHeader)
      ├─ div.pp-scroll.overflow-y-auto[data-scroll-region="primary"]
      │   └─ (SLOT pageBody)
      └─ div[data-region="state-overlay"][data-state="absent"]   ← 浮层状态容器（派生页填充）
```

框架自带 `<style id="critical-layout">`（静态 CSS，含 app-shell 高度与滚动区规则），页面不得覆盖其选择器。

### 4.1 全局导航 domId（框架内固定）

| 导航项 | domId | 目标页 |
| --- | --- | --- |
| 项目库 | `nav-projects` | `page-projects` |
| 归档库 | `nav-archive` | `page-archive` |
| 设置 | `nav-settings` | `page-settings` |
| 关于 | `nav-about` | `page-about` |

### 4.2 论文上下文区（项目页共用，canonical HTML）

项目页（总览 / 代码版本 / 实验记录 / 论文撰写 / 投稿追踪 / 数据导出，及其派生页）在 `contextHeader` slot 中使用下列结构，**除当前模块标签外不得改动**：

```html
<section class="pp-context" data-region="context-header">
  <div class="pp-context-row">
    <a class="pp-back pp-focus" data-dom-id="back-projects" href="#projects">
      <i data-lucide="arrow-left" class="pp-icon-16"></i><span>项目库</span>
    </a>
    <div class="pp-context-identity">
      <h1 class="pp-title">面向长文档检索的层次化稠密检索方法</h1>
      <p class="pp-caption">目标会议 ACL 2027 · 当前阶段 实验 · 更新于 2026-12-04 21:18</p>
    </div>
    <div class="pp-context-meta">
      <span class="pp-tag">实验</span>
      <span class="pp-caption pp-num">第 2 条投稿分支</span>
    </div>
  </div>
  <nav class="pp-tabs" aria-label="论文模块">
    <a class="pp-tab" data-dom-id="tab-overview" href="#overview">总览</a>
    <a class="pp-tab" data-dom-id="tab-code" href="#code">代码版本</a>
    <a class="pp-tab" data-dom-id="tab-experiments" href="#experiments">实验记录</a>
    <a class="pp-tab" data-dom-id="tab-writing" href="#writing">论文撰写</a>
    <a class="pp-tab" data-dom-id="tab-submission" href="#submission">投稿追踪</a>
    <a class="pp-tab" data-dom-id="tab-export" href="#export">数据导出</a>
  </nav>
</section>
```

当前模块的标签必须写成 `<a class="pp-tab" data-active="true" href="#...">模块名</a>`（**去掉** `data-dom-id`），其余 5 个标签保持原样。
论文身份文案（标题 / 目标会议 / 阶段 / 更新时间）在全部项目页必须完全一致。

---

## 5. 交互接线规范

### 5.1 可见链路（业务主线，最多 6 条，线性）

| 源页 | domId | 目标页 | 语义 |
| --- | --- | --- | --- |
| 项目库 | `cta-open-project` | `page-overview` | 打开论文 |
| 项目总览 | `cta-next-code` | `page-code-versions` | 进入编码阶段 |
| 代码版本 | `cta-next-experiments` | `page-experiments` | 进入实验阶段 |
| 实验记录 | `cta-next-writing` | `page-writing` | 进入撰写阶段 |
| 论文撰写 | `cta-next-submission` | `page-submission` | 进入投稿阶段 |
| 投稿追踪 | `cta-next-export` | `page-export` | 归档与导出 |

### 5.2 隐藏交互（`hideEdge: true`）

- 全局导航 `nav-projects` / `nav-archive` / `nav-settings` / `nav-about`（每页注册除自身外的全部项）。
- 模块标签 `tab-*`（每页注册除自身外的全部 5 项）、返回 `back-projects`。
- 状态入口：项目库 `open-project-new` → `page-project-new`；代码版本 `open-code-compare` → `page-code-compare`；投稿追踪 `open-submission-detail` → `page-submission-detail`。
- 浮层返回：派生页 `backdrop-close`、`modal-close` / `panel-close`、`modal-cancel` / `back-code` / `back-submission` → 各自基础页。
- 项目库论文卡片 `card-project-1` / `card-project-2` / `card-project-3` → `page-overview`。
- 页面未找到 `cta-back-projects` → `page-projects`。

### 5.3 domId 硬性规则

- `data-dom-id` 只能由本规范给定，页面不得新增、改名或删除已声明的 domId。
- 已声明的 domId 必须真实出现在对应页面的可点击元素上（`<a>` 或 `<button>`）。
- 派生页必须完整保留基础页的全部 domId（含被浮层遮住的元素）。

---

## 6. 逐页规范

> 每页「状态覆盖」中，除「有数据」外均以规范定义；页面稿只渲染「有数据」态。

### 6.1 项目库 `pages/projects.html`（`page-projects`）

- **信息层级**
  - L1 行动队列：需要你处理（4 条：投稿截止 6 天、待返修 2 条审稿意见、未读决定信 1 封、LaTeX 引擎待更新）。每条含标题、来源论文、期限、单一操作。
  - L2 阶段泳道：按阶段分组（进行中 3 篇：实验 / 撰写 / 待投稿；已投稿 1 篇；被拒稿 1 篇），每篇显示标题、目标会议、标签、更新时间。
  - L3 支撑：排序（最近更新 / 最近创建 / 标题）、搜索（标题/描述/会议/标签）、新建项目入口。
- **区域**：页面标题区 → 行动队列 → 阶段泳道 → 排序与搜索条。
- **domId**：`cta-open-project`（主按钮「打开论文」，位于行动队列首条或当前焦点论文）、`open-project-new`（「新建项目」）、`card-project-1..3`、`nav-archive` / `nav-settings` / `nav-about`。
- **状态覆盖**：加载=行动队列与泳道骨架屏；空=「还没有论文」+ 次按钮「新建项目」；错误=中性面板 + 「重试」；边界=搜索无匹配时显示「无匹配论文」+「清除筛选」。
- **数据**：5 篇论文，标题与会议真实可信（ACL 2027 / SIGIR 2027 / EMNLP 2026 / NeurIPS 2026 等），标签 ≤ 4 个。

### 6.2 新建项目 `pages/project-new.html`（`page-project-new`，派生自项目库）

- **形态**：居中弹窗（max-width 560px）+ 遮罩；基础页内容保持不变但被遮罩压暗。
- **内容**：标题（必填）、一句话描述、目标会议、标签（最多 4 个）、阶段默认「选题」；底部「取消」「创建项目」。
- **domId**：新增 `backdrop-close`、`modal-close`、`modal-cancel`；保留基础页全部 domId。
- **状态覆盖**：校验错误（标题为空 / 超 80 字）行内提示；提交中按钮禁用；成功提示。

### 6.3 项目总览 `pages/overview.html`（`page-overview`）

- **信息层级**
  - L1 阶段轨道 + 下一步：6 阶段横向轨道（选题→编码→实验→撰写→待投稿→已录用），当前阶段高亮；下方「下一步」行动条（1 个主按钮 `cta-next-code`）。
  - L2 进度图谱：节点卡片按阶段排布，显示节点名称与状态（待办/进行中/已完成/跳过），并展示一条拒稿转投分支（`parent_branch_id`）。
  - L3 关键事实：目标会议与截稿、投稿分支、代码版本数、实验数、LaTeX 版本数、未读邮件数、最近活动。
- **domId**：`cta-next-code`、`back-projects`、`tab-code` / `tab-experiments` / `tab-writing` / `tab-submission` / `tab-export`、`nav-projects` / `nav-archive` / `nav-settings` / `nav-about`。
- **状态覆盖**：加载=轨道与节点骨架；空=「还没有进度节点」+「添加节点」；错误=重试；边界=分支过多时折叠为「N 条分支」。
- **禁止**：手绘 SVG 图表；轨道与节点必须用 Grid/Flex + 边框/表面分层实现。

### 6.4 代码版本 `pages/code-versions.html`（`page-code-versions`）

- **信息层级**
  - L1 最新快照：版本号 + 时间 + 提交哈希 + AI 变更摘要（标注「AI 生成」）。
  - L2 版本时间线：按时间倒序，每条含版本号、标签、提交哈希、变更文件数、摘要首行。
  - L3 变更明细：当前选中版本的文件级变更统计（新增/修改/删除）与 diff 片段入口。
- **domId**：`cta-next-experiments`、`open-code-compare`（「对比版本」）、`back-projects`、`tab-*`（除自身）、`nav-*`。
- **状态覆盖**：加载=时间线骨架；空=「还没有代码版本」+「记录版本」；错误=重试；边界=未绑定 Git 仓库时提示配置默认仓库路径。

### 6.5 版本对比 `pages/code-compare.html`（`page-code-compare`，派生自代码版本）

- **形态**：大弹窗（max-width 1040px）+ 遮罩；顶部为两个版本选择器，中间为左右并排 diff（等宽字体），底部为变更统计与「关闭」。
- **domId**：新增 `backdrop-close`、`panel-close`、`back-code`；保留基础页全部 domId。
- **状态覆盖**：加载=diff 骨架；空=「两个版本无差异」；错误=重试。

### 6.6 实验记录 `pages/experiments.html`（`page-experiments`）

- **信息层级**
  - L1 指标对比表：实验 × 指标矩阵，最优值用主色文字 + 「最优」标记，数字右对齐。
  - L2 实验列表：名称、类型（对比/消融/敏感性/其他）、数据集、模型、状态。
  - L3 参数与笔记：选中实验的超参数键值、备注、创建时间。
- **domId**：`cta-next-writing`、`back-projects`、`tab-*`（除自身）、`nav-*`。
- **状态覆盖**：加载=表格骨架；空=「还没有实验」+「新增实验」；错误=重试；边界=指标缺失显示「—」。

### 6.7 论文撰写 `pages/writing.html`（`page-writing`）

- **信息层级**
  - L1 编辑器 + PDF 预览双栏（等宽字体源码区、预览区为「PDF 预览」占位面板，含页码与缩放信息）。
  - L2 文件树 + 版本快照：左侧文件树（主文件标记）、右侧版本列表（版本号/时间/提交哈希/AI 摘要）。
  - L3 编译状态：引擎（tectonic）、上次编译时间、错误/警告计数、日志入口。
- **domId**：`cta-next-submission`、`back-projects`、`tab-*`（除自身）、`nav-*`。
- **状态覆盖**：加载=编辑器骨架；空=「还没有 LaTeX 工程」+「导入 zip」；错误=编译失败摘要 + 「查看日志」；边界=未设置主文件提示。

### 6.8 投稿追踪 `pages/submission.html`（`page-submission`）

- **信息层级**
  - L1 投稿分支状态：当前分支（目标会议、轮次、状态、提交日期），历史分支折叠展示（含被拒稿 → 转投）。
  - L2 邮件往来：按类型分组（审稿意见 / 决定信 / 返修 / 其他），未读与重要标记，发件人、时间、AI 归类标签。
  - L3 审稿意见摘要：选中邮件的 AI 摘要与待办条目。
- **domId**：`cta-next-export`、`open-submission-detail`（邮件行）、`back-projects`、`tab-*`（除自身）、`nav-*`。
- **状态覆盖**：加载=列表骨架；空=未配置 IMAP 引导卡（主机/端口/账号/同步天数 + 「测试连接」）；错误=同步失败 + 重试；边界=无邮件。

### 6.9 审稿邮件详情 `pages/submission-detail.html`（`page-submission-detail`，派生自投稿追踪）

- **形态**：右侧抽屉（width 480px）+ 遮罩；含主题、发件人、时间、类型标签、AI 摘要、原文正文、标记已读/重要。
- **domId**：新增 `backdrop-close`、`panel-close`、`back-submission`；保留基础页全部 domId。
- **状态覆盖**：加载=正文骨架；空=「无正文」；错误=重试。

### 6.10 数据导出 `pages/export.html`（`page-export`）

- **信息层级**
  - L1 导出范围 + 格式：模块勾选（项目 / 进度节点 / 代码版本 / 实验 / LaTeX 版本 / 邮件）与格式（JSON / Markdown），主按钮「导出」。
  - L2 完整性校验：勾选范围对应的记录数、预计文件大小、缺失项提示。
  - L3 历史记录：最近导出（时间、格式、范围、路径）。
- **domId**：`back-projects`、`tab-*`（除自身）、`nav-*`。（本页为可见链路终点，无可见出口。）
- **状态覆盖**：加载=范围统计骨架；空=「暂无导出记录」；错误=导出失败 + 重试；边界=未勾选任何模块时禁用主按钮并提示。

### 6.11 归档库 `pages/archive.html`（`page-archive`）

- **信息层级**
  - L1 归档结论：已归档论文的最终结论（已录用 / 撤稿 / 放弃）与归档时间。
  - L2 归档列表：标题、目标会议、结论、标签、归档时间。
  - L3 操作：恢复、查看只读摘要。
- **domId**：`nav-projects` / `nav-settings` / `nav-about`。
- **状态覆盖**：加载=列表骨架；空=「归档库是空的」；错误=重试。

### 6.12 设置 `pages/settings.html`（`page-settings`）

- **信息层级**
  - L1 连接状态：四张状态卡（LLM、邮箱 IMAP、Git、LaTeX 引擎），每张含「已连接/未配置/异常」状态与「测试连接」。
  - L2 分组配置：LLM（provider / model / base_url / api_key）、邮箱（host / port / username / password / ssl / sync_days）、Git（默认仓库路径）、LaTeX（引擎选择、存储路径）、外观（浅色/深色）。
  - L3 说明：每组一句用途说明与「保存」反馈。
- **domId**：`nav-projects` / `nav-archive` / `nav-about`。
- **状态覆盖**：加载=表单骨架；空=未配置时的引导；错误=测试连接失败信息；边界=api_key 掩码显示。

### 6.13 关于 `pages/about.html`（`page-about`）

- **信息层级**
  - L1 版本与数据流向：版本号、数据存储位置（本地 SQLite / LaTeX 工程目录）、外发数据说明（LLM、IMAP）。
  - L2 许可与致谢：开源依赖、许可类型。
- **domId**：`nav-projects` / `nav-archive` / `nav-settings`。
- **状态覆盖**：静态页，无动态区块。

### 6.14 页面未找到 `pages/not-found.html`（`page-not-found`）

- **信息层级**：L1「页面未找到」+ 一句说明 + 返回项目库入口。
- **domId**：`cta-back-projects`、`nav-projects` / `nav-archive` / `nav-settings` / `nav-about`。
- **状态覆盖**：静态页。

---

## 7. 页面生成硬性约束（Sub-Agent 必须遵守）

1. 只写 `pages/<slug>.html`；不得写 `.design`、`runtime-orchestration-summary.json`、`generation-tree.json`、校验报告。
2. 先执行包内给定的 `apply-html-head-contract.mjs` 命令生成骨架（`<main></main>`），再**只在 `<main>` 内**编辑；不得手写 `<html>` / `<head>` / `<body>`，不得改动 head 内脚本生成的样式块与脚本。
3. `<main>` 内必须**原样内联** `partials/project-shell.html` 全文（含其 `<style id="critical-layout">`），仅替换 3 个 slot；不得改写框架结构、类名与其 domId。
4. 页面私有布局 CSS 写在 `pageBody` slot 内的 `<style id="page-critical-layout">`；必须使用静态 CSS（Grid/Flex/clamp/minmax），不得依赖 Tailwind 运行时编译来保证首屏结构。
5. 颜色只用 `var(--pp-*)` / `var(--state-*)`；字号只用 `.pp-title` / `.pp-section` / `.pp-body` / `.pp-strong` / `.pp-caption` / `.pp-mono`；间距只用 `--pp-space-*`。
6. 图标只用 Lucide；不得使用 emoji、不得使用外部图片、不得使用内联 SVG 图表。
7. 文案为简体中文，术语与第 1 节一致；数据必须真实可信（真实会议名、真实格式的时间戳、合理的指标与哈希），禁止 Lorem、禁止「示例标题」、禁止无来源的夸大数字。
8. 必须包含全部指定 `data-dom-id`，且放在 `<a>` / `<button>` 上；不得新增 domId。
9. 骨架屏/空态/错误态以规范定义为准，页面稿只渲染「有数据」态，但**必须**在页面内为浮层状态页保留 `div[data-region="state-overlay"][data-state="absent"]`（由框架提供）。
10. 完成后返回结构化完成 JSON（字段见 dispatch contract），不得在返回中粘贴页面全文。
