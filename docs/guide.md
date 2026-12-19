# markdown-document 使用指南

本指南阐述如何在 Node 服务端预处理管线与浏览器预览/打印环境中组合使用 `@tidaltolabs/markdown-document`（`0.8.1`）。

---

## 1. 服务端解析与 XSS 安全防线 (`/renderer` + `/config`)

1. **`parseDocumentFrontMatter` & `renderMarkdown`**：
   - 使用 `gray-matter` 安全分离 YAML Front Matter 与 Markdown 正文；
   - 通过 `markdown-it`（内置代码高亮 `highlight.js`、数学公式 `KaTeX`、GFM 任务列表与 Alerts、ECharts 围栏、`mermaid` 占位）渲染为语义容器 HTML；
   - 最终必然经过 `sanitizeRenderedHtml(html)` 与 `classifyDocumentLink`（拦截 `javascript:` / `vbscript:` / 非法协议，允许本地锚点加密后重映射给 PDF `encodeLocalDocumentLinkForPdf`）。
2. **`ExportConfig v4` (`EXPORT_CONFIG_VERSION = 4`) 与边距策略**：
   - `marginMode: "theme"` 遵循所选主题内置页边距；`marginMode: "custom"` 使用自定义 `paper.margins`；
   - 提供完整单位精确换算：`lengthToMillimeters`、`millimetersToCssPixels`、`millimetersToPdfPoints`、`cssPixelsToPdfPoints`。

---

## 2. 浏览器双模式预览与无头打印 (`/browser`)

- **`DocumentPreviewRuntime`（兼容别名 `PagedDocumentRuntime`）**：
  - 支持连续滚动渲染与精确分页渲染（通过 `.render(payload, options)` 及配置项传入目标模式与容器），搭配 DOM 前缀 Diff 与节点签名缓存避免编辑时整页闪烁重排；
  - 分页模式委托 `@tidaltolabs/paging-engine`，精确展示实际纸张与页码。
- **`HeadlessPagedRuntime`**：专为 `morphdoc-server` / Playwright 打印容器设计：
  - 接收 `PagedDocumentPayload`；
  - 按 `runtimeOptions.echartsAutoPolish` 执行 `polishEChartsSpecJson` 版心适配；
  - 按 `runtimeOptions.mermaidAutoFallback`（默认 `true`）启用 ELK -> Dagre 自动降级；
  - 若 `target === "preview"`，通过 `collectStandalonePreviewHtml()` 打包含完整内联主题 CSS、高亮 CSS（`SHARED_HIGHLIGHT_CSS`）与静默图片清洗（`sanitizePreviewImages`）的独立预览 HTML，供 `morphdoc-py` 拉取。
