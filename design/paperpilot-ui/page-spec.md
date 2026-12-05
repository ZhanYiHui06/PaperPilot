# PaperPilot 界面重构 · 页面规范设计

> 交付范围：全部 14 个页面的界面重构设计稿 + 本规范文档。
> 不修改 `src/` 业务代码；本轮 TraeWork 设计库不可用（准备超时），故由 Main Agent 自建设计规范。
> 设计原则：**不继承现有界面结构**，按论文写作的真实决策顺序重新设计信息层级。

---

## 1. 产品事实基线（来自 `shared/types.ts` 与 `database/schema.sql`）

| 领域对象 | 关键字段 | 界面含义 |
| --- | --- | --- |
| Project | `title / description / target_venue / tags / phase / status / created_at / updated_at` | 一篇论文 = 一个上下文容器 |
| ProgressNode | `phase / label / status / order_index / parent_branch_id`，status = pending / in_progress / done / skipped | 阶段推进的证据链 |
| SubmissionBranch | 投稿分支（多轮投稿/返修） | 投稿追踪的主线 |
| CodeVersion | `version_label / ai_summary / timestamp / git_commit_hash / diff_text / tags / file_content` | 代码演进与差异证据 |
| Experiment | `name / experiment_type / dataset / model / hyperparameters / metrics / notes / status`，type = comparison / ablation / sensitivity / other | 实验结论与指标 |
| LatexVersion | 论文撰写版本 | 稿件演进 |
| Email | `subject / sender / received_at / email_type / ai_summary / is_read / is_important / raw_content`，type = review / decision / revision / other | 审稿往来证据 |
| LLMConfig / EmailConfig(IMAP) / GitConfig / AppConfig(theme) | 设置项 | 配置与同步 |
| LaTeX 引擎 | tectonic / pdflatex / xelatex / lualatex | 编译环境 |
| 导出格式 | json / markdown | 数据出口 |

**阶段术语（唯一口径）**：选题 → 编码 → 实验 → 撰写 → 待投稿 → 已投稿 → 被拒稿 / 待返修 / 已返修 → 已录用。

**模块术语（唯一口径）**：项目库、总览、代码版本、实验记录、论文撰写、投稿追踪、数据导出、归档库、设置、关于。

---

## 2. 信息架构重设计

### 2.1 五条层级原则

1. **阶段优先于模块**：用户的第一问题是"这篇论文现在卡在哪一步"，因此全局导航按论文推进顺序组织，模块是阶段下的工具，而非并列的功能清单。
2. **行动优先于陈列**：每页首屏必须给出"下一步该做什么"，而不是先铺一屏统计数字。
3. **证据优先于描述**：AI 摘要、指标、diff、邮件原文等证据块永远与结论同屏，不藏在二级页面。
4. **一篇论文一个上下文**：进入论文后，标题 / 目标会议 / 当前阶段 / 最近更新固定在上下文区，跨模块不丢失。
5. **层级显式化**：每页只有 1 个主标题、1 个主行动、1 组次级筛选；其余信息降级为行内元信息。

### 2.2 全站地图（14 页）

| # | 页面 | 作用域 | 角色 |
| --- | --- | --- | --- |
| 1 | 项目库 | 全局 | 入口：所有论文 + 阶段分布 |
| 2 | 新建项目 | 全局 | 浮层态（派生自项目库） |
| 3 | 项目总览 | 论文 | 阶段推进 + 下一步行动 |
| 4 | 代码版本 | 论文 | 版本时间线 + 差异证据 |
| 5 | 版本对比 | 论文 | 浮层态（派生自代码版本） |
| 6 | 实验记录 | 论文 | 实验结论 + 指标对比 |
| 7 | 论文撰写 | 论文 | 稿件版本 + 编译 |
| 8 | 投稿追踪 | 论文 | 投稿分支 + 审稿往来 |
| 9 | 审稿邮件详情 | 论文 | 浮层态（派生自投稿追踪） |
| 10 | 数据导出 | 论文 | 导出范围与格式 |
| 11 | 归档库 | 全局 | 已完结论文 |
| 12 | 设置 | 全局 | LLM / 邮箱 / Git / 外观 / LaTeX |
| 13 | 关于 | 全局 | 版本、许可、致谢 |
| 14 | 页面未找到 | 全局 | 兜底 |

### 2.3 全局导航结构

