---
title: markdown-document 路线图
type: roadmap
status: active
updated: 2026-12-10
---

# ROADMAP.md

本文件是 `TidaltoLabs/markdown-document` 里程碑与版本号映射的唯一权威。变更记录见 [CHANGELOG](CHANGELOG.md)，开发规约见 [AGENTS](AGENTS.md)。

## 里程碑规划

| 里程碑 | 版本 | 目标 | 状态 |
| --- | --- | --- | --- |
| [M01 · 核心提取与统一底座](docs/milestones/M01-core-document-engine.md) | `0.1.0` | 提取 `ExportConfig v4`、4 类语义文档、安全 Markdown 渲染、快捷参数归一化与浏览器分页装配器 | ✅ 已验收 |
| M02 · 生态对齐与下游迁移验证 | `0.2.z` | 接入 `markdown-kit` 总仓与契约校验，支撑 `MorphDoc 0.7.2` 与 `morphdoc-server` 共同消费同一 npm 正式版本 | ⏳ 待开始 |
| M03 · 排版与扩展块增强 | `0.3.z` | 增强多主题封面适配器、目录自动生成（TOC）与自定义分页扩展块契约 | ⏳ 规划中 |

## 决策索引

- [D1 · 提取宿主无关共享文档核心](docs/decisions/D1-extract-shared-document-core.md)
