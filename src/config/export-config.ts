/**
 * 文档导出配置模型（ExportConfig v4）与快捷渲染参数归一化模块。
 *
 * 完整继承 MorphDoc 的导出设置契约，并支持无头服务调用方以平铺快捷参数
 * （如 paperSize、orientation、margins、theme 等）或局部覆写形式生成合法配置。
 */
import { z } from "zod";

export const EXPORT_CONFIG_VERSION = 4;
export const CSS_PIXELS_PER_INCH = 96;
export const PDF_POINTS_PER_INCH = 72;
export const MILLIMETERS_PER_INCH = 25.4;
export const DEFAULT_ECHARTS_THEME = "light";

export const supportedMermaidLayouts = ["dagre", "elk"] as const;
export const supportedMermaidThemes = [
  "default",
  "base",
  "dark",
  "forest",
  "neutral",
  "neo",
  "neo-dark",
  "redux",
  "redux-dark",
  "redux-color",
  "redux-dark-color"
] as const;
export const supportedMermaidLooks = [
  "classic",
  "handDrawn",
  "neo"
] as const;

export const supportedPaperFormats = [
  "A3",
  "A4",
  "A5",
  "Letter",
  "Legal"
] as const;

export const paperFormatLabels: Record<
  (typeof supportedPaperFormats)[number],
  string
> = {
  A3: "A3",
  A4: "A4",
  A5: "A5",
  Letter: "US-Letter",
  Legal: "US-Legal"
};

export const paperDimensionsMm: Record<
  (typeof supportedPaperFormats)[number],
  { width: number; height: number }
> = {
  A3: { width: 297, height: 420 },
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  Letter: { width: 215.9, height: 279.4 },
  Legal: { width: 215.9, height: 355.6 }
};

export const lengthSchema = z
  .string()
  .regex(/^\d+(?:\.\d+)?(?:mm|cm|in)$/, "长度必须包含 mm、cm 或 in 单位");

/** 将含单位（mm/cm/in）的长度字符串换算为毫米数值 */
export function lengthToMillimeters(value: string): number {
  const number = Number.parseFloat(value);
  if (value.endsWith("cm")) {
    return number * 10;
  }
  if (value.endsWith("in")) {
    return number * MILLIMETERS_PER_INCH;
  }
  return number;
}

/** 毫米转 CSS 像素（96 DPI） */
export function millimetersToCssPixels(value: number): number {
  return (value * CSS_PIXELS_PER_INCH) / MILLIMETERS_PER_INCH;
}

/** CSS 像素转毫米 */
export function cssPixelsToMillimeters(value: number): number {
  return (value * MILLIMETERS_PER_INCH) / CSS_PIXELS_PER_INCH;
}

/** CSS 像素转 PDF 点（72 pt/in） */
export function cssPixelsToPdfPoints(value: number): number {
  return (value * PDF_POINTS_PER_INCH) / CSS_PIXELS_PER_INCH;
}

/** 毫米转 PDF 点 */
export function millimetersToPdfPoints(value: number): number {
  return (value * PDF_POINTS_PER_INCH) / MILLIMETERS_PER_INCH;
}

export const pageMarginsSchema = z.object({
  top: lengthSchema,
  right: lengthSchema,
  bottom: lengthSchema,
  left: lengthSchema
});

export const partialPageMarginsSchema = pageMarginsSchema.partial();

export const marginModeSchema = z.enum(["theme", "custom"]);
export const pageDecorationsModeSchema = z.enum(["theme", "custom"]);

export const headerSlotSchema = z.object({
  enabled: z.boolean(),
  content: z.string().max(500)
});

const pageDecorationFontFamilySchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(
    /^[\p{L}\p{N}\s,"'-]+$/u,
    "页眉页码字体只能包含字体名称、引号和逗号"
  );

const pageDecorationColorSchema = z
  .string()
  .trim()
  .min(1, "页眉页码颜色不能为空")
  .max(100, "页眉页码颜色长度超出限制")
  .regex(
    /^(?:[a-z]+|#[a-f0-9]{3,4}|#[a-f0-9]{6}|#[a-f0-9]{8}|(?:rgba?|hsla?)\([\d.,% /+-]+\))$/iu,
    "页眉页码颜色必须是有效的 CSS 颜色值"
  );

export const headerSchema = z.object({
  enabled: z.boolean(),
  height: lengthSchema,
  showOnFirstPage: z.boolean().default(true),
  showDivider: z.boolean(),
  fontSize: lengthSchema,
  fontFamily: pageDecorationFontFamilySchema.default(
    '"Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei", sans-serif'
  ),
  color: pageDecorationColorSchema,
  left: headerSlotSchema,
  center: headerSlotSchema,
  right: headerSlotSchema
});

export const pageNumberFormatSchema = z.enum([
  "page",
  "page-total",
  "chinese-page-total",
  "dash-page",
  "official-page",
  "custom"
]);

export const footerAlignmentSchema = z.enum([
  "left",
  "center",
  "right",
  "outer"
]);

export const footerSchema = z.object({
  enabled: z.boolean(),
  height: lengthSchema,
  showDivider: z.boolean(),
  fontSize: lengthSchema,
  fontFamily: pageDecorationFontFamilySchema.default(
    '"Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei", sans-serif'
  ),
  color: pageDecorationColorSchema,
  alignment: footerAlignmentSchema,
  format: pageNumberFormatSchema,
  template: z.string().max(500).optional(),
  startFrom: z.number().int().positive(),
  showOnFirstPage: z.boolean().default(true)
});

const paperSchema = z
  .object({
    format: z.enum(supportedPaperFormats),
    orientation: z.enum(["portrait", "landscape"]),
    marginMode: marginModeSchema,
    margins: pageMarginsSchema
  })
  .superRefine((paper, context) => {
    const sourceDimensions = paperDimensionsMm[paper.format];
    const dimensions =
      paper.orientation === "portrait"
        ? sourceDimensions
        : {
            width: sourceDimensions.height,
            height: sourceDimensions.width
          };
    const horizontalMargins =
      lengthToMillimeters(paper.margins.left) +
      lengthToMillimeters(paper.margins.right);
    const verticalMargins =
      lengthToMillimeters(paper.margins.top) +
      lengthToMillimeters(paper.margins.bottom);

    if (horizontalMargins >= dimensions.width) {
      context.addIssue({
        code: "custom",
        message: "左右页边距之和必须小于纸张宽度",
        path: ["margins", "right"]
      });
    }
    if (verticalMargins >= dimensions.height) {
      context.addIssue({
        code: "custom",
        message: "上下页边距之和必须小于纸张高度",
        path: ["margins", "bottom"]
      });
    }
  });

export const mermaidConfigSchema = z.object({
  layout: z.enum(supportedMermaidLayouts),
  theme: z.enum(supportedMermaidThemes),
  look: z.enum(supportedMermaidLooks),
  fontFamily: z.string().trim().min(1).max(300)
});

export const exportConfigSchema = z.object({
  version: z.literal(EXPORT_CONFIG_VERSION),
  name: z.string().min(1).max(100),
  themeId: z.string().min(1),
  pageDecorationsMode: pageDecorationsModeSchema.default("theme"),
  echartsOutput: z.enum(["svg", "png"]).default("svg"),
  echartsTheme: z.string().min(1).default(DEFAULT_ECHARTS_THEME),
  mermaid: mermaidConfigSchema,
  paper: paperSchema,
  header: headerSchema,
  footer: footerSchema,
  metadata: z.object({
    title: z.string().max(300),
    author: z.string().max(300),
    subject: z.string().max(500),
    keywords: z.array(z.string().max(100)).max(30),
    language: z.string().max(30)
  }),
  print: z.object({
    background: z.boolean(),
    scale: z.number().min(0.1).max(2),
    pageBreakBeforeH1: z.boolean()
  })
});

export type ExportConfig = z.infer<typeof exportConfigSchema>;
export type MermaidExportConfig = ExportConfig["mermaid"];
export type PaperFormat = ExportConfig["paper"]["format"];
export type PaperOrientation = ExportConfig["paper"]["orientation"];
export type PageMargins = ExportConfig["paper"]["margins"];
export type MarginMode = ExportConfig["paper"]["marginMode"];
export type PageDecorationsMode = ExportConfig["pageDecorationsMode"];
export type HeaderConfig = ExportConfig["header"];
export type FooterConfig = ExportConfig["footer"];

export const defaultPageMargins: PageMargins = {
  top: "16mm",
  right: "16mm",
  bottom: "16mm",
  left: "16mm"
};

/** 依据纸张边距模式和主题默认边距解析最终页边距 */
export function resolvePageMargins(
  paper: Pick<ExportConfig["paper"], "marginMode" | "margins">,
  themeMargins?: PageMargins
): PageMargins {
  const source =
    paper.marginMode === "theme"
      ? (themeMargins ?? defaultPageMargins)
      : paper.margins;
  return { ...source };
}

/** 计算指定纸张与方向下的毫米宽高 */
export function getPaperDimensionsMm(
  format: PaperFormat,
  orientation: PaperOrientation
): { width: number; height: number } {
  const dimensions = paperDimensionsMm[format];
  return orientation === "portrait"
    ? dimensions
    : { width: dimensions.height, height: dimensions.width };
}

const disabledHeaderSlot = {
  enabled: false,
  content: ""
} as const;

export const defaultExportConfig: ExportConfig = {
  version: EXPORT_CONFIG_VERSION,
  name: "默认 A4 文档",
  themeId: "typora-github",
  pageDecorationsMode: "theme",
  echartsOutput: "svg",
  echartsTheme: DEFAULT_ECHARTS_THEME,
  mermaid: {
    layout: "dagre",
    theme: "default",
    look: "classic",
    fontFamily: "Noto Sans CJK SC, Segoe UI, Microsoft YaHei, sans-serif"
  },
  paper: {
    format: "A4",
    orientation: "portrait",
    marginMode: "theme",
    margins: { ...defaultPageMargins }
  },
  header: {
    enabled: false,
    height: "8mm",
    showOnFirstPage: true,
    showDivider: false,
    fontSize: "3mm",
    fontFamily: '"Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei", sans-serif',
    color: "#6b7280",
    left: { ...disabledHeaderSlot },
    center: { ...disabledHeaderSlot },
    right: { ...disabledHeaderSlot }
  },
  footer: {
    enabled: true,
    height: "8mm",
    showDivider: false,
    fontSize: "3mm",
    fontFamily: '"Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei", sans-serif',
    color: "#6b7280",
    alignment: "center",
    format: "page-total",
    startFrom: 1,
    showOnFirstPage: true
  },
  metadata: {
    title: "",
    author: "",
    subject: "",
    keywords: [],
    language: "zh-CN"
  },
  print: {
    background: true,
    scale: 1,
    pageBreakBeforeH1: false
  }
};

/**
 * 面向轻量调用方的平铺快捷渲染参数，与完整 `exportConfig` 任意组合传入。
 * 优先级：显式平铺快捷参数 > `exportConfig` 字段 > 主题 `pageDefaults` > 系统默认值。
 */
export const shorthandRenderOptionsSchema = z.object({
  theme: z.string().trim().min(1).optional(),
  paperSize: z.enum(supportedPaperFormats).optional(),
  orientation: z.enum(["portrait", "landscape"]).optional(),
  margins: partialPageMarginsSchema.optional(),
  scale: z.number().min(0.1).max(2).optional(),
  printBackground: z.boolean().optional(),
  pageBreakBeforeH1: z.boolean().optional(),
  headerText: z.string().max(500).optional(),
  footerText: z.string().max(500).optional()
});

export type ShorthandRenderOptions = z.infer<typeof shorthandRenderOptionsSchema>;

/** 主题提供的版式默认值（用于 marginMode/pageDecorationsMode === "theme" 时合并） */
export interface ThemePageDefaults {
  margins?: PageMargins | undefined;
  header?: HeaderConfig | undefined;
  footer?: FooterConfig | undefined;
}

/** 局部导出配置输入类型，允许只传入需要覆盖的嵌套字段 */
export interface PartialExportConfigInput {
  version?: number | undefined;
  name?: string | undefined;
  themeId?: string | undefined;
  pageDecorationsMode?: PageDecorationsMode | undefined;
  echartsOutput?: "svg" | "png" | undefined;
  echartsTheme?: string | undefined;
  mermaid?: Partial<MermaidExportConfig> | undefined;
  paper?: {
    format?: PaperFormat | undefined;
    orientation?: PaperOrientation | undefined;
    marginMode?: MarginMode | undefined;
    margins?: Partial<PageMargins> | undefined;
  } | undefined;
  header?: {
    enabled?: boolean | undefined;
    height?: string | undefined;
    showOnFirstPage?: boolean | undefined;
    showDivider?: boolean | undefined;
    fontSize?: string | undefined;
    fontFamily?: string | undefined;
    color?: string | undefined;
    left?: Partial<HeaderConfig["left"]> | undefined;
    center?: Partial<HeaderConfig["center"]> | undefined;
    right?: Partial<HeaderConfig["right"]> | undefined;
  } | undefined;
  footer?: {
    enabled?: boolean | undefined;
    height?: string | undefined;
    showDivider?: boolean | undefined;
    fontSize?: string | undefined;
    fontFamily?: string | undefined;
    color?: string | undefined;
    alignment?: FooterConfig["alignment"] | undefined;
    format?: FooterConfig["format"] | undefined;
    template?: string | undefined;
    startFrom?: number | undefined;
    showOnFirstPage?: boolean | undefined;
  } | undefined;
  metadata?: {
    title?: string | undefined;
    author?: string | undefined;
    subject?: string | undefined;
    keywords?: string[] | undefined;
    language?: string | undefined;
  } | undefined;
  print?: {
    background?: boolean | undefined;
    scale?: number | undefined;
    pageBreakBeforeH1?: boolean | undefined;
  } | undefined;
}

export interface NormalizeExportConfigInput {
  exportConfig?: PartialExportConfigInput | undefined;
  shorthand?: ShorthandRenderOptions | undefined;
  themeDefaults?: ThemePageDefaults | undefined;
  fallbackThemeId?: string | undefined;
}

function mergeDefined<T extends Record<string, unknown>>(
  base: T,
  override?: { [K in keyof T]?: T[K] | undefined }
): T {
  const result = { ...base };
  if (!override) {
    return result;
  }
  for (const [key, value] of Object.entries(override)) {
    if (value !== undefined) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

function hasDefinedFields(record?: Record<string, unknown>): boolean {
  if (!record) {
    return false;
  }
  return Object.values(record).some((value) => {
    if (value === undefined) {
      return false;
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      return hasDefinedFields(value as Record<string, unknown>);
    }
    return true;
  });
}

/**
 * 将完整或局部 `exportConfig`、平铺快捷参数与主题版式默认值统一合并并校验为合法 `ExportConfig v4`。
 */
export function normalizeExportConfig(
  input: NormalizeExportConfigInput
): ExportConfig {
  const shorthand = input.shorthand
    ? shorthandRenderOptionsSchema.parse(input.shorthand)
    : undefined;
  const partial = input.exportConfig;
  const themeDefaults = input.themeDefaults;

  const resolvedThemeId =
    shorthand?.theme ??
    partial?.themeId ??
    input.fallbackThemeId ??
    defaultExportConfig.themeId;

  const hasCustomShorthandMargins = hasDefinedFields(shorthand?.margins);
  const hasPartialMargins = hasDefinedFields(partial?.paper?.margins);
  const requestedMarginMode: MarginMode = hasCustomShorthandMargins
    ? "custom"
    : (partial?.paper?.marginMode ??
        (hasPartialMargins ? "custom" : defaultExportConfig.paper.marginMode));

  // 当显式或默认处于 theme 模式时，以主题默认边距为准，禁止被完整导出配置中的兜底边距覆盖
  const mergedMargins =
    requestedMarginMode === "theme"
      ? { ...(themeDefaults?.margins ?? defaultExportConfig.paper.margins) }
      : mergeDefined(
          mergeDefined(defaultExportConfig.paper.margins, partial?.paper?.margins),
          shorthand?.margins
        );

  const hasShorthandDecorations =
    shorthand?.headerText !== undefined || shorthand?.footerText !== undefined;
  const hasPartialDecorations =
    hasDefinedFields(partial?.header) || hasDefinedFields(partial?.footer);
  const pageDecorationsMode: PageDecorationsMode = hasShorthandDecorations
    ? "custom"
    : (partial?.pageDecorationsMode ??
        (hasPartialDecorations ? "custom" : defaultExportConfig.pageDecorationsMode));

  const themeHeader = themeDefaults?.header ?? defaultExportConfig.header;
  const themeFooter = themeDefaults?.footer ?? defaultExportConfig.footer;

  const mergedHeader: HeaderConfig =
    pageDecorationsMode === "theme"
      ? {
          ...themeHeader,
          left: { ...themeHeader.left },
          center: { ...themeHeader.center },
          right: { ...themeHeader.right }
        }
      : (() => {
          const baseHeader = defaultExportConfig.header;
          const headerWithPartials = mergeDefined(baseHeader, {
            enabled: partial?.header?.enabled,
            height: partial?.header?.height,
            showOnFirstPage: partial?.header?.showOnFirstPage,
            showDivider: partial?.header?.showDivider,
            fontSize: partial?.header?.fontSize,
            fontFamily: partial?.header?.fontFamily,
            color: partial?.header?.color
          });
          const centerSlotBase = mergeDefined(
            baseHeader.center,
            partial?.header?.center
          );
          return {
            ...headerWithPartials,
            left: mergeDefined(baseHeader.left, partial?.header?.left),
            center:
              shorthand?.headerText !== undefined
                ? {
                    enabled: shorthand.headerText.length > 0,
                    content: shorthand.headerText
                  }
                : centerSlotBase,
            right: mergeDefined(baseHeader.right, partial?.header?.right),
            ...(shorthand?.headerText !== undefined
              ? { enabled: shorthand.headerText.length > 0 }
              : {})
          };
        })();

  const mergedFooter: FooterConfig =
    pageDecorationsMode === "theme"
      ? { ...themeFooter }
      : (() => {
          const footerWithPartials = mergeDefined(
            defaultExportConfig.footer,
            partial?.footer
          );
          if (shorthand?.footerText === undefined) {
            return footerWithPartials;
          }
          return shorthand.footerText.length > 0
            ? {
                ...footerWithPartials,
                enabled: true,
                format: "custom",
                template: shorthand.footerText
              }
            : { ...footerWithPartials, enabled: false };
        })();

  const candidate = {
    version: partial?.version ?? EXPORT_CONFIG_VERSION,
    name: partial?.name ?? defaultExportConfig.name,
    themeId: resolvedThemeId,
    pageDecorationsMode,
    echartsOutput: partial?.echartsOutput ?? defaultExportConfig.echartsOutput,
    echartsTheme: partial?.echartsTheme ?? defaultExportConfig.echartsTheme,
    mermaid: mergeDefined(defaultExportConfig.mermaid, partial?.mermaid),
    paper: {
      format:
        shorthand?.paperSize ??
        partial?.paper?.format ??
        defaultExportConfig.paper.format,
      orientation:
        shorthand?.orientation ??
        partial?.paper?.orientation ??
        defaultExportConfig.paper.orientation,
      marginMode: requestedMarginMode,
      margins: mergedMargins
    },
    header: mergedHeader,
    footer: mergedFooter,
    metadata: mergeDefined(defaultExportConfig.metadata, partial?.metadata),
    print: {
      background:
        shorthand?.printBackground ??
        partial?.print?.background ??
        defaultExportConfig.print.background,
      scale:
        shorthand?.scale ??
        partial?.print?.scale ??
        defaultExportConfig.print.scale,
      pageBreakBeforeH1:
        shorthand?.pageBreakBeforeH1 ??
        partial?.print?.pageBreakBeforeH1 ??
        defaultExportConfig.print.pageBreakBeforeH1
    }
  };

  return exportConfigSchema.parse(candidate);
}
