---
title: MorphDoc 与 report-pdf-service 基线对照调研
type: research
status: completed
updated: 2026-12-10
---

# 01 · MorphDoc 与 report-pdf-service 基线对照调研

## 调研断言与取证结论

| 断言 | 结论 | 证据来源 |
| --- | --- | --- |
| A1：`MorphDoc` 核心包存在宿主耦合但可干净解耦 | **证实** | `[源码实测]` `MorphDoc/packages/core` 与 `MorphDoc/packages/semantic-document` 仅依赖 `zod`；`MorphDoc/packages/renderer` 已直接消费 `@tidaltolabs/markdown-echarts@0.5.1`、`@tidaltolabs/markdown-paging@0.2.2` 等公开包。唯一业务耦合为 `docxFonts`/`docxStyle` 字段及 `MorphDoc/packages/application` 中的本地文件/HTTP 图片解析。 |
| A2：`report-pdf-service` 缺乏完整排版生态能力 | **证实** | `[源码实测]` `big-data-project/report-pdf-service` 仅使用基础 `markdown-it` + `markdown-block-styler`，缺少 KaTeX、highlight.js、脚注、任务列表、GitHub Alerts、4 类 `DocumentProfile` 与 `ExportConfig v4`。 |
| A3：`report-pdf-service` 拥有可复用的浏览器侧增强能力 | **证实** | `[源码实测]` `report-pdf-service/src/renderer/entry.ts` 内置 `polishEChartsSpecJson`（长类目柱状图自动转横条、双轴比率分流）与 Mermaid ELK/Dagre 自动回退，以及独立带 CSP 的预览 HTML 封装。 |
| A4：`gray-matter` 在长驻进程下存在全局缓存缺陷 | **证实** | `[源码实测]` `MorphDoc/packages/renderer/src/render-markdown.ts#L443` 明确记录：调用 `matter(source)` 不传 `{}` 会读写全局 `matter.cache`，解析失败后条目残留且返回浅拷贝污染多次渲染。 |
| A5：`@tidaltolabs/markdown-paging-echarts@0.2.2` 对 `markdown-echarts` 锁定 `0.5.0` | **证实** | `[文档+源码实测]` `markdown-kit/docs/COMPATIBILITY.md` 指出需通过 `pnpm.overrides` 统一提升至 `0.5.3`（或最新正式版），防止打包两份 ECharts 运行时。 |

## 收敛结论

1. 将 `ExportConfig v4`、`DocumentProfile`、`SemanticDocumentModel`、`renderMarkdown` 及浏览器端 `HeadlessPagedRuntime` 抽离到 `@tidaltolabs/markdown-document`，保持与 `MorphDoc` 既有契约 100% 兼容。
2. 对 `report-pdf-service` 的 ECharts 润色与快捷平铺参数支持，以**显式可选开关与归一化函数**形式合入，默认行为保持对 `MorphDoc` 1:1 忠实兼容。
