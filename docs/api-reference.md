# markdown-document 完整 API 与参数参考

本文档列出 `@tidaltolabs/markdown-document@0.8.1` 全部八个子路径（`.`、`./config`、`./semantic`、`./renderer`、`./browser`、`./node`、`./front-matter`、`./source`）的公共类型、Zod Schema、渲染器与运行时 API。

---

## 1. 配置与协议层 (`@tidaltolabs/markdown-document/config`)

### 1.1 常量与换算函数 (`export-config.ts`)

| 导出符号 | 值 / 签名 | 说明 |
|---|---|---|
| `EXPORT_CONFIG_VERSION` | `4` | 导出配置协议版本 |
| `DEFAULT_ECHARTS_THEME` | `"light"` | 默认图表配色模式 |
| `CSS_PIXELS_PER_INCH` / `PDF_POINTS_PER_INCH` / `MILLIMETERS_PER_INCH` | `96` / `72` / `25.4` | 标准排版换算常数 |
| `supportedPaperFormats` / `paperDimensionsMm` / `paperFormatLabels` | `["A3", "A4", "A5", "Letter", "Legal"]` | 物理纸张尺寸查表 |
| `supportedMermaidLayouts` / `supportedMermaidThemes` / `supportedMermaidLooks` | `["dagre", "elk"]` 等 | Mermaid 支持选项枚举 |
| 单位换算函数 | `lengthToMillimeters`, `millimetersToCssPixels`, `cssPixelsToMillimeters`, `cssPixelsToPdfPoints`, `millimetersToPdfPoints` | — |
| `exportConfigSchema` / `defaultExportConfig` / `defaultPageMargins` | Zod Schema 与默认配置对象 | 支持 `normalizeExportConfig(input)` 合并主题页默认与局部覆盖 |
| `shorthandRenderOptionsSchema` | `{ paperSize?, orientation?, margins?, includeCover?, ... }` | 兼容 HTTP API 快捷简化入参 |
| `resolvePageMargins` / `getPaperDimensionsMm` | — | 解析最终生效物理边距 |

### 1.2 文档规格、链接与主题清单 (`document-profile.ts`, `document-link.ts`, `document.ts`, `theme.ts`, `semantic-document.ts`)

- **文档规格**：`documentProfileNameSchema` / `documentProfileSchema`（`DocumentProfile`）。
- **语义模型**：`SemanticDocumentModel`、`SemanticDocumentNode`、`SemanticDocumentRegion`、`SemanticDocumentSectionIntent`。
- **链接安全**：`classifyDocumentLink(href)`、`isSafeDocumentLink(href)`、`encodeLocalDocumentLinkForPdf(href)`、`decodeLocalDocumentLinkFromPdf(href)`。
- **核心负载与渲染结构**：`MarkdownDocumentMetadata`、`RenderedMarkdownDocument`、`PagedRuntimeOptions`（`echartsAutoPolish?`, `mermaidAutoFallback?`, `target?: "pdf" | "preview"`）、`PagedDocumentPayload`、`createPagedDocumentPayload(opts)`、`PagedDocumentRenderResult`、`PagedDocumentTimings`。

---

## 2. 语义模型与 Markdown 渲染 (`/semantic`, `/renderer`)

- **`createSemanticDocumentModel(options: CreateSemanticDocumentModelOptions): SemanticDocumentModel`**
- **`RENDERER_VERSION = 1`**、`MarkdownDocumentParseError`
- **`parseDocumentFrontMatter(source: string): ParsedDocumentFrontMatter`**
- **`renderMarkdown(source: string, options?: RenderMarkdownOptions): RenderedMarkdown`**
- **`sanitizeRenderedHtml(html: string): string`**
- **`extractMarkdownImageSources(source: string): string[]`**
- **`renderDocumentStructure(...)`** & **`buildFallbackCoverHtml(meta)`**

---

## 3. 浏览器预览与无头分页 (`/browser`)

- **`HeadlessPagedRuntime(outputRoot: HTMLElement, options?: HeadlessPagedRuntimeOptions)`**：无头分页/打印主运行时。
- **`DocumentPreviewRuntime`**（alias `PagedDocumentRuntime`）：支持 `PagedDocumentRenderOptions` 与 `ContinuousDocumentRenderOptions`。
- **辅助工具**：`polishEChartsSpecJson`、`createMermaidLoader`、`sanitizeMermaidSource`、`resolveMermaidLayout`、`preparePdfDocumentLinks`、`sanitizePreviewImages`、`collectStandalonePreviewHtml`、`createDocumentContentBlockRegistry`、`parseArticleFromHtml`、`toPagedRuntimeResult`、`mountContinuousRenderStage`。
- **内置样式常量**：`documentBaseCss`、`documentInteractionCss`、`SHARED_HIGHLIGHT_CSS`、`DIAGRAM_PRINT_POLISH_CSS`、`continuousDocumentGeometryCss`、`markdownPagedBaseStyles`、`enablePrintMediaForPreview(css)`。

---

## 4. Node 安全图片与主题注册表 (`/node`)

- **`createSafeImageResolver(options)`**：支持 SSRF 阻断、LRU `remoteCache`（修复 `signal` 穿透）、图片魔数与 SVG XSS 校验；`resolveImages(markdown, resources?, signalOrOptions?)` 兼容 3 参 `AbortSignal` 及按次 `{ signal, localRoot, allowUnrestrictedLocalFiles, localLoader }`（默认严禁读盘）。
- **`DocumentThemeRegistry(options)`**：支持自定义 `bundledRoot`、多目录 `fontPackRoots`（兼容 `fontPackRoot`）、`fontPackAppVersion`、`preferredPackIds`、`defaultAssetUrl`、`defaultFontPackUrl` 与 `cacheTtlMs`（带 `fingerprint` 与 `epoch` 防 TOCTOU）；暴露 `readFontPackAsset(packId, packVersion, faceId, kind)`、`getFontPackStatus(themeId)` 与 `readThemeFontAssets(themeId, options)`。

---

## 5. Front Matter 与源码工具 (`/front-matter`, `/source`)

- **`/front-matter`**：YAML Front Matter 标量解析与安全写回辅助（`front-matter-yaml`、`yaml-scalar`）。
- **`/source`**：`markdown-fences`、`scroll-sync`、`studio-writeback`、`text-transforms` 等宿主无关编辑与回写纯函数。