- **左导航（全局，4 项）**：项目库 / 归档库 / 设置 / 关于。当前项不显示 `data-dom-id`，改用 `data-active="true"`。
- **论文上下文区（论文页专属）**：论文标题、目标会议、当前阶段、最近更新 + 返回项目库 + 6 个模块标签（总览 / 代码版本 / 实验记录 / 论文撰写 / 投稿追踪 / 数据导出）。
- **主滚动区**：唯一滚动容器，`data-scroll-region="primary"`。

---

## 3. 全局设计规范

### 3.1 色彩

- 单一品牌色相：**墨蓝** `--pp-primary: #1F4E9C`（含 50–900 色阶）。禁止生成 secondary / accent。
- 中性色：暖纸灰。`--pp-background #F6F5F1`、`--pp-card #FFFFFF`、`--pp-muted #EFEDE7`、`--pp-border/--pp-line #E2DFD7`、`--pp-foreground #1A1917`、`--pp-ink-2 #57544D`、`--pp-ink-3 #6B675E`、`--pp-surface-2 #F2F0EA`。
- 状态色仅用于状态：`--state-success #2F7A54`、`--state-warning #8F600C`、`--state-error #B3261E`、`--state-info #2E6E9E`。
- 对比度：`--pp-ink-3` 与 `--state-warning` 必须满足 12px 文本 ≥ 4.5:1（在 `--pp-card` / `--pp-surface-2` / `--pp-muted` 上均达标）；因此不使用更浅的 `#8C887E` / `#A8710F`。
- 身份 / 类别 / 标签一律用文字、图标、中性色阶或主色淡色区分，不用额外色相。

### 3.2 字号（全项目仅 4 级）

| 级别 | 字号 / 行高 / 字重 | 用途 |
| --- | --- | --- |
| `.pp-title` | 24 / 1.25 / 600 | 页面唯一主标题 |
| `.pp-section` | 18 / 1.3 / 600 | 区块标题 |
| `.pp-body` / `.pp-strong` | 14 / 1.6 / 400 与 600 | 正文与强调 |
| `.pp-caption` | 12 / 1.5 / 400 | 元信息、字段名 |

数字统一 `.pp-num`（tabular-nums）；代码/哈希/指标用 `.pp-mono`。

### 3.3 间距 / 圆角 / 阴影 / 边框

- 间距：8pt 栅格 `--pp-space-1..6` = 4 / 8 / 12 / 16 / 24 / 32。
- 圆角：仅 `--pp-radius-sm 4` / `--pp-radius-md 8` / `--pp-radius-lg 12`；`--pp-radius-full` 仅用于头像与分段控件。
- 阴影：静态层仅 `--pp-shadow-static`（alpha ≤ 0.05）；`--pp-shadow-popover` / `--pp-shadow-modal` 仅用于真实浮层。
- 边框：唯一规格 `1px solid var(--pp-line)`；静态表面优先"边框或表面分层"，不叠加阴影。

### 3.4 组件与交互

- 按钮：主按钮每屏 ≤ 1 个（`--pp-primary` 底 + `--pp-primary-foreground` 字）；次按钮为描边；文字按钮无底。
- 卡片：三层结构（标题 → 正文 → 元信息），同组卡片等高；卡片嵌套 ≤ 2 层。
- 表格 / 列表：行高 ≥ 48px，行分隔线来自 `--pp-line`，禁止 `currentColor` 与高对比分隔线。
- 标签：高度 22–24px，12px 字号；中文 > 4 字不用全圆角。
- 空状态 / 加载 / 错误：任何动态区块都要覆盖（骨架屏优先于 spinner）。
- 动效：仅 `transform / opacity`；hover 120–160ms；`@media (prefers-reduced-motion: reduce)` 降级为 0.01ms；禁止 `transition: all`。
- 图标：仅 Lucide（1.5px 描边，16 / 20 / 24 三档），禁止 emoji 作为功能图标。
- 可访问性：交互元素用 `<button>` / `<a href="#">`；表单有 label；焦点可见（`.pp-focus`）；对比度 ≥ 4.5:1。

### 3.5 布局

- 桌面 app-shell：左导航 232px + 主区；主区 = 上下文区（自适应高）+ 主滚动区（`1fr`，内部滚动）。
- 断点：`>= 1200px` 双栏；`< 1200px` 左导航收窄为 72px 图标栏；`< 768px` 上下堆叠且导航转为横向条。
- 主内容最大宽度 1120px，左右内边距 32px（窄屏 16px）。

---

## 4. 应用框架契约（`partials/project-shell.html`）

