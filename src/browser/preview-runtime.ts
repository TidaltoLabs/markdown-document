/**
 * 浏览器端连续 / 分页双模式文档预览运行时：
 * - `render()` 执行完整分页排版（支持预览 / PDF 输出、中断取消、可选 DOCX 几何测量参数）；
 * - `renderContinuous()` 基于公共前缀签名实现连续模式增量无闪烁更新，并完整复用同一个 ContentBlockRegistry。
 */
import {
  DEFAULT_ECHARTS_THEME,
  type PagedDocumentPayload
} from "../config/index.js";
import {
  PagedDocumentRuntime as PagingRuntime,
  getPageContentDimensions
} from "@tidaltolabs/paging-engine";
import {
  collectContentBlockDiagnostics,
  waitForImages,
  type ContentBlockRegistry,
  type ContentBlockRunOptions
} from "@tidaltolabs/paging-engine/content-blocks";
import {
  createNodeSignature,
  findCommonPrefixLength,
  mountContinuousRenderStage
} from "./continuous-preview.js";
import { preparePdfDocumentLinks } from "./pdf-links.js";
import {
  contentBlockErrors,
  createDocumentContentBlockRegistry,
  markdownPagedBaseStyles,
  parseArticleFromHtml,
  toPagedRuntimeResult,
  type MermaidOutputMode,
  type PagedRenderTarget,
  type PagedRuntimeResult,
  type PreviewEngineStyles
} from "./shared-runtime.js";
import {
  continuousDocumentGeometryCss,
  documentBaseCss,
  documentInteractionCss,
  enablePrintMediaForPreview
} from "./styles.js";

export {
  protectFittableInlineCodeParagraphs,
  removeInheritedPagedSplitJustification
} from "@tidaltolabs/paging-engine";

export interface PagedDocumentRenderOptions {
  target: PagedRenderTarget;
  shouldContinue?: (() => boolean) | undefined;
  signal?: AbortSignal | undefined;
  blockConfiguration?: Readonly<Record<string, unknown>> | undefined;
  mermaidOutput?: MermaidOutputMode | undefined;
  outputSelector?: string | undefined;
  allowIncompleteTableGeometry?: boolean | undefined;
  /**
   * 是否将比页面内容区更宽的表格收进页面（默认开启；
   * 若借用分页布局做 Word 表格列宽测量，则必须显式关闭）。
   */
  fitTablesToPageWidth?: boolean | undefined;
}

export interface ContinuousDocumentRenderOptions {
  shouldContinue?: (() => boolean) | undefined;
  signal?: AbortSignal | undefined;
  blockConfiguration?: Readonly<Record<string, unknown>> | undefined;
  geometryCss?: string | undefined;
  themeMedia?: "preview" | "print" | undefined;
}

function createBlockRunOptions(
  payload: PagedDocumentPayload,
  options: PagedDocumentRenderOptions | ContinuousDocumentRenderOptions,
  target: ContentBlockRunOptions["target"]
): ContentBlockRunOptions {
  return {
    target,
    ...getPageContentDimensions(payload.exportConfig),
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
    configuration: {
      mermaid: {
        ...payload.exportConfig.mermaid,
        output: "mermaidOutput" in options ? options.mermaidOutput : undefined
      },
      echarts: {
        output: payload.exportConfig.echartsOutput ?? "svg",
        theme: payload.exportConfig.echartsTheme ?? DEFAULT_ECHARTS_THEME
      },
      ...options.blockConfiguration
    }
  };
}

