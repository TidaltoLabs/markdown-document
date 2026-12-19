---
title: markdown-document 路线图
type: roadmap
status: active
updated: 2026-12-19
---

# ROADMAP.md

本文件是 `TidaltoLabs/markdown-document` 里程碑与版本号映射的唯一权威。变更记录见 [CHANGELOG](CHANGELOG.md)，开发规约见 [AGENTS](AGENTS.md)。

## 里程碑规划

| 里程碑 | 版本 | 目标 | 状态 |
| --- | --- | --- | --- |
| [M01 · 核心提取与统一底座](docs/milestones/M01-core-document-engine.md) | `0.1.0` | 提取 `ExportConfig v4`、4 类语义文档、安全 Markdown 渲染、快捷参数归一化与浏览器分页装配器 | ✅ 已验收 |
| M02 · 连续预览内化与生态统一 | `0.2.0` | 将宿主无关的增量连续预览与双模式浏览器运行时并入 `./browser`，完成 `MorphDoc`、`morphdoc-server` 与 `markdown-docx` 统一对齐 | ✅ 已验收 |
| M03 · 锁步演进与 `./node`/`./front-matter`/`./source` 收编 | `0.6.0`–`0.8.1` | 随 `markdown-kit` 全仓锁步升级至 **`0.8.1`**，新增安全 `./node`（按次 `localRoot`、`allowUnrestrictedLocalFiles`、`localLoader`、`DocumentThemeRegistry` 多 `fontPackRoots`/`bundledRoot`/`readFontPackAsset`/`readThemeFontAssets`）、`./front-matter` 与 `./source` 子路径 | ✅ 已发布 |

## 决策索引

- [D1 · 提取宿主无关共享文档核心](docs/decisions/D1-extract-shared-document-core.md)
