# Page Sub-Agent 派发简报（共享字段）

> 本文件是 Main Agent 派发页面子任务时的共享字段来源，**不是交付页面**。
> 设计规范见同目录 `page-spec.md`；框架片段见 `partials/project-shell.html`；token 见 `colors_and_type.css`。

## 1. 工具纪律（违反即 blocked）
- 不得调用 TodoWrite；完成 JSON 是唯一状态通道。
- 不得创建辅助脚本；只写最终产物文件。
- 不得启动预览服务器或浏览器会话。
- 不得运行任何项目校验脚本。
- 不得写或改 `.design`、`runtime-orchestration-summary.json`、`generation-tree.json`、`dispatch-brief.md`、`page-spec.md`、任何报告文件。
- 不得生成图片；不得派发子代理。
- 只允许写 `allowedWritePaths` 内的文件（你的页面文件 + `assets/`，本项目无图片资源）。

## 2. 必须先读的约束文件（读取正文）
1. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/agent-dispatch-runtime/shared-page-rendering-kernel.md`
2. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/intent-workflows/intent-project-complex-build/complex-page-runtime.md`
3. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/intent-workflows/intent-project-complex-build/complex-page-dispatch-contract.md`
4. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/agent-dispatch-runtime/sub-agent-runtime-boundaries.md`
5. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/delivery-quality/page-rendering-quality-gate.md`
6. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/delivery-quality/visual-blocker-rules.md`
7. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/delivery-quality/page-density-guidelines.md`
8. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/visual-experience/visual-experience-guidelines.md`
9. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/html-rendering-primitives/shared-html-rendering-primitives.md`
10. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/html-rendering-primitives/web-html-rendering-primitives.md`
11. `/workspace/design/paperpilot-ui/page-spec.md`
12. `/workspace/design/paperpilot-ui/colors_and_type.css`
13. `/workspace/design/paperpilot-ui/partials/project-shell.html`

## 3. 项目固定字段
- 项目路径：`/workspace/design/paperpilot-ui`
- deviceType：`desktop`；viewportMode：`app-shell`；语言：`zh-CN`
- brandPrefix：`pp`；CSS：`/workspace/design/paperpilot-ui/colors_and_type.css`
- 泳道：`complex_html_page`；packetType：`ComplexPagePacket`；completionSchema：`full`
- 设计库：**未使用**（TraeWork 本轮不可用）；全部 token 来自项目本地 `colors_and_type.css`
- 图片资源：**无**。禁止 `<img>`、禁止外部图片、禁止内联 SVG 图表、禁止用图标冒充大图区域
- 图标：仅 Lucide（`<i data-lucide="name" class="pp-icon-16|pp-icon-20"></i>`，线宽 1.5px）。
  允许的图标名：`search` `refresh-cw` `sun-moon` `minus` `square` `x` `folder-open` `archive` `settings` `info`
  `arrow-left` `arrow-right` `chevron-right` `chevron-down` `layout-dashboard` `git-branch` `git-commit` `flask-conical`
  `file-text` `mail` `download` `plus` `check` `alert-triangle` `clock` `tag` `pencil` `trash-2` `eye` `copy`
  `external-link` `filter` `arrow-up-down` `layers` `book-open` `cpu` `database` `key` `server` `hard-drive`
  `palette` `list-checks` `circle-dot` `circle-check` `circle-alert` `file-diff` `panel-right` `calendar` `users`
  `zap` `shield` `history` `inbox` `send` `paperclip` `link` `sparkle`（`sparkle` 仅用于标注「AI 生成」，不得作装饰）
- 动效：仅 `transform` / `opacity` / `background-color` / `color` 过渡，120–160ms，`cubic-bezier(.2,.8,.2,1)`；禁止 `transition: all`；必须写 `@media (prefers-reduced-motion: reduce)` 降级。

## 4. Head 写入模式（每页二选一，由派发包指定）
- **SkeletonMainOnly（本项目基础页使用）**：先执行派发包给出的 `fillHtmlHeadCommand`（生成完整骨架，`<main></main>` 为空），然后**只在 `<main>` 内**写入内容。禁止手写 `<html>` / `<head>` / `<body>`，禁止改动 head 内脚本生成的样式块与脚本。
- **派生页（derived）**：**不得**执行 `apply-html-head-contract.mjs`。必须轮询等待基础页 HTML 存在后，逐字节复制基础页 HTML 到自己的输出路径，然后只修改派发包声明的 `mutableRegions`（`div[data-region="state-overlay"]`），不得改动 head、框架、基础页正文与任何已有 `data-dom-id`。

## 5. 框架契约（所有页面）
- `<main>` 内必须**原样内联** `/workspace/design/paperpilot-ui/partials/project-shell.html` 全文（含其 `<style id="critical-layout">`），不得改写其结构、类名、选择器与四个导航 domId。
- 只允许替换三个 slot：
  - `<!-- SLOT: contextHeader -->` → 页面上下文区
  - `<!-- SLOT: pageBody -->` → 页面主体
  - `<!-- SLOT: activeNavItem ... -->` → 把当前全局导航项的 `data-dom-id="nav-xxx"` 替换为 `data-active="true"`（该注释可保留）