/** 面向交互式宿主与嵌入式预览页的双模式运行时（兼容旧命名 `PagedDocumentRuntime`） */
export class DocumentPreviewRuntime {
  private readonly paging: PagingRuntime;
  private showingPagedContent = false;
  private continuousSignatures: string[] = [];
  private continuousIdentity = "";
  private continuousStyle: HTMLStyleElement | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly styles: PreviewEngineStyles,
    private readonly contentBlocks: ContentBlockRegistry = createDocumentContentBlockRegistry()
  ) {
    this.paging = new PagingRuntime(root, contentBlocks);
  }

  private resetContinuousState() {
    this.continuousSignatures = [];
    this.continuousIdentity = "";
    this.continuousStyle?.remove();
    this.continuousStyle = undefined;
  }

  private applyContinuousStyles(
    documentRef: Document,
    payload: PagedDocumentPayload,
    geometryCss = "",
    themeMedia: ContinuousDocumentRenderOptions["themeMedia"] = "preview"
  ) {
    const style = this.continuousStyle ?? documentRef.createElement("style");
    style.dataset.continuousPreviewStyle = "true";
    style.textContent = [
      this.styles.baseCss ?? documentBaseCss,
      this.styles.highlightCss,
      this.styles.katexCss,
      this.styles.echartsCss,
      themeMedia === "preview"
        ? enablePrintMediaForPreview(payload.themeCss)
        : payload.themeCss,
      documentInteractionCss,
      continuousDocumentGeometryCss,
      geometryCss
    ]
      .filter(Boolean)
      .join("\n");
    if (!style.isConnected) {
      documentRef.head.append(style);
    }
    this.continuousStyle = style;
  }

  /** 分页渲染模式（适用于精准网页预览、桌面 PDF 导出及分页 DOM 几何测量） */
  async render(
    payload: PagedDocumentPayload,
    options: PagedDocumentRenderOptions
  ): Promise<PagedRuntimeResult | undefined> {
    if (options.signal?.aborted || options.shouldContinue?.() === false) {
      return undefined;
    }
    const documentRef = this.root.ownerDocument;
    const article = parseArticleFromHtml(
      documentRef,
      payload.articleHtml,
      "分页预览缺少 #write 文档容器"
    );
    if (options.target === "pdf") {
      preparePdfDocumentLinks(article);
    }
    this.resetContinuousState();
    this.showingPagedContent = true;
    documentRef.documentElement.dataset.previewLayout = "paged";
    const cover = payload.semanticDocument.regions.find(
      (region) => region.kind === "cover" && region.section
    )?.section;
    const sharedCss = [
      this.styles.highlightCss,
      this.styles.katexCss,
      this.styles.echartsCss,
      ...(this.styles.diagramPolishCss ? [this.styles.diagramPolishCss] : [])
    ].filter(Boolean);
    const themeCssWithExtra = [payload.themeCss, payload.extraCss ?? ""]
      .filter(Boolean)
      .join("\n");
    const outputSelector =
      options.outputSelector ?? (this.root.id ? `#${this.root.id}` : "#preview-root");
    const result = await this.paging.render(article, {
      page: payload.exportConfig,
      metadata: {
        ...payload.metadata,
        language: payload.metadata.language || "zh-CN",
        title: payload.metadata.title || "Markdown 分页文档"
      },
      fileName: payload.fileName,
      ...(cover ? { cover } : {}),
      target: options.target,
      documentSelector: "#write",
      outputSelector,
      baseStyles: markdownPagedBaseStyles,
      styles: [...sharedCss, themeCssWithExtra].join("\n"),
      measurementStyles: [
        ...sharedCss,
        options.target === "preview"
          ? enablePrintMediaForPreview(themeCssWithExtra)
          : themeCssWithExtra
      ].join("\n"),
      blockConfiguration: createBlockRunOptions(payload, options, options.target).configuration!,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.allowIncompleteTableGeometry !== undefined
        ? { allowIncompleteTableGeometry: options.allowIncompleteTableGeometry }
        : {}),
      ...(options.fitTablesToPageWidth !== undefined
        ? { fitTablesToPageWidth: options.fitTablesToPageWidth }
        : {})
    });
    return result && options.shouldContinue?.() !== false
      ? toPagedRuntimeResult(result)
      : undefined;
  }

  /** 连续增量预览模式（保留未变更前缀 DOM，无闪烁更新正文与图表） */
  async renderContinuous(
    payload: PagedDocumentPayload,
    options: ContinuousDocumentRenderOptions = {}
  ): Promise<PagedRuntimeResult | undefined> {
    const totalStartedAt = performance.now();
    const shouldContinue = () =>
      !options.signal?.aborted && (options.shouldContinue?.() ?? true);
    if (!shouldContinue()) {
      return undefined;
    }

    const setupStartedAt = performance.now();
    const documentRef = this.root.ownerDocument;
    if (this.showingPagedContent) {
      await this.paging.destroy();
      this.showingPagedContent = false;
    }
    documentRef.documentElement.dataset.renderTarget = "preview";
    documentRef.documentElement.dataset.previewLayout = "continuous";
    documentRef.documentElement.lang = payload.metadata.language || "zh-CN";
    documentRef.title = payload.metadata.title || "Markdown 连续预览";
    this.applyContinuousStyles(
      documentRef,
      payload,
      options.geometryCss,
      options.themeMedia
    );

    const nextArticle = parseArticleFromHtml(
      documentRef,
      payload.articleHtml,
      "连续预览缺少 #write 文档容器"
    );
    this.contentBlocks.identify(nextArticle);
    const nextNodes = Array.from(nextArticle.childNodes);
    const nextSignatures = nextNodes.map(createNodeSignature);
    const identity = JSON.stringify({
      themeCss: payload.themeCss,
      mermaid: payload.exportConfig.mermaid,
      echartsOutput: payload.exportConfig.echartsOutput ?? "svg",
      echartsTheme: payload.exportConfig.echartsTheme ?? DEFAULT_ECHARTS_THEME,
      blockConfiguration: options.blockConfiguration,
      registryRevision: this.contentBlocks.revision,
      geometryCss: options.geometryCss,
      themeMedia: options.themeMedia ?? "preview"
    });
    const currentArticle =
      this.root.querySelector<HTMLElement>(":scope > #write");
    const prefixLength =
      currentArticle && identity === this.continuousIdentity
        ? findCommonPrefixLength(this.continuousSignatures, nextSignatures)
        : 0;
    const suffix = documentRef.createDocumentFragment();
    for (const node of nextNodes.slice(prefixLength)) {
      suffix.append(node);
    }
    const setupMs = performance.now() - setupStartedAt;

    const blockOptions = createBlockRunOptions(payload, options, "continuous");
    const preparationTimes = await this.contentBlocks.render(suffix, {
      ...blockOptions,
      phase: "before-measurement"
    });
    if (!shouldContinue()) {
      return undefined;
    }
    const resourceWaitStartedAt = performance.now();
    await documentRef.fonts.ready;
    const fontWaitMs = performance.now() - resourceWaitStartedAt;
    const stage = mountContinuousRenderStage(this.root, nextArticle, suffix);
    let renderedSuffix: DocumentFragment;
    let renderTimes: Map<string, number>;
    let resourceWaitMs: number;
    try {
      const { width } = stage.article.getBoundingClientRect();
      renderTimes = await this.contentBlocks.render(stage.article, {
        ...blockOptions,
        width: width || blockOptions.width,
        phase: "measurement"
      });
      const imagesStartedAt = performance.now();
      await waitForImages(stage.article, undefined, options.signal);
      resourceWaitMs = fontWaitMs + (performance.now() - imagesStartedAt);
      if (!shouldContinue()) {
        return undefined;
      }
      renderedSuffix = stage.takeContent();
    } finally {
      stage.dispose();
    }

    const finalizeStartedAt = performance.now();
    let article = currentArticle;
    if (!article || prefixLength === 0) {
      article = nextArticle.cloneNode(false) as HTMLElement;
      this.root.replaceChildren(article);
    } else {
      for (
        let index = article.childNodes.length - 1;
        index >= prefixLength;
        index -= 1
      ) {
        article.childNodes[index]?.remove();
      }
    }
    article.append(renderedSuffix);
    this.continuousSignatures = nextSignatures;
    this.continuousIdentity = identity;
    const diagnostics = collectContentBlockDiagnostics(article);
    const finalizeMs = performance.now() - finalizeStartedAt;

    return {
      pageCount: 0,
      bodyPageCount: 0,
      diagnostics,
      contentBlockDiagnostics: diagnostics,
      echartsErrors: contentBlockErrors(diagnostics, "echarts"),
      mermaidErrors: contentBlockErrors(diagnostics, "mermaid"),
      timings: {
        setupMs,
        echartsMs: renderTimes.get("echarts") ?? 0,
        echartsFitMs: 0,
        mermaidMs: preparationTimes.get("mermaid") ?? 0,
        mermaidFitMs: 0,
        mermaidConversionMs: 0,
        resourceWaitMs,
        paginationMs: 0,
        finalizeMs,
        totalMs: performance.now() - totalStartedAt
      }
    };
  }
}

export { DocumentPreviewRuntime as PagedDocumentRuntime };
