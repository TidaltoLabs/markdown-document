/**
 * 安全 Markdown 渲染管线：
 * - 解析 Front Matter（显式传入空选项规避 gray-matter 全局缓存缺陷）；
 * - 支持标题锚点、脚注、任务列表、KaTeX 公式、highlight.js 代码高亮、表格内 <br>、
 *   GitHub Alerts、ECharts/Mermaid 围栏（含 ```mmd 别名）、分页语义标记与可选 block-styler；
 * - 通过 `sanitize-html` 实施严格的标签/属性/样式/协议白名单清洗。
 */
import { anchor } from "@mdit/plugin-anchor";
import { footnote } from "@mdit/plugin-footnote";
import { tasklist } from "@mdit/plugin-tasklist";
import { tex } from "@mdit/plugin-tex";
import katexLib from "katex";
import {
  BLOCK_STYLER_SANITIZE_ALLOWLIST,
  createBlockStylerRegistry,
  createPassthroughFenceRule,
  markdownBlockStyler
} from "@tidaltolabs/markdown-block-styler";
import {
  markdownItECharts,
  type MarkdownItEChartsErrorContext
} from "@tidaltolabs/markdown-echarts";
import {
  DEFAULT_HTML_RENDER_POLICY,
  STRICT_PLAIN_HTML_POLICY,
  cjkEmphasisPlugin,
  extractHtmlImageSourcesFromMarkdown,
  markdownItCjkEmphasis,
  markdownItHtml,
  normalizeHtmlRenderPolicy,
  preprocessMixedHtmlMarkdown,
  sanitizeHtmlFragment,
  stripHtmlToPlainText,
  summarizeHtmlDiagnostics,
  type HtmlDetailsMode,
  type HtmlDiagnostic,
  type HtmlDiagnosticSummary,
  type HtmlSanitizeExtension,
  type PartialHtmlRenderPolicy
} from "@tidaltolabs/markdown-html";

export {
  cjkEmphasisPlugin,
  markdownItCjkEmphasis,
  summarizeHtmlDiagnostics,
  type HtmlDiagnosticSummary
};
import { markdownItPaging } from "@tidaltolabs/paging-engine/markdown";
import { markdownItMermaid } from "@tidaltolabs/paging-engine/mermaid";
import matter from "gray-matter";
import hljs from "highlight.js";
import MarkdownIt from "markdown-it";
import type { Options as MarkdownItOptions } from "markdown-it";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import sanitizeHtml from "sanitize-html";
import {
  classifyDocumentLink,
  documentProfileSchema,
  isSafeDocumentLink,
  type DocumentProfile,
  type MarkdownDocumentMetadata,
  type RenderedMarkdownDocument,
  type ThemeFeature
} from "../config/index.js";
import { createSemanticDocumentModel } from "../semantic/index.js";
import {
  buildFallbackCoverHtml,
  renderDocumentStructure
} from "./render-document-structure.js";

export const RENDERER_VERSION = 1;

export class MarkdownDocumentParseError extends Error {
  readonly code = "INVALID_FRONT_MATTER";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MarkdownDocumentParseError";
  }
}

export interface RenderMarkdownOptions {
  language?: string | undefined;
  imageSourceMap?: ReadonlyMap<string, string> | undefined;
  warnings?: readonly string[] | undefined;
  /** 是否开启换行符转 <br>（默认 false 对齐 GFM/MorphDoc；设为 true 兼容紧凑日报换行） */
  breaks?: boolean | undefined;
  /** 是否启用 @tidaltolabs/markdown-block-styler 的声明式块级/Callout/表格对齐增强（默认 false） */
  enableBlockStyler?: boolean | undefined;
  /** 当无 document 画像结构化封面时，是否允许使用基础元信息自动生成通用封面 */
  includeFallbackCover?: boolean | undefined;
  /** HTML 渲染与安全清洗策略局部覆写（默认启用安全 HTML 与显式渲染围栏） */
  htmlPolicy?: PartialHtmlRenderPolicy | undefined;
  /** `<details>` 折叠块渲染模式快捷开关（预览默认 `"native"`，PDF/打印推荐 `"expand-all"`） */
  detailsMode?: HtmlDetailsMode | undefined;
}

