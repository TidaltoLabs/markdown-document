# @tidaltolabs/markdown-document

[![CI](https://github.com/TidaltoLabs/markdown-document/actions/workflows/ci.yml/badge.svg)](https://github.com/TidaltoLabs/markdown-document/actions/workflows/ci.yml)
[![Release](https://github.com/TidaltoLabs/markdown-document/actions/workflows/release.yml/badge.svg)](https://github.com/TidaltoLabs/markdown-document/actions/workflows/release.yml)
[![npm version](https://img.shields.io/npm/v/%40tidaltolabs%2Fmarkdown-document)](https://www.npmjs.com/package/@tidaltolabs/markdown-document)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

`TidaltoLabs/markdown-kit` 的 **L2 核心文档组装引擎**（当前锁步版本 `0.8.1`）：打通“Front Matter 解析 + 安全 Markdown HTML 渲染 + 4 类语义文档结构建模 + `ExportConfig v4` 导出规范 + 安全 `./node` 图片/主题字体注册表 + `./source` 源码工具 + 浏览器无头分页与连续双模预览”，供 `MorphDoc`（桌面/Web）与 `morphdoc-server`（无头渲染服务）直接通过锁文件消费。

## 子路径架构全景（8 个公开子路径）

```mermaid
flowchart TB
    Config["/config (ExportConfig v4 / DocumentProfile / Link / ThemeManifest)"]
    FM["/front-matter (Front Matter YAML 解析与标量序列化)"]
    Source["/source (围栏识别 / 滚动同步 / Studio 回写 / 文本变换)"]
    Semantic["/semantic (4 类 SemanticDocumentModel 构建)"]
    Renderer["/renderer (gray-matter + markdown-it 全套插件 + sanitize-html XSS 清洗)"]
    Node["/node (createSafeImageResolver / DocumentThemeRegistry / 字体资产解析)"]
    Browser["/browser (HeadlessPagedRuntime + DocumentPreviewRuntime + ECharts Polish + Mermaid Fallback)"]

    Renderer --> Config
    Semantic --> Config
    FM --> Config
    Node --> Config
    Config --> Browser
```

| 子路径入口 | 职责说明 | 运行环境 |
|---|---|---|
| `@tidaltolabs/markdown-document` | 聚合导出 `config`、`semantic` 与 `renderer` | Node / 浏览器 |
| `@tidaltolabs/markdown-document/config` | `ExportConfig v4` 校验与默认值归一化、纸张/毫米/磅/像素换算、4 类 `DocumentProfile`、安全链接编解码与 `createPagedDocumentPayload` | Node / 浏览器 |
| `@tidaltolabs/markdown-document/semantic` | 基于元数据的 `createSemanticDocumentModel` 语义文档建模（覆盖公文、简报、可行性/专项报告与标书结构） | Node / 浏览器 |
| `@tidaltolabs/markdown-document/renderer` | `gray-matter` Front Matter 剥离 + `markdown-it`（KaTeX / highlight.js / Alerts / ECharts / Mermaid / 可选 block-styler）+ `sanitizeRenderedHtml` XSS 安全边界 | Node / 浏览器 |
| `@tidaltolabs/markdown-document/browser` | 基于 `@tidaltolabs/paging-engine` 的 `HeadlessPagedRuntime`、`DocumentPreviewRuntime`、`polishEChartsSpecJson`、Mermaid ELK->Dagre 自动降级与独立预览 HTML 提取 | 浏览器 / Chromium |
| `@tidaltolabs/markdown-document/node` | 安全图片解析器 `createSafeImageResolver`（SSRF 防护、LRU `remoteCache`、按次 `localRoot`/`allowUnrestrictedLocalFiles`/`localLoader`）与 `DocumentThemeRegistry`（多 `fontPackRoots`、`bundledRoot`、`readFontPackAsset`、`getFontPackStatus`、`readThemeFontAssets`） | Node.js |
| `@tidaltolabs/markdown-document/front-matter` | Front Matter YAML 解析、标量序列化与安全更新 | Node / 浏览器 |
| `@tidaltolabs/markdown-document/source` | Markdown 围栏扫描、双向滚动同步映射、Studio 回写与纯文本变换工具 | Node / 浏览器 |

## 安装

```bash
pnpm add @tidaltolabs/markdown-document@^0.8.1
```

## 快速上手

```ts
import {
  renderMarkdown,
  createSemanticDocumentModel,
  createPagedDocumentPayload,
  normalizeExportConfig,
} from "@tidaltolabs/markdown-document";

// 1. 解析 Front Matter + 安全渲染 HTML（自带 sanitizeRenderedHtml）
const rendered = renderMarkdown("# 专项分析报告\n\n核心结论与图表……");

// 2. 构建归一化 ExportConfig v4
const exportConfig = normalizeExportConfig({
  exportConfig: {
    paper: { format: "A4", orientation: "portrait" },
    mermaid: { layout: "elk" },
  },
});

// 3. 拼装送往浏览器分页运行时 / HeadlessPagedRuntime 的标准负载
const payload = createPagedDocumentPayload({
  document: {
    ...rendered,
    semanticDocument: createSemanticDocumentModel({ metadata: rendered.metadata }),
  },
  fileName: "report.pdf",
  themeCss,
  exportConfig,
  runtimeOptions: { target: "preview", mermaidAutoFallback: true },
});
```

## 文档导航

| 文档 | 内容摘要 | 适用读者 |
|---|---|---|
| [使用指南](docs/guide.md) | `ExportConfig v4` 单位/边距治理、`DocumentPreviewRuntime` 连续/分页切换与安全链接边界 | 应用与渲染服务开发者 |
| [完整 API 与参数参考](docs/api-reference.md) | 全部 8 个子路径出口、Schema、换算函数、`./node`、`./front-matter` 与 `./source` 契约 | 深度集成与扩展研发 |
| [跨仓对接契约](docs/integration.md) | 与 `markdown-themes`、`paging-engine`、`markdown-docx` 与 `morphdoc-py` 对接说明 | 全栈研发 |
| [工程文档索引](docs/architecture/README.md) | [开发规约](AGENTS.md) · [路线图](ROADMAP.md) · [CHANGELOG](CHANGELOG.md) · [调研](docs/research/README.md) · [决策](docs/decisions/README.md) · [里程碑](docs/milestones/README.md) · [审查](docs/reviews/README.md) | 仓库维护者 |

## 本地验证

```bash
pnpm install
pnpm run check
```

## 开源协议

[Apache-2.0](LICENSE)
