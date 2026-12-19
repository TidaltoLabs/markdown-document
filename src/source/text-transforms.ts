/**
 * 纯文本 Markdown 编辑变换工具（零 CodeMirror / DOM / 框架依赖）。
 */

export interface MarkdownTextEdit {
  insert: string;
  selectionFrom: number;
  selectionTo: number;
}

export type MarkdownLinePrefix =
  | "quote"
  | "unordered-list"
  | "ordered-list"
  | "task-list";

const linePrefixPatterns: Record<MarkdownLinePrefix, RegExp> = {
  quote: /^>\s?/u,
  "unordered-list": /^[-*+]\s+/u,
  "ordered-list": /^\d+[.)]\s+/u,
  "task-list": /^[-*+]\s+\[[ xX]\]\s+/u
};

function mapNonBlankLines(
  text: string,
  mapper: (line: string, index: number) => string
): string {
  let contentLineIndex = 0;
  return text
    .split("\n")
    .map((line) => {
      if (!line.trim()) {
        return line;
      }
      const mapped = mapper(line, contentLineIndex);
      contentLineIndex += 1;
      return mapped;
    })
    .join("\n");
}

/**
 * 在选中文本前后包裹或解包行内标记（如 `**`、`*`、`` ` ``）。
 */
export function wrapMarkdownSelection(
  selectedText: string,
  prefix: string,
  suffix = prefix,
  placeholder = "文本"
): MarkdownTextEdit {
  if (
    selectedText.length >= prefix.length + suffix.length &&
    selectedText.startsWith(prefix) &&
    selectedText.endsWith(suffix)
  ) {
    const insert = selectedText.slice(prefix.length, selectedText.length - suffix.length);
    return {
      insert,
      selectionFrom: 0,
      selectionTo: insert.length
    };
  }
  const content = selectedText || placeholder;
  return {
    insert: `${prefix}${content}${suffix}`,
    selectionFrom: prefix.length,
    selectionTo: prefix.length + content.length
  };
}

/**
 * 切换多行文本的引用/无序列表/有序列表/任务列表前缀。
 */
export function toggleMarkdownLinePrefix(
  text: string,
  kind: MarkdownLinePrefix
): string {
  const pattern = linePrefixPatterns[kind];
  const nonBlankLines = text.split("\n").filter((line) => line.trim());
  const shouldRemove =
    nonBlankLines.length > 0 && nonBlankLines.every((line) => pattern.test(line));

  return mapNonBlankLines(text, (line, index) => {
    if (shouldRemove) {
      return line.replace(pattern, "");
    }
    if (kind === "quote") {
      return `> ${line.replace(linePrefixPatterns.quote, "")}`;
    }
    const stripped = line.replace(/^(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/u, "");
    if (kind === "ordered-list") {
      return `${index + 1}. ${stripped}`;
    }
    if (kind === "task-list") {
      return `- [ ] ${stripped}`;
    }
    return `- ${stripped}`;
  });
}

/**
 * 设置或清除指定行文本的 ATX 标题级别（`level = 0` 表示还原普通段落）。
 */
export function setMarkdownHeading(text: string, level: number): string {
  const prefix = level > 0 ? `${"#".repeat(level)} ` : "";
  return mapNonBlankLines(text, (line) => `${prefix}${line.replace(/^#{1,6}\s+/u, "")}`);
}

/**
 * 生成指定行列数的 GFM Markdown 表格草稿（1~10 列，2~10 行）。
 */
export function createMarkdownTable(columnCount: number, rowCount: number): MarkdownTextEdit {
  const columns = Math.trunc(columnCount);
  const rows = Math.trunc(rowCount);
  if (columns < 1 || columns > 10 || rows < 2 || rows > 10) {
    throw new RangeError("表格尺寸必须为 1～10 列、2～10 行");
  }
  const headerCells = Array.from({ length: columns }, (_, index) => `列 ${index + 1}`);
  const separatorCells = Array.from({ length: columns }, () => "---");
  const contentRow = `| ${Array.from({ length: columns }, () => "内容").join(" | ")} |`;
  const insert = [
    `| ${headerCells.join(" | ")} |`,
    `| ${separatorCells.join(" | ")} |`,
    ...Array.from({ length: rows - 1 }, () => contentRow)
  ].join("\n");
  return {
    insert,
    selectionFrom: 2,
    selectionTo: 5
  };
}

/**
 * 按上下文前后文本为块级 Markdown 片段自动补充空行分隔。
 */
export function formatMarkdownBlockInsertion(
  block: string,
  before = "",
  after = ""
): MarkdownTextEdit {
  const leading =
    !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trailing =
    !after || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insert = `${leading}${block}${trailing}`;
  return {
    insert,
    selectionFrom: leading.length,
    selectionTo: leading.length + block.length
  };
}

/**
 * 构造独立围栏代码块编辑；若已选中完整围栏块则还原为纯内容。
 */
export function createMarkdownCodeBlock(
  selectedText: string,
  context?: { before?: string; after?: string; lang?: string }
): MarkdownTextEdit {
  const fencedMatch = selectedText.match(/^```[^\n]*\n([\s\S]*?)\n```$/u);
  if (fencedMatch) {
    const unwrapped = fencedMatch[1] ?? "";
    return {
      insert: unwrapped,
      selectionFrom: 0,
      selectionTo: unwrapped.length
    };
  }
  const lang = context?.lang ?? "";
  const innerContent = selectedText || "代码";
  const fenced = `\`\`\`${lang}\n${innerContent}\n\`\`\``;
  const block = formatMarkdownBlockInsertion(fenced, context?.before ?? "", context?.after ?? "");
  const headerLen = 4 + lang.length;
  return {
    insert: block.insert,
    selectionFrom: block.selectionFrom + headerLen,
    selectionTo: block.selectionFrom + headerLen + innerContent.length
  };
}

/**
 * 构造 Markdown 链接编辑（若选中文本是 HTTP(S) URL 则自动置于目标位并选中描述占位符）。
 */
export function createMarkdownLink(selectedText: string): MarkdownTextEdit {
  const trimmed = selectedText.trim();
  if (/^https?:\/\/\S+$/iu.test(trimmed)) {
    const label = "链接描述";
    return {
      insert: `[${label}](${trimmed})`,
      selectionFrom: 1,
      selectionTo: 1 + label.length
    };
  }
  const label = selectedText || "链接文本";
  const urlPlaceholder = "https://example.com";
  return {
    insert: `[${label}](${urlPlaceholder})`,
    selectionFrom: label.length + 3,
    selectionTo: label.length + 3 + urlPlaceholder.length
  };
}

/**
 * 构造 Markdown 图片引用编辑。
 */
export function createMarkdownImage(selectedText: string): MarkdownTextEdit {
  const alt = selectedText || "图片描述";
  const urlPlaceholder = "./assets/image.png";
  return {
    insert: `![${alt}](${urlPlaceholder})`,
    selectionFrom: alt.length + 4,
    selectionTo: alt.length + 4 + urlPlaceholder.length
  };
}