/**
 * 面向 `@tidaltolabs/markdown-document` 全插件生态的安全 HTML 白名单扩展。
 * 保留 KaTeX、Mermaid、ECharts、Tasklist、Footnote、GitHub Alerts、Paging、
 * Block Styler 与 DOCX 快照标记所需的安全属性，同时严禁脚本与事件属性。
 */
export const DOCUMENT_HTML_SANITIZE_EXTENSION: HtmlSanitizeExtension = {
  extraAllowedTags: [...BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedTags],
  extraAllowedAttributes: {
    "*": [
      ...(BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedAttributes["*"] ?? []),
      "data-paging-heading-id",
      "data-paging-block"
    ],
    button: [...(BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedAttributes["button"] ?? [])],
    div: [
      "data-mermaid-pending",
      "data-callout",
      "data-md-html-scope",
      "data-md-docx-html-snapshot",
      "data-md-docx-html-alt"
    ],
    figure: ["data-echarts-pending", "data-echarts-protocol"],
    img: ["data-md-inline-media"]
  },
  // KaTeX 分数线与上下标精确定位所需 CSS 偏移属性
  extraAllowedStyles: ["top", "bottom", "left"]
};

export interface ParsedDocumentFrontMatter {
  markdownBody: string;
  metadata: MarkdownDocumentMetadata;
  /** 若 Front Matter 声明了首选主题 ID，一并返回供调用方参考 */
  frontMatterTheme?: string | undefined;
}

export interface RenderedMarkdown
  extends Omit<RenderedMarkdownDocument, "rendererVersion">,
    ParsedDocumentFrontMatter {
  rendererVersion: typeof RENDERER_VERSION;
}

interface MarkdownRenderEnvironment {
  warnings?: string[] | undefined;
  imageSourceMap?: ReadonlyMap<string, string> | undefined;
  htmlPolicy?: PartialHtmlRenderPolicy | undefined;
  htmlExtension?: HtmlSanitizeExtension | undefined;
  htmlDiagnostics?: HtmlDiagnostic[] | undefined;
  __mdHtmlBlockSeq?: number | undefined;
}

