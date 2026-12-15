# markdown-document 跨仓对接与集成契约

`@tidaltolabs/markdown-document` 处于 `markdown-kit` 的 L2 核心组装层，向下统一调用 L0/L1 基础包，向上直接支撑服务端 PDF/预览容器（`morphdoc-server`）、`@tidaltolabs/markdown-docx` 与 `agent-kit` 的报告导出能力。

---

## 1. 上下游协作拓扑

```mermaid
flowchart LR
    BS["@tidaltolabs/markdown-block-styler"] --> MD["@tidaltolabs/markdown-document"]
    MT["@tidaltolabs/markdown-themes-engine"] --> MD
    ME["@tidaltolabs/markdown-echarts"] --> MD
    MM["@tidaltolabs/markdown-mermaid"] --> MD
    MD -- "PagedDocumentPayload" --> PE["@tidaltolabs/paging-engine"]
    MD -- "/config (ExportConfig / Metadata / SemanticModel)" --> DOCX["@tidaltolabs/markdown-docx"]
    MD -- "独立预览 HTML / PDF 输出" --> PY["morphdoc-py -> agent-plugins[pdf/report]"]
```

---

## 2. 分仓接口契约说明

1. **与 `@tidaltolabs/markdown-docx` 对接**：
   - `markdown-docx` 的核心输入契约 `PandocDocxConversionInput` 直接消费来自 `@tidaltolabs/markdown-document/config` 的 `ExportConfig`、`MarkdownDocumentMetadata` 与 `SemanticDocumentModel`，确保同一篇 Markdown 导出为 PDF 和 Word（`.docx`）时封面标题、章节语义与纸张边距同源一致。
2. **与 `morphdoc-py` / `agent-plugins[pdf]` 对接**：
   - `morphdoc-py` `RenderRequest` 的 `export_config`、`echarts_auto_polish`、`mermaid_auto_fallback`、`paper_size`、`orientation`、`margins`、`include_cover`、`extra_css` 全部逐字段映射到本包 `/config` 的 `ShorthandRenderOptions` 与 `PagedRuntimeOptions`。
3. **与 `@tidaltolabs/paging-engine` 对接**：
   - `HeadlessPagedRuntime` 自动组合 `createImageContentBlock`、`createMermaidContentBlock` 与 `createEChartsContentBlock` 注册入 `ContentBlockRegistry`，将底层繁琐的分页插件装配简化为单对象输入输出。
