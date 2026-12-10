# @tidaltolabs/markdown-document

[![CI](https://github.com/TidaltoLabs/markdown-document/actions/workflows/ci.yml/badge.svg)](https://github.com/TidaltoLabs/markdown-document/actions/workflows/ci.yml)
[![Release](https://github.com/TidaltoLabs/markdown-document/actions/workflows/release.yml/badge.svg)](https://github.com/TidaltoLabs/markdown-document/actions/workflows/release.yml)
[![npm version](https://img.shields.io/npm/v/%40tidaltolabs%2Fmarkdown-document)](https://www.npmjs.com/package/@tidaltolabs/markdown-document)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

TidaltoLabs 文档引擎共享核心库：提供宿主无关的导出配置契约（`ExportConfig v4`）、4 类语义文档结构建模、安全 Markdown HTML 渲染管线以及浏览器端同源分页运行时装配器。

> 本仓库属于 [TidaltoLabs/markdown-kit](https://github.com/TidaltoLabs/markdown-kit) L2 层公用组件，供 `MorphDoc`（Web / Electron）与 `morphdoc-server`（无头服务）等宿主通过包管理锁文件消费。

## 子路径导出

| 导出路径 | 职责说明 | 运行环境 |
|---|---|---|
| `@tidaltolabs/markdown-document/config` | `ExportConfig v4` 校验、纸张/边距换算、快捷参数归一化、4 类 `DocumentProfile`、安全链接分类、`ThemeManifest` 与 `PagedDocumentPayload` | Node / 浏览器 |
| `@tidaltolabs/markdown-document/semantic` | 基于文档元数据的 `SemanticDocumentModel`（公文 / 简报 / 项目报告 / 标书）构建 | Node / 浏览器 |
| `@tidaltolabs/markdown-document/renderer` | `gray-matter` + `markdown-it`（KaTeX / highlight.js / 脚注 / 任务列表 / Alerts / ECharts / Mermaid / 可选 block-styler）+ `sanitize-html` 安全边界 | Node / 浏览器 |
| `@tidaltolabs/markdown-document/browser` | 基于 `@tidaltolabs/paging-engine` 的 `HeadlessPagedRuntime`（无头）、`DocumentPreviewRuntime` / `PagedDocumentRuntime`（连续增量 + 精确分页双模式）、ECharts 自适应润色、Mermaid ELK/Dagre 回退与独立预览 HTML 打包 | 浏览器 |

## 快速开始

```bash
pnpm install
pnpm run check
```

## 文档导航

- [开发规约](AGENTS.md)（`CLAUDE.md` 同源软链接）：栈约束、明确不做的事、版本与覆盖率门禁
- [路线图](ROADMAP.md)：里程碑与版本号唯一权威
- [变更记录](CHANGELOG.md)：对外可感知变更
- [工程文档索引](docs/architecture/README.md) · [调研](docs/research/README.md) · [决策](docs/decisions/README.md) · [里程碑](docs/milestones/README.md) · [审查](docs/reviews/README.md)
