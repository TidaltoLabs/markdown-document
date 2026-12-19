/**
 * 受控图片资源解析与防 SSRF 预抓取模块（Node 运行时）：
 * - 支持内联 `data:image/*` 与请求附带 base64 `resources[]` 素材（魔数、体积、数量、路径穿越校验）；
 * - 远程 `http(s)` 默认禁用，按需开启后执行 URL 前缀白名单、IPv4/IPv6/6to4/NAT64 私网阻断、
 *   DNS 重绑定防护、重定向限制与 SVG 脚本/外链清洗；
 * - 可选受控本地磁盘目录 `localRoot`（默认关闭；供桌面离线端显式开启，严格 `realpath` 防符号链接越界）；
 * - 全部校验通过的图片转为 `data:` URI 返回，确保渲染器本身完全断网运行。
 */
import { lookup } from "node:dns/promises";
import { readFile, realpath, stat } from "node:fs/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { extractMarkdownImageSources } from "../renderer/render-markdown.js";

export const MAXIMUM_IMAGE_COUNT = 50;
export const MAXIMUM_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAXIMUM_TOTAL_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAXIMUM_REMOTE_REDIRECTS = 3;

const DEFAULT_FAILED_IMAGE_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="120" viewBox="0 0 640 120"><rect width="640" height="120" fill="#f8fafc"/><rect x="1" y="1" width="638" height="118" fill="none" stroke="#cbd5e1"/><text x="320" y="67" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#64748b">图片未加载或超出访问策略</text></svg>'
).toString("base64")}`;

export type RemoteImageAllowlist = "*" | readonly string[];

export interface UploadedImageResource {
  path: string;
  contentType?: string | undefined;
  data: string;
}

export interface LoadedImage {
  content: Buffer;
  contentType: string;
}

export interface RemoteImagePolicy {
  enabled: boolean;
  allowlist: RemoteImageAllowlist;
  allowPrivateIp: boolean;
  timeoutMs: number;
  /** 是否放行 RFC 2544 基准网段 `198.18.0.0/15`（默认 `false` 严守 SSRF 防线；桌面端可显式开启兼容代理 Fake-IP） */
  allowProxyBenchmarkRange?: boolean | undefined;
}

export interface ResolveImagesOptions {
  /** 单次调用取消信号 */
  signal?: AbortSignal | undefined;
  /** 按次覆写受控本地图片根目录（单实例跨文档切换时保留 `remoteCache`） */
  localRoot?: string | undefined;
  /** 是否允许读取 `file://`、绝对路径与 `../` 越界相对路径（默认 `false`；仅桌面离线端显式开启） */
  allowUnrestrictedLocalFiles?: boolean | undefined;
  /** 可选自定义本地图片加载端口（仍会统一经过大小、魔数与 SVG 安全审查） */
  localLoader?:
    | ((
        source: string,
        ctx: { localRoot?: string | undefined; signal?: AbortSignal | undefined }
      ) => Promise<LoadedImage>)
    | undefined;
}

export interface ImageResolutionResult {
  sources: ReadonlyMap<string, string>;
  warnings: string[];
}

export interface SafeImageResolverOptions {
  /** 远程图片抓取策略（缺省禁用远程抓取） */
  policy?: Partial<RemoteImagePolicy> | undefined;
  /** 可选自定义远程抓取实现（测试注入或自定义代理） */
  remoteLoader?:
    | ((url: string, policy: RemoteImagePolicy, signal?: AbortSignal) => Promise<LoadedImage>)
    | undefined;
  /** 可选自定义 DNS 查询实现 */
  dnsLookup?: typeof lookup | undefined;
  /** 可选受控本地图片根目录（服务端默认不传即严禁读盘；桌面离线端可传入文档所在目录） */
  localRoot?: string | undefined;
  /** 可选失败占位图 data URI */
  failedImageDataUrl?: string | undefined;
  /** 可选 HTTP User-Agent 头 */
  userAgent?: string | undefined;
}

const ALLOWED_INLINE_DATA_IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/svg+xml"
]);

