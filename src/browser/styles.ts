/**
 * 浏览器端通用基础排版样式、代码高亮样式、图表打印润色样式与预览媒体转换工具。
 */

const printMediaPattern =
  /@media(\s+)(only\s+)?print(?=\s*(?:\{|and\b|,))/gi;

/** 将 `@media print` 规则转换为 `@media screen`，用于同源分页网页预览 */
export function enablePrintMediaForPreview(css: string): string {
  return css.replace(
    printMediaPattern,
    (_match, whitespace: string, qualifier: string | undefined) =>
      `@media${whitespace}${qualifier ?? ""}screen`
  );
}

/**
 * 内嵌 HTML 归一化、徽章行、Scoped Block 与打印降级基底样式（与 `@tidaltolabs/markdown-html/styles.css` 同源）。
 * 规则零 `!important`，并内置 KaTeX SVG 防塌陷修正。
 */
export const SHARED_HTML_BASE_CSS = `
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [data-align="left"] { text-align: left; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [data-align="center"] { text-align: center; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [data-align="right"] { text-align: right; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [data-align="justify"] { text-align: justify; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="center"] { text-align: center; text-indent: 0; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="left"] { text-align: left; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="right"] { text-align: right; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="justify"] { text-align: justify; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) div[align="center"] > :is(h1, h2, h3, h4, h5, h6, p) { text-align: center; text-indent: 0; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) div[align="center"] > img,
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) p[align="center"] > img { margin-inline: auto; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [valign="top"] { vertical-align: top; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [valign="middle"] { vertical-align: middle; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [valign="bottom"] { vertical-align: bottom; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-badge-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-block: 10px; break-inside: avoid; page-break-inside: avoid; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-badge-row[align="center"],
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="center"] .md-html-badge-row { justify-content: center; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-badge-row a { display: inline-flex; align-items: center; text-decoration: none; border-bottom: none; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) img[data-md-inline-media="badge"],
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-badge-row img { display: inline-block; width: auto; max-width: 100%; height: auto; max-height: 36px; margin: 0; vertical-align: middle; border: 0; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-block { box-sizing: border-box; max-width: 100%; margin-block: 1em; overflow-x: auto; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-block :is(strong, b, em, i, p, h1, h2, h3, h4, h5, h6, small, sub, sup) { color: inherit; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-block img { max-width: 100%; height: auto; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) [align="center"] > p > a { display: inline-block; max-width: 100%; overflow-wrap: anywhere; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) details { margin-block: 0.9em; padding: 0.65em 0.95em; border: 1px solid rgba(100, 116, 139, 0.28); border-radius: 6px; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) details > summary { cursor: pointer; font-weight: 600; line-height: 1.5; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) details[open] > summary { margin-bottom: 0.65em; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) a:not([href]) { color: inherit; text-decoration: none; border-bottom: none; cursor: text; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) kbd { display: inline-block; padding: 0.1em 0.42em; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.85em; line-height: 1.3; color: #24292f; background-color: #f6f8fa; border: 1px solid rgba(175, 184, 193, 0.45); border-bottom-width: 2px; border-radius: 4px; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) mark { padding: 0.05em 0.25em; color: inherit; background-color: rgba(254, 240, 138, 0.65); border-radius: 3px; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-media-fallback { display: flex; flex-direction: column; align-items: center; gap: 8px; margin-block: 1em; padding: 12px; border: 1px dashed rgba(100, 116, 139, 0.45); border-radius: 6px; background-color: rgba(241, 245, 249, 0.55); text-align: center; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-media-fallback__poster { max-width: 100%; max-height: 360px; border-radius: 4px; }
:is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-media-fallback > figcaption { font-size: 0.875em; color: #475569; }
@media print {
  :is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-block,
  :is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) .md-html-media-fallback { overflow: visible; break-inside: avoid; page-break-inside: avoid; }
  :is(#write, [data-md-html-root], [data-paging-document], [data-id="write"]) details { break-inside: auto; page-break-inside: auto; }
  #write details > summary, [data-md-html-root] details > summary, [data-paging-document] details > summary, [data-id="write"] details > summary { break-after: avoid; page-break-after: avoid; }
}
`.trim();

export const documentBaseCss = `
:root {
  color-scheme: light;
  background: transparent;
}

* {
  box-sizing: border-box;
}

html,
body {
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  background: transparent;
}

img,
svg {
  max-width: 100%;
}

.katex svg {
  max-width: none;
  height: inherit;
}

#write pre.md-fences,
#write .md-code-pagination-chunk {
  min-width: 0;
  max-width: 100%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}

#write pre.md-fences > code,
#write .md-code-pagination-chunk > code {
  display: block;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  padding-left: 8px;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  font-size: inherit;
  font-weight: inherit;
  line-height: inherit;
  white-space: inherit;
  overflow-wrap: inherit;
  word-break: inherit;
}

.md-document-image-block {
  break-inside: avoid;
  page-break-inside: avoid;
  text-align: center;
}

.md-document-image-block > .md-document-image {
  display: block;
  margin-inline: auto;
}

.md-document-image-caption {
  margin-top: 0.55em;
  color: #64748b;
  font-size: 0.875em;
  line-height: 1.5;
  text-align: center;
}

#write table {
  width: 100%;
  table-layout: auto;
}

#write table[data-stabilized-columns="true"] {
  table-layout: fixed !important;
}

#write th,
#write td {
  overflow-wrap: anywhere;
  word-break: break-word;
}

#write th code,
#write td code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.mermaid {
  display: flex;
  justify-content: center;
  margin: 1.5em 0;
  overflow: visible;
}

.mermaid-error {
  display: block;
  padding: 0.85em 1em;
  border: 1px solid #dc2626;
  color: #991b1b;
  background: #fef2f2;
  white-space: pre-wrap;
}

.md-echarts {
  break-inside: avoid;
  page-break-inside: avoid;
}

${SHARED_HTML_BASE_CSS}
`;

export const documentInteractionCss = `
:where(#write a[href]) {
  color: var(--md-link-color, var(--md-accent, #0969da));
  text-decoration-line: underline;
  text-decoration-thickness: 0.08em;
  text-underline-offset: 0.16em;
  cursor: pointer;
}

:where(#write a[href]:hover) {
  color: var(--md-link-hover-color, #0550ae);
}

:where(#write a[href]:focus-visible) {
  border-radius: 2px;
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
`;

export const SHARED_HIGHLIGHT_CSS = `
pre code.hljs{display:block;overflow-x:auto;padding:1em}
code.hljs{padding:3px 5px}
.hljs{color:#24292e;background:#fff}
.hljs-doctag,.hljs-keyword,.hljs-meta .hljs-keyword,.hljs-template-tag,.hljs-template-variable,.hljs-type,.hljs-variable.language_{color:#d73a49}
.hljs-title,.hljs-title.class_,.hljs-title.class_.inherited__,.hljs-title.function_{color:#6f42c1}
.hljs-attr,.hljs-attribute,.hljs-literal,.hljs-meta,.hljs-number,.hljs-operator,.hljs-variable,.hljs-selector-attr,.hljs-selector-class,.hljs-selector-id{color:#005cc5}
.hljs-regexp,.hljs-string,.hljs-meta .hljs-string{color:#032f62}
.hljs-built_in,.hljs-symbol{color:#e36209}
.hljs-comment,.hljs-code,.hljs-formula{color:#6a737d}
.hljs-name,.hljs-quote,.hljs-selector-tag,.hljs-selector-pseudo{color:#22863a}
.hljs-subst{color:#24292e}
.hljs-section{color:#005cc5;font-weight:bold}
.hljs-bullet{color:#735c0f}
.hljs-emphasis{color:#24292e;font-style:italic}
.hljs-strong{color:#24292e;font-weight:bold}
.hljs-addition{color:#22863a;background-color:#f0fff4}
.hljs-deletion{color:#b31d28;background-color:#ffeef0}
`.trim();

export const DIAGRAM_PRINT_POLISH_CSS = `
.md-echarts,
.mermaid {
  box-sizing: border-box !important;
  width: 100% !important;
  max-width: 100% !important;
  height: auto !important;
  margin: 12px 0 !important;
  break-inside: avoid;
  page-break-inside: avoid;
}
.mermaid:not(.mermaid-error) {
  padding: 12px 14px !important;
  border: 1px solid rgba(203, 213, 225, 0.85) !important;
  border-radius: 10px !important;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.98) 0%, rgba(255, 255, 255, 0.92) 55%, rgba(239, 246, 255, 0.65) 100%) !important;
}
.md-echarts-host {
  width: 100% !important;
  min-width: 0 !important;
}
.md-echarts-svg-image,
.mermaid svg,
.mermaid-svg-image {
  display: block !important;
  max-width: 100% !important;
  height: auto !important;
  margin: 0 auto !important;
}
`.trim();

/** 连续滚动预览模式下的容器几何与离屏渲染舞台样式 */
export const continuousDocumentGeometryCss = `
html,
body,
#preview-root {
  height: auto !important;
  min-height: 0 !important;
  overflow: hidden !important;
  background: transparent !important;
}

#preview-root {
  padding: 34px 0;
}

#write {
  width: 100% !important;
  max-width: none !important;
  height: auto !important;
  min-height: 0 !important;
  margin: 0 !important;
  padding: 16mm !important;
  background: #fff;
  box-shadow: 0 3px 16px rgb(34 43 38 / 16%);
}

#write[data-continuous-render-stage="true"] {
  position: fixed !important;
  inset: 0 auto auto 0 !important;
  z-index: -1 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
`;