### 4.1 结构与三个 SLOT

```html
<div class="pp-app" data-viewport-mode="app-shell">
  <aside class="pp-side" aria-label="全局导航">
    <div class="pp-brand">
      <i data-lucide="book-open" class="pp-brand-mark" aria-hidden="true"></i>
      <span class="pp-brand-name">PaperPilot</span>
    </div>
    <nav class="pp-nav" data-nav-group="global">
      <a href="#" class="pp-nav-item" data-nav-key="projects" data-dom-id="nav-projects"><i data-lucide="folder"></i><span>项目库</span></a>
      <a href="#" class="pp-nav-item" data-nav-key="archive" data-dom-id="nav-archive"><i data-lucide="archive"></i><span>归档库</span></a>
      <a href="#" class="pp-nav-item" data-nav-key="settings" data-dom-id="nav-settings"><i data-lucide="settings"></i><span>设置</span></a>
      <a href="#" class="pp-nav-item" data-nav-key="about" data-dom-id="nav-about"><i data-lucide="info"></i><span>关于</span></a>
    </nav>
    <p class="pp-caption pp-side-foot">本地工作区 · 3 篇论文</p>
  </aside>
  <div class="pp-main">
    <!-- SLOT: contextHeader -->
    <!-- /SLOT: contextHeader -->
    <div class="pp-scroll overflow-y-auto" data-scroll-region="primary">
      <!-- SLOT: pageBody -->
      <!-- /SLOT: pageBody -->
    </div>
  </div>
</div>
```

- `SLOT: contextHeader`：论文页填 §4.2 的 canonical HTML；全局页填该页自己的页头（标题 + 一句说明 + 主行动），不出现模块标签与论文事实。
- `SLOT: pageBody`：页面私有内容。
- `SLOT: activeNavItem`：把当前全局导航项的 `data-dom-id` 去掉，并加上 `data-active="true"`；其余项保持不变。模块标签同理，用 `data-tab-key` + `data-active="true"`。

### 4.2 论文上下文区 canonical HTML（论文页必须逐字使用）

```html
<header class="pp-context" data-region="context-header">
  <div class="pp-context-top">
    <a href="#" class="pp-back" data-dom-id="back-projects"><i data-lucide="arrow-left"></i><span>返回项目库</span></a>
    <p class="pp-caption">论文上下文</p>
  </div>
  <h1 class="pp-title">面向长文档检索的层次化稠密检索方法</h1>
  <dl class="pp-facts">
    <div class="pp-fact"><dt>目标会议</dt><dd>ACL 2027</dd></div>
    <div class="pp-fact"><dt>当前阶段</dt><dd>实验</dd></div>
    <div class="pp-fact"><dt>最近更新</dt><dd class="pp-num">2026-12-04 21:18</dd></div>
  </dl>
  <nav class="pp-tabs" data-nav-group="module" aria-label="论文模块">
    <a href="#" class="pp-tab" data-tab-key="overview" data-dom-id="tab-overview">总览</a>
    <a href="#" class="pp-tab" data-tab-key="code" data-dom-id="tab-code">代码版本</a>
    <a href="#" class="pp-tab" data-tab-key="experiments" data-dom-id="tab-experiments">实验记录</a>
    <a href="#" class="pp-tab" data-tab-key="writing" data-dom-id="tab-writing">论文撰写</a>
    <a href="#" class="pp-tab" data-tab-key="submission" data-dom-id="tab-submission">投稿追踪</a>
    <a href="#" class="pp-tab" data-tab-key="export" data-dom-id="tab-export">数据导出</a>
  </nav>
</header>
```

### 4.3 导航 domId 表

| domId | 出现位置 | 目标 |
| --- | --- | --- |
| `nav-projects` / `nav-archive` / `nav-settings` / `nav-about` | 所有页（当前项除外） | 对应全局页 |
| `tab-overview` / `tab-code` / `tab-experiments` / `tab-writing` / `tab-submission` / `tab-export` | 论文页（当前项除外） | 对应模块页 |
| `back-projects` | 论文页上下文区 | 项目库 |

---

## 5. 交互接线规范

### 5.1 可见链路（业务主线，6 条，线性单向）

| 源页面 | domId | 目标页面 |
| --- | --- | --- |
| 项目库 | `cta-open-project` | 项目总览 |
| 项目总览 | `cta-next-code` | 代码版本 |
| 代码版本 | `cta-next-experiments` | 实验记录 |
| 实验记录 | `cta-next-writing` | 论文撰写 |
| 论文撰写 | `cta-next-submission` | 投稿追踪 |
| 投稿追踪 | `cta-next-export` | 数据导出 |

