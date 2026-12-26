# Changelog

本文件记录 `@tidaltolabs/markdown-document` 所有用户可感知的变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.9.2] - 2026-12-26

### 修复
- 渲染管线统一复用 `@tidaltolabs/markdown-html@0.9.2` 的 `renderMarkdownWithHtml`，消除重复的 `preprocessMixedHtmlMarkdown` + `sanitizeHtmlFragment` 二次渲染路径，彻底修复反转义星号/斜体/链接及 `breaks: true` 多行 `$$` 公式被二次加粗或产生重复 `<br><br>` 的问题。
- 锁步对齐全部 `@tidaltolabs/*` 依赖至 `0.9.2`，补齐反转义与 `<details><summary>` 混合回归单测（9 文件 / 65 条全绿）。

## [0.9.1] - 2026-12-26

### 新增与修复
- 升级并锁步对齐全部 `@tidaltolabs/*` 依赖至 `0.9.1`（重点接入 `@tidaltolabs/markdown-html@0.9.1` 的 CJK 强调修复与脱敏诊断汇总）。
- `RenderedMarkdownDocument` 新增可选字段 `htmlDiagnosticsSummary?: HtmlDiagnosticSummary`，并在 `./renderer` 与主入口再导出 `cjkEmphasisPlugin`、`markdownItCjkEmphasis`、`summarizeHtmlDiagnostics` 与 `HtmlDiagnosticSummary`。
- 同步 `SHARED_HTML_BASE_CSS` 与 `markdownPagedBaseStyles`（使 `preview-html` 与 `pdf` 双目标均生效 `.md-html-block` 防跨页与 `details > summary` 防孤立规则），并将 `details > summary` 的 `break-after` 拆写为 4 条独立选择器规避 `pagedjs@0.4.3` 的 `split(",")` 解析崩溃。
- 扩充 `tests/html-integration.test.ts` 覆盖 `rawHtml: "safe" | "off"` CJK 强调正负例、KaTeX 共存、嵌套 `<details>` 展开与脱敏诊断金丝雀断言（9 文件 / 64 测试全绿）。

## [0.9.0] - 2026-12-23

### 新增
- 深度接入 `@tidaltolabs/markdown-html@0.9.0`：`renderMarkdown` 默认切换为 `rawHtml: "safe"`，支持 `htmlPolicy` 与 `detailsMode` 选项，并输出可选 `htmlDiagnostics` 诊断信息。
- `MarkdownIt` 实例缓存按 `rawHtml` 模式分桶隔离，并发混合策略渲染互不串扰；内联 HTML 二次解析使用独立 `inlineEnv`，避免重复触发 `@mdit/plugin-footnote` 脚注。
- 导出 `DOCUMENT_HTML_SANITIZE_EXTENSION` 并在 `SHARED_HTML_BASE_CSS` 中同步引入徽章高度约束与 `.katex svg { height: inherit; }` 兼容规则。
- `extractFirstHeading` 改用 `stripHtmlToPlainText` 清洗标题文本；`extractMarkdownImageSources` 合并 `extractHtmlImageSourcesFromMarkdown`，完整覆盖缩进 HTML `<table>`、`<picture>` 与 `<details>` 内嵌图片。
- 新增 `tests/html-integration.test.ts` 与 `tests/deep-html-gate.test.ts`（含全插件共存、15+ XSS/CSS 混淆红队用例、图片/SSRF 防护、GitHub README 离线预览与 40 路并发隔离门禁）。

### 变更
- 锁步对齐全部 L0/L1 `@tidaltolabs/*@0.9.0` 依赖（含新增 `@tidaltolabs/markdown-html@0.9.0`）。

## [0.8.2] - 2026-12-19

### 修复
- `browser/mermaid-adapter.ts`：`resolveMermaidLayout` 先跳过合法闭合的 YAML frontmatter 再匹配 `ELK_COMPATIBLE_MERMAID_RE`，防止带 `layout: elk` frontmatter 的流程图被误降级为 `dagre`；
- `source/markdown-fences.ts`：`detectMermaidSubtypeLabel` 同步跳过闭合 YAML frontmatter，修复大纲/围栏摘要误标；
- 锁步对齐全部 L0/L1 `@tidaltolabs/*@0.8.2` 依赖。

