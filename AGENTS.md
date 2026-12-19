# AGENTS.md

本文件适用于 `TidaltoLabs/markdown-document` 仓库根目录及其所有子目录。`CLAUDE.md` 为指向本文件的相对软链接。

## 1. 语言与代码规范

- 所有文档、提交说明、进度汇报与代码注释（文件头、类/接口、函数/方法 JSDoc、行内复杂逻辑）强制使用**简体中文**（标识符、命令、提交前缀除外）。
- Mermaid 图表中的中文标题和节点文字必须使用英文双引号包裹。
- 提交前缀使用标准英文（`feat:` / `fix:` / `docs:` / `chore:`），正文使用简体中文。

## 2. 栈约束与工程边界

- **运行时**：Node.js `>=22.0.0`（CI 与 `.nvmrc` 锁定 `26.13.1`）、TypeScript strict 模式（`NodeNext` ESM）、pnpm。
- **生态依赖**：消费 `markdown-kit` L0–L1 已发布的 `@tidaltolabs/*` 包；严禁在 `dependencies` / `devDependencies` 中引用任何具体产品宿主（如 `MorphDoc`、`morphdoc-server`）。
- **单包多入口**：对外暴露 `.`、`./config`、`./semantic`、`./renderer`、`./browser`、`./node`、`./front-matter`、`./source` 共八个子路径，严格隔离纯逻辑、浏览器 DOM 与 Node 文件/网络能力（`sideEffects: false`）。
- **已知依赖坑**：调用 `gray-matter` 时必须显式传入空选项对象 `matter(source, {})`，防止命中其全局缓存导致的幂等污染。

## 3. 明确不做的事（能力边界）

1. **不做 HTTP 服务、进程池与任务调度**：Playwright 浏览器池、HTTP 路由、并发排队与异步任务全部归 `morphdoc-server`。
2. **不做桌面端壳与前端编辑 UI**：Electron IPC 与 React/Vue 编辑器归 `MorphDoc`。
3. **不做无约束宿主协议与 UI 绑定**：`./node` 仅提供受 SSRF 防护、大小/魔数校验与显式扩展端口约束的 `createSafeImageResolver` 与 `DocumentThemeRegistry`（默认严禁任意读盘）；具体桌面 IPC/协议路由与上传鉴权归宿主负责。
4. **不做 DOCX / Pandoc 转换**：DOCX 引擎保留在 `MorphDoc` 或后续专用扩展中。

## 4. 版本号规则（x.y.z）

- 自 `markdown-kit v0.6.0` 起，本仓遵循全 14 仓严格锁步统一版本号纪律（当前发布基线 **`0.8.1`**）。
- `x`：破坏性公开契约变更时递增；`y`：里程碑功能演进递增；`z`：同一基线内兼容性修复递增。发版须与 `markdown-kit` 总仓拓扑顺序（`L0 -> L1 -> L2`）及 `ROADMAP.md` / `CHANGELOG.md` 同步对齐。

## 5. 验收门禁（可判真伪）

每轮提交与里程碑验收前必须全部通过：

1. `[ ]` `pnpm run build`（`tsc -p tsconfig.json`）零错误；
2. `[ ]` `pnpm run typecheck` 零错误；
3. `[ ]` `pnpm run test:coverage` 全量单测通过，且覆盖率满足：
   - 统计范围内全局语句/行/函数覆盖率 `>= 90%`，分支覆盖率 `>= 80%`；
   - 核心纯函数模块（`config/*`、`semantic/*`、`browser/echarts-polish.ts`）行与语句覆盖率 `>= 95%`（力争 `100%`）；
4. `[ ]` `pnpm pack --pack-destination .local` 产物导出路径完整性验证通过，且工作区无未忽略临时文件；
5. `[ ]` 对应调研（`docs/research/`）、决策（`docs/decisions/`）、架构（`docs/architecture/`）、里程碑（`docs/milestones/`）与审查（`docs/reviews/`）已落盘对齐。
