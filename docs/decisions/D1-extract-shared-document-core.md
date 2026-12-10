---
title: D1 · 提取宿主无关共享文档核心包
type: decision
status: accepted
updated: 2026-12-10
---

# D1 · 提取宿主无关共享文档核心包

## 1. 背景

`MorphDoc`（Web/Electron 桌面端）与新建的无头服务 `morphdoc-server` 需要维护完全一致的 Markdown 解析、导出配置校验（`ExportConfig v4`）、4 类语义结构建模与浏览器端分页运行时。若由 `morphdoc-server` 直接复制代码，将在双端间产生长期契约漂移。

## 2. 备选方案

- **方案 A**：在 `morphdoc-server` 仓库内维护私有核心，仅通过 HTTP 服务复用。
  - 缺点：Electron 桌面端离线本地导出无法直接静态导入纯配置与渲染管线。
- **方案 B**：新建独立仓库 `@tidaltolabs/markdown-document` 纳入 `markdown-kit` L2 层，同时服务于 `MorphDoc` 与 `morphdoc-server`。
  - 优点：双端通过包管理锁文件消费同一真源；不向 `markdown-kit` 引入任何 HTTP/Playwright/Electron 运行时依赖。

## 3. 决定

采纳 **方案 B**，建立 `@tidaltolabs/markdown-document`，按 `.`、`./config`、`./semantic`、`./renderer`、`./browser` 五个子路径分层导出。

## 4. 理由

1. 延续 `TidaltoLabs/markdown-kit` 的 L0–L2 分层原则，公共组件与产品宿主严格解耦。
2. 允许 Node 服务端仅导入 `./config`、`./semantic`、`./renderer` 进行轻量前置校验与 HTML 安全过滤，将 `./browser` 留给 esbuild 打包进独立浏览器包。

## 5. 代价与风险

- 新增一个跨仓发版节点；需通过 `markdown-kit` 版本矩阵保持 `@tidaltolabs/paging-engine`、`@tidaltolabs/markdown-echarts` 版本对齐。

## 6. 推翻条件

若未来所有产品均放弃离线 Electron 桌面导出、全面转向服务端渲染，则本包可收敛并入 `morphdoc-server` 内部模块。
