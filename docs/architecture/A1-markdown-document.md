---
title: A1 · markdown-document 模块边界与契约规格
type: architecture
status: active
updated: 2026-12-10
---

# A1 · markdown-document 模块边界与契约规格

## 一、模块拓扑

```mermaid
flowchart LR
    CFG["./config<br/>ExportConfig v4 / Profile / Link / Theme"]
    SEM["./semantic<br/>SemanticDocumentModel"]
    RND["./renderer<br/>renderMarkdown / sanitizeRenderedHtml"]
    BRW["./browser<br/>HeadlessPagedRuntime / ECharts Polish / Preview HTML"]

    CFG --> SEM
    CFG --> RND
    SEM --> RND
    CFG --> BRW
```

## 二、核心约束表（C01–C08）

| 编号 | 约束内容 | 验证方式 |
| --- | --- | --- |
| C01 | `./config`、`./semantic`、`./renderer` 严禁依赖浏览器 DOM（`window`/`document`）或 Node 文件系统（`node:fs`） | `tsc` 编译与 Node 单测验证 |
| C02 | `ExportConfig` 版本固定为 `4`，字段语义与 `MorphDoc` 100% 兼容；快捷参数必须通过 `normalizeExportConfig` 归一化后校验 | `config` 单测全覆盖 |
| C03 | `gray-matter` 调用必须传入 `{}`，禁止读写全局缓存 | `renderer` 幂等单测 |
| C04 | `sanitizeRenderedHtml` 是唯一 HTML 安全边界，必须阻断 `script`、`on*` 事件、`javascript:` 链接、SVG `<foreignObject>` 与外链 `<svg>` | XSS 对抗单测 |
| C05 | ECharts 默认保持 1:1 原始 spec 渲染；仅在显式开启 `echartsAutoPolish: true` 时执行自适应润色 | `echarts-polish` 单测 |
| C06 | Mermaid 默认按 `ExportConfig.mermaid` 执行；支持可选 `autoFallback`（ELK 失败回退 Dagre）并清洗危险指令 `%%{...}%%` 与 `click` | `mermaid-adapter` 单测 |
| C07 | 独立预览 HTML 必须包含 `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:` CSP，并移除非 `data:image/` 图片 | `preview-html` 单测 |
| C08 | 不在包内引入任何产品宿主名、HTTP 框架或 Playwright/Electron 依赖 | `package.json` 检查 |
