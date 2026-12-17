/**
 * 文档链接安全分类与 PDF 本地链接编解码工具。
 * 阻断 `javascript:` / `vbscript:` / `data:` 链接，并支持将安全本地路径编码为分页打印兼容链接。
 */
export type DocumentLinkKind =
  | "anchor"
  | "network"
  | "protocol"
  | "local"
  | "unsafe"
  | "invalid";

export interface ClassifiedDocumentLink {
  kind: DocumentLinkKind;
  href: string;
  normalizedHref: string;
  scheme?: string;
}

const schemePattern = /^([a-z][a-z\d+.-]*):/iu;
const windowsAbsolutePathPattern = /^[a-z]:[\\/]/iu;
const windowsUncPathPattern = /^\\\\[^\\]/u;
const unsafeSchemePattern = /^(?:data|javascript|vbscript)$/u;
const controlCharacterPattern = /[\u0000-\u001f\u007f]/u;
const pdfLocalLinkOrigin = "https://markdown-document.local.invalid";
const legacyPdfLocalLinkOrigin = "https://morphdoc.local.invalid";
const pdfLocalLinkPath = "/document-link";

function result(
  kind: DocumentLinkKind,
  href: string,
  normalizedHref = href,
  scheme?: string
): ClassifiedDocumentLink {
  return {
    kind,
    href,
    normalizedHref,
    ...(scheme ? { scheme } : {})
  };
}

/** 对文档中的超链接进行安全分类与归一化 */
export function classifyDocumentLink(
  rawHref: string
): ClassifiedDocumentLink {
  const href = rawHref.trim();
  if (!href || controlCharacterPattern.test(href)) {
    return result("invalid", href);
  }

  if (href.startsWith("#")) {
    return result("anchor", href);
  }

  if (
    windowsAbsolutePathPattern.test(href) ||
    windowsUncPathPattern.test(href)
  ) {
    return result("local", href);
  }

  if (href.startsWith("//")) {
    return result("network", href, `https:${href}`, "https");
  }

  const schemeMatch = schemePattern.exec(href);
  if (!schemeMatch) {
    return result("local", href);
  }

  const scheme = schemeMatch[1]?.toLowerCase() ?? "";
  if (unsafeSchemePattern.test(scheme)) {
    return result("unsafe", href, href, scheme);
  }

  if (scheme === "http" || scheme === "https") {
    try {
      const url = new URL(href);
      if (!url.hostname) {
        return result("invalid", href, href, scheme);
      }
      return result("network", href, href, scheme);
    } catch {
      return result("invalid", href, href, scheme);
    }
  }

  if (scheme === "file") {
    return result("local", href, href, scheme);
  }

  return result("protocol", href, href, scheme);
}

/** 判断链接是否属于可安全放行的文档链接 */
export function isSafeDocumentLink(rawHref: string): boolean {
  const { kind } = classifyDocumentLink(rawHref);
  return kind !== "unsafe" && kind !== "invalid";
}

/** 将本地相对或 file 链接编码为 PDF 保留占位地址 */
export function encodeLocalDocumentLinkForPdf(rawHref: string): string | undefined {
  const link = classifyDocumentLink(rawHref);
  if (link.kind !== "local") {
    return undefined;
  }
  const encoded = new URL(pdfLocalLinkPath, pdfLocalLinkOrigin);
  encoded.searchParams.set("href", link.href);
  return encoded.href;
}

/** 从 PDF 占位地址还原原始本地链接 */
export function decodeLocalDocumentLinkFromPdf(rawHref: string): string | undefined {
  let encoded: URL;
  try {
    encoded = new URL(rawHref);
  } catch {
    return undefined;
  }
  if (
    (encoded.origin !== pdfLocalLinkOrigin &&
      encoded.origin !== legacyPdfLocalLinkOrigin) ||
    encoded.pathname !== pdfLocalLinkPath
  ) {
    return undefined;
  }
  const href = encoded.searchParams.get("href");
  if (!href || classifyDocumentLink(href).kind !== "local") {
    return undefined;
  }
  return href;
}