function escapeRawHtml(value: string): string {
  return value.replace(
    /[&<>"']/gu,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      })[character] ?? character
  );
}

const tableBreakMarkupPattern = /^(?:<br>|<br\/>|<br \/>)/iu;

function tableBreakCandidateRule(
  state: StateInline,
  silent: boolean
): boolean {
  const match = state.src.slice(state.pos).match(tableBreakMarkupPattern);
  if (!match) {
    return false;
  }
  if (!silent) {
    const token = state.push("table_break_candidate", "", 0);
    token.content = match[0];
  }
  state.pos += match[0].length;
  return true;
}

const markdownAlertTitles = new Map([
  ["note", "Note"],
  ["tip", "Tip"],
  ["important", "Important"],
  ["warning", "Warning"],
  ["caution", "Caution"]
]);

function createMarkdownInstance(options: {
  breaks: boolean;
  enableBlockStyler: boolean;
  rawHtml: "off" | "safe";
}): MarkdownIt {
  const mdOptions: MarkdownItOptions = {
    html: options.rawHtml === "safe",
    breaks: options.breaks,
    linkify: true,
    typographer: false,
    highlight(code, language) {
      const normalizedLanguage = language.trim().toLowerCase();
      if (normalizedLanguage && hljs.getLanguage(normalizedLanguage)) {
        return hljs.highlight(code, {
          language: normalizedLanguage,
          ignoreIllegals: true
        }).value;
      }
      return escapeRawHtml(code);
    }
  };

  const md = new MarkdownIt(mdOptions)
    .use(anchor, {
      level: 1,
      uniqueSlugStartIndex: 2,
      tabIndex: false
    })
    .use(footnote)
    .use(tasklist, {
      disabled: true,
      label: true,
      containerClass: "contains-task-list",
      itemClass: "md-task-list-item",
      checkboxClass: "task-list-item-checkbox",
      labelClass: "task-list-item-label"
    })
    .use(tex, {
      allowInlineWithSpace: false,
      delimiters: "all",
      // 直接通过 @mdit/plugin-tex + katex@^0.19.1 集成，避免 @mdit/plugin-katex>=1.1.0 将 peer 提升至 markdown-it@^15 与全栈 14.x 冲突
      render(content, displayMode) {
        try {
          const rendered = katexLib.renderToString(content, {
            displayMode,
            output: "html",
            throwOnError: false,
            strict: "warn",
            trust: false
          });
          return displayMode ? `<p class="katex-block">${rendered}</p>\n` : rendered;
        } catch (error) {
          /* istanbul ignore else -- throwOnError=false 时仅 ParseError 会抛出，此处保底兜底 */
          if (error instanceof katexLib.ParseError) {
            const title = escapeRawHtml(error.toString());
            const escapedContent = escapeRawHtml(content);
            return displayMode
              ? `<p class="katex-block katex-error" title="${title}">${escapedContent}</p>\n`
              : `<span class="katex-error" title="${title}">${escapedContent}</span>`;
          }
          throw error;
        }
      }
    });

  // 兼容 ```mmd 围栏缩写，统一规范为 ```mermaid 交由 markdownItMermaid 接管
  md.core.ruler.after("block", "normalize-mmd-fence", ({ tokens }) => {
    for (const token of tokens) {
      if (
        token.type === "fence" &&
        token.info.trim().split(/\s+/u)[0]?.toLowerCase() === "mmd"
      ) {
        token.info = "mermaid";
      }
    }
  });

  md.inline.ruler.before(
    "html_inline",
    "table_break_candidate",
    tableBreakCandidateRule
  );
  md.core.ruler.after("inline", "scope_table_breaks", (state) => {
    let tableCellDepth = 0;
    for (const token of state.tokens) {
      if (token.type === "td_open" || token.type === "th_open") {
        tableCellDepth += 1;
        continue;
      }
      if (token.type === "td_close" || token.type === "th_close") {
        tableCellDepth = Math.max(0, tableCellDepth - 1);
        continue;
      }
      if (token.type !== "inline") {
        continue;
      }
      for (const child of token.children ?? []) {
        if (child.type === "table_break_candidate" && tableCellDepth > 0) {
          child.type = "table_break";
        }
      }
    }
  });
  md.renderer.rules.table_break_candidate = (tokens, index) =>
    md.utils.escapeHtml(tokens[index]?.content ?? "");
  md.renderer.rules.table_break = () => "<br>";

  if (!options.enableBlockStyler) {
    md.core.ruler.after("scope_table_breaks", "github_alerts", (state) => {
      for (let index = 0; index < state.tokens.length - 2; index += 1) {
        const blockquote = state.tokens[index];
        const paragraph = state.tokens[index + 1];
        const inline = state.tokens[index + 2];
        if (
          blockquote?.type !== "blockquote_open" ||
          paragraph?.type !== "paragraph_open" ||
          inline?.type !== "inline"
        ) {
          continue;
        }
        const [marker, bodyBreak] = inline.children ?? [];
        const match =
          marker?.type === "text"
            ? marker.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/iu)
            : undefined;
        if (!marker || !match) {
          continue;
        }
        const alertType = match[1]?.toLowerCase();
        const title = alertType ? markdownAlertTitles.get(alertType) : undefined;
        if (!alertType || !title) {
          continue;
        }
        blockquote.attrJoin("class", `md-alert md-alert-${alertType}`);
        marker.type = "markdown_alert_title";
        marker.content = title;
        marker.meta = { alertType };
        if (bodyBreak?.type === "softbreak") {
          bodyBreak.type = "markdown_alert_body_break";
        }
      }
    });
    md.renderer.rules.markdown_alert_title = (tokens, index) => {
      const token = tokens[index];
      const alertType =
        typeof token?.meta?.alertType === "string" ? token.meta.alertType : "note";
      return `<span class="md-alert-text md-alert-text-${md.utils.escapeHtml(alertType)}">${md.utils.escapeHtml(token?.content ?? "")}</span>`;
    };
    md.renderer.rules.markdown_alert_body_break = () => "</p>\n<p>";
  }

  const defaultValidateLink = md.validateLink.bind(md);
  md.validateLink = (href) =>
    defaultValidateLink(href) || classifyDocumentLink(href).scheme === "file";

  const defaultImageRenderer = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, opts, environment, renderer) => {
    const token = tokens[index];
    const renderEnvironment = environment as MarkdownRenderEnvironment;
    const imageSourceMap = renderEnvironment.imageSourceMap;
    const source = token?.attrGet("src");
    const resolvedSource = source ? imageSourceMap?.get(source) : undefined;
    if (token && resolvedSource) {
      token.attrSet("src", resolvedSource);
    }

    return defaultImageRenderer
      ? defaultImageRenderer(tokens, index, opts, environment, renderer)
      : renderer.renderToken(tokens, index, opts);
  };

  if (options.enableBlockStyler) {
    const registry = createBlockStylerRegistry({
      blockquotes: {
        enableCallouts: true,
        extractTitleElement: true
      },
      fences: [
        createPassthroughFenceRule(["echarts", "mermaid", "mmd"], 100, "diagrams-passthrough")
      ],
      headings: {},
      tables: {
        autoAlignNumericColumns: true,
        injectTableMetaAttrs: true,
        wrapContainer: false
      }
    });
    md.use(markdownBlockStyler, registry);
  }

  md.use(markdownItPaging);
  md.use(markdownItMermaid);
  md.use(markdownItECharts, {
    onError(error, context: MarkdownItEChartsErrorContext) {
      const environment = context.environment as
        | { warnings?: string[] }
        | undefined;
      environment?.warnings?.push(`ECharts 图表配置无效：${error.message}`);
    }
  });
  // 最后挂载 markdownItHtml 作为围栏接力规则，普通 ```html 透传高亮，显式围栏接管渲染
  md.use(markdownItHtml, {
    policy: options.rawHtml === "off" ? STRICT_PLAIN_HTML_POLICY : DEFAULT_HTML_RENDER_POLICY,
    extension: DOCUMENT_HTML_SANITIZE_EXTENSION
  });

  return md;
}

