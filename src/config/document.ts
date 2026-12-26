/**
 * 文档渲染产物与分页传输契约类型。
 */
import type {
  HtmlDiagnostic,
  HtmlDiagnosticSummary
} from "@tidaltolabs/markdown-html";
import type { ContentBlockDiagnostic } from "@tidaltolabs/paging-engine";
import type { ExportConfig } from "./export-config.js";
import type { DocumentProfile } from "./document-profile.js";
import type { SemanticDocumentModel } from "./semantic-document.js";
import type { ThemeFeature } from "./theme.js";

export interface MarkdownDocumentMetadata {
  title: string;
  subtitle?: string | undefined;
  author: string;
  department?: string | undefined;
  date?: string | undefined;
  version?: string | undefined;
  subject: string;
  keywords: string[];
  language: string;
  document?: DocumentProfile | undefined;
}

export interface RenderedMarkdownDocument {
  rendererVersion: number;
  articleHtml: string;
  bodyHtml: string;
  metadata: MarkdownDocumentMetadata;
  semanticDocument: SemanticDocumentModel;
  features: ThemeFeature[];
  warnings: string[];
  /** HTML/CSS 安全清洗与规整过程产出的诊断项（启用安全 HTML 管线时返回） */
  htmlDiagnostics?: HtmlDiagnostic[] | undefined;
  /** HTML/CSS 安全清洗诊断脱敏汇总计数（不含任何敏感原文） */
  htmlDiagnosticsSummary?: HtmlDiagnosticSummary | undefined;
}

export interface PagedRuntimeOptions {
  /** 是否对 ECharts 规格执行排版自适应润色（默认 false，保持 1:1 原始 spec 渲染） */
  echartsAutoPolish?: boolean | undefined;
  /** 是否启用 Mermaid ELK 失败时自动回退 Dagre（默认 true） */
  mermaidAutoFallback?: boolean | undefined;
  /** 输出模式：pdf（供 Playwright printToPDF）或 preview（返回独立分页预览 HTML） */
  target?: "pdf" | "preview" | undefined;
}

export interface PagedDocumentPayload {
  articleHtml: string;
  fileName: string;
  metadata: MarkdownDocumentMetadata;
  semanticDocument: SemanticDocumentModel;
  features: ThemeFeature[];
  themeCss: string;
  /** 可选附加浏览器侧样式（如高亮 CSS、KaTeX CSS、打印润色 CSS 等） */
  extraCss?: string | undefined;
  exportConfig: ExportConfig;
  runtimeOptions?: PagedRuntimeOptions | undefined;
}

export interface CreatePagedDocumentPayloadOptions {
  document: RenderedMarkdownDocument;
  fileName: string;
  themeCss: string;
  extraCss?: string | undefined;
  exportConfig: ExportConfig;
  runtimeOptions?: PagedRuntimeOptions | undefined;
}

/** 构造送往浏览器分页运行时的标准负载对象 */
export function createPagedDocumentPayload({
  document,
  fileName,
  themeCss,
  extraCss,
  exportConfig,
  runtimeOptions
}: CreatePagedDocumentPayloadOptions): PagedDocumentPayload {
  return {
    articleHtml: document.articleHtml,
    fileName,
    metadata: document.metadata,
    semanticDocument: document.semanticDocument,
    features: document.features,
    themeCss,
    ...(extraCss !== undefined ? { extraCss } : {}),
    exportConfig,
    ...(runtimeOptions !== undefined ? { runtimeOptions } : {})
  };
}

export interface PagedDocumentTimings {
  setupMs: number;
  echartsMs: number;
  echartsFitMs: number;
  mermaidMs: number;
  mermaidFitMs: number;
  mermaidConversionMs: number;
  resourceWaitMs: number;
  paginationMs: number;
  finalizeMs: number;
  totalMs: number;
}

export interface PagedDocumentRenderResult {
  pageCount: number;
  bodyPageCount: number;
  diagnostics: ContentBlockDiagnostic[];
  echartsErrors: string[];
  mermaidErrors: string[];
  timings: PagedDocumentTimings;
  previewHtml?: string | undefined;
}
