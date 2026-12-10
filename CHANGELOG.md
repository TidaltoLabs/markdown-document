# Changelog

本文件记录 `@tidaltolabs/markdown-document` 所有用户可感知的变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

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