/** 去除 URL 主机名中的 IPv6 方括号与可选 Zone ID（如 `[::1]`、`[fe80::1%eth0]`） */
export function stripIpHostFormatting(host: string): string {
  const trimmed = host.trim();
  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  const zoneIndex = unbracketed.indexOf("%");
  return zoneIndex >= 0 ? unbracketed.slice(0, zoneIndex) : unbracketed;
}

/** 解析 IPv6 地址为 8 个 16-bit 整数分组（支持 `::` 压缩与内嵌 IPv4 尾段） */
export function parseIpv6Groups(address: string): number[] | null {
  const clean = stripIpHostFormatting(address).toLowerCase();
  if (!clean || isIP(clean) !== 6) {
    return null;
  }

  let working = clean;
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const ipv4Tail = working.slice(lastColon + 1);
    const octets = ipv4Tail.split(".").map(Number);
    if (
      octets.length !== 4 ||
      octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
    ) {
      return null;
    }
    const gHigh = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
    const gLow = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
    working = `${working.slice(0, lastColon)}:${gHigh}:${gLow}`;
  }

  const parts = working.split("::");
  if (parts.length > 2) {
    return null;
  }

  const head = parts[0] ? parts[0].split(":").filter((s) => s.length > 0) : [];
  const tail = parts[1] ? parts[1].split(":").filter((s) => s.length > 0) : [];
  const totalProvided = head.length + tail.length;
  if (
    (parts.length === 1 && totalProvided !== 8) ||
    (parts.length === 2 && totalProvided > 8)
  ) {
    return null;
  }

  const missing = parts.length === 2 ? 8 - totalProvided : 0;
  const hexGroups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (hexGroups.length !== 8) {
    return null;
  }

  const groups: number[] = [];
  for (const hex of hexGroups) {
    if (!/^[0-9a-f]{1,4}$/u.test(hex)) {
      return null;
    }
    groups.push(Number.parseInt(hex, 16));
  }
  return groups;
}

function decodeHtmlEntitiesOnce(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/giu, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);?/gu, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

/** 严格审查 SVG 文本是否包含脚本、嵌入式文档、实体绕过、SMIL 动态属性或外部资源拉取 */
export function assertSafeSvgMarkup(svg: string): void {
  const decoded = decodeHtmlEntitiesOnce(svg).replace(/\/\*[\s\S]*?\*\//gu, "");
  const normalizedCss = decoded.replace(/\\([0-9a-f]{1,6})\s?/giu, (_m, hex: string) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
  const unsafePattern =
    /<!\s*(?:DOCTYPE|ENTITY)\b|<\s*(?:[a-z0-9_-]+:)?(?:script|foreignObject|iframe|object|embed|applet|meta|base|animate|animateTransform|set)\b|\son\w+\s*=|(?:xlink:)?href\s*=\s*(?:["']?\s*(?:javascript:|vbscript:|file:|ftp:|data:text\/html|data:image\/svg\+xml|https?:|\/\/))|\bsrc\s*=\s*(?:["']?\s*(?:javascript:|vbscript:|file:|ftp:|data:text\/html|data:image\/svg\+xml|https?:|\/\/))|@import\b|url\(\s*["']?\s*(?:https?:|\/\/|javascript:|vbscript:|file:|ftp:)|expression\s*\(/iu;
  if (unsafePattern.test(svg) || unsafePattern.test(decoded) || unsafePattern.test(normalizedCss)) {
    throw new Error("SVG 包含不安全的脚本、实体声明、交互事件或外部资源引用");
  }
}

/** 判断 IPv4 地址是否属于私网、回环、保留或链路本地段 */
export function isPrivateIpv4(address: string, allowProxyBenchmarkRange = false): boolean {
  const parts = address.split(".").map(Number);
  const [first, second, third] = parts;
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255) ||
    first === undefined ||
    second === undefined ||
    third === undefined
  ) {
    return true;
  }
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && (third === 0 || third === 2)) ||
    (first === 192 && second === 168) ||
    (!allowProxyBenchmarkRange && first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

/** 判断 IPv4 / IPv6 地址是否属于非公网地址（含方括号、Zone ID 与 IPv4-mapped/NAT64/6to4） */
export function isPrivateIpAddress(address: string, allowProxyBenchmarkRange = false): boolean {
  const normalized = stripIpHostFormatting(address).toLowerCase();
  if (isIP(normalized) === 4) {
    return isPrivateIpv4(normalized, allowProxyBenchmarkRange);
  }
  const groups = parseIpv6Groups(normalized);
  if (!groups) {
    return true;
  }

  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;

  // 未指定地址 :: 与本地回环 ::1
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) {
    return true;
  }
  // Unique Local (fc00::/7)、Link-Local (fe80::/10)、已废弃 Site-Local (fec0::/10)、Multicast (ff00::/8)
  if (
    (g0 & 0xfe00) === 0xfc00 ||
    (g0 & 0xffc0) === 0xfe80 ||
    (g0 & 0xffc0) === 0xfec0 ||
    (g0 & 0xff00) === 0xff00
  ) {
    return true;
  }
  // Discard-Only (0100::/64)、Teredo (2001:0000::/32)、Documentation (2001:db8::/32)
  if (
    (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) ||
    (g0 === 0x2001 && (g1 === 0x0000 || g1 === 0x0db8))
  ) {
    return true;
  }

  const ipv4FromTail = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
  // IPv4-mapped (::ffff:0:0/96)、IPv4-compatible (::/96) 与 IPv4-translated (::ffff:0:0:0/96)
  if (
    (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) ||
    (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0)
  ) {
    return isPrivateIpv4(ipv4FromTail, allowProxyBenchmarkRange);
  }
  // NAT64 (64:ff9b::/96) 与本地使用 NAT64 (64:ff9b:1::/48)
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) {
    return true;
  }
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateIpv4(ipv4FromTail, allowProxyBenchmarkRange);
  }
  // 6to4 (2002::/16)
  if (g0 === 0x2002) {
    const ipv4From6to4 = `${(g1 >> 8) & 0xff}.${g1 & 0xff}.${(g2 >> 8) & 0xff}.${g2 & 0xff}`;
    return isPrivateIpv4(ipv4From6to4, allowProxyBenchmarkRange);
  }

  return false;
}

