/**
 * Mermaid 安全清洗、布局解析与 ELK/Dagre 自适应回退适配器。
 */
import type { Mermaid, MermaidConfig } from "mermaid";

const ELK_COMPATIBLE_MERMAID_RE = /^(?:flowchart|graph|statediagram|classdiagram)(?:\s|$|-)/i;
const DANGEROUS_DIRECTIVE_RE = /%%\{[\s\S]*?\}%%/g;
const DANGEROUS_CLICK_RE =
  /^\s*click\s+\S+\s+(?:href\s+)?["']?(?:javascript:|data:|vbscript:|file:|https?:)[^\r\n]*/gim;

/** 移除 Mermaid 源码中潜在危险的指令注入与外链点击绑定 */
export function sanitizeMermaidSource(rawCode: string): string {
  return rawCode
    .replace(DANGEROUS_DIRECTIVE_RE, "")
    .replace(DANGEROUS_CLICK_RE, "");
}

/** 依据首条非注释指令判断图型是否支持 ELK 布局，否则回退 Dagre */
export function resolveMermaidLayout(
  rawCode: string,
  preferredLayout: "dagre" | "elk" = "elk"
): "elk" | "dagre" {
  if (preferredLayout === "dagre") {
    return "dagre";
  }
  for (const rawLine of rawCode.replaceAll("\r\n", "\n").split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("%%")) continue;
    return ELK_COMPATIBLE_MERMAID_RE.test(trimmed) ? "elk" : "dagre";
  }
  return "dagre";
}

export type MermaidPagingLib = Pick<
  Mermaid,
  "initialize" | "registerLayoutLoaders" | "render"
>;

export interface MermaidFallbackLoaderOptions {
  /** 是否在 ELK 渲染异常时自动降级到 Dagre（默认 true） */
  autoFallback?: boolean | undefined;
}

/**
 * 构造支持安全清洗与可选 ELK -> Dagre 自动降级的 Mermaid 引擎代理。
 */
export function createMermaidLoader(
  options:
    | MermaidFallbackLoaderOptions
    | (() => MermaidFallbackLoaderOptions) = {}
): () => Promise<MermaidPagingLib> {
  const resolveOptions =
    typeof options === "function" ? options : () => options;
  let cachedPromise: Promise<MermaidPagingLib> | null = null;

  return () => {
    if (!cachedPromise) {
      cachedPromise = Promise.all([
        import("mermaid"),
        import("@mermaid-js/layout-elk")
      ]).then(([{ default: mermaid }, { default: elkLayouts }]) => {
        mermaid.registerLayoutLoaders(elkLayouts);
        let baseConfig: MermaidConfig = {
          startOnLoad: false,
          securityLevel: "strict"
        };
        return {
          registerLayoutLoaders: (...args) => mermaid.registerLayoutLoaders(...args),
          initialize(config: MermaidConfig) {
            baseConfig = { ...config, securityLevel: "strict" };
            mermaid.initialize(baseConfig);
          },
          async render(id, text, svgContainingElement) {
            const safeText = sanitizeMermaidSource(text);
            const autoFallback = resolveOptions().autoFallback ?? true;
            const configuredLayout =
              baseConfig.layout === "elk" ? "elk" : "dagre";
            const primaryLayout = resolveMermaidLayout(safeText, configuredLayout);
            let layoutOverridden = false;
            if (primaryLayout !== configuredLayout) {
              layoutOverridden = true;
              mermaid.initialize({ ...baseConfig, layout: primaryLayout });
            }
            try {
              return await mermaid.render(id, safeText, svgContainingElement);
            } catch (error) {
              if (autoFallback && primaryLayout === "elk") {
                layoutOverridden = true;
                mermaid.initialize({ ...baseConfig, layout: "dagre" });
                return await mermaid.render(id, safeText, svgContainingElement);
              }
              throw error;
            } finally {
              // 无论临时降级是否成功，都恢复 baseConfig，避免影响后续图表布局
              if (layoutOverridden) {
                mermaid.initialize(baseConfig);
              }
            }
          }
        };
      });
    }
    return cachedPromise;
  };
}
