/** 可编辑可视化块在源码列表中的轻量摘要项（零 UI 框架耦合） */
export interface EditorFenceBlockItem {
  id: string;
  kind: EditableBlockKind;
  label: string;
  summary: string;
  lineNumber: number;
}

/** 四类可进入可视化工作室编辑的源码块类型 */
export type EditableBlockKind = "front-matter" | "mermaid" | "echarts" | "math";

/** 解析后的可编辑可视化块（含精确字符区间与主体源码） */
export interface ParsedEditableBlock {
  id: string;
  kind: EditableBlockKind;
  label: string;
  summary: string;
  /** 块起始 1-based 行号 */
  line: number;
  /** 整块起始字符偏移（含围栏定界符） */
  from: number;
  /** 整块结束字符偏移（含闭合围栏定界符） */
  to: number;
  /** 主体源码起始字符偏移（不含围栏定界行） */
  contentFrom: number;
  /** 主体源码结束字符偏移（不含闭合围栏行） */
  contentTo: number;
  /** 主体源码正文 */
  body: string;
}

/** Markdown 编辑区实时文本统计 */
export interface MarkdownDocumentStats {
  /** 总字符数 */
  characters: number;
  /** 去除空白后的字数 */
  nonWhitespaceCharacters: number;
  /** 总行数 */
  lines: number;
  /** 中英混排近似词数 */
  words: number;
}

function skipMermaidFrontmatterLines(lines: readonly string[]): readonly string[] {
  let openIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i]!;
    if (!trimmed || trimmed.startsWith("%%")) {
      continue;
    }
    if (trimmed === "---") {
      openIdx = i;
    }
    break;
  }
  if (openIdx === -1) {
    return lines;
  }
  for (let j = openIdx + 1; j < lines.length; j += 1) {
    if (lines[j] === "---") {
      return lines.slice(j + 1);
    }
  }
  return lines;
}

function detectMermaidSubtypeLabel(body: string): string {
  const trimmedLines = body.split(/\r?\n/u).map((line) => line.trim());
  const lines = skipMermaidFrontmatterLines(trimmedLines).filter(
    (line) => line && !line.startsWith("%%")
  );
  const head = lines[0]?.toLowerCase() ?? "";
  if (head.startsWith("sequencediagram")) {
    return "时序图";
  }
  if (head.startsWith("gantt")) {
    return "甘特图";
  }
  if (head.startsWith("classdiagram")) {
    return "类图";
  }
  if (head.startsWith("statediagram")) {
    return "状态图";
  }
  if (head.startsWith("erdiagram")) {
    return "ER 图";
  }
  if (head.startsWith("pie")) {
    return "饼图";
  }
  if (head.startsWith("mindmap")) {
    return "思维导图";
  }
  if (head.startsWith("flowchart") || head.startsWith("graph")) {
    return "流程图";
  }
  return "Mermaid";
}

