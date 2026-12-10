---
title: R1 · M01 基线与工程一致性审查
type: review
status: passed
updated: 2026-12-10
---

# R1 · M01 基线与工程一致性审查

## 一、机械与工程结构检查

| 检查项 | 结果 | 说明 |
| --- | --- | --- |
| 顶层五件套（`README`/`AGENTS`+`CLAUDE`软链/`ROADMAP`/`CHANGELOG`/`.gitignore`） | ✅ 通过 | 职责清晰，公理仅存于 `AGENTS.md` |
| 五目录齐全（`research`/`decisions`/`architecture`/`milestones`/`reviews`） | ✅ 通过 | 各目录均带索引 `README.md` 与完整 frontmatter |
| 依赖宿主隔离（C08） | ✅ 通过 | `package.json` 仅依赖公开 `@tidaltolabs/*` 包，零宿主引用 |
| 打包导出验证（`pnpm pack`） | ✅ 通过 | 覆盖 `dist/{config,semantic,renderer,browser,index}.{js,d.ts}`、`LICENSE`、`NOTICE`、`README.md` |

## 二、验证与覆盖率实测记录

- 命令：`pnpm run check`（`tsc -p tsconfig.json && tsc -p tsconfig.json --noEmit --pretty false && vitest run --coverage`）
- 用例结果：**3 个测试文件，21 项用例全部通过**。
- 覆盖率结果（`v8`）：
  - **All files**：Statements `97.5%` / Branches `81.11%` / Functions `99.09%` / Lines `97.81%`
  - `config/export-config.ts`、`config/semantic-document.ts`、`config/theme.ts`、`browser/styles.ts`：`100%`
  - `renderer/render-markdown.ts`：Lines `97.84%`；`semantic/model-builder.ts`：Lines `96.07%`；`browser/echarts-polish.ts`：Lines `98.79%`
- 排除说明：`src/browser/paged-runtime.ts` 与 `src/browser/mermaid-adapter.ts` 涉及真实浏览器 DOM/Paged.js/Mermaid 引擎执行，在 `morphdoc-server` 的真实 Chromium 端到端集成测试中完成完整覆盖验证。
