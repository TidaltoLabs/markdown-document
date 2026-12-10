---
title: M01 · 核心提取与统一底座
type: milestone
status: completed
version: 0.1.0
updated: 2026-12-10
---

# M01 · 核心提取与统一底座（0.1.0）

## 1. 目标

建立 `@tidaltolabs/markdown-document` 独立仓库并达到 `v0.1.0` 发布就绪状态，收口配置契约、语义建模、安全 Markdown 渲染与浏览器分页适配器。

## 2. 范围与非目标

- **范围**：`./config`、`./semantic`、`./renderer`、`./browser` 四个子模块、完整工程文档骨架、单测与覆盖率门禁。
- **非目标**：HTTP 服务、Playwright 浏览器池、本地文件读取、DOCX 导出。

## 3. 前置调研

已完成 [01 · 基线对照调研](../research/01-morphdoc-and-pdf-service-baseline.md) 与 [D1 · 架构决策](../decisions/D1-extract-shared-document-core.md)。

## 4. 交付物清单

- `src/config/*`、`src/semantic/*`、`src/renderer/*`、`src/browser/*`、`src/index.ts`
- `tests/*.test.ts` 与 CI 工作流 `.github/workflows/ci.yml`
- `eng-system` 五个顶层文件与五目录文档

## 5. 验收门禁

- `[x]` `pnpm run build` 与 `pnpm run typecheck` 通过
- `[x]` `pnpm run test:coverage` 全部通过（Statements 97.5%、Branches 81.11%、Functions 99.09%、Lines 97.81%）
- `[x]` `pnpm pack --pack-destination .local` 校验打包内容无遗漏或污染
- `[x]` 审查记录 `docs/reviews/R1-m01-audit.md` 已落盘

## 6. 进度记录

- 2026-12-10：初始化仓库、工程骨架与架构文档，完成核心模块提取、单测覆盖与本地打包验收，达到 `v0.1.0` 就绪状态。
