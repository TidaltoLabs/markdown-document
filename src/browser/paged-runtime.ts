/**
 * 无头浏览器端分页运行时装配器：
 * 整合 `@tidaltolabs/paging-engine`、内容块扩展（Mermaid / ECharts / Image）、
 * 样式合成与独立预览 HTML 生成，为无头服务与桌面宿主提供一致的分页引擎。
 */
import { echartsDomContract, listThemes } from "@tidaltolabs/markdown-echarts";
import { freezeEChartsSvg, renderEChartsBlock } from "@tidaltolabs/markdown-echarts/browser";
import { createImageContentBlock, markdownPagingCss } from "@tidaltolabs/markdown-paging";
import { createEChartsContentBlock } from "@tidaltolabs/markdown-paging-echarts";
import { createMermaidContentBlock } from "@tidaltolabs/markdown-paging-mermaid";
import {
  ContentBlockRegistry,
  PagedDocumentRuntime as PagingRuntime,
  getPageContentDimensions,
  type ContentBlockDiagnostic,
  type ContentBlockExtension
} from "@tidaltolabs/paging-engine";
import {
  DEFAULT_ECHARTS_THEME,
  type PagedDocumentPayload,
  type PagedDocumentRenderResult
} from "../config/index.js";
import { polishEChartsSpecJson } from "./echarts-polish.js";
import { createMermaidLoader } from "./mermaid-adapter.js";
import { preparePdfDocumentLinks } from "./pdf-links.js";
import {
  collectStandalonePreviewHtml,
  sanitizePreviewImages
} from "./preview-html.js";
import {
  DIAGRAM_PRINT_POLISH_CSS,
  SHARED_HIGHLIGHT_CSS,
  documentBaseCss,
  documentInteractionCss,
  enablePrintMediaForPreview
} from "./styles.js";

export type BrowserRenderStage =
  | "rendering_media"
  | "paginating";

export interface HeadlessPagedRuntimeOptions {
  /** 样式覆盖项，留空时使用内置默认基础样式与高亮样式 */
  baseCss?: string | undefined;
  highlightCss?: string | undefined;
  katexCss?: string | undefined;
  echartsCss?: string | undefined;
  diagramPolishCss?: string | undefined;
  outputSelector?: string | undefined;
  /** 是否允许 Mermaid ELK 渲染异常时自动降级 Dagre（默认 true，可由 payload.runtimeOptions 覆盖） */
  mermaidAutoFallback?: boolean | undefined;
  /** 阶段变更回调（用于异步任务上报真实渲染进度） */
  onStage?: ((stage: BrowserRenderStage) => void | Promise<void>) | undefined;
}

const markdownPagedBaseStyles =
  `${markdownPagingCss.replaceAll("[data-paging-document]", "#write")}\n` +
  "#write .katex-display, #write .md-document-image-block { break-inside: avoid; }\n" +
  "#write [data-semantic-region=\"cover\"] .doc-cover-title { break-after: auto !important; page-break-after: auto !important; }";

