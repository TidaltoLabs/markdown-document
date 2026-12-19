import {
  computeFrontMatterCloseIndex,
  isFenceClose,
  parseFenceOpen,
  scanMarkdownLines,
  type CommonMarkFenceState
} from "./markdown-fences.js";

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/** Markdown 正文 ATX 标题锚点信息 */
export interface MarkdownHeadingAnchor {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  /** 1-based 源码行号 */
  line: number;
  /** 标题起始字符偏移 */
  from: number;
  /** 标题结束字符偏移 */
  to: number;
}

/** 编辑区与预览区之间的标题高度映射对 */
export interface ScrollAnchorPair {
  editorTop: number;
  previewTop: number;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function getScrollProgress(metrics: ScrollMetrics) {
  const range = metrics.scrollHeight - metrics.clientHeight;
  if (range <= 0) {
    return 0;
  }

  return clamp(metrics.scrollTop / range, 0, 1);
}

export function getSyncedScrollTop(
  source: ScrollMetrics,
  target: ScrollMetrics
) {
  const targetRange = Math.max(
    0,
    target.scrollHeight - target.clientHeight
  );
  return getScrollProgress(source) * targetRange;
}

function stripInlineMarkdown(rawText: string): string {
  return rawText
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    .replace(/`([^`]*)`/gu, "$1")
    .replace(/(\*\*|~~)(.*?)\1/gu, "$2")
    .replace(/(^|[^\p{L}\p{N}_])__([^_\n]+?)__(?=[^\p{L}\p{N}_]|$)/gu, "$1$2")
    .replace(/\*([^*\n]+?)\*/gu, "$1")
    .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+?)_(?=[^\p{L}\p{N}_]|$)/gu, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/gu, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

function slugifyHeading(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/gu, "-");
  return normalized || "section";
}

/**
 * 从 Markdown 源码提取 ATX 标题锚点，自动跳过开头 YAML Front Matter 与围栏代码块。
 * 直接基于原始换行偏移扫描，确保 CRLF 与 LF 下 `from`/`to` 偏移均精确匹配。
 *
 * @param markdown 完整 Markdown 源码
 * @returns 按源码顺序排列的标题锚点清单
 */
export function extractMarkdownHeadings(
  markdown: string
): MarkdownHeadingAnchor[] {
  if (!markdown) {
    return [];
  }
  const lineRanges = scanMarkdownLines(markdown);
  const fmCloseIdx = computeFrontMatterCloseIndex(
    lineRanges.map((entry) => entry.text)
  );
  const startLineIndex = fmCloseIdx >= 1 ? fmCloseIdx + 1 : 0;
  const headings: MarkdownHeadingAnchor[] = [];
  let activeFence: CommonMarkFenceState | undefined;

  for (let lineIndex = 0; lineIndex < lineRanges.length; lineIndex += 1) {
    const lineRange = lineRanges[lineIndex]!;
    if (lineIndex < startLineIndex) {
      continue;
    }

    if (!activeFence) {
      const open = parseFenceOpen(lineRange.text);
      if (open) {
        activeFence = open;
        continue;
      }
    } else {
      if (isFenceClose(lineRange.text, activeFence)) {
        activeFence = undefined;
      }
      continue;
    }

    const headingMatch = lineRange.text.match(
      /^\s{0,3}(#{1,6})(?:\s+(.*?))(?:\s+#+\s*)?$/u
    );
    if (!headingMatch) {
      continue;
    }
    const level = headingMatch[1]!.length as 1 | 2 | 3 | 4 | 5 | 6;
    const cleanText = stripInlineMarkdown(headingMatch[2] ?? "");
    if (!cleanText) {
      continue;
    }
    headings.push({
      id: `heading-${headings.length}-${slugifyHeading(cleanText)}`,
      level,
      text: cleanText,
      line: lineIndex + 1,
      from: lineRange.from,
      to: lineRange.to
    });
  }

  return headings;
}

/**
 * 基于“标题锚点分段线性插值”的单向滚动映射（编辑区驱动预览区）：
 * 若文档无有效标题锚点，自动回退比例同步。
 *
 * @param editorScrollTop 当前编辑区滚动偏移
 * @param editorMetrics 编辑区滚动盒指标
 * @param previewMetrics 预览区滚动盒指标
 * @param anchors 按源码顺序匹配的标题像素位置对
 * @returns 目标预览区 `scrollTop`
 */
export function computeAnchoredPreviewScrollTop(
  editorScrollTop: number,
  editorMetrics: ScrollMetrics,
  previewMetrics: ScrollMetrics,
  anchors: readonly ScrollAnchorPair[]
): number {
  const editorMax = Math.max(
    0,
    editorMetrics.scrollHeight - editorMetrics.clientHeight
  );
  const previewMax = Math.max(
    0,
    previewMetrics.scrollHeight - previewMetrics.clientHeight
  );
  if (previewMax <= 0) {
    return 0;
  }
  const clampedEditorTop = clamp(editorScrollTop, 0, editorMax);
  if (anchors.length === 0 || editorMax <= 0) {
    return getSyncedScrollTop(
      { ...editorMetrics, scrollTop: clampedEditorTop },
      previewMetrics
    );
  }

  const normalizedAnchors: ScrollAnchorPair[] = [
    { editorTop: 0, previewTop: 0 }
  ];
  let lastEditorTop = 0;
  let lastPreviewTop = 0;

  for (const anchor of anchors) {
    if (
      !Number.isFinite(anchor.editorTop) ||
      !Number.isFinite(anchor.previewTop)
    ) {
      continue;
    }
    // 仅纳入严格位于 (0, editorMax) 开区间内的中间标题，防止末尾视口内标题挤压终点导致无法滚到底部
    if (anchor.editorTop <= 0 || anchor.editorTop >= editorMax) {
      continue;
    }
    const nextEditorTop = clamp(anchor.editorTop, 0, editorMax);
    const nextPreviewTop = clamp(anchor.previewTop, 0, previewMax);
    // 严格保持两轴单调递增，避免目录跳转或样式换行造成的回弹抖动
    if (nextEditorTop <= lastEditorTop || nextPreviewTop < lastPreviewTop) {
      continue;
    }
    normalizedAnchors.push({
      editorTop: nextEditorTop,
      previewTop: nextPreviewTop
    });
    lastEditorTop = nextEditorTop;
    lastPreviewTop = nextPreviewTop;
  }

  // 始终追加终点锚点，保证编辑区滚到底部时预览区精确同步到底部
  normalizedAnchors.push({
    editorTop: editorMax,
    previewTop: previewMax
  });

  for (let index = 0; index < normalizedAnchors.length - 1; index += 1) {
    const start = normalizedAnchors[index]!;
    const end = normalizedAnchors[index + 1]!;
    if (clampedEditorTop <= end.editorTop || index === normalizedAnchors.length - 2) {
      const span = end.editorTop - start.editorTop;
      const ratio = span <= 0 ? 0 : clamp((clampedEditorTop - start.editorTop) / span, 0, 1);
      return clamp(
        start.previewTop + (end.previewTop - start.previewTop) * ratio,
        0,
        previewMax
      );
    }
  }

  return previewMax;
}

/**
 * 根据预览当前滚动位置判定悬浮文档大纲的活跃标题 ID。
 *
 * @param previewScrollTop 预览滚动位置
 * @param headings 带预览区绝对顶坐标的标题清单
 * @param offsetPx 视口顶部探测偏移量（默认 88px）
 * @returns 活跃标题 ID
 */
export function findActiveOutlineHeadingId(
  previewScrollTop: number,
  headings: readonly { id: string; top: number }[],
  offsetPx = 88
): string | undefined {
  if (headings.length === 0) {
    return undefined;
  }
  const threshold = previewScrollTop + offsetPx;
  let activeId = headings[0]?.id;
  for (const item of headings) {
    if (item.top <= threshold) {
      activeId = item.id;
    } else {
      break;
    }
  }
  return activeId;
}

function normalizeLookupText(value: string): string {
  return value.replace(/\s+/gu, " ").trim().toLowerCase();
}

/**
 * 根据预览双击传回的标题下标或正文片段，反查最匹配的 Markdown 源码行号（1-based）。
 *
 * @param markdown Markdown 全文
 * @param query 预览定位线索（标题顺序下标或正文片段）
 * @returns 匹配的 1-based 行号，未命中返回 `undefined`
 */
export function findMarkdownLineForPreviewDoubleClick(
  markdown: string,
  query: { headingIndex?: number | undefined; textSnippet?: string | undefined }
): number | undefined {
  if (!markdown) {
    return undefined;
  }
  if (
    typeof query.headingIndex === "number" &&
    Number.isInteger(query.headingIndex) &&
    query.headingIndex >= 0
  ) {
    const headings = extractMarkdownHeadings(markdown);
    const matchedHeading = headings[query.headingIndex];
    if (matchedHeading) {
      return matchedHeading.line;
    }
  }

  const normalizedSnippet = normalizeLookupText(query.textSnippet ?? "");
  if (!normalizedSnippet) {
    return undefined;
  }

  const probe = normalizedSnippet.slice(0, 40);
  const lines = markdown.replace(/\r\n/gu, "\n").split("\n");
  const fmCloseIdx = computeFrontMatterCloseIndex(lines);
  const startLineIndex = fmCloseIdx >= 1 ? fmCloseIdx + 1 : 0;

  for (let index = startLineIndex; index < lines.length; index += 1) {
    const normalizedLine = normalizeLookupText(lines[index] ?? "");
    if (normalizedLine && normalizedLine.includes(probe)) {
      return index + 1;
    }
  }

  for (let index = startLineIndex; index < lines.length; index += 1) {
    const plainLine = normalizeLookupText(
      stripInlineMarkdown(lines[index] ?? "").replace(/^#{1,6}\s+/u, "")
    );
    if (
      plainLine &&
      (plainLine.includes(probe) ||
        (plainLine.length >= 6 && normalizedSnippet.includes(plainLine)))
    ) {
      return index + 1;
    }
  }

  return undefined;
}