/** 校验远程 URL 是否满足白名单策略（origin 精确匹配 + 路径边界校验） */
export function isRemoteImageUrlAllowed(
  rawUrl: string,
  policy: Pick<RemoteImagePolicy, "enabled" | "allowlist">
): boolean {
  if (!policy.enabled) {
    return false;
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return false;
  }

  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return false;
  }
  if (target.username || target.password) {
    return false;
  }

  if (policy.allowlist === "*") {
    return true;
  }
  if (policy.allowlist.length === 0) {
    return false;
  }

  for (const rawPrefix of policy.allowlist) {
    let prefix: URL;
    try {
      prefix = new URL(rawPrefix);
    } catch {
      continue;
    }

    if (target.origin !== prefix.origin) {
      continue;
    }

    const prefixPath = prefix.pathname;
    if (prefixPath === "/" && !rawPrefix.slice(prefix.origin.length).startsWith("/")) {
      return true;
    }
    if (prefixPath.endsWith("/")) {
      if (target.pathname.startsWith(prefixPath)) {
        return true;
      }
      continue;
    }
    if (target.pathname === prefixPath || target.pathname.startsWith(`${prefixPath}/`)) {
      return true;
    }
  }

  return false;
}

/** 校验图片二进制魔数并审查 SVG 安全 */
export function detectImageContentType(content: Buffer): string {
  if (
    content.length >= 8 &&
    content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (content.length >= 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) {
    return "image/jpeg";
  }
  const prefix = content.subarray(0, 12).toString("ascii");
  if (prefix.startsWith("GIF87a") || prefix.startsWith("GIF89a")) {
    return "image/gif";
  }
  if (prefix.startsWith("RIFF") && prefix.endsWith("WEBP")) {
    return "image/webp";
  }
  if (
    content.length >= 12 &&
    content.subarray(4, 12).toString("ascii").startsWith("ftyp") &&
    /(?:avif|avis)/u.test(content.subarray(8, 32).toString("ascii"))
  ) {
    return "image/avif";
  }
  const textPrefix = content
    .subarray(0, Math.min(content.length, 4096))
    .toString("utf8")
    .replace(/^\uFEFF/u, "")
    .trimStart();
  if (/^(?:<\?xml[\s\S]*?\?>\s*)?<svg[\s>]/iu.test(textPrefix)) {
    assertSafeSvgMarkup(content.toString("utf8"));
    return "image/svg+xml";
  }
  throw new Error("资源不是受支持的图片格式");
}

/** 规范化并安全校验相对素材路径（禁止绝对路径、`..` 穿越与空字节） */
export function normalizeAssetPath(source: string): string {
  const pathOnly = source.split(/[?#]/u, 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    throw new Error("图片路径 URL 编码无效");
  }
  const normalized = decoded.replace(/\\/gu, "/");
  if (normalized.startsWith("/") || /^[a-z]:\//iu.test(normalized) || normalized.includes("\0")) {
    throw new Error("不允许绝对图片路径");
  }
  const segments = normalized.split("/").filter((segment) => segment && segment !== ".");
  if (segments.length === 0 || segments.includes("..")) {
    throw new Error("图片路径为空或越过工作目录");
  }
  return segments.join("/");
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function validateLoadedImage(image: LoadedImage): LoadedImage {
  const buf = Buffer.isBuffer(image.content) ? image.content : Buffer.from(image.content);
  if (buf.length <= 0 || buf.length > MAXIMUM_IMAGE_BYTES) {
    throw new Error("本地图片大小超限或为空");
  }
  // 无论来源是受控目录、非受限桌面文件还是自定义 localLoader，均强制通过二进制魔数与 SVG 安全审查
  return {
    content: buf,
    contentType: detectImageContentType(buf)
  };
}

function decodeUnrestrictedLocalPath(source: string): string {
  const pathOnly = source.split(/[?#]/u, 1)[0] ?? "";
  if (/^file:\/\//iu.test(pathOnly)) {
    const converted = fileURLToPath(pathOnly);
    if (!converted || converted.includes("\0")) {
      throw new Error("本地图片 file:// 路径无效");
    }
    return converted;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    throw new Error("图片路径 URL 编码无效");
  }
  if (!decoded || decoded.includes("\0")) {
    throw new Error("本地图片路径为空或包含非法空字节");
  }
  return decoded;
}

async function readUnrestrictedLocalImage(source: string, localRoot?: string): Promise<LoadedImage> {
  const rawPath = decodeUnrestrictedLocalPath(source);
  const isWinAbs = /^[a-z]:[\\/]/iu.test(rawPath);
  const targetPath =
    isAbsolute(rawPath) || isWinAbs
      ? rawPath
      : localRoot
        ? resolve(localRoot, rawPath)
        : (() => {
            throw new Error("解析相对本地图片路径必须提供 localRoot");
          })();
  const fileStat = await stat(targetPath);
  if (!fileStat.isFile()) {
    throw new Error("本地图片路径不是有效文件");
  }
  if (fileStat.size <= 0 || fileStat.size > MAXIMUM_IMAGE_BYTES) {
    throw new Error("本地图片大小超限或为空");
  }
  const content = await readFile(targetPath);
  return validateLoadedImage({ content, contentType: "" });
}

async function readLocalImageSafely(localRoot: string, normalizedPath: string): Promise<LoadedImage> {
  const trustedRoot = await realpath(localRoot);
  const actualPath = await realpath(resolve(trustedRoot, normalizedPath));
  if (!isInsideRoot(trustedRoot, actualPath)) {
    throw new Error("本地图片符号链接越界");
  }
  const fileStat = await stat(actualPath);
  if (!fileStat.isFile()) {
    throw new Error("本地图片路径不是有效文件");
  }
  if (fileStat.size <= 0 || fileStat.size > MAXIMUM_IMAGE_BYTES) {
    throw new Error("本地图片大小超限或为空");
  }
  const content = await readFile(actualPath);
  return validateLoadedImage({ content, contentType: "" });
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new Error("操作已取消"));
  }
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const onAbort = () => {
      rejectPromise(signal.reason ?? new Error("操作已取消"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolvePromise(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        rejectPromise(err);
      }
    );
  });
}

function isAbortSignalLike(value: unknown): value is AbortSignal {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AbortSignal).aborted === "boolean" &&
    typeof (value as AbortSignal).addEventListener === "function"
  );
}

function throwIfSignalAborted(signal?: AbortSignal): void {
  if (!signal) return;
  if (typeof signal.throwIfAborted === "function") {
    signal.throwIfAborted();
  } else if (signal.aborted) {
    throw signal.reason ?? new Error("操作已取消");
  }
}

async function assertAllowedRemoteTarget(
  url: URL,
  policy: RemoteImagePolicy,
  dnsLookup: typeof lookup
): Promise<Array<{ address: string; family: number }> | null> {
  if (!isRemoteImageUrlAllowed(url.href, policy)) {
    throw new Error("远程图片未开启或不在允许白名单内");
  }
  if (policy.allowPrivateIp) {
    return null;
  }
  const allowBench = policy.allowProxyBenchmarkRange === true;
  const hostname = stripIpHostFormatting(url.hostname).toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new Error("禁止抓取本地回环地址图片");
  }
  if (isIP(hostname)) {
    if (isPrivateIpAddress(hostname, allowBench)) {
      throw new Error("图片地址指向非公网 IP");
    }
    return [{ address: hostname, family: isIP(hostname) }];
  }
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateIpAddress(address, allowBench))) {
    throw new Error("图片域名解析到非公网 IP");
  }
  return addresses;
}