## [0.8.1] - 2026-12-19

- `createSafeImageResolver` 新增 `ResolveImagesOptions` 按次 `localRoot` / `allowUnrestrictedLocalFiles` / `localLoader` / `signal`（兼容旧 3 参 `AbortSignal` 与最小 polyfill），统一强制体积/魔数/SVG 安全审查与取消后校验；修复 `loadRemoteCached` 传 `signal` 时 100% 穿透缓存并补 LRU 刷新；`RemoteImagePolicy` 新增 `allowProxyBenchmarkRange`（默认 `false`）。
- `DocumentThemeRegistry` 新增 `bundledRoot`（自动探测 `_shared` 目录）、多 `fontPackRoots`（归一化去重）、`fontPackAppVersion`、`preferredPackIds`、`defaultAssetUrl`/`defaultFontPackUrl`（命中 `cssCache`）、`cacheTtlMs`/`fontPackCacheTtlMs`（含 `epoch` 防 TOCTOU 与并发 `.catch()` 误清）、`allowedAssetExtensions`（小写归一化 + `realpath` 二次校验防同目录符号链接绕过）；新增 `readFontPackAsset`、`getFontPackStatus`、`readThemeFontAssets`（串行累计字节上限、本地主题严禁 `theme-shared:`、引用去重）。
- 默认 UA 同步更新为 `markdown-document-node/0.8.1`；全 14 仓锁步对齐 `v0.8.1`。

## [0.8.0] - 2026-12-19

### 新增
- 新增 `./node` 子路径：提供 `createDocumentThemeRegistry`（聚合内置 15 主题、外挂本地主题与 `font-pack`，同时兼容 `docxFonts.faces` 与 `docx.fonts`）、`createSafeImageResolver`（含 DNS 固定 IP 防重绑定、IPv4/IPv6/6to4/NAT64/保留段 SSRF 阻断、SVG 实体/命名空间/SMIL/CSS 绕过清洗、可选受控 `localRoot`）以及共享常量 `HIDE_COVER_EXTRA_CSS` / `MAXIMUM_MARKDOWN_LENGTH` / `resolveShouldHideCover` / `normalizeFrontMatterError`。
- 新增 `./front-matter` 子路径：提供五类文档画像 YAML 双向解析/序列化与标量工具（未知 `profile` 与差异 `date`/`version` 无损透传）。
- 新增 `./source` 子路径：提供宿主无关的围栏/块识别、滚动同步与双击定位、工作室写回区间计算及纯文本 Markdown 编辑变换。

### 修复
- `fetchWithPinnedAddresses` 自定义 `lookup` 兼容 Node.js 20+/22 Happy Eyeballs `{ all: true }` 数组回调签名。
- `readThemeStaticAsset` 路径穿越异常统一包装为 403 `DocumentThemeAssetForbiddenError`；`loadSharedFontCss` 在自定义 `assetUrl` 下不再污染共享缓存。
- `extractEditableBlocks` 遵循 CommonMark 规范，遇未闭合围栏或多行 `$$` 立即终止扫描。

## [0.7.4] - 2026-12-18

- 补齐 `"sideEffects": false` 声明，对齐 `@tidaltolabs/markdown-block-styler`、`@tidaltolabs/markdown-echarts` 与 `@tidaltolabs/paging-engine` 至 `0.7.4` 并全生态锁步升版至 `0.7.4`。

## [0.7.3] - 2026-12-18

- 同步对齐 L0/L1 上游依赖（`@tidaltolabs/markdown-block-styler`、`@tidaltolabs/markdown-echarts`、`@tidaltolabs/paging-engine`）至 `0.7.3` 并随 `markdown-kit` 全生态锁步升版至 `0.7.3`。

## [0.7.2] - 2026-12-17

- 同步对齐 L0/L1 上游依赖（`@tidaltolabs/markdown-block-styler`、`@tidaltolabs/markdown-echarts`、`@tidaltolabs/paging-engine`）至 `0.7.2` 并随 `markdown-kit` 全生态锁步升版至 `0.7.2`。

