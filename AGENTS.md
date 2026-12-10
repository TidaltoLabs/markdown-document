# AGENTS.md

本文件适用于 `TidaltoLabs/markdown-document` 仓库根目录及其所有子目录。`CLAUDE.md` 为指向本文件的相对软链接。

## 1. 语言与代码规范

- 所有文档、提交说明、进度汇报与代码注释（文件头、类/接口、函数/方法 JSDoc、行内复杂逻辑）强制使用**简体中文**（标识符、命令、提交前缀除外）。
- Mermaid 图表中的中文标题和节点文字必须使用英文双引号包裹。
- 提交前缀使用标准英文（`feat:` / `fix:` / `docs:` / `chore:`），正文使用简体中文。

## 2. 栈约束与工程边界

- **运行时**：Node.js `>=22.0.0`（CI 与 `.nvmrc` 锁定 `26.13.1`）、TypeScript strict 模式（`NodeNext` ESM）、pnpm。
- **生态依赖**：消费 `markdown-kit` L0–L1 已发布的 `@tidaltolabs/*` 包；严禁在 `dependencies` / `devDependencies` 中引用任何具体产品宿主（如 `MorphDoc`、`morphdoc-server`）。
- **单包多入口**：对外暴露 `.`、`./config`、`./semantic`、`./renderer`、`./browser` 五个子路径，严格隔离 Node/DOM 无关纯逻辑与浏览器 DOM 代码。
- **已知依赖坑**：调用 `gray-matter` 时必须显式传入空选项对象 `matter(source, {})`，防止命中其全局缓存导致的幂等污染。

## 3. 明确不做的事（能力边界）

1. **不做 HTTP 服务、进程池与任务调度**：Playwright 浏览器池、HTTP 路由、并发排队与异步任务全部归 `morphdoc-server`。
2. **不做桌面端壳与前端编辑 UI**：Electron IPC 与 React/Vue 编辑器归 `MorphDoc`。
3. **不做本地文件系统扫描与网络抓取**：主题目录扫描与图片加载策略由各宿主自行实现（本库仅提供纯转换与语义结构构建）。
4. **不做 DOCX / Pandoc 转换**：DOCX 引擎保留在 `MorphDoc` 或后续专用扩展中。

## 4. 版本号规则（x.y.z）

- `x`：仅在对公开契约（`ExportConfig` / 导出子路径 API）做不兼容变更时递增（`x=1` 表示首个正式稳定对外版本）。
- `y`：与里程碑强绑定（`M01 → 0.1.z`、`M02 → 0.2.z`、`M03 → 0.3.z`）。
- `z`：同一里程碑内增量修复递增，禁止未过里程碑提前动 `y`；发版必须同步 `ROADMAP.md` 与 `CHANGELOG.md`。

## 5. 验收门禁（可判真伪）

每轮提交与里程碑验收前必须全部通过：

1. `[ ]` `pnpm run build`（`tsc -p tsconfig.json`）零错误；
2. `[ ]` `pnpm run typecheck` 零错误；
3. `[ ]` `pnpm run test:coverage` 全量单测通过，且覆盖率满足：
   - 统计范围内全局语句/行/函数覆盖率 `>= 90%`，分支覆盖率 `>= 80%`；
   - 核心纯函数模块（`config/*`、`semantic/*`、`browser/echarts-polish.ts`）行与语句覆盖率 `>= 95%`（力争 `100%`）；
4. `[ ]` `pnpm pack --pack-destination .local` 产物导出路径完整性验证通过，且工作区无未忽略临时文件；
5. `[ ]` 对应调研（`docs/research/`）、决策（`docs/decisions/`）、架构（`docs/architecture/`）、里程碑（`docs/milestones/`）与审查（`docs/reviews/`）已落盘对齐。