interface PinnedHttpResult {
  status: number;
  location: string | null;
  body: Buffer | null;
}

/** 使用固定 DNS 解析结果发起 Node HTTP(S) 请求，彻底杜绝校验后二次解析的 DNS 重绑定 TOCTOU */
function fetchWithPinnedAddresses(
  url: URL,
  pinnedAddresses: ReadonlyArray<{ address: string; family: number }>,
  userAgent: string,
  signal: AbortSignal
): Promise<PinnedHttpResult> {
  return new Promise<PinnedHttpResult>((resolvePromise, rejectPromise) => {
    const requestFn = url.protocol === "https:" ? httpsRequest : httpRequest;
    const targetAddr = pinnedAddresses[0]!;
    const req = requestFn(
      url,
      {
        method: "GET",
        signal,
        headers: {
          accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml",
          "user-agent": userAgent
        },
        lookup: (_host, opts, callback) => {
          // 兼容 Node.js 20+/22 Happy Eyeballs（autoSelectFamily）传入的 `{ all: true }` 数组回调签名
          if (opts && opts.all) {
            (
              callback as (
                err: NodeJS.ErrnoException | null,
                addresses: ReadonlyArray<{ address: string; family: number }>
              ) => void
            )(null, pinnedAddresses);
            return;
          }
          callback(null, targetAddr.address, targetAddr.family);
        }
      },
      (res: IncomingMessage) => {
        const status = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        const location = typeof locationHeader === "string" ? locationHeader : null;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          resolvePromise({ status, location, body: null });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          resolvePromise({ status, location: null, body: null });
          return;
        }
        const declared = Number(res.headers["content-length"]);
        if (Number.isFinite(declared) && declared > MAXIMUM_IMAGE_BYTES) {
          res.destroy();
          req.destroy();
          rejectPromise(new Error("远程图片超过单文件大小限制"));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > MAXIMUM_IMAGE_BYTES) {
            res.destroy();
            req.destroy();
            rejectPromise(new Error("远程图片超过单文件大小限制"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolvePromise({ status, location: null, body: Buffer.concat(chunks, total) });
        });
        res.on("error", rejectPromise);
      }
    );
    req.on("error", rejectPromise);
    req.end();
  });
}

