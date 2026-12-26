/**
 * 浏览器端双模式运行时公共装配基元：
 * 统一抽取 ContentBlockRegistry 构建、ECharts 主题与自适应润色、DOM 解析与分页指标映射逻辑，
 * 供 `HeadlessPagedRuntime` 与 `DocumentPreviewRuntime` 共同复用，消除重复代码。
 */
import { echartsDomContract, listThemes } from "@tidaltolabs/markdown-echarts";
import { freezeEChartsSvg, renderEChartsBlock } from "@tidaltolabs/markdown-echarts/browser";
import { createImageContentBlock, markdownPagingCss } from "@tidaltolabs/paging-engine/markdown";
import { createEChartsContentBlock } from "@tidaltolabs/paging-engine/echarts";
import { createMermaidContentBlock } from "@tidaltolabs/paging-engine/mermaid";
import {
  ContentBlockRegistry,
  type ContentBlockDiagnostic,
  type ContentBlockExtension,
  type PagingResult
} from "@tidaltolabs/paging-engine";
import {
  DEFAULT_ECHARTS_THEME,
  type PagedDocumentRenderResult
} from "../config/index.js";
import { polishEChartsSpecJson } from "./echarts-polish.js";
import { createMermaidLoader } from "./mermaid-adapter.js";

export type PagedRenderTarget = "preview" | "pdf";
export type MermaidOutputMode = "inline-svg" | "svg-image";

export interface PreviewEngineStyles {
  highlightCss: string;
  katexCss: string;
  echartsCss: string;
  baseCss?: string | undefined;
  diagramPolishCss?: string | undefined;
}

export interface PagedRuntimeResult extends PagedDocumentRenderResult {
  contentBlockDiagnostics: ContentBlockDiagnostic[];
}

export const markdownPagedBaseStyles =
  `${markdownPagingCss.replaceAll("[data-paging-document]", "#write")}\n` +
  "#write .katex-display, #write .md-document-image-block, #write .md-bs-callout { break-inside: avoid; page-break-inside: avoid; }\n" +
  "#write .md-html-block, #write .md-html-media-fallback { overflow: visible; break-inside: avoid; page-break-inside: avoid; }\n" +
  "#write details { break-inside: auto; page-break-inside: auto; }\n" +
  "#write details > summary { break-after: avoid; page-break-after: avoid; }\n" +
  "#write [data-semantic-region=\"cover\"] .doc-cover-title { break-after: auto !important; page-break-after: auto !important; }";

/** 将内容块诊断列表映射为按扩展 ID 归类的中文错误消息 */
export function contentBlockErrors(
  diagnostics: readonly ContentBlockDiagnostic[],
  extensionId: string
): string[] {
  return diagnostics
    .filter((diagnostic) => diagnostic.extensionId === extensionId)
    .map(({ message }, index) => `图表 ${index + 1}：${message}`);
}

/** 从安全文章 HTML 字符串中提取 `#write` 文档根节点 */
export function parseArticleFromHtml(
  documentRef: Document,
  articleHtml: string,
  missingMessage: string
): HTMLElement {
  const template = documentRef.createElement("template");
  template.innerHTML = articleHtml;
  const article = template.content.querySelector<HTMLElement>("#write");
  if (!article) {
    throw new Error(missingMessage);
  }
  return article;
}

function rewriteEChartsSpec(
  node: HTMLElement,
  options: { theme?: string; autoPolish: boolean }
) {
  const defEl = node.querySelector(`.${echartsDomContract.definitionClass}`);
  if (!defEl?.textContent) {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(defEl.textContent);
  } catch {
    // 非法 JSON 留给下游 ECharts 内容块渲染器收集规范化诊断错误
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return;
  }
  let spec = parsed as Record<string, unknown>;
  if (options.theme && (!("theme" in spec) || spec.theme === "document")) {
    spec = { ...spec, theme: options.theme };
  }
  if (options.autoPolish) {
    spec = polishEChartsSpecJson(spec);
  }
  defEl.textContent = JSON.stringify(spec);
}

