/**
 * 独立分页预览 HTML 打包与图片安全清理工具。
 * 生成零外部请求、受严格 CSP 保护且可离线在浏览器/iframe 中保真查看的 HTML 文档。
 */

function escapeHtmlText(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 清理 DOM 中非内联 `data:image/` 的图片元素，防止预览 HTML 触发外网请求 */
export function sanitizePreviewImages(root: ParentNode): number {
  let removed = 0;
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const src = (img.getAttribute("src") ?? "").trim().toLowerCase();
    if (!src.startsWith("data:image/")) {
      img.remove();
      removed += 1;
    }
  }
  return removed;
}

/** 将分页后的 `#paging-output` 节点与样式标签封装为独立可移植的预览 HTML 文档 */
export function collectStandalonePreviewHtml(
  outputRoot: HTMLElement,
  title: string,
  language = "zh-CN"
): string {
  sanitizePreviewImages(outputRoot);
  const doc = outputRoot.ownerDocument;
  const styleTags = Array.from(doc.head.querySelectorAll("style"))
    .map((styleEl) => `<style>${styleEl.textContent ?? ""}</style>`)
    .join("\n");

  const previewViewportStyle = [
    "<style data-morphdoc-preview-viewport>",
    "  html, body {",
    "    width: 100% !important;",
    "    height: auto !important;",
    "    min-height: 100% !important;",
    "    margin: 0 !important;",
    "    padding: 0 !important;",
    "    overflow-x: auto !important;",
    "    overflow-y: auto !important;",
    "    background: #e2e8f0 !important;",
    "  }",
    "  [data-paging-output=\"true\"] {",
    "    box-sizing: border-box !important;",
    "    width: max-content !important;",
    "    min-width: 100% !important;",
    "    margin: 0 auto !important;",
    "    padding: 20px 24px 28px !important;",
    "  }",
    "  [data-paging-output=\"true\"] .pagedjs_pages {",
    "    display: flex !important;",
    "    flex-direction: column !important;",
    "    align-items: center !important;",
    "    gap: 18px !important;",
    "    margin: 0 auto !important;",
    "  }",
    "  [data-paging-output=\"true\"] .pagedjs_page {",
    "    flex-shrink: 0;",
    "    background: #ffffff !important;",
    "    box-shadow: 0 10px 28px -8px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(148, 163, 184, 0.35);",
    "  }",
    "</style>"
  ].join("\n");

  return [
    "<!DOCTYPE html>",
    `<html lang="${escapeHtmlText(language)}">`,
    "<head>",
    '  <meta charset="UTF-8" />',
    '  <meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:;" />',
    `  <title>${escapeHtmlText(title)}</title>`,
    styleTags,
    previewViewportStyle,
    "</head>",
    "<body>",
    `  <div data-paging-output="true">${outputRoot.innerHTML}</div>`,
    "</body>",
    "</html>"
  ].join("\n");
}