async function readResponseBody(response: Response): Promise<Buffer> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAXIMUM_IMAGE_BYTES) {
    throw new Error("远程图片超过单文件大小限制");
  }
  if (!response.body) {
    throw new Error("远程图片响应体为空");
  }
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAXIMUM_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error("远程图片超过单文件大小限制");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

/** 服务端安全抓取远程图片（校验证书/重定向/白名单/私网/体积/魔数，支持外部 AbortSignal） */
export async function downloadRemoteImage(
  source: string,
  policy: RemoteImagePolicy,
  fetcher: typeof fetch = fetch,
  dnsLookup: typeof lookup = lookup,
  outerSignal?: AbortSignal,
  userAgent = "markdown-document-node/0.8.1"
): Promise<LoadedImage> {
  outerSignal?.throwIfAborted();
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`远程图片请求超时（超过 ${policy.timeoutMs} ms）`)),
    policy.timeoutMs
  );
  const signal = outerSignal ? AbortSignal.any([outerSignal, controller.signal]) : controller.signal;
  try {
    let current = new URL(source);
    for (let redirectCount = 0; redirectCount <= MAXIMUM_REMOTE_REDIRECTS; redirectCount += 1) {
      const pinnedAddresses = await assertAllowedRemoteTarget(current, policy, dnsLookup);
      if (fetcher === fetch && pinnedAddresses && pinnedAddresses.length > 0) {
        const res = await fetchWithPinnedAddresses(current, pinnedAddresses, userAgent, signal);
        if (res.status >= 300 && res.status < 400 && res.location) {
          if (redirectCount === MAXIMUM_REMOTE_REDIRECTS) {
            throw new Error("远程图片重定向次数过多");
          }
          current = new URL(res.location, current);
          continue;
        }
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`远程图片返回 HTTP ${res.status}`);
        }
        const content = res.body ?? Buffer.alloc(0);
        return { content, contentType: detectImageContentType(content) };
      }
      const response = await fetcher(current, {
        redirect: "manual",
        signal,
        headers: {
          accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/svg+xml",
          "user-agent": userAgent
        }
      });
      if (response.status >= 300 && response.status < 400 && response.headers.has("location")) {
        void response.body?.cancel();
        if (redirectCount === MAXIMUM_REMOTE_REDIRECTS) {
          throw new Error("远程图片重定向次数过多");
        }
        current = new URL(response.headers.get("location")!, current);
        continue;
      }
      if (!response.ok) {
        void response.body?.cancel();
        throw new Error(`远程图片返回 HTTP ${response.status}`);
      }
      const content = await readResponseBody(response);
      return {
        content,
        contentType: detectImageContentType(content)
      };
    }
    throw new Error("远程图片重定向次数过多");
  } finally {
    clearTimeout(timer);
  }
}