function createDocumentEChartsContentBlock(): ContentBlockExtension {
  let currentAutoPolish = false;
  let currentTargetWidthPx = 673;
  const availableThemes = new Set(listThemes().map(({ name }) => name));

  const extension = createEChartsContentBlock(() =>
    Promise.resolve({
      renderEChartsBlock: (element, opts = {}) =>
        renderEChartsBlock(element, {
          ...opts,
          ...(currentAutoPolish
            ? { layoutMode: "card", targetWidth: currentTargetWidthPx }
            : {})
        }),
      freezeEChartsSvg
    })
  );

  return {
    ...extension,
    async load() {
      const renderer = await extension.load();
      return {
        ...renderer,
        async render(...args: Parameters<typeof renderer.render>) {
          const [, nodes, configuration, context] = args;
          const cfg =
            configuration && typeof configuration === "object"
              ? (configuration as Record<string, unknown>)
              : {};
          currentAutoPolish = Boolean(cfg.autoPolish);
          currentTargetWidthPx =
            typeof context?.width === "number" && context.width > 0
              ? Math.round(context.width)
              : 673;
          const themeCandidate = typeof cfg.theme === "string" ? cfg.theme : "";
          const resolvedTheme =
            themeCandidate &&
            themeCandidate !== DEFAULT_ECHARTS_THEME &&
            themeCandidate !== "document" &&
            availableThemes.has(themeCandidate)
              ? themeCandidate
              : undefined;

          if (resolvedTheme || currentAutoPolish) {
            for (const node of nodes) {
              rewriteEChartsSpec(node, {
                ...(resolvedTheme ? { theme: resolvedTheme } : {}),
                autoPolish: currentAutoPolish
              });
            }
          }
          await renderer.render(...args);
        }
      };
    }
  };
}

/** 创建内置注册 Mermaid / ECharts / Image 三大内容块的标准注册表 */
export function createDocumentContentBlockRegistry(
  options: { getMermaidAutoFallback?: () => boolean } = {}
): ContentBlockRegistry {
  const registry = new ContentBlockRegistry();
  registry.register(
    createMermaidContentBlock(
      createMermaidLoader(() => ({
        autoFallback: options.getMermaidAutoFallback?.() ?? true
      }))
    )
  );
  registry.register(createDocumentEChartsContentBlock());
  registry.register(createImageContentBlock());
  return registry;
}

/** 将分页引擎底层的 PagingResult 映射为统一的文档渲染结果模型 */
export function toPagedRuntimeResult(
  result: PagingResult,
  previewHtml?: string
): PagedRuntimeResult {
  const { pageCount, contentBlockDiagnostics, blockTimings, timings } = result;
  const echarts = blockTimings.echarts;
  const mermaid = blockTimings.mermaid;
  return {
    pageCount,
    bodyPageCount: result.sequence.bodyPageCount,
    diagnostics: contentBlockDiagnostics,
    contentBlockDiagnostics,
    echartsErrors: contentBlockErrors(contentBlockDiagnostics, "echarts"),
    mermaidErrors: contentBlockErrors(contentBlockDiagnostics, "mermaid"),
    timings: {
      setupMs: timings.setupMs,
      echartsMs: echarts?.renderMs ?? 0,
      echartsFitMs: (echarts?.fitMs ?? 0) + (echarts?.finalizeMs ?? 0),
      mermaidMs: mermaid?.renderMs ?? 0,
      mermaidFitMs: mermaid?.fitMs ?? 0,
      mermaidConversionMs: mermaid?.finalizeMs ?? 0,
      resourceWaitMs: timings.resourceWaitMs,
      paginationMs: timings.paginationMs,
      finalizeMs: timings.finalizeMs,
      totalMs: timings.totalMs
    },
    ...(previewHtml !== undefined ? { previewHtml } : {})
  };
}