function contentBlockErrors(
  diagnostics: readonly ContentBlockDiagnostic[],
  extensionId: string
): string[] {
  return diagnostics
    .filter((diagnostic) => diagnostic.extensionId === extensionId)
    .map(({ message }, index) => `图表 ${index + 1}：${message}`);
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
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return;
  }
  let spec = parsed as Record<string, unknown>;
  if (
    options.theme &&
    (!("theme" in spec) || spec.theme === "document")
  ) {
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

/**
 * 面向无头容器与嵌入式分页容器的统一分页运行时。
 */
export class HeadlessPagedRuntime {
  private readonly registry: ContentBlockRegistry;
  private readonly outputSelector: string;
  private activeMermaidAutoFallback: boolean;

  constructor(
    private readonly outputRoot: HTMLElement,
    private readonly options: HeadlessPagedRuntimeOptions = {}
  ) {
    this.outputSelector = options.outputSelector ?? "#paging-output";
    this.activeMermaidAutoFallback = options.mermaidAutoFallback ?? true;
    this.registry = new ContentBlockRegistry();
    this.registry.register(
      createMermaidContentBlock(
        createMermaidLoader(() => ({
          autoFallback: this.activeMermaidAutoFallback
        }))
      )
    );
    this.registry.register(createDocumentEChartsContentBlock());
    this.registry.register(createImageContentBlock());
  }

  async render(
    payload: PagedDocumentPayload,
    signal?: AbortSignal
  ): Promise<PagedDocumentRenderResult> {
    const target = payload.runtimeOptions?.target ?? "pdf";
    const doc = this.outputRoot.ownerDocument;

    // 清理之前遗留的 Paged.js 动态样式与节点，保障单页连续调试时不发生样式污染
    for (const stale of doc.head.querySelectorAll("style[data-pagedjs-inserted-styles]")) {
      stale.remove();
    }
    this.outputRoot.replaceChildren();

    const template = doc.createElement("template");
    template.innerHTML = payload.articleHtml;
    const article = template.content.querySelector<HTMLElement>("#write");
    if (!article) {
      throw new Error("分页渲染输入缺少 #write 文档容器");
    }

    if (target === "pdf") {
      preparePdfDocumentLinks(article);
    }
    sanitizePreviewImages(article);

    const cover = payload.semanticDocument.regions.find(
      (region) => region.kind === "cover" && region.section
    )?.section;

    const sharedLayers = [
      this.options.baseCss ?? documentBaseCss,
      this.options.highlightCss ?? SHARED_HIGHLIGHT_CSS,
      this.options.katexCss ?? "",
      this.options.echartsCss ?? "",
      documentInteractionCss,
      this.options.diagramPolishCss ?? DIAGRAM_PRINT_POLISH_CSS
    ].filter(Boolean);

    const fullStyles = [...sharedLayers, payload.themeCss, payload.extraCss ?? ""]
      .filter(Boolean)
      .join("\n");
    const measurementStyles =
      target === "preview" ? enablePrintMediaForPreview(fullStyles) : fullStyles;

    const dimensions = getPageContentDimensions(payload.exportConfig);
    this.activeMermaidAutoFallback =
      payload.runtimeOptions?.mermaidAutoFallback ??
      this.options.mermaidAutoFallback ??
      true;

    const paging = new PagingRuntime(this.outputRoot, this.registry);
    const docTitle = payload.metadata.title?.trim() || "文档报告";
    const hasMediaContent =
      this.registry.hasBlocks(article) || article.querySelector("img") !== null;

    let paginatingEmitted = false;
    const emitPaginatingOnce = async () => {
      if (paginatingEmitted) return;
      paginatingEmitted = true;
      await this.options.onStage?.("paginating");
    };

    if (hasMediaContent) {
      await this.options.onStage?.("rendering_media");
    } else {
      await emitPaginatingOnce();
    }

    // 通过监听 outputRoot 首次挂载 .pagedjs_pages，在媒体渲染真正进入 Paged.js 分页时才切到 paginating
    let stageObserver: MutationObserver | undefined;
    if (
      hasMediaContent &&
      this.options.onStage &&
      typeof MutationObserver === "function"
    ) {
      stageObserver = new MutationObserver(() => {
        if (!paginatingEmitted && this.outputRoot.childElementCount > 0) {
          stageObserver?.disconnect();
          void emitPaginatingOnce();
        }
      });
      stageObserver.observe(this.outputRoot, { childList: true });
    }

    let result: Awaited<ReturnType<PagingRuntime["render"]>>;
    try {
      result = await paging.render(article, {
        page: payload.exportConfig,
        metadata: {
          title: docTitle,
          author: payload.metadata.author || payload.metadata.department || "",
          language: payload.metadata.language || "zh-CN"
        },
        fileName: payload.fileName,
        ...(cover ? { cover } : {}),
        target,
        documentSelector: "#write",
        outputSelector: this.outputSelector,
        baseStyles: markdownPagedBaseStyles,
        styles: fullStyles,
        measurementStyles,
        blockConfiguration: {
          mermaid: {
            ...payload.exportConfig.mermaid,
            output: "svg-image"
          },
          echarts: {
            output: payload.exportConfig.echartsOutput ?? "svg",
            theme: payload.exportConfig.echartsTheme ?? DEFAULT_ECHARTS_THEME,
            autoPolish: Boolean(payload.runtimeOptions?.echartsAutoPolish),
            targetWidthPx: Math.round(dimensions.width)
          }
        },
        ...(signal ? { signal } : {})
      });
    } finally {
      stageObserver?.disconnect();
    }

    if (!result) {
      await paging.destroy().catch(() => undefined);
      throw new Error("分页运行时被中断或未产生分页结果");
    }

    await emitPaginatingOnce();

    if (doc.fonts && typeof doc.fonts.ready?.then === "function") {
      await doc.fonts.ready;
    }

    const previewHtml =
      target === "preview"
        ? collectStandalonePreviewHtml(
            this.outputRoot,
            docTitle,
            payload.metadata.language || "zh-CN"
          )
        : undefined;

    if (target === "preview") {
      await paging.destroy().catch(() => undefined);
    }

    const echarts = result.blockTimings.echarts;
    const mermaid = result.blockTimings.mermaid;

    return {
      pageCount: result.pageCount,
      bodyPageCount: result.sequence.bodyPageCount,
      diagnostics: result.contentBlockDiagnostics,
      echartsErrors: contentBlockErrors(result.contentBlockDiagnostics, "echarts"),
      mermaidErrors: contentBlockErrors(result.contentBlockDiagnostics, "mermaid"),
      timings: {
        setupMs: result.timings.setupMs,
        echartsMs: echarts?.renderMs ?? 0,
        echartsFitMs: (echarts?.fitMs ?? 0) + (echarts?.finalizeMs ?? 0),
        mermaidMs: mermaid?.renderMs ?? 0,
        mermaidFitMs: mermaid?.fitMs ?? 0,
        mermaidConversionMs: mermaid?.finalizeMs ?? 0,
        resourceWaitMs: result.timings.resourceWaitMs,
        paginationMs: result.timings.paginationMs,
        finalizeMs: result.timings.finalizeMs,
        totalMs: result.timings.totalMs
      },
      ...(previewHtml !== undefined ? { previewHtml } : {})
    };
  }
}