/** 解析并校验请求附带的 base64 图片素材列表 */
export function parseUploadedResources(value: unknown): Map<string, LoadedImage> {
  if (value === undefined) {
    return new Map<string, LoadedImage>();
  }
  if (!Array.isArray(value)) {
    throw new Error("图片素材 resources 必须是数组");
  }
  if (value.length > MAXIMUM_IMAGE_COUNT) {
    throw new Error(`图片素材数量不能超过 ${MAXIMUM_IMAGE_COUNT}`);
  }
  const result = new Map<string, LoadedImage>();
  let totalBytes = 0;
  for (const item of value) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("path" in item) ||
      !("data" in item) ||
      typeof item.path !== "string" ||
      typeof item.data !== "string"
    ) {
      throw new Error("图片素材参数格式无效");
    }
    const normalized = normalizeAssetPath(item.path);
    if (result.has(normalized)) {
      throw new Error(`图片素材路径重复：${normalized}`);
    }
    const base64Payload = item.data.replace(/^data:[^,]*;base64,/iu, "");
    if (base64Payload.length > Math.ceil((MAXIMUM_IMAGE_BYTES * 4) / 3) + 16) {
      throw new Error(`图片素材大小超限：${normalized}`);
    }
    const content = Buffer.from(base64Payload, "base64");
    if (content.length === 0 || content.length > MAXIMUM_IMAGE_BYTES) {
      throw new Error(`图片素材大小超限或为空：${normalized}`);
    }
    totalBytes += content.length;
    if (totalBytes > MAXIMUM_TOTAL_IMAGE_BYTES) {
      throw new Error("图片素材总大小超过限制");
    }
    result.set(normalized, {
      content,
      contentType: detectImageContentType(content)
    });
  }
  return result;
}

