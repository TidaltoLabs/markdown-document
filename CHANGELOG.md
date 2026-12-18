# Changelog

本文件记录 `@tidaltolabs/markdown-document` 所有用户可感知的变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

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