### 5.2 隐藏交互（辅助导航，全部 `hideEdge: true`）

- 全局导航：`nav-projects` / `nav-archive` / `nav-settings` / `nav-about`（当前项不注册）。
- 模块标签：`tab-overview` / `tab-code` / `tab-experiments` / `tab-writing` / `tab-submission` / `tab-export`（当前项不注册）。
- 返回：`back-projects`（论文页）、`cta-back-projects`（页面未找到）。
- 状态入口：`open-project-new`（项目库 → 新建项目）、`open-code-compare`（代码版本 → 版本对比）、`open-submission-detail`（投稿追踪 → 审稿邮件详情）。
- 卡片入口：`card-project-1` / `card-project-2` / `card-project-3`（项目库 → 项目总览）。
- 浮层返回：`backdrop-close` / `modal-close` / `modal-cancel` / `panel-close` / `back-code` / `back-submission`（均指向各自基础页）。
- 派生页中被遮罩覆盖的基础页控件，同样以隐藏交互注册到原目标。

### 5.3 domId 规则

- `href` 一律 `#`；同一页面内 domId 唯一。
- `data-dom-id` 只用于点击接线；激活态用 `data-nav-key` / `data-tab-key` + `data-active="true"`。
- 不得删除或改写已存在的 `data-dom-id`。

---

## 6. 逐页规范

### 6.1 项目库 `pages/projects.html`
- 作用域：全局。页头：标题「项目库」+ 一句说明 + 次按钮「新建项目」(`open-project-new`)。
- 首屏：阶段分布条（选题→已录用 9 段，当前阶段用主色，其余中性）——回答"我的论文都卡在哪"。
- 主体：项目卡片列表（3 张，等高）：标题、目标会议、当前阶段、标签、最近更新、下一步行动；卡片可点（`card-project-1..3`）。
- 主行动：`cta-open-project`「打开当前论文」→ 项目总览。
- 空状态：首次使用时的引导（无项目）。

### 6.2 新建项目 `pages/project-new.html`（派生：项目库）
- 复制项目库 HTML，仅填充 `div[data-region="state-overlay"]`。
- 浮层：居中模态（最大宽 560px），标题「新建项目」，字段：论文标题、目标会议、起始阶段、标签、简介；含校验提示与禁用态。
- 底部：取消（`modal-cancel`）+ 创建（主按钮）。右上关闭 `modal-close`；遮罩 `backdrop-close`。
- 遮罩色：`color-mix(in srgb, var(--pp-foreground) 40%, transparent)`。

### 6.3 项目总览 `pages/overview.html`
- 作用域：论文。首屏：阶段推进轨（ProgressNode 9 段，done / in_progress / pending / skipped 四态用文字+图标+主色/中性区分）+ 「下一步行动」卡（当前阶段最该做的 1 件事 + 主按钮 `cta-next-code`）。
- 次屏：证据三栏——最近代码版本、最近实验、待处理邮件（各 1 条摘要 + 跳转）。
- 再次：阶段清单（可展开的行，含状态与更新时间）。

### 6.4 代码版本 `pages/code-versions.html`
- 首屏：版本时间线（`version_label`、时间、git 短哈希、标签、AI 摘要一行）+ 右侧当前版本详情（文件清单 + 关键 diff 片段）。
- 筛选：按标签 / 时间。
- 主行动：`cta-next-experiments`「进入实验记录」；次行动 `open-code-compare`「对比两个版本」。
- 状态覆盖：加载骨架、空版本、diff 过大折叠。

### 6.5 版本对比 `pages/code-compare.html`（派生：代码版本）
- 复制代码版本 HTML，仅填充 `div[data-region="state-overlay"]`。
- 浮层：右侧抽屉（宽 720px），顶部两个版本选择器 + 交换；中部 diff 视图（新增/删除用 `--state-success` / `--state-error` 的淡色底 + 前缀符号，不整行高饱和填充）；底部摘要（变更文件数、增删行数）。
- 返回：`panel-close`、`back-code`、`backdrop-close`。

### 6.6 实验记录 `pages/experiments.html`
- 首屏：实验类型分段（comparison / ablation / sensitivity / other）+ 指标对比表（数据集、模型、关键指标、状态）。
- 主体：实验卡片（名称、类型、超参摘要、指标、结论一句话、状态）。
- 主行动：`cta-next-writing`「进入论文撰写」。
- 状态覆盖：无实验、实验进行中、指标缺失。