/** 解析并安全校验内联 `data:image/*` URI（MIME 白名单、解码体积、魔数与 SVG 脚本过滤） */
export function parseAndValidateDataImageUri(dataUri: string): LoadedImage {
  const match = dataUri.match(/^data:([^;,]+)((?:;[^;,]*)*),(.*)$/is);
  if (!match) {
    throw new Error("内联 data URI 格式无效");
  }
  const declaredMime = (match[1] ?? "").trim().toLowerCase();
  if (!ALLOWED_INLINE_DATA_IMAGE_MIME.has(declaredMime)) {
    throw new Error(`不支持的内联 data URI MIME 类型：${declaredMime || "未知"}`);
  }

  const params = (match[2] ?? "").toLowerCase();
  const rawPayload = match[3] ?? "";
  const isBase64 = /(?:^|;)base64(?:$|;)/u.test(params);
  const maxEncodedChars = isBase64
    ? Math.ceil((MAXIMUM_IMAGE_BYTES * 4) / 3) + 16
    : MAXIMUM_IMAGE_BYTES * 3;
  if (rawPayload.length === 0 || rawPayload.length > maxEncodedChars) {
    throw new Error("内联图片体积超限或为空");
  }

  let content: Buffer;
  if (isBase64) {
    content = Buffer.from(rawPayload.replace(/\s+/gu, ""), "base64");
  } else {
    let decodedText: string;
    try {
      decodedText = decodeURIComponent(rawPayload);
    } catch {
      throw new Error("内联图片 URL 编码无效");
    }
    content = Buffer.from(decodedText, "utf8");
  }

  if (content.length === 0 || content.length > MAXIMUM_IMAGE_BYTES) {
    throw new Error("内联图片解码体积超限或为空");
  }

  const detectedType = detectImageContentType(content);
  if (detectedType !== declaredMime) {
    throw new Error(`内联图片实际内容类型（${detectedType}）与声明（${declaredMime}）不匹配`);
  }

  return { content, contentType: detectedType };
}

function imageToDataUrl(image: LoadedImage): string {
  return `data:${image.contentType};base64,${image.content.toString("base64")}`;
}

/**
 * 创建统一安全图片解析器（供无头渲染服务与桌面/Web 宿主共享）。
 * 默认禁用远程抓取与本地磁盘读取；按需分别通过 `policy.enabled` 与 `localRoot` 受控开启。
 * 同时传入 `localLoader` 与 `allowUnrestrictedLocalFiles` 时，`localLoader` 优先级更高。
 */
