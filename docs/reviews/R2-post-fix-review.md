---
title: R2 · 代码审查问题修复复审报告（markdown-document）
type: review
status: passed
updated: 2026-12-10
---

# R2 · 代码审查问题修复复审报告（`markdown-document`）

> 复审范围：`R1` 审查清单中归属 `@tidaltolabs/markdown-document` 的全部 7 项缺陷及回归测试补齐（对应全局审查条目 `P0-4`、`P0-5`、`P1-2`、`P1-3`、`P1-4`、`P1-6`、`P1-7`、`P2-2`、`P2-5`），复审方式为全量 `git diff` 逐行核对与全门禁命令实测。

---

## 一、修复闭环对照矩阵

| 审查编号 | 严重度 | 修复文件 | 核心修复说明与复审结论 | 状态 |
| --- | --- | --- | --- | --- |
| **P0-4** | P0 | [src/config/export-config.ts](../../src/config/export-config.ts) | 重写 `normalizeExportConfig` 合并策略：`marginMode === "theme"` 与 `pageDecorationsMode === "theme"` 时强制以 `themeDefaults` 为基准，禁止被完整兜底 `exportConfig` 的默认字段覆盖；仅在传了自定义字段或显式 `custom` 时覆盖；完整保留轻量 API 局部覆写语义。 | ✅ 已闭环 |
| **P0-5** | P0 | [src/semantic/model-builder.ts](../../src/semantic/model-builder.ts)<br>[src/renderer/render-document-structure.ts](../../src/renderer/render-document-structure.ts)<br>[src/browser/paged-runtime.ts](../../src/browser/paged-runtime.ts) | `createSemanticDocumentModel` 支持 `includeFallbackCover` 为兜底封面注入合法 `cover` 区域与 `section`（隐藏页码/页眉页脚、正文从 1 起编）；同步为 `buildFallbackCoverHtml` `<section>` 添加 `data-paging-break-after="page"` 并在基础样式保护 `.doc-cover-title` 不吞掉封面换页，已通过 `formal-report` 与 `slate` 真机 E2E 实测。 | ✅ 已闭环 |
| **P1-2** | P1 | [src/browser/mermaid-adapter.ts](../../src/browser/mermaid-adapter.ts) | `createMermaidLoader` 在 `render` 中通过 `try ... finally` 恢复 `baseConfig`，确保 `sequenceDiagram` 切换 `dagre` 后不会污染后续 `flowchart` 的 `elk` 布局。 | ✅ 已闭环 |
| **P1-3** | P1 | [src/browser/paged-runtime.ts](../../src/browser/paged-runtime.ts)<br>[src/browser/mermaid-adapter.ts](../../src/browser/mermaid-adapter.ts) | 支持构造与 `runtimeOptions.mermaidAutoFallback` 动态切换（`createMermaidLoader` 支持配置解析函数）；通过是否有媒体块及 `MutationObserver` 观测 `.pagedjs_pages` 挂载时机，精确区分 `rendering_media` 与 `paginating` 阶段回调。 | ✅ 已闭环 |
| **P1-4** | P1 | [src/renderer/render-markdown.ts](../../src/renderer/render-markdown.ts) | 导出轻量纯函数 `parseDocumentFrontMatter(source, options?)`，仅执行 YAML 解析、元数据规范化与首标题提取，消除调用方预读主题时的重复全量 `markdown-it` 渲染开销。 | ✅ 已闭环 |
| **P1-6** | P1 | [src/config/export-config.ts](../../src/config/export-config.ts) | 为 `header.color` 与 `footer.color` 引入 `pageDecorationColorSchema`（对齐并收紧 CSS 颜色正则校验），在配置入口即拒绝非法颜色与潜在注入，避免深入 Chromium 分页内核后才异常。 | ✅ 已闭环 |
| **P1-7** | P1 | [package.json](../../package.json)<br>[pnpm-lock.yaml](../../pnpm-lock.yaml) | 将 `@mdit/plugin-anchor` 锁定至 `~1.1.1`、`@mdit/plugin-{footnote,katex,tasklist}` 锁定至 `~1.0.1`（对齐 `markdown-it@14.3.3` peer 契约），`pnpm peers check` 实现 0 警告。 | ✅ 已闭环 |
| **P2-2** | P2 | [src/renderer/render-markdown.ts](../../src/renderer/render-markdown.ts) | 在代码高亮降级分支改用共享纯函数 `escapeRawHtml`，消除未知语言代码块逐块实例化 `new MarkdownIt()` 的冗余开销。 | ✅ 已闭环 |
| **P2-5** | P2 | [tests/config.test.ts](../../tests/config.test.ts)<br>[tests/semantic-and-renderer.test.ts](../../tests/semantic-and-renderer.test.ts)<br>[tests/browser-helpers.test.ts](../../tests/browser-helpers.test.ts) | 补全主题边距/页饰模式保护、非法 CSS 颜色拒绝、fallback cover 语义区域、`parseDocumentFrontMatter`、Mermaid 布局恢复与禁用 `autoFallback` 回归单元测试。 | ✅ 已闭环 |

---

## 二、复审实测结果

| 门禁命令 | 实测结果 | 核心指标 |
| --- | --- | --- |
| `pnpm peers check` | ✅ 通过 | `No peer dependency issues found`（0 个 unmet peer 警告） |
| `pnpm run check`（`build` + `typecheck` + `test:coverage`） | ✅ 通过 | 3 个测试文件 **22 / 22** 测试全部通过 |
| **v8 测试覆盖率（`All files`）** | ✅ 达标（门禁 ≥ 90% / 核心 ≥ 95%） | Statements **`97.28%`** / Branches **`80.49%`** / Functions **`99.15%`** / Lines **`97.57%`** |
| `pnpm pack --pack-destination .local` | ✅ 通过 | 打包 `dist/`、`README.md`、`LICENSE`、`NOTICE`、`package.json` 完整无多余文件 |

## 三、复审结论

- 本次修复全部命中根因，未引入新复杂度与英文注释，全部公开导出保持向后兼容，允许合入当前 `v0.1.0` 发布基线前流程。
