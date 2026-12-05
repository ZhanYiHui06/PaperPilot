# PaperPilot 页面生成 · 派发简报（所有 Page Sub-Agent 必读）

本文件是本项目所有页面/片段任务的**共享约束**。任务指令里只会给出"本页差异"，其余一律以本文件为准。

## 1. 工具纪律（违反即视为派发失败）

- 不得调用 TodoWrite；完成 JSON 是唯一状态通道。
- 不得创建任何辅助脚本；只写任务指定的产物文件。
- 不得启动预览服务或浏览器会话。
- 不得运行任何校验脚本（`validate-design-workspace.mjs` / `validate-design-file-format.mjs` / `validate-graphic-asset-design.mjs`）。
- 不得写、改、读 `.design`；页面节点与交互由 Main Agent 负责。
- 不得生成图片；本项目无图片资产。
- 不得派发子任务。
- 只允许写 `allowedWritePaths[]` 内列出的文件。

## 2. 必读约束文件（按顺序，全部真实读取）

1. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/agent-dispatch-runtime/shared-page-rendering-kernel.md`（共享内核，Phase 0 / Phase 1 协议）
2. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/intent-workflows/intent-project-complex-build/complex-page-runtime.md`
3. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/intent-workflows/intent-project-complex-build/complex-page-dispatch-contract.md`
4. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/agent-dispatch-runtime/sub-agent-runtime-boundaries.md`
5. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/delivery-quality/page-rendering-quality-gate.md`
6. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/html-rendering-primitives/shared-html-rendering-primitives.md`
7. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/shared-runtime/html-rendering-primitives/web-html-rendering-primitives.md`
8. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/visual-experience/visual-experience-guidelines.md`
9. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/delivery-quality/page-density-guidelines.md`（本项目为 information-dense / task-driven）
10. `/data/user/plugins/trae-remote-official/trae-design/0.1.3/skills/solo-design/visual-experience/navigation-footer-guidelines.md`（多页项目导航）
11. `/workspace/design/paperpilot-ui/page-spec.md`（**本项目页面规范，冲突时以它为准**）
12. `/workspace/design/paperpilot-ui/partials/project-shell.html`（应用框架片段，基础页必须使用）
13. `/workspace/design/paperpilot-ui/colors_and_type.css`（唯一 token 来源）

## 3. 项目固定字段

- 项目根：`/workspace/design/paperpilot-ui`
- `deviceType`: `desktop`；`viewportMode`: `app-shell`；`brandPrefix`: `pp`
- `cssPath`: `colors_and_type.css`（token 只从这里来）
- `operatingMode`: `free-explore`（无设计库）；禁止 secondary / accent
- 页面类型：`information-dense` 或 `task-driven`（无 showcase / landing 页）
- 图标：仅 Lucide，允许的图标名：`book-open folder archive settings info arrow-left arrow-right plus search filter check circle-alert clock file-code git-branch git-commit flask-conical file-text send mail download trash-2 refresh-cw chevron-right chevron-down x panel-right-close star bell link-2 layers list-filter`（1.5px 描边，尺寸只用 16 / 20 / 24）
- 无图片资产：禁止 `<img>`、外链图片、base64 图片；视觉锚点由排版、层级与表面分层承担
- 动效：仅 `transform` / `opacity`；hover 120–160ms；必须写 `@media (prefers-reduced-motion: reduce)` 降级；禁止 `transition: all`

## 4. Head 写入模式（二选一，禁止混用）

- **基础页 / 片段以外的页面**：`SkeletonMainOnly`
  1. 运行任务指令给出的 `fillHtmlHeadCommand`（生成骨架，`<main>` 为空）
  2. 只在 `<main>` 内部编辑：写入框架片段 + 页面私有内容 + 页面本地 `<style>`
  3. 禁止对同一文件再做整文件 `Write`
- **派生状态页**：`DerivedCopyMutableOnly`
  1. 轮询等待基础页文件存在（最多 10 次）
  2. 逐字节复制基础页 HTML 到目标路径
  3. 只修改 `div[data-region="state-overlay"]` 区域内容与其内部样式
  4. **禁止**运行 `apply-html-head-contract.mjs`、禁止重建框架、禁止改 `<head>`
- **共享片段**：`SharedFragmentOnly` —— 产物不含 `<html>` / `<head>` / `<body>`。

## 5. 框架契约（硬性）

- 页面根容器（`<main>` 内第一层）必须来自 `partials/project-shell.html`，并保留 `data-viewport-mode="app-shell"`。
- 主滚动区必须保留 `data-scroll-region="primary"` 且 class 含 `overflow-y-auto`。
- 只允许填充三个 SLOT：`contextHeader`、`pageBody`、`activeNavItem`。
- `activeNavItem`：把当前全局导航项的 `data-dom-id` 删除并加 `data-active="true"`；模块标签用 `data-tab-key` + `data-active="true"`，同样删除当前项 `data-dom-id`。禁止重排、重写、重复框架 DOM。
- 论文页的上下文区必须逐字使用 `page-spec.md` §4.2 的 canonical HTML（含 `back-projects`）。
- 全局页（项目库 / 归档库 / 设置 / 关于 / 未找到）不出现模块标签与论文事实，页头写在 `SLOT: contextHeader`。
- 基础页必须在 `SLOT: pageBody` 末尾保留一个空的 `<div data-region="state-overlay"></div>`（派生页会填充它）。

## 6. 设计硬规则

- 字号只用 `.pp-title`(24) / `.pp-section`(18) / `.pp-body`·`.pp-strong`(14) / `.pp-caption`(12)；禁止出现 13/15/16/20 等其他字号。
- 颜色只用 `var(--pp-*)` 与 `var(--state-*)`；禁止硬编码色值、Tailwind 具名色（`bg-blue-500` 等）、`bg-secondary` / `text-accent`。
- 静态表面用边框或表面分层；静态阴影只用 `var(--pp-shadow-static)`；`--pp-shadow-popover` / `--pp-shadow-modal` 仅用于浮层。
- 圆角只用 `var(--pp-radius-sm|md|lg)`；全圆角仅用于分段控件。
- 分隔线 / 边框 / 描边必须来自 `var(--pp-line)` 或 `var(--pp-border)`；禁止 `currentColor` 分隔线与高对比黑线。
- 每页 ≤ 1 个主按钮；主按钮用 `--pp-primary` 底 + `--pp-primary-foreground` 字。
- 标题是名词短语（≤ 8 汉字）；按钮 / 标签 / 标签页文案 2–6 汉字；禁止整句按钮与标题。
- 同组控件必须有显式 `gap`（≥ 8px）；禁止零间距控件簇；禁止用 `position:absolute` 排普通行/列表/表单。
- 卡片三层结构（标题 → 正文 → 元信息），同组等高，嵌套 ≤ 2 层。
- 禁止 emoji 图标、彩色圆角图标块、霓虹渐变、左色条装饰、三等分卡片墙。
- 状态色只用于真实状态（成功 / 警告 / 错误 / 信息）与危险操作。
- 必须覆盖适用状态：空 / 加载骨架 / 错误 / 正常。
- 交互元素用 `<button>` 或 `<a href="#">`；表单控件有 `<label>`；焦点态用 `.pp-focus`。

## 7. 生产稳定性目标（layout-risk，必须自检）

- 目标帧：desktop，`app-shell`，视口 1280×800 起。
- 首屏必须可见：左导航、上下文区（标题 + 事实 + 模块标签）、主滚动区第一组内容。
- 关键布局 CSS 必须写在页面本地 `<style>`（位于 `<main>` 内），不得只依赖 Tailwind 运行时编译：
  - `body { height: 100vh; overflow: hidden; }`
  - `.pp-app { display: grid; grid-template-columns: 232px minmax(0, 1fr); height: 100vh; }`
  - `.pp-main { display: grid; grid-template-rows: auto minmax(0, 1fr); min-height: 0; }`
  - `.pp-scroll { overflow-y: auto; min-height: 0; }`
  - `< 1200px`：左导航收窄为 72px 图标栏；`< 768px`：上下堆叠，导航转横向条，主滚动区仍为唯一滚动容器。
- 自检：无首屏重叠、无文字被压成竖排、无零间距控件簇、无内容被固定 chrome 遮挡、无空白主内容区、无横向溢出。

## 8. 完成 JSON（唯一状态通道，必须完整）

```json
{
  "nodeId": "<任务给定>",
  "page": "<产物相对路径>",
  "title": "<页面标题>",
  "qualityGate": "passed|failed|blocked",
  "domIds": ["<本页新增/保留的 data-dom-id 值>"],
  "componentsRead": [],
  "extraComponentsRead": [],
  "aestheticsRead": ["visual-experience-guidelines.md"],
  "aestheticsSkipped": [],
  "nestingDepthCheck": { "status": "pass", "maxLayersFound": 2, "samplePaths": ["section > card > content"] },
  "designIntentEvidence": { "visualNorthStarApplied": "", "compositionPatternUsed": "", "continuityAnchorsApplied": [], "antiSlopCheck": "" },
  "interactionStates": [],
  "alignmentEvidence": {},
  "headingCtaEvidence": {},
  "motionEvidence": {},
  "visualStructureEvidence": { "primitiveTokenEvidence": "", "layoutGeometryEvidence": "" },
  "sourceContextPreserved": "not applicable",
  "stateGroupId": null,
  "sharedShellPreserved": "not applicable",
  "generationNodeId": "",
  "inheritedFragmentsUsed": [],
  "privateRegionsGenerated": [],
  "sharedFragmentsPreserved": [],
  "htmlWriteMode": "SkeletonMainOnly|DerivedCopyMutableOnly|SharedFragmentOnly",
  "headManagementEvidence": "",
  "headInfrastructureStatus": { "needsMainAgentReplaceHead": false, "semanticTokenFallback": "present|inherited" },
  "fileMutationEvidence": "",
  "iconPolicyEvidence": { "emojiUsedAsIcon": false, "explicitUserRequestedEmojiIcons": false },
  "animationLibrariesUsed": [],
  "staticRenderingEvidence": { "criticalLayoutCssPresent": true, "runtimeOnlyTailwindDependency": false, "layoutCriticalSelectors": [] },
  "viewportIntegrityEvidence": { "targetFrame": "desktop", "firstScreenRegionsVisible": [], "horizontalOverflowRisk": "none", "overlapRisk": "none" },
  "toolDisciplineEvidence": { "todoWriteUsed": false, "previewStarted": false, "validationScriptsRunBySubAgent": false, "helperScriptsCreated": false, "imagesGeneratedBySubAgent": false, "wroteOnlyAllowedPaths": true },
  "toolCallLedger": { "todoWriteCalls": 0, "previewCalls": 0, "validationScriptCalls": 0, "helperScriptWrites": 0 },
  "blockedReason": null
}
```

派生状态页额外要求：`derivedFromHtmlSrc`（基础页路径）、`stateGroupId`、`sharedShellPreserved`（至少 5 个被保留的框架区域名称）。