export function createSafeImageResolver(options: SafeImageResolverOptions = {}) {
  const policy: RemoteImagePolicy = {
    enabled: options.policy?.enabled ?? false,
    allowlist: options.policy?.allowlist ?? [],
    allowPrivateIp: options.policy?.allowPrivateIp ?? false,
    timeoutMs: options.policy?.timeoutMs ?? 8_000,
    ...(options.policy?.allowProxyBenchmarkRange !== undefined
      ? { allowProxyBenchmarkRange: options.policy.allowProxyBenchmarkRange }
      : {})
  };
  const dnsLookup = options.dnsLookup ?? lookup;
  const failedImageDataUrl = options.failedImageDataUrl ?? DEFAULT_FAILED_IMAGE_DATA_URL;
  const remoteLoader =
    options.remoteLoader ??
    ((url: string, activePolicy: RemoteImagePolicy, signal?: AbortSignal) =>
      downloadRemoteImage(url, activePolicy, fetch, dnsLookup, signal, options.userAgent));

  const remoteCache = new Map<string, { expiresAt: number; promise: Promise<LoadedImage> }>();

  function loadRemoteCached(url: string, signal?: AbortSignal): Promise<LoadedImage> {
    const now = Date.now();
    const cached = remoteCache.get(url);
    if (cached && cached.expiresAt > now) {
      // LRU 刷新插入顺序，避免热点远程图片被过早淘汰
      remoteCache.delete(url);
      remoteCache.set(url, cached);
      return raceWithAbort(cached.promise, signal);
    }
    if (cached) {
      remoteCache.delete(url);
    }
    // 底层共享下载不绑定单次请求 signal（仅受 policy.timeoutMs 管控），防止请求 A 断连误杀复用同一条目的请求 B
    const promise = remoteLoader(url, policy, undefined);
    remoteCache.set(url, { expiresAt: now + 5 * 60_000, promise });
    if (remoteCache.size > 100) {
      for (const [k, v] of remoteCache) {
        if (v.expiresAt <= now) {
          remoteCache.delete(k);
        }
      }
    }
    if (remoteCache.size > 100) {
      const oldest = remoteCache.keys().next().value;
      if (oldest) remoteCache.delete(oldest);
    }
    void promise.catch(() => {
      if (remoteCache.get(url)?.promise === promise) remoteCache.delete(url);
    });
    return raceWithAbort(promise, signal);
  }

  return async function resolveImages(
    markdown: string,
    resources?: unknown,
    signalOrOptions?: AbortSignal | ResolveImagesOptions
  ): Promise<ImageResolutionResult> {
    const callOpts: ResolveImagesOptions = isAbortSignalLike(signalOrOptions)
      ? { signal: signalOrOptions }
      : (signalOrOptions ?? {});
    const signal = callOpts.signal;
    const effectiveLocalRoot = callOpts.localRoot ?? options.localRoot;
    const allowUnrestricted = callOpts.allowUnrestrictedLocalFiles === true;
    const localLoader = callOpts.localLoader;

    throwIfSignalAborted(signal);
    const references = extractMarkdownImageSources(markdown);
    if (references.length > MAXIMUM_IMAGE_COUNT) {
      throw new Error(`图片引用数量不能超过 ${MAXIMUM_IMAGE_COUNT}`);
    }
    const uploaded = parseUploadedResources(resources);
    const sources = new Map<string, string>();
    const warnings: string[] = [];
    let resolvedBytes = 0;

    for (const source of references) {
      throwIfSignalAborted(signal);
      try {
        let image: LoadedImage;
        if (source.startsWith("data:")) {
          image = parseAndValidateDataImageUri(source);
        } else if (/^https?:\/\//iu.test(source)) {
          if (!isRemoteImageUrlAllowed(source, policy)) {
            throw new Error(policy.enabled ? "远程图片地址不在允许白名单内" : "服务端已禁用远程图片抓取");
          }
          image = await loadRemoteCached(source, signal);
        } else if (localLoader) {
          let uploadedImage: LoadedImage | undefined;
          try {
            const normalized = normalizeAssetPath(source);
            uploadedImage = uploaded.get(normalized);
          } catch {
            uploadedImage = undefined;
          }
          if (uploadedImage) {
            image = uploadedImage;
          } else {
            image = validateLoadedImage(
              await localLoader(source, { localRoot: effectiveLocalRoot, signal })
            );
            throwIfSignalAborted(signal);
          }
        } else if (allowUnrestricted) {
          let uploadedImage: LoadedImage | undefined;
          try {
            const normalized = normalizeAssetPath(source);
            uploadedImage = uploaded.get(normalized);
          } catch {
            uploadedImage = undefined;
          }
          if (uploadedImage) {
            image = uploadedImage;
          } else {
            image = await readUnrestrictedLocalImage(source, effectiveLocalRoot);
            throwIfSignalAborted(signal);
          }
        } else {
          const normalized = normalizeAssetPath(source);
          const uploadedImage = uploaded.get(normalized);
          if (uploadedImage) {
            image = uploadedImage;
          } else if (effectiveLocalRoot) {
            image = await readLocalImageSafely(effectiveLocalRoot, normalized);
            throwIfSignalAborted(signal);
          } else {
            throw new Error("未上传对应的图片素材且服务端禁止读取本地磁盘路径");
          }
        }

        resolvedBytes += image.content.length;
        if (resolvedBytes > MAXIMUM_TOTAL_IMAGE_BYTES) {
          throw new Error("文档内联图片总大小超过限制");
        }
        sources.set(source, imageToDataUrl(image));
      } catch (error) {
        if (signal?.aborted) {
          throw error;
        }
        const message = error instanceof Error ? error.message : "未知错误";
        warnings.push(`图片 ${source.slice(0, 80)} 加载失败：${message}`);
        sources.set(source, failedImageDataUrl);
      }
    }

    return { sources, warnings };
  };
}

export const createImageResolver = createSafeImageResolver;
