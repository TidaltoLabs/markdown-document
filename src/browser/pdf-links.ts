/**
 * 分页打印前重写本地链接为占位 HTTPS 链接，保证 PDF 输出保留安全内部/本地链接元数据。
 */
import { encodeLocalDocumentLinkForPdf } from "../config/index.js";

export function preparePdfDocumentLinks(root: ParentNode): number {
  let rewritten = 0;
  for (const link of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = link.getAttribute("href");
    if (!href) {
      continue;
    }
    const encoded = encodeLocalDocumentLinkForPdf(href);
    if (!encoded) {
      continue;
    }
    link.setAttribute("href", encoded);
    rewritten += 1;
  }
  return rewritten;
}