## [0.7.1] - 2026-12-17

- 同步对齐 L0/L1 上游依赖至 `0.7.1` 并随 `markdown-kit` 全生态锁步升版至 `0.7.1`。

## [0.7.0] - 2026-12-17

- 迁移分页与图表导入至合并后的 `@tidaltolabs/paging-engine/*` 子路径并移除旧独立适配包依赖；统一 `.md-bs-callout` 分页样式与清洗白名单；将默认本地链接占位域名与预览视口标识去宿主化（保留对旧 `morphdoc` 占位链接的向后兼容解码）。
- 随 `markdown-kit` 全生态锁步统一升版至 `0.7.0`。

## [0.6.0] - 2026-12-15

### 变更

- 随 `markdown-kit` 全生态锁步统一升级版本号至 `0.6.0`。
- 将全部 `@tidaltolabs/*` L0/L1 依赖（`markdown-block-styler`、`markdown-echarts`、`paging-engine`、`markdown-paging`、`markdown-paging-echarts`、`markdown-paging-mermaid`）统一对齐至 `0.6.0`，移除旧版本 `overrides` 覆盖。

## [0.2.0] - 2026-12-11

### 新增

- 内化双模式浏览器预览运行时 `DocumentPreviewRuntime`（并导出兼容别名 `PagedDocumentRuntime`），提供精确分页 `render()` 与基于公共 DOM 前缀签名 diff 及离屏 stage 的增量连续预览 `renderContinuous()`。
- 在 `./browser` 子路径导出 `continuousDocumentGeometryCss`、`findCommonPrefixLength`、`createNodeSignature`、`mountContinuousRenderStage`、`createDocumentContentBlockRegistry`、`toPagedRuntimeResult` 以及 `@tidaltolabs/paging-engine` 的文本拆分保护工具 `protectFittableInlineCodeParagraphs`、`removeInheritedPagedSplitJustification`。

### 变更

- 抽取 `src/browser/shared-runtime.ts` 公共基元，使无头一次性运行时 `HeadlessPagedRuntime` 与交互式双模式运行时 `DocumentPreviewRuntime` 共用同一份 `ContentBlockRegistry` 与结果映射实现。

## [0.1.1] - 2026-12-10

### 变更

- 将 `@mdit/plugin-katex` 替换为 `@mdit/plugin-tex@1.0.2` + `katex@^0.19.1` 直接依赖（保持 `markdown-it@^14` 无 peer 冲突的同时完整对齐 `katex@0.19.x` 样式与结构类名）。
- 补充 `katex@0.19.x` 版本与渲染结构类回归测试。

## [0.1.0] - 2026-12-10

### 新增

- 从 `MorphDoc` 提取并发布宿主无关的共享文档核心包 `@tidaltolabs/markdown-document`，暴露 `.`、`./config`、`./semantic`、`./renderer` 与 `./browser` 五个子路径入口。
- 提供完整的 `ExportConfig v4`（纸张尺寸、方向、边距模式、页眉三槽位、页脚与 6 种页码格式、Mermaid 11 主题、ECharts 输出设置、PDF 元数据与打印选项），以及面向轻量调用方的 `normalizeExportConfig` 快捷参数归一化器。
- 支持 4 类 `DocumentProfile`（`official` 公文、`briefing` 简报、`project-report` 项目报告、`tender` 标书）及 `SemanticDocumentModel` 构建。
- 提供 `renderMarkdown` 安全渲染管线（`gray-matter`、`markdown-it`、`highlight.js`、KaTeX、脚注、任务列表、表格换行、GitHub Alerts、ECharts、Mermaid、` ```mmd ` 别名、可选 `@tidaltolabs/markdown-block-styler` 与严格 `sanitize-html` 白名单）。
- 提供浏览器端 `HeadlessPagedRuntime` 分页运行时装配器，支持可选 ECharts 自适应润色（`echartsAutoPolish`）、Mermaid ELK/Dagre 回退以及独立分页预览 HTML 封装。
