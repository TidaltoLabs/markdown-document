/**
 * `markdown-document/node` 共享文档准备常量与错误归一化辅助函数。
 */
import { MarkdownDocumentParseError } from "../renderer/render-markdown.js";

/** 隐藏支持封面主题封面页的受控额外 CSS，避免宿主接收任意客户端样式字符串 */
export const HIDE_COVER_EXTRA_CSS =
  '#write [data-semantic-region="cover"] { display: none !important; }';

/** 单份 Markdown 源文档允许的最大字符长度（默认 150 万字符） */
export const MAXIMUM_MARKDOWN_LENGTH = 1_500_000;

/**
 * 综合主题默认封面策略与调用方显式参数，决定导出时是否隐藏封面区域。
 *
 * @param themeDefaultCover 主题是否默认展示封面页
 * @param requestedIncludeCover 调用方请求参数（未传时跟随主题默认）
 * @returns 为 `true` 时应注入 `HIDE_COVER_EXTRA_CSS` 隐藏封面
 */
export function resolveShouldHideCover(
  themeDefaultCover: boolean,
  requestedIncludeCover?: boolean | null
): boolean {
  if (!themeDefaultCover) {
    return false;
  }
  return requestedIncludeCover === false;
}

/**
 * 将 Front Matter 解析异常归一化为统一的 `{ code, message, line }` 结构。
 */
export function normalizeFrontMatterError(error: unknown): {
  code: string;
  message: string;
  line?: number;
} {
  if (error instanceof MarkdownDocumentParseError) {
    const out: { code: string; message: string; line?: number } = {
      code: error.code,
      message: error.message
    };
    const maybeLine = (error as { line?: unknown }).line;
    if (typeof maybeLine === "number" && Number.isInteger(maybeLine)) {
      out.line = maybeLine;
    }
    return out;
  }
  return {
    code: "INVALID_FRONT_MATTER",
    message: error instanceof Error ? error.message : String(error)
  };
}
