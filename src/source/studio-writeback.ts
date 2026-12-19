import type { EditableBlockKind, ParsedEditableBlock } from "./markdown-fences.js";

/** 可视化工作室提交应用后的结构化结果 */
export interface VisualStudioApplyResult {
  kind: EditableBlockKind;
  code: string;
  mathMode?: "block" | "inline" | undefined;
}

/** 工作室应用后生成的源码写回文本编辑范围 */
export interface StudioWritebackEdit {
  from: number;
  to: number;
  insert: string;
  isExisting: boolean;
}

/**
 * 将工作室提交的结构化结果格式化为标准 Markdown 块文本。
 *
 * @param result 工作室点击「应用」产出的结果
 * @returns 对应 Markdown 片段（空 Front Matter 返回空字符串）
 */
export function formatStudioApplySnippet(
  result: VisualStudioApplyResult
): string {
  const trimmedEnd = result.code.trimEnd();
  switch (result.kind) {
    case "front-matter": {
      const inner = result.code.trim();
      return inner ? `---\n${inner}\n---` : "";
    }
    case "mermaid":
      return ["```mermaid", trimmedEnd, "```"].join("\n");
    case "echarts":
      return ["```echarts", trimmedEnd, "```"].join("\n");
    case "math": {
      const formula = result.code.trim();
      if (result.mathMode === "inline") {
        return `$${formula.replace(/\r?\n/gu, " ").trim()}$`;
      }
      return ["$$", trimmedEnd, "$$"].join("\n");
    }
  }
}

/**
 * 根据编辑器当前光标字符偏移查找所在的可编辑块；
 * 若指定 `preferredKind`，仅匹配同类型块（`front-matter` 始终命中顶部 Front Matter）。
 */
export function findEditableBlockAtOffset(
  blocks: readonly ParsedEditableBlock[],
  offset: number,
  preferredKind?: EditableBlockKind
): ParsedEditableBlock | undefined {
  if (preferredKind === "front-matter") {
    return blocks.find((block) => block.kind === "front-matter");
  }
  return blocks.find((block) => {
    if (preferredKind && block.kind !== preferredKind) {
      return false;
    }
    return offset >= block.from && offset <= block.to;
  });
}

/**
 * 计算工作室结果写回 Markdown 源码的精确 `[from, to]` 区间与替换文本（单一事实源，保留 Undo 栈）。
 *
 * @param markdown 完整 Markdown 原文
 * @param result 工作室提交结果
 * @param targetBlock 命中待更新的既有块；新建插入时传 `null`
 * @param selection 当前光标选区
 * @returns 供 CodeMirror `replaceRange` 消费的精准编辑对象
 */
export function resolveStudioWritebackEdit(
  markdown: string,
  result: VisualStudioApplyResult,
  targetBlock: ParsedEditableBlock | null,
  selection: { from: number; to: number }
): StudioWritebackEdit {
  const snippet = formatStudioApplySnippet(result);

  if (result.kind === "front-matter") {
    if (targetBlock && targetBlock.kind === "front-matter") {
      if (!snippet) {
        // 移除整块 Front Matter 时连同紧跟的分隔空行一并清除，避免文档顶部留空白
        let deleteEnd = targetBlock.to;
        const after = markdown.slice(targetBlock.to);
        const trailingNewlines = after.match(/^(?:\r?\n){1,2}/u);
        if (trailingNewlines) {
          deleteEnd += trailingNewlines[0].length;
        }
        return {
          from: targetBlock.from,
          to: deleteEnd,
          insert: "",
          isExisting: true
        };
      }
      return {
        from: targetBlock.from,
        to: targetBlock.to,
        insert: snippet,
        isExisting: true
      };
    }

    if (!snippet) {
      return { from: 0, to: 0, insert: "", isExisting: false };
    }
    const bomOffset = markdown.startsWith("\uFEFF") ? 1 : 0;
    const body = markdown.slice(bomOffset);
    const separator = !body
      ? ""
      : body.startsWith("\r\n") || body.startsWith("\n")
        ? "\n"
        : "\n\n";
    return {
      from: bomOffset,
      to: bomOffset,
      insert: `${snippet}${separator}`,
      isExisting: false
    };
  }

  if (targetBlock && targetBlock.kind === result.kind) {
    return {
      from: targetBlock.from,
      to: targetBlock.to,
      insert: snippet,
      isExisting: true
    };
  }

  const from = Math.max(0, Math.min(markdown.length, selection.from));
  const to = Math.max(from, Math.min(markdown.length, selection.to));

  if (result.kind === "math" && result.mathMode === "inline") {
    return {
      from,
      to,
      insert: snippet,
      isExisting: false
    };
  }

  const before = markdown.slice(0, from);
  const after = markdown.slice(to);
  const leading =
    !before || /(?:\r?\n){2}$/u.test(before)
      ? ""
      : before.endsWith("\n") || before.endsWith("\r")
        ? "\n"
        : "\n\n";
  const trailing =
    !after || /^(?:\r?\n){2}/u.test(after)
      ? ""
      : after.startsWith("\r\n") || after.startsWith("\n")
        ? "\n"
        : "\n\n";

  return {
    from,
    to,
    insert: `${leading}${snippet}${trailing}`,
    isExisting: false
  };
}