const defaultMarkdown = createMarkdownInstance({
  breaks: false,
  enableBlockStyler: false,
  rawHtml: "safe"
});
const instanceCache = new Map<string, MarkdownIt>([
  ["0:0:safe", defaultMarkdown]
]);

function getMarkdownInstance(
  breaks: boolean,
  enableBlockStyler: boolean,
  rawHtml: "off" | "safe"
): MarkdownIt {
  const key = `${breaks ? "1" : "0"}:${enableBlockStyler ? "1" : "0"}:${rawHtml}`;
  let instance = instanceCache.get(key);
  if (!instance) {
    instance = createMarkdownInstance({ breaks, enableBlockStyler, rawHtml });
    instanceCache.set(key, instance);
  }
  return instance;
}

const lengthStylePattern = /^-?\d+(?:\.\d+)?(?:em|ex|px|%)$/u;
const tableTextAlignStylePattern = /^(?:left|center|right)$/u;
const borderLineStylePattern = /^(?:solid|dashed)$/u;
const marginShorthandStylePattern =
  /^-?\d+(?:\.\d+)?(?:em)?(?:\s+-?\d+(?:\.\d+)?(?:em)?){0,3}$/u;
const transparentColorStylePattern = /^transparent$/u;

const safeHtmlOptions: sanitizeHtml.IOptions = {
  allowedTags: Array.from(
    new Set([
      ...sanitizeHtml.defaults.allowedTags,
      ...BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedTags,
      "article",
      "div",
      "figure",
      "figcaption",
      "img",
      "input",
      "mark",
      "section",
      "span",
      "sub",
      "summary",
      "sup",
      "svg",
      "path",
      "line"
    ])
  ),
  allowedAttributes: {
    "*": [
      "class",
      "id",
      "title",
      "aria-*",
      "role",
      ...(BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedAttributes["*"] ?? [])
    ],
    a: ["href", "name", "target", "rel"],
    button: [...(BLOCK_STYLER_SANITIZE_ALLOWLIST.allowedAttributes["button"] ?? [])],
    div: ["class", "data-mermaid-pending", "data-callout"],
    figure: [
      "class",
      "data-echarts-pending",
      "data-echarts-protocol"
    ],
    img: ["src", "alt", "title", "width", "height"],
    input: ["type", "checked", "disabled", "class"],
    li: ["class", "value"],
    ol: ["class", "start"],
    pre: ["class", "hidden", "lang"],
    span: ["class", "style"],
    td: ["colspan", "rowspan", "style", "data-align"],
    th: ["colspan", "rowspan", "scope", "style", "data-align"],
    svg: ["width", "height", "viewbox", "preserveaspectratio", "style"],
    path: ["d"],
    line: ["x1", "y1", "x2", "y2", "stroke-width"]
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {
    img: ["http", "https", "data"]
  },
  allowedSchemesAppliedToAttributes: ["src", "cite"],
  allowedStyles: {
    span: {
      height: [lengthStylePattern],
      top: [lengthStylePattern],
      left: [lengthStylePattern],
      width: [lengthStylePattern],
      "min-width": [lengthStylePattern],
      "margin-left": [lengthStylePattern],
      "margin-right": [lengthStylePattern],
      "padding-left": [lengthStylePattern],
      "vertical-align": [lengthStylePattern],
      "border-bottom-width": [lengthStylePattern],
      "border-right-width": [lengthStylePattern],
      "border-top-width": [lengthStylePattern],
      "border-right-style": [borderLineStylePattern],
      bottom: [lengthStylePattern],
      margin: [marginShorthandStylePattern],
      color: [transparentColorStylePattern]
    },
    svg: {
      width: [lengthStylePattern]
    },
    td: {
      "text-align": [tableTextAlignStylePattern]
    },
    th: {
      "text-align": [tableTextAlignStylePattern]
    }
  },
  transformTags: {
    a(tagName, attributes) {
      const href = attributes.href;
      if (href && !isSafeDocumentLink(href)) {
        delete attributes.href;
      }
      return {
        tagName,
        attribs: {
          ...attributes,
          rel: "noopener noreferrer"
        }
      };
    }
  }
};

/**
 * 对渲染得到的 HTML 执行安全过滤，是渲染链路唯一的 HTML 安全边界。
 */
export function sanitizeRenderedHtml(html: string): string {
  return sanitizeHtml(html, safeHtmlOptions);
}

/**
 * 仅解析 Front Matter 与首行标题并规范化元数据（不执行 markdown-it 全量渲染与 HTML 清洗）。
 * 供无头服务先预读主题与标题信息，避免对同一篇文档重复执行完整渲染。
 */
export function parseDocumentFrontMatter(
  source: string,
  options?: { language?: string | undefined }
): ParsedDocumentFrontMatter {
  const parsed = parseFrontMatter(source);
  const firstBodyHeading = extractFirstHeading(parsed.content);
  const metadata = normalizeMetadata(
    parsed.data,
    options?.language ?? "zh-CN",
    firstBodyHeading
  );
  const frontMatterTheme = readString(parsed.data.theme) || undefined;
  return {
    markdownBody: parsed.content,
    metadata,
    ...(frontMatterTheme ? { frontMatterTheme } : {})
  };
}

/** 将 Markdown 原文渲染为安全 HTML、标准化元数据与语义文档模型 */
export function renderMarkdown(
  source: string,
  options: RenderMarkdownOptions = {}
): RenderedMarkdown {
  const warnings = [...(options.warnings ?? [])];
  const htmlDiagnostics: HtmlDiagnostic[] = [];
  const parsed = parseFrontMatter(source);
  const policy = normalizeHtmlRenderPolicy({
    ...options.htmlPolicy,
    detailsMode: options.detailsMode ?? options.htmlPolicy?.detailsMode ?? "native"
  });
  const md = getMarkdownInstance(
    Boolean(options.breaks),
    Boolean(options.enableBlockStyler),
    policy.rawHtml
  );
  const environment: MarkdownRenderEnvironment = {
    warnings,
    ...(options.imageSourceMap ? { imageSourceMap: options.imageSourceMap } : {}),
    htmlPolicy: policy,
    htmlExtension: DOCUMENT_HTML_SANITIZE_EXTENSION,
    htmlDiagnostics,
    __mdHtmlBlockSeq: 0
  };

  let bodyHtml: string;
  if (policy.rawHtml === "off" && policy.fencedHtml === "code") {
    const rendered = md.render(parsed.content, environment);
    bodyHtml = sanitizeRenderedHtml(rendered);
  } else {
    const preprocessed = preprocessMixedHtmlMarkdown(parsed.content, policy);
    const rendered = md.render(preprocessed, environment);
    const sanitized = sanitizeHtmlFragment(rendered, {
      policy,
      extension: DOCUMENT_HTML_SANITIZE_EXTENSION,
      imageSourceMap: options.imageSourceMap,
      diagnostics: htmlDiagnostics,
      renderInlineMarkdown:
        policy.allowMarkdownInHtml && policy.rawHtml === "safe"
          ? (text) =>
              // 传入纯净隔离的 inlineEnv，避免 @mdit/plugin-footnote 等 core rule 重复输出主文档脚注区
              md.renderInline(text, {
                htmlPolicy: policy,
                htmlExtension: DOCUMENT_HTML_SANITIZE_EXTENSION,
                imageSourceMap: options.imageSourceMap
              })
          : undefined
    });
    bodyHtml = sanitized.html;
  }

  const firstBodyHeading = extractFirstHeading(parsed.content);
  const metadata = normalizeMetadata(
    parsed.data,
    options.language ?? "zh-CN",
    firstBodyHeading
  );
  const semanticDocument = createSemanticDocumentModel({
    metadata,
    firstBodyHeading,
    includeFallbackCover: options.includeFallbackCover
  });
  const structure = renderDocumentStructure(semanticDocument);
  const fallbackCoverHtml =
    !structure && options.includeFallbackCover && metadata.title
      ? buildFallbackCoverHtml(metadata)
      : "";
  const profileAttribute = structure
    ? ` data-document-profile="${structure.profile}"`
    : "";
  const prefixHtml = structure?.prefixHtml ?? fallbackCoverHtml;
  const suffixHtml = structure?.suffixHtml ?? "";
  const articleHtml = `<article id="write" data-md-html-root="true" class="markdown-body" lang="${escapeAttribute(metadata.language)}"${profileAttribute}>${prefixHtml}${bodyHtml}${suffixHtml}</article>`;
  const frontMatterTheme = readString(parsed.data.theme) || undefined;

  return {
    rendererVersion: RENDERER_VERSION,
    markdownBody: parsed.content,
    articleHtml,
    bodyHtml,
    metadata,
    semanticDocument,
    features: detectFeatures(bodyHtml),
    warnings,
    htmlDiagnostics,
    htmlDiagnosticsSummary: summarizeHtmlDiagnostics(htmlDiagnostics),
    ...(frontMatterTheme ? { frontMatterTheme } : {})
  };
}

function collectImageSources(tokens: readonly Token[], sources: Set<string>) {
  for (const token of tokens) {
    if (token.type === "image") {
      const source = token.attrGet("src");
      if (source) {
        sources.add(source);
      }
    }
    if (token.children) {
      collectImageSources(token.children, sources);
    }
  }
}

/** 从 Markdown 正文与安全内嵌 HTML 中抽取全部图片引用来源 */
export function extractMarkdownImageSources(
  source: string,
  options?: { colorScheme?: "light" | "dark" | undefined; fencedHtml?: "code" | "explicit" | "render-all" | undefined }
): string[] {
  const parsed = parseFrontMatter(source);
  const sources = new Set<string>();
  const plainMd = getMarkdownInstance(false, false, "off");
  collectImageSources(plainMd.parse(parsed.content, {}), sources);
  for (const htmlSrc of extractHtmlImageSourcesFromMarkdown(parsed.content, {
    colorScheme: options?.colorScheme ?? "light",
    fencedHtml: options?.fencedHtml ?? "explicit"
  })) {
    sources.add(htmlSrc);
  }
  return [...sources];
}

function parseFrontMatter(source: string) {
  try {
    // 显式传入空选项对象，规避 gray-matter 读写全局 matter.cache 导致的缓存污染
    return matter(source, {});
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    throw new MarkdownDocumentParseError(
      `无法解析 Markdown Front Matter：${message}`,
      { cause: error }
    );
  }
}

function normalizeMetadata(
  data: Record<string, unknown>,
  fallbackLanguage: string,
  fallbackTitle: string
): MarkdownDocumentMetadata {
  const subtitle = readString(data.subtitle);
  const department = readString(data.department);
  const date = readDateOrString(data.date);
  const version = readString(data.version);
  return {
    title: readString(data.title) || fallbackTitle,
    ...(subtitle ? { subtitle } : {}),
    author: readString(data.author),
    ...(department ? { department } : {}),
    ...(date ? { date } : {}),
    ...(version ? { version } : {}),
    subject: readString(data.subject) || readString(data.description),
    keywords: readStringList(data.keywords ?? data.tags),
    language: readString(data.language ?? data.lang) || fallbackLanguage,
    ...(data.document === undefined
      ? {}
      : { document: normalizeDocumentProfile(data.document) })
  };
}

function normalizeDocumentProfile(value: unknown): DocumentProfile {
  const parsed = documentProfileSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }

  const details = parsed.error.issues
    .map((issue) => {
      const path = ["document", ...issue.path].join(".");
      return `${path}：${issue.message}`;
    })
    .join("；");
  throw new MarkdownDocumentParseError(
    `文档结构配置无效：${details}`
  );
}