function extractYamlScalar(body: string, keyPattern: RegExp): string | undefined {
  for (const line of body.split(/\r?\n/u)) {
    const match = line.match(keyPattern);
    const raw = match?.[1]?.trim();
    if (!raw) {
      continue;
    }
    return raw.replace(/^['"]|['"]$/gu, "").trim();
  }
  return undefined;
}

function summarizeFrontMatter(body: string): string {
  const title = extractYamlScalar(body, /^title:\s*(.+)$/u);
  const profile = extractYamlScalar(body, /^\s+profile:\s*(.+)$/u);
  if (title && profile) {
    return `${title} · ${profile}`;
  }
  return title || profile || "文档封面与元数据";
}

function summarizeECharts(body: string): string {
  const titleText = extractYamlScalar(body, /^\s*text:\s*(.+)$/u);
  const seriesType = extractYamlScalar(body, /^\s*-?\s*type:\s*(.+)$/u);
  if (titleText) {
    return seriesType ? `${titleText} (${seriesType})` : titleText;
  }
  if (seriesType) {
    return `ECharts · ${seriesType}`;
  }
  return "ECharts 数据图表";
}

function summarizeMath(body: string): string {
  const compact = body.replace(/\s+/gu, " ").trim();
  if (!compact) {
    return "空数学公式";
  }
  return compact.length > 36 ? `${compact.slice(0, 36)}…` : compact;
}

/** Markdown 单行切片信息（同时兼容 LF 与 CRLF 的精确字符偏移） */
export interface ScannedMarkdownLine {
  text: string;
  from: number;
  to: number;
  rawTo: number;
}

/** 通用 O(1) 行扫描器：一次遍历构建精确字符范围，避免 `slice().match()` 的二次复杂度 */
export function scanMarkdownLines(markdown: string): ScannedMarkdownLine[] {
  const ranges: ScannedMarkdownLine[] = [];
  const length = markdown.length;
  let lineStart = 0;
  let i = 0;
  while (i < length) {
    const code = markdown.charCodeAt(i);
    if (code === 13 /* \r */ || code === 10 /* \n */) {
      const nlLen =
        code === 13 && i + 1 < length && markdown.charCodeAt(i + 1) === 10
          ? 2
          : 1;
      ranges.push({
        text: markdown.slice(lineStart, i),
        from: lineStart,
        to: i,
        rawTo: i + nlLen
      });
      i += nlLen;
      lineStart = i;
    } else {
      i += 1;
    }
  }
  ranges.push({
    text: markdown.slice(lineStart, length),
    from: lineStart,
    to: length,
    rawTo: length
  });
  return ranges;
}

/** 剥离行首 UTF-8 BOM（`\uFEFF`） */
export function stripLeadingBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/**
 * 探测文档起始 YAML Front Matter 范围（兼容首行 BOM 与 `---` / `...` 闭合符）。
 */
export function computeFrontMatterCloseIndex(lines: readonly string[]): number {
  if (lines.length === 0) {
    return -1;
  }
  if (stripLeadingBom(lines[0] ?? "").trim() !== "---") {
    return -1;
  }
  for (let index = 1; index < lines.length; index += 1) {
    const trimmed = (lines[index] ?? "").trim();
    if (trimmed === "---" || trimmed === "...") {
      return index;
    }
  }
  return -1;
}

export interface CommonMarkFenceState {
  marker: "`" | "~";
  length: number;
  infoString: string;
  langToken: string;
}

/** 严格按 CommonMark 规范解析代码围栏开界（反引号围栏 infoString 中不可再含反引号） */
export function parseFenceOpen(lineText: string): CommonMarkFenceState | null {
  const match = lineText.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/u);
  if (!match) {
    return null;
  }
  const markerSequence = match[1]!;
  const marker: "`" | "~" = markerSequence[0] === "~" ? "~" : "`";
  const infoString = (match[2] ?? "").trim();
  if (marker === "`" && infoString.includes("`")) {
    return null;
  }
  const langToken = infoString.split(/\s+/u)[0]?.toLowerCase() ?? "";
  return {
    marker,
    length: markerSequence.length,
    infoString,
    langToken
  };
}

/** 严格按 CommonMark 规范判断当前行是否为激活围栏的闭合行 */
export function isFenceClose(
  lineText: string,
  fence: Pick<CommonMarkFenceState, "marker" | "length">
): boolean {
  const match = lineText.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/u);
  if (!match) {
    return false;
  }
  const markerSequence = match[1]!;
  const markerChar: "`" | "~" = markerSequence[0] === "~" ? "~" : "`";
  return (
    markerChar === fence.marker &&
    markerSequence.length >= fence.length &&
    !(match[2] ?? "").trim()
  );
}

/**
 * 扫描 Markdown 全文，提取可进入四大可视化工作室编辑的结构块：
 * 1. 文档顶部 YAML Front Matter；
 * 2. ``mermaid`` / ``echarts`` 代码围栏（跳过普通代码围栏）；
 * 3. 块级 LaTeX 数学公式 `$$ ... $$`（跳过普通代码围栏内部内容）。
 *
 * @param markdown Markdown 原文
 * @returns 按源码位置升序排列的可编辑块清单
 */