- `div[data-region="state-overlay"][data-state="absent"]` 必须保留在框架末尾且为空（基础页）。
- 页面私有布局 CSS 只能写在 `pageBody` slot 内的 `<style id="page-critical-layout">`；必须是静态 CSS（Grid / Flex / clamp / minmax），不得依赖 Tailwind 运行时编译来保证首屏结构。

## 6. 设计硬规则（摘要，完整见 `page-spec.md` §3）
- 颜色只用 `var(--pp-*)` 与 `var(--state-*)`；禁止 hex / rgb / Tailwind 具名色；禁止渐变、光晕、彩色图标方块、左侧色条装饰。
- 字号只用 `.pp-title`(24) / `.pp-section`(18) / `.pp-body`(14) / `.pp-strong`(14/600) / `.pp-caption`(12) / `.pp-mono`(14)；禁止 13 / 15 / 16px；同屏不超过 4 个字号。
- 间距只用 `--pp-space-1..6`；圆角只用 `--pp-radius-sm|md|lg|full`，同屏不超过 2 级；静态卡片用边框或表面分层，不叠加阴影。
- 每屏最多 1 个主按钮；按钮文案 2–6 字；标题是名词短语（≤ 8 汉字）。
- 可点击元素必须是 `<a href>` 或 `<button type="button">`；图标按钮必须有 `aria-label`；表单控件必须有 `<label>`。
- 数字用 `.pp-num`（tabular-nums）；表格数字右对齐，行高 ≥ 44px。
- 禁止 Lorem、禁止「示例标题」、禁止无来源夸大数字；文案为简体中文，术语与 `page-spec.md` §1 一致。
- 每页首屏必须完整呈现 L1 与 L2 关键区域；禁止把主内容推到折叠线以下。

## 7. 生产稳定性目标（layout-risk 页面必须自检）
- 目标设备/画框：desktop，1440×900 窗口；viewportMode = app-shell。
- 首屏必须可见区域：titlebar、global-rail、contextHeader、L1 焦点区、L2 主工作面。
- 断点：1440 / 1280 / 1100；1100px 下内容列不得出现横向溢出，表格与双栏需保持最小可读宽度。
- 高风险压缩点：L1 队列与泳道换行、指标表列宽、编辑器 + 预览双栏最小宽度。
- 自检项：无首屏重叠、无逐字压缩列、无零间距控件簇、无被固定层遮挡的内容、主布局不依赖 `position:absolute`、无空白主内容区、无冻结视口的固定高度规则（app-shell 之外）。

## 8. 完成 JSON（最终消息必须是**唯一**一个 JSON 代码块，无散文、无路径列表）
```json
{
  "nodeId": "",
  "page": "",
  "title": "",
  "qualityGate": "passed|failed|blocked",
  "domIds": [],
  "componentsRead": [],
  "extraComponentsRead": [],
  "aestheticsRead": true,
  "aestheticsSkipped": [],
  "nestingDepthCheck": "max-depth-2",
  "designIntentEvidence": "",
  "interactionStates": [],
  "alignmentEvidence": "",
  "headingCtaEvidence": "",
  "motionEvidence": "",
  "sourceContextPreserved": true,
  "stateGroupId": null,
  "sharedShellPreserved": null,
  "generationNodeId": "",
  "inheritedFragmentsUsed": [],
  "privateRegionsGenerated": [],
  "sharedFragmentsPreserved": [],
  "htmlWriteMode": "skeleton-main-only | poll-and-copy-derived",
  "headManagementEvidence": "",
  "headInfrastructureStatus": {},
  "fileMutationEvidence": { "changedFiles": [] },
  "animationLibrariesUsed": [],
  "staticRenderingEvidence": {
    "criticalLayoutCssPresent": true,
    "runtimeOnlyTailwindDependency": false,
    "layoutCriticalSelectors": []
  },
  "viewportIntegrityEvidence": {
    "targetFrame": "desktop",
    "firstScreenRegionsVisible": [],
    "horizontalOverflowRisk": "none|known-risk|blocked",
    "overlapRisk": "none|known-risk|blocked"
  },
  "toolDisciplineEvidence": {
    "todoWriteUsed": false,
    "previewStarted": false,
    "validationScriptsRunBySubAgent": false,
    "helperScriptsCreated": false,
    "imagesGeneratedBySubAgent": false
  },
  "toolCallLedger": { "todoWriteCalls": 0, "previewCalls": 0, "validationScriptCalls": 0, "helperScriptWrites": 0 },
  "blockedReason": null
}
```
派生页还必须额外返回：`derivedFromHtmlSrc`、`sharedShellPreserved`（至少列出 5 个被逐字保留的框架区域名）、`mutableRegionsEdited`（只允许 `state-overlay`）。
所有字符串字段必须写具体证据（选择器、区域名、过渡属性、domId 列表），不得留空或写「已完成」。
