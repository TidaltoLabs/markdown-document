/**
 * 无头浏览器端分页运行时装配器：
 * 复用 `shared-runtime` 共享内容块与结果映射，为无头 PDF/独立分页 HTML 服务提供零状态一次性渲染入口。
 */
import {
  ContentBlockRegistry,
  PagedDocumentRuntime as PagingRuntime,
  getPageContentDimensions
} from "@tidaltolabs/paging-engine";
import {
  DEFAULT_ECHARTS_THEME,
  type PagedDocumentPayload,
  type PagedDocumentRenderResult
} from "../config/index.js";
import { preparePdfDocumentLinks } from "./pdf-links.js";
import {
  collectStandalonePreviewHtml,
  sanitizePreviewImages
} from "./preview-html.js";
import {
  createDocumentContentBlockRegistry,
  markdownPagedBaseStyles,
  parseArticleFromHtml,
  toPagedRuntimeResult
} from "./shared-runtime.js";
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

/** 面向无头容器与异步导出的无状态一次性分页运行时 */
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
    this.registry = createDocumentContentBlockRegistry({
      getMermaidAutoFallback: () => this.activeMermaidAutoFallback
    });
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

    const article = parseArticleFromHtml(
      doc,
      payload.articleHtml,
      "分页渲染输入缺少 #write 文档容器"
    );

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

    return toPagedRuntimeResult(result, previewHtml);
  }
}