function readString(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function readDateOrString(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return readString(value);
}

function readStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(readString).filter(Boolean).slice(0, 30);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 30);
  }
  return [];
}

function extractFirstHeading(source: string): string {
  const heading = source.match(/^#\s+(.+?)\s*#*\s*$/mu);
  const raw = heading?.[1]?.trim() ?? "";
  return raw ? stripHtmlToPlainText(raw) : "";
}

function hasElementWithClass(html: string, tokens: readonly string[]): boolean {
  const alternatives = tokens
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("|");
  const pattern = new RegExp(
    `<[a-zA-Z][^>]*\\sclass="(?:[^"]*\\s)?(?:${alternatives})(?:\\s[^"]*)?"`,
    "u"
  );
  return pattern.test(html);
}

function detectFeatures(html: string): ThemeFeature[] {
  const featureChecks: Array<[ThemeFeature, (html: string) => boolean]> = [
    ["code", (value) => /<pre\b/u.test(value)],
    ["table", (value) => /<table\b/u.test(value)],
    ["task-list", (value) => hasElementWithClass(value, ["md-task-list-item"])],
    [
      "footnote",
      (value) => hasElementWithClass(value, ["footnote-ref", "footnotes"])
    ],
    ["katex", (value) => hasElementWithClass(value, ["katex", "katex-error"])],
    ["mermaid", (value) => hasElementWithClass(value, ["mermaid"])],
    [
      "echarts",
      (value) => hasElementWithClass(value, ["md-echarts", "md-echarts-error"])
    ]
  ];

  return featureChecks
    .filter(([, check]) => check(html))
    .map(([feature]) => feature);
}

function escapeAttribute(value: string): string {
  return defaultMarkdown.utils.escapeHtml(value);
}