export function extractEditableBlocks(
  markdown: string
): ParsedEditableBlock[] {
  if (!markdown) {
    return [];
  }

  const lineRanges = scanMarkdownLines(markdown);
  const lineTexts = lineRanges.map((entry) => entry.text);
  const blocks: ParsedEditableBlock[] = [];
  let lineIndex = 0;

  // 1. 解析文档顶部 YAML Front Matter（兼容 BOM 与 CRLF）
  const fmCloseIdx = computeFrontMatterCloseIndex(lineTexts);
  if (fmCloseIdx >= 1) {
    const contentFrom = lineRanges[1]?.from ?? lineRanges[0]!.rawTo;
    const contentTo = lineRanges[fmCloseIdx - 1]
      ? lineRanges[fmCloseIdx - 1]!.to
      : contentFrom;
    const body = markdown.slice(contentFrom, Math.max(contentFrom, contentTo));
    blocks.push({
      id: "front-matter-0",
      kind: "front-matter",
      label: "封面元数据",
      summary: summarizeFrontMatter(body),
      line: 1,
      from: lineRanges[0]!.from,
      to: lineRanges[fmCloseIdx]!.to,
      contentFrom,
      contentTo: Math.max(contentFrom, contentTo),
      body
    });
    lineIndex = fmCloseIdx + 1;
  }

  // 2. 扫描 Mermaid / ECharts 围栏与块级 $$...$$ 公式
  let mermaidCount = 0;
  let echartsCount = 0;
  let mathCount = 0;

  while (lineIndex < lineRanges.length) {
    const currentLine = lineRanges[lineIndex]!;
    const fenceOpen = parseFenceOpen(currentLine.text);
    if (fenceOpen) {
      let closeIdx = lineIndex + 1;
      let foundClose = false;
      while (closeIdx < lineRanges.length) {
        if (isFenceClose(lineRanges[closeIdx]!.text, fenceOpen)) {
          foundClose = true;
          break;
        }
        closeIdx += 1;
      }

      if (foundClose) {
        const contentFrom = currentLine.rawTo;
        const prevLine = lineRanges[closeIdx - 1]!;
        const contentTo =
          closeIdx - 1 > lineIndex ? prevLine.to : contentFrom;
        const body = markdown.slice(contentFrom, Math.max(contentFrom, contentTo));

        if (fenceOpen.langToken === "mermaid" || fenceOpen.langToken === "mmd") {
          const subtype = detectMermaidSubtypeLabel(body);
          blocks.push({
            id: `mermaid-${mermaidCount}`,
            kind: "mermaid",
            label: `Mermaid · ${subtype}`,
            summary: `第 ${lineIndex + 1} 行 · ${subtype}`,
            line: lineIndex + 1,
            from: currentLine.from,
            to: lineRanges[closeIdx]!.to,
            contentFrom,
            contentTo: Math.max(contentFrom, contentTo),
            body
          });
          mermaidCount += 1;
        } else if (fenceOpen.langToken === "echarts") {
          blocks.push({
            id: `echarts-${echartsCount}`,
            kind: "echarts",
            label: "ECharts 图表",
            summary: summarizeECharts(body),
            line: lineIndex + 1,
            from: currentLine.from,
            to: lineRanges[closeIdx]!.to,
            contentFrom,
            contentTo: Math.max(contentFrom, contentTo),
            body
          });
          echartsCount += 1;
        }

        lineIndex = closeIdx + 1;
        continue;
      }
      // 遵循 CommonMark 规范：未闭合的代码围栏吞并至文末，不得误解析其内部内容
      break;
    }

    // 单行块级公式：$$ a^2 + b^2 = c^2 $$（禁止把 `$$a$$ + $$b$$` 两段误合为单块）
    const singleLineMath = currentLine.text.match(
      /^\s{0,3}\$\$(.+?)\$\$\s*$/u
    );
    if (
      singleLineMath &&
      singleLineMath[1]?.trim() &&
      !singleLineMath[1].includes("$$")
    ) {
      const innerRaw = singleLineMath[1];
      const innerStartOffset =
        currentLine.from + currentLine.text.indexOf("$$") + 2;
      const innerEndOffset = innerStartOffset + innerRaw.length;
      const body = innerRaw.trim();
      blocks.push({
        id: `math-${mathCount}`,
        kind: "math",
        label: "数学公式",
        summary: summarizeMath(body),
        line: lineIndex + 1,
        from: currentLine.from,
        to: currentLine.to,
        contentFrom: innerStartOffset,
        contentTo: innerEndOffset,
        body
      });
      mathCount += 1;
      lineIndex += 1;
      continue;
    }

    // 多行块级公式：$$\n...\n$$
    if (/^\s{0,3}\$\$\s*$/u.test(currentLine.text)) {
      let closeIdx = lineIndex + 1;
      let foundClose = false;
      while (closeIdx < lineRanges.length) {
        if (/^\s{0,3}\$\$\s*$/u.test(lineRanges[closeIdx]!.text)) {
          foundClose = true;
          break;
        }
        closeIdx += 1;
      }
      if (foundClose) {
        const contentFrom = currentLine.rawTo;
        const prevLine = lineRanges[closeIdx - 1]!;
        const contentTo =
          closeIdx - 1 > lineIndex ? prevLine.to : contentFrom;
        const body = markdown.slice(contentFrom, Math.max(contentFrom, contentTo));
        blocks.push({
          id: `math-${mathCount}`,
          kind: "math",
          label: "数学公式",
          summary: summarizeMath(body),
          line: lineIndex + 1,
          from: currentLine.from,
          to: lineRanges[closeIdx]!.to,
          contentFrom,
          contentTo: Math.max(contentFrom, contentTo),
          body
        });
        mathCount += 1;
        lineIndex = closeIdx + 1;
        continue;
      }
      // 遵循 CommonMark 规范：未闭合的多行 $$ 数学公式块吞并至文末，不得误解析其内部内容
      break;
    }

    lineIndex += 1;
  }

  return blocks;
}

/**
 * 将解析得到的可编辑块列表映射为通用块导航器所需条目。
 */
export function toEditorFenceBlockItems(
  blocks: readonly ParsedEditableBlock[]
): EditorFenceBlockItem[] {
  return blocks.map((block) => ({
    id: block.id,
    kind: block.kind,
    lineNumber: block.line,
    label: block.label,
    summary: block.summary
  }));
}

/**
 * 统计当前 Markdown 文档字符、行数与词数指标，供编辑区底栏实时呈现。
 */
export function computeMarkdownStats(
  markdown: string
): MarkdownDocumentStats {
  if (!markdown) {
    return {
      characters: 0,
      nonWhitespaceCharacters: 0,
      lines: 1,
      words: 0
    };
  }
  const lines = markdown.split(/\r?\n/u).length;
  const nonWhitespaceCharacters = markdown.replace(/\s+/gu, "").length;
  const cjkMatches = markdown.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const latinMatches = markdown
    .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, " ")
    .match(/[A-Za-z0-9_]+/gu);

  return {
    characters: markdown.length,
    nonWhitespaceCharacters,
    lines,
    words: (cjkMatches?.length ?? 0) + (latinMatches?.length ?? 0)
  };
}