### 6.7 论文撰写 `pages/writing.html`
- 首屏：稿件版本列表（LatexVersion：版本号、时间、字数、编译状态）+ 当前版本预览区（结构大纲 + 关键段落）。
- 编译：LaTeX 引擎选择（tectonic / pdflatex / xelatex / lualatex）+ 编译日志摘要（错误用 `--state-error`）。
- 主行动：`cta-next-submission`「进入投稿追踪」。

### 6.8 投稿追踪 `pages/submission.html`
- 首屏：投稿分支时间线（SubmissionBranch：轮次、状态、日期）+ 审稿往来列表（Email：类型 review / decision / revision / other，未读与重要用图标+文字）。
- 筛选：按类型 / 未读。
- 主行动：`cta-next-export`「进入数据导出」；次行动 `open-submission-detail`「查看邮件详情」。

### 6.9 审稿邮件详情 `pages/submission-detail.html`（派生：投稿追踪）
- 复制投稿追踪 HTML，仅填充 `div[data-region="state-overlay"]`。
- 浮层：居中模态（最大宽 640px）：主题、发件人、时间、类型标签、AI 摘要（证据块）、原文折叠区、标记已读/重要。
- 返回：`modal-close`、`back-submission`、`backdrop-close`。

### 6.10 数据导出 `pages/export.html`
- 首屏：导出范围选择（项目 / 代码版本 / 实验 / 稿件 / 邮件，可多选）+ 格式（json / markdown）。
- 预览：导出内容摘要（条目数、体积）+ 最近导出记录。
- 主行动：「导出」按钮（本页内动作，不跨页）；无可见跨页出口。

### 6.11 归档库 `pages/archive.html`
- 作用域：全局。页头：标题「归档库」+ 说明。
- 主体：已录用 / 已撤稿论文列表（标题、会议、结束时间、结果），支持恢复与彻底删除（危险操作用 `--state-error` + 二次确认文案）。
- 空状态：无归档。

### 6.12 设置 `pages/settings.html`
- 作用域：全局。分组：模型配置（LLMConfig）、邮箱同步（EmailConfig：host / port / username / password / ssl / sync_days）、Git 配置、外观（theme）、LaTeX 引擎。
- 每组：字段 + 校验 + 次按钮（保存 / 测试连接）；保存结果反馈用状态色 + 文字。
- 页脚唯一主按钮「保存全部更改」。

### 6.13 关于 `pages/about.html`
- 作用域：全局。版本号、构建信息、许可、致谢、数据存储位置说明、快捷键说明。

### 6.14 页面未找到 `pages/not-found.html`
- 作用域：全局。空状态：图标 + 一句说明 + 唯一主按钮「返回项目库」(`cta-back-projects`)。

---

## 7. 页面生成硬性约束

1. 页面必须使用 `partials/project-shell.html` 的框架结构，私有内容只填 `SLOT: pageBody` 与 `SLOT: contextHeader`。
2. 页面根容器必须带 `data-viewport-mode="app-shell"`；主滚动区必须带 `data-scroll-region="primary"` 且 class 含 `overflow-y-auto`。
3. 页面本地 CSS（含关键布局）必须写在 `<main>` 内或 `</body>` 之前，禁止写入 `<head>`。
4. 颜色只能使用 `var(--pp-*)` 与 `var(--state-*)`；禁止硬编码色值、Tailwind 具名色、`bg-secondary` / `text-accent`。
5. 禁止任何 `<img>` 与外链图片；本项目无图片资产，视觉锚点由排版与层级承担。
6. 禁止 emoji 作为图标；仅 Lucide。
7. 标题必须是名词短语（≤ 8 个汉字）；按钮文案 2–6 个汉字；禁止整句按钮。
8. 每页 ≤ 1 个主按钮，且优先给可见链路 CTA（`cta-*`）；其余行动（新建、对比、查看详情、编译、保存、恢复、删除）一律用次按钮或文字按钮，危险操作用 `--state-error` 文字按钮。同组控件必须有显式 `gap`。
9. 必须覆盖 空 / 加载 / 错误 / 正常 四态中的适用状态。
10. 派生页只能复制基础页 HTML 后修改 `div[data-region="state-overlay"]`，禁止重跑 head 脚本或重建框架。
