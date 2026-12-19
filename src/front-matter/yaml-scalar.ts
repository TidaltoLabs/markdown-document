/**
 * 工作室唯一的 YAML 标量转义 / 反转义与逗号列表解析工具：
 * 供 Front Matter 与 ECharts YAML 双向解析/序列化共享，消除复制代码与转义不对称。
 */

const YAML_RESERVED_SCALAR_RE =
  /^(?:true|false|yes|no|on|off|null|~|0\d+|[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)$/iu;

/**
 * 将带引号或不带引号的 YAML 标量还原为纯文本（对称处理反斜杠、换行、引号与单引号 `''`）。
 */
export function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1);
    return inner.replace(
      /\\(\\|"|n|r|t)/gu,
      (_match, esc: string) => {
        if (esc === "\\") return "\\";
        if (esc === '"') return '"';
        if (esc === "n") return "\n";
        if (esc === "r") return "\r";
        if (esc === "t") return "\t";
        return esc;
      }
    );
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/gu, "'");
  }
  return trimmed;
}

/**
 * 将纯文本格式化为合法的单行 YAML 标量（必要时安全加双引号并转义反斜杠与换行）。
 */
export function formatYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return '""';
  }
  const needsQuote =
    /[:#\n\r\t"{}[\],&*!|>'%@`\\]/u.test(trimmed) ||
    /^\s|\s$/u.test(value) ||
    /^[-?]\s/u.test(trimmed) ||
    trimmed === "-" ||
    trimmed === "?" ||
    YAML_RESERVED_SCALAR_RE.test(trimmed);

  if (needsQuote) {
    const escaped = trimmed
      .replace(/\\/gu, "\\\\")
      .replace(/"/gu, '\\"')
      .replace(/\r/gu, "\\r")
      .replace(/\n/gu, "\\n")
      .replace(/\t/gu, "\\t");
    return `"${escaped}"`;
  }
  return trimmed;
}

/** 将中文或英文逗号、分号分隔的标签文本拆为有序数组 */
export function splitCommaOrList(value: string): string[] {
  return value
    .split(/[，,;；]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** 获取单行前导空格数 */
export function lineIndent(line: string): number {
  return line.length - line.trimStart().length;
}
