/**
 * 统一文档主题与受校验字体包注册表（Node 运行时）：
 * 聚合 `@tidaltolabs/markdown-themes/node`（内置 15 主题 + 可选外挂本地主题目录）与
 * `@tidaltolabs/markdown-font-pack`（SHA-256 校验发现、WOFF2/TTF 字体面解析与 CSS URL 重写），
 * 消除无头渲染服务与桌面/Web 宿主的双份维护。
 */
import { existsSync, statSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  discoverFontPacks,
  findInstalledFontPackFace,
  readInstalledFontPackAsset,
  resolveFontPackFaces,
  type FontPackDiagnostic,
  type FontPackFaceRequest,
  type FontPackFaceResolution,
  type FontPackRegistryResult,
  type InstalledFontPack,
  type InstalledFontPackFace
} from "@tidaltolabs/markdown-font-pack";
import { BUILTIN_THEME_IDS } from "@tidaltolabs/markdown-themes";
import {
  getBuiltinThemesRoot,
  getThemeAssetContentType,
  readThemeAsset,
  resolveThemeFile
} from "@tidaltolabs/markdown-themes/node";
import { normalizeThemePath, resolveThemeLayers } from "@tidaltolabs/markdown-themes/styles";
import {
  themeManifestSchema,
  type ThemeManifest as DocumentThemeManifest
} from "../config/theme.js";

/** 主题扩展字体声明条目（对齐 `theme.json` `docx.fonts` / `extraCodeFontFaces`） */
export interface ThemeFontFaceDeclaration {
  family: string;
  aliases?: string[] | undefined;
  source: string;
  weight?: number | undefined;
  style?: "normal" | "italic" | undefined;
  license?: string | undefined;
}

/** 文档主题完整清单（在 `ThemeManifest` 基础上透传可选扩展字段如 `docxFonts` / `docx`） */
export interface DocumentThemeRecordManifest extends DocumentThemeManifest {
  docxFonts?: {
    faces?: ThemeFontFaceDeclaration[];
    [key: string]: unknown;
  };
  docx?: {
    fonts?: ThemeFontFaceDeclaration[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export class UnsupportedDocumentThemeError extends Error {
  readonly statusCode = 404;
  constructor(message = "不支持的文档主题") {
    super(message);
    this.name = "UnsupportedDocumentThemeError";
  }
}

export class DocumentThemeAssetForbiddenError extends Error {
  readonly statusCode = 403;
  constructor(message = "主题资源路径不安全或越界") {
    super(message);
    this.name = "DocumentThemeAssetForbiddenError";
  }
}

export class DocumentThemeAssetNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message = "未找到指定的主题资源") {
    super(message);
    this.name = "DocumentThemeAssetNotFoundError";
  }
}

export interface DocumentThemeSummary {
  id: string;
  name: string;
  version: string;
  description: string;
  category: DocumentThemeManifest["category"];
  compatibleProfiles: string[];
  pageDefaults?: DocumentThemeManifest["pageDefaults"] | undefined;
  defaultCover: boolean;
  bundled: boolean;
  source: "bundled" | "local";
}

export interface DocumentThemeRecord {
  manifest: DocumentThemeRecordManifest;
  directory: string;
  source: "bundled" | "local";
  defaultCover: boolean;
}

export interface ResolvedDocumentThemeBundle {
  summary: DocumentThemeSummary;
  css: string;
}

export type ThemeCssAssetMode = "loopback" | "public";
export type PublicApiAssetPrefix = "/api/v1" | "/api";

export interface ResolveDocumentThemeBundleOptions {
  /** 资源链接模式：`loopback`（默认 `/renderer/assets/...`）或 `public`（对外 HTTP API） */
  assetMode?: ThemeCssAssetMode | undefined;
  /** 公开模式下使用的 API 路径前缀（默认 `"/api/v1"`） */
  apiPrefix?: PublicApiAssetPrefix | undefined;
  /** 自定义资源 URL 构造函数（优先级高于 `assetMode`） */
  assetUrl?: ((themeId: string, assetPath: string) => string) | undefined;
  /** 自定义字体包 Web 字体 URL 构造函数 */
  fontPackUrl?: ((matched: { pack: InstalledFontPack; face: InstalledFontPackFace }) => string) | undefined;
}

/** 主题嵌入式字体资产字节总大小默认上限（24 MiB，对齐 `MAXIMUM_DOCX_FONT_TOTAL_SOURCE_BYTES`） */
export const DEFAULT_MAX_THEME_FONT_TOTAL_BYTES = 24 * 1024 * 1024;

/** 供 DOCX 嵌入或离线打包消费的已解析字体资产（结构与 `DocxFontSource` 兼容，零反向依赖 `markdown-docx`） */
export interface ResolvedThemeFontAsset {
  family: string;
  aliases: string[];
  source: string;
  weight: number;
  style: "normal" | "italic";
  license?: string | undefined;
  content: Uint8Array;
}

/** 主题当前已应用的字体包条目摘要 */
export interface AppliedFontPackFaceStatus {
  family: string;
  weight: number;
  style: "normal" | "italic";
  packId: string;
  packVersion: string;
  faceId: string;
  webSha256: string;
  docxSha256: string;
}

/** 指定主题的字体包生效状态与诊断信息 */
export interface DocumentThemeFontPackStatus {
  registryFingerprint: string;
  appliedFaces: AppliedFontPackFaceStatus[];
  diagnostics: FontPackDiagnostic[];
}

export interface ReadThemeFontAssetsOptions {
  /** 允许的总字体字节上限（默认 24 MiB） */
  maxTotalBytes?: number | undefined;
}

export interface DocumentThemeRegistryOptions {
  /** 可选自定义内置主题根目录（用于 Electron 打包态或测试覆写，缺省使用 `@tidaltolabs/markdown-themes` 内置目录） */
  bundledRoot?: string | undefined;
  /** 可选外挂本地主题目录（默认不扫描） */
  localThemesDir?: string | undefined;
  /** 外挂本地主题与内置主题 ID 冲突时是否允许覆盖，默认 false（发出警告并保留内置主题） */
  allowLocalOverride?: boolean | undefined;
  /** 可选单个字体包安装根目录（向下兼容，将与 `fontPackRoots` 合并去重） */
  fontPackRoot?: string | undefined;
  /** 可选多个字体包安装根目录（按顺序优先选择靠前根目录中的字体包） */
  fontPackRoots?: readonly string[] | undefined;
  /** 可选宿主应用 SemVer 版本号（透传给 `discoverFontPacks` 执行 `compatibility` 校验） */
  fontPackAppVersion?: string | undefined;
  /** 可选优先字体包 ID 列表（透传给 `resolveFontPackFaces`） */
  preferredPackIds?: readonly string[] | undefined;
  /** 可选共享字体资源根目录（用于解析 `theme-shared:` 引用；未传且 `bundledRoot/_shared` 存在时自动探测） */
  sharedAssetsRoot?: string | undefined;
  /** 可选默认主题 ID（默认 `"formal-report"`） */
  defaultThemeId?: string | undefined;
  /** 可选额外注入的代码/等宽字体声明 */
  extraCodeFontFaces?: readonly ThemeFontFaceDeclaration[] | undefined;
  /** 可选警告回调 */
  onWarning?: ((message: string) => void) | undefined;
  /** 可选额外 CSS 层（拼接在主题样式之后） */
  sharedPolishCss?: string | undefined;
  /** 可选构造期默认主题静态资源 URL 生成器（未传单次覆写时仍可命中 `cssCache`） */
  defaultAssetUrl?: ((themeId: string, assetPath: string) => string) | undefined;
  /** 可选构造期默认字体包 Web URL 生成器（未传单次覆写时仍可命中 `cssCache`） */
  defaultFontPackUrl?: ((matched: { pack: InstalledFontPack; face: InstalledFontPackFace }) => string) | undefined;
  /** 可选主题列表缓存 TTL（毫秒；缺省不过期） */
  cacheTtlMs?: number | undefined;
  /** 可选字体包发现缓存 TTL（毫秒；缺省不过期） */
  fontPackCacheTtlMs?: number | undefined;
  /** 可选静态资源扩展名白名单（如 `.png`/`.woff2`/`.ttf`，用于防止暴露 `theme.json`/`.css`） */
  allowedAssetExtensions?: ReadonlySet<string> | undefined;
}

interface MatchedFontPackFace {
  pack: InstalledFontPack;
  face: InstalledFontPackFace;
}

const EMPTY_FONT_PACK_REGISTRY: FontPackRegistryResult = {
  packs: [],
  diagnostics: [],
  fingerprint: "empty"
};

const SHARED_THEME_ASSET_SCHEME = "theme-shared:";

const DEFAULT_COVER_THEME_IDS = new Set([
  "formal-feasibility",
  "formal-report",
  "tender-blind",
  "tender-business-blue",
  "tender-classic"
]);

const SHARED_THEME_ASSET_ID = "_shared";
const SHARED_FONT_CSS_PATH = "official-fonts/fonts.css";

const documentThemeRecordSchema = themeManifestSchema.passthrough();

function isInsideDirectory(directory: string, target: string): boolean {
  const rel = relative(directory, target);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function encodeAssetPath(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function createUrlBuilders(
  options: ResolveDocumentThemeBundleOptions = {},
  defaults: {
    assetUrl?: ((themeId: string, assetPath: string) => string) | undefined;
    fontPackUrl?: ((matched: MatchedFontPackFace) => string) | undefined;
  } = {}
) {
  const mode = options.assetMode ?? "loopback";
  const usesExplicitOverride = Boolean(options.assetUrl || options.fontPackUrl);
  const usesCustomDefault =
    !options.assetUrl &&
    !options.fontPackUrl &&
    Boolean(defaults.assetUrl || defaults.fontPackUrl);
  const builtInAssetUrl =
    mode === "public"
      ? (() => {
          const prefix: PublicApiAssetPrefix = options.apiPrefix === "/api" ? "/api" : "/api/v1";
          return (themeId: string, assetPath: string) =>
            `${prefix}/themes/${encodeURIComponent(themeId)}/assets/${encodeAssetPath(assetPath)}`;
        })()
      : (themeId: string, assetPath: string) =>
          themeId === SHARED_THEME_ASSET_ID
            ? `/renderer/assets/shared/${encodeAssetPath(assetPath)}`
            : `/renderer/assets/themes/${encodeURIComponent(themeId)}/${encodeAssetPath(assetPath)}`;

  const builtInFontPackUrl =
    mode === "public"
      ? (() => {
          const prefix: PublicApiAssetPrefix = options.apiPrefix === "/api" ? "/api" : "/api/v1";
          return (matched: MatchedFontPackFace) =>
            `${prefix}/font-packs/${encodeURIComponent(matched.pack.id)}` +
            `/${encodeURIComponent(matched.pack.version)}` +
            `/${encodeURIComponent(matched.face.id)}/web?v=${encodeURIComponent(matched.face.web.sha256)}`;
        })()
      : (matched: MatchedFontPackFace) =>
          `/renderer/assets/font-packs/${encodeURIComponent(matched.pack.id)}` +
          `/${encodeURIComponent(matched.pack.version)}` +
          `/${encodeURIComponent(matched.face.id)}/web?v=${encodeURIComponent(matched.face.web.sha256)}`;

  const basePrefix =
    mode === "public"
      ? `public:${options.apiPrefix === "/api" ? "/api" : "/api/v1"}`
      : "loopback";
  return {
    cacheKeyPrefix: usesCustomDefault ? `default:${basePrefix}` : basePrefix,
    canCache: !usesExplicitOverride,
    assetUrl: options.assetUrl ?? defaults.assetUrl ?? builtInAssetUrl,
    fontPackUrl: options.fontPackUrl ?? defaults.fontPackUrl ?? builtInFontPackUrl
  };
}

function escapeCssString(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function createFontPackCss(
  matches: ReadonlyMap<ThemeFontFaceDeclaration, MatchedFontPackFace>,
  buildFontPackUrl: (matched: MatchedFontPackFace) => string
): string {
  if (matches.size === 0) {
    return "";
  }
  const fingerprints = new Set<string>();
  const rules: string[] = [];
  const emitted = new Set<string>();
  for (const [req, matched] of matches) {
    fingerprints.add(`${matched.pack.id}@${matched.pack.version}`);
    for (const target of matched.face.targets) {
      const key = `${target.toLocaleLowerCase("en-US")}:${req.weight ?? 400}:${req.style ?? "normal"}`;
      if (emitted.has(key)) continue;
      emitted.add(key);
      const url = buildFontPackUrl(matched);
      rules.push(
        [
          "@font-face {",
          `  font-family: "${escapeCssString(target)}";`,
          `  src: url("${escapeCssString(url)}") format("woff2");`,
          `  font-weight: ${req.weight ?? 400};`,
          `  font-style: ${req.style ?? "normal"};`,
          "  font-display: block;",
          "}"
        ].join("\n")
      );
    }
  }
  if (rules.length === 0) return "";
  return [`/* markdown-font-packs: ${[...fingerprints].join(", ")} */`, ...rules].join("\n");
}

const BUILTIN_DIR_ALIASES: Record<string, string> = {
  "typora-github": "github",
  "typora-pixyll": "pixyll",
  "typora-whitey": "whitey"
};

async function readThemeRecord(
  directory: string,
  expectedId: string | undefined,
  source: "bundled" | "local"
): Promise<DocumentThemeRecord> {
  const manifestPath = await resolveThemeFile(directory, "theme.json");
  const raw = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  if (source === "local") {
    raw.bundled = false;
  }
  const manifest = documentThemeRecordSchema.parse(raw) as DocumentThemeRecordManifest;
  if (expectedId && manifest.id !== expectedId) {
    throw new Error(`主题目录名与主题 ID 不一致：期望 ${expectedId}，实际 ${manifest.id}`);
  }
  await Promise.all(
    [manifest.base, manifest.entry, manifest.print]
      .filter((file): file is string => Boolean(file))
      .map((file) => resolveThemeFile(directory, file))
  );
  return {
    manifest,
    directory,
    source,
    defaultCover: DEFAULT_COVER_THEME_IDS.has(manifest.id)
  };
}

function toSummary(rec: DocumentThemeRecord): DocumentThemeSummary {
  return {
    id: rec.manifest.id,
    name: rec.manifest.name,
    version: rec.manifest.version,
    description: rec.manifest.description,
    category: rec.manifest.category,
    compatibleProfiles: [...rec.manifest.compatibleProfiles],
    ...(rec.manifest.pageDefaults ? { pageDefaults: rec.manifest.pageDefaults } : {}),
    defaultCover: rec.defaultCover,
    bundled: rec.manifest.bundled,
    source: rec.source
  };
}

/**
 * 统一文档主题与字体包注册表实例（供无头渲染服务与桌面/Web 宿主共用）。
 */
export class DocumentThemeRegistry {
  private readonly defaultThemeId: string;
  private readonly bundledRoot?: string | undefined;
  private readonly localThemesDir?: string | undefined;
  private readonly allowLocalOverride: boolean;
  private readonly fontPackRoots: readonly string[];
  private readonly fontPackAppVersion?: string | undefined;
  private readonly preferredPackIds?: readonly string[] | undefined;
  private readonly sharedAssetsRoot?: string | undefined;
  private readonly extraCodeFontFaces: readonly ThemeFontFaceDeclaration[];
  private readonly onWarning?: ((message: string) => void) | undefined;
  private readonly sharedPolishCss: string;
  private readonly defaultAssetUrl?: ((themeId: string, assetPath: string) => string) | undefined;
  private readonly defaultFontPackUrl?: ((matched: MatchedFontPackFace) => string) | undefined;
  private readonly cacheTtlMs?: number | undefined;
  private readonly fontPackCacheTtlMs?: number | undefined;
  private readonly allowedAssetExtensions?: ReadonlySet<string> | undefined;
  private recordsPromise?: Promise<DocumentThemeRecord[]> | undefined;
  private recordsFetchedAt = 0;
  private recordsEpoch = 0;
  private fontPackRegistryPromise?: Promise<FontPackRegistryResult> | undefined;
  private fontPackRegistryFetchedAt = 0;
  private fontPackEpoch = 0;
  private lastFontPackFingerprint = "";
  private readonly reportedDiagnostics = new Set<string>();
  private readonly sharedFontCssCache = new Map<string, Promise<string>>();
  private readonly cssCache = new Map<string, string>();

  constructor(options: DocumentThemeRegistryOptions = {}) {
    this.defaultThemeId = options.defaultThemeId ?? "formal-report";
    this.bundledRoot = options.bundledRoot?.trim() || undefined;
    this.localThemesDir = options.localThemesDir;
    this.allowLocalOverride = options.allowLocalOverride ?? false;
    const roots: string[] = [];
    const seenRoots = new Set<string>();
    for (const candidate of [
      ...(options.fontPackRoots ?? []),
      ...(options.fontPackRoot ? [options.fontPackRoot] : [])
    ]) {
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      const normalized = resolve(trimmed);
      if (!seenRoots.has(normalized)) {
        seenRoots.add(normalized);
        roots.push(normalized);
      }
    }
    this.fontPackRoots = roots;
    this.fontPackAppVersion = options.fontPackAppVersion;
    this.preferredPackIds = options.preferredPackIds;
    if (options.sharedAssetsRoot) {
      this.sharedAssetsRoot = options.sharedAssetsRoot;
    } else if (this.bundledRoot) {
      const inferredShared = join(this.bundledRoot, SHARED_THEME_ASSET_ID);
      if (existsSync(inferredShared)) {
        try {
          if (statSync(inferredShared).isDirectory()) {
            this.sharedAssetsRoot = inferredShared;
          }
        } catch {
          // 忽略不可访问的探测路径
        }
      }
    }
    this.extraCodeFontFaces = options.extraCodeFontFaces ?? [];
    this.onWarning = options.onWarning;
    this.sharedPolishCss = options.sharedPolishCss ?? "";
    this.defaultAssetUrl = options.defaultAssetUrl;
    this.defaultFontPackUrl = options.defaultFontPackUrl;
    this.cacheTtlMs = options.cacheTtlMs;
    this.fontPackCacheTtlMs = options.fontPackCacheTtlMs;
    this.allowedAssetExtensions = options.allowedAssetExtensions
      ? new Set([...options.allowedAssetExtensions].map((ext) => ext.toLowerCase()))
      : undefined;
  }

  private emitDiagnosticWarnings(diagnostics: readonly FontPackDiagnostic[]): void {
    for (const diag of diagnostics) {
      if (diag.severity !== "error" && diag.severity !== "warning") {
        continue;
      }
      const target = diag.packId
        ? `${diag.packId}${diag.packVersion ? `@${diag.packVersion}` : ""}`
        : diag.root ?? "font-pack";
      const key = `${diag.code}:${target}:${diag.faceId ?? ""}:${diag.message}`;
      if (this.reportedDiagnostics.has(key)) {
        continue;
      }
      if (this.reportedDiagnostics.size >= 500) {
        const oldest = this.reportedDiagnostics.values().next().value;
        if (oldest !== undefined) {
          this.reportedDiagnostics.delete(oldest);
        }
      }
      this.reportedDiagnostics.add(key);
      this.onWarning?.(`已忽略字体包 ${target}（${diag.code}）：${diag.message}`);
    }
  }

  private async ensureFontPackRegistry(): Promise<FontPackRegistryResult> {
    if (this.fontPackRoots.length === 0) {
      return EMPTY_FONT_PACK_REGISTRY;
    }
    const now = Date.now();
    const expired =
      this.fontPackCacheTtlMs !== undefined &&
      this.fontPackRegistryPromise !== undefined &&
      now - this.fontPackRegistryFetchedAt >= this.fontPackCacheTtlMs;
    if (!this.fontPackRegistryPromise || expired) {
      const epoch = ++this.fontPackEpoch;
      const pending = (async () => {
        const result = await discoverFontPacks({
          roots: this.fontPackRoots,
          ...(this.fontPackAppVersion ? { appVersion: this.fontPackAppVersion } : {})
        });
        if (this.fontPackEpoch === epoch) {
          this.fontPackRegistryFetchedAt = Date.now();
          this.emitDiagnosticWarnings(result.diagnostics);
          if (this.lastFontPackFingerprint && this.lastFontPackFingerprint !== result.fingerprint) {
            this.cssCache.clear();
            this.sharedFontCssCache.clear();
          }
          this.lastFontPackFingerprint = result.fingerprint;
        }
        return result;
      })().catch((error) => {
        if (this.fontPackRegistryPromise === pending) {
          this.fontPackRegistryPromise = undefined;
        }
        throw error;
      });
      this.fontPackRegistryFetchedAt = now;
      this.fontPackRegistryPromise = pending;
    }
    return this.fontPackRegistryPromise;
  }

  private async ensureFontPacks(): Promise<InstalledFontPack[]> {
    return (await this.ensureFontPackRegistry()).packs;
  }

  private matchFontPackFacesFromRegistry(
    faces: readonly ThemeFontFaceDeclaration[],
    registry: FontPackRegistryResult
  ): {
    registry: FontPackRegistryResult;
    resolution: FontPackFaceResolution;
    matches: Map<ThemeFontFaceDeclaration, MatchedFontPackFace>;
  } {
    const matches = new Map<ThemeFontFaceDeclaration, MatchedFontPackFace>();
    if (faces.length === 0 || registry.packs.length === 0) {
      return {
        registry,
        resolution: { resolved: [], unmatched: [], diagnostics: [] },
        matches
      };
    }
    const requests: FontPackFaceRequest[] = faces.map((face) => ({
      family: face.family,
      aliases: face.aliases as readonly string[] | undefined,
      weight: face.weight ?? 400,
      style: face.style ?? "normal"
    }));
    const resolution = resolveFontPackFaces(
      requests,
      registry.packs,
      this.preferredPackIds ? { preferredPackIds: this.preferredPackIds } : undefined
    );
    for (const hit of resolution.resolved) {
      // resolver 原样透传 request 对象引用，用 indexOf 避免同族同重重复声明时错配
      const idx = requests.indexOf(hit.request);
      const sourceFace = idx >= 0 ? faces[idx] : undefined;
      if (sourceFace && !matches.has(sourceFace)) {
        matches.set(sourceFace, { pack: hit.pack, face: hit.face });
      }
    }
    return { registry, resolution, matches };
  }

  private async resolveThemeFontPackState(faces: readonly ThemeFontFaceDeclaration[]): Promise<{
    registry: FontPackRegistryResult;
    resolution: FontPackFaceResolution;
    matches: Map<ThemeFontFaceDeclaration, MatchedFontPackFace>;
  }> {
    const registry = await this.ensureFontPackRegistry();
    return this.matchFontPackFacesFromRegistry(faces, registry);
  }

  private async loadAllRecords(): Promise<DocumentThemeRecord[]> {
    const builtinRoot = this.bundledRoot ?? getBuiltinThemesRoot();
    let bundled: DocumentThemeRecord[];
    if (this.bundledRoot) {
      const entries = (await readdir(builtinRoot, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
        .map((entry) => entry.name)
        .sort();
      bundled = [];
      const seenBundledIds = new Set<string>();
      for (const dirName of entries) {
        const themeDir = join(builtinRoot, dirName);
        if (!existsSync(join(themeDir, "theme.json"))) {
          continue;
        }
        const rec = await readThemeRecord(themeDir, undefined, "bundled");
        if (seenBundledIds.has(rec.manifest.id)) {
          this.onWarning?.(`自定义内置主题目录存在重复主题 ID：${rec.manifest.id}（目录：${dirName}）`);
        }
        seenBundledIds.add(rec.manifest.id);
        bundled.push(rec);
      }
    } else {
      bundled = await Promise.all(
        BUILTIN_THEME_IDS.map((id) => {
          const dirName = BUILTIN_DIR_ALIASES[id] ?? id;
          return readThemeRecord(join(builtinRoot, dirName), id, "bundled");
        })
      );
    }

    const recordMap = new Map<string, DocumentThemeRecord>(bundled.map((r) => [r.manifest.id, r]));

    if (this.localThemesDir && existsSync(this.localThemesDir)) {
      const trustedRoot = await realpath(this.localThemesDir);
      const entries = (await readdir(trustedRoot, { withFileTypes: true }))
        .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith("_"))
        .sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        const rawDir = resolve(trustedRoot, entry.name);
        try {
          const actualDir = await realpath(rawDir);
          if (actualDir === trustedRoot || !isInsideDirectory(trustedRoot, actualDir)) {
            this.onWarning?.(`已拦截越界本地主题符号链接：${entry.name}`);
            continue;
          }
          if (!(await stat(actualDir)).isDirectory()) {
            continue;
          }
          const rec = await readThemeRecord(actualDir, entry.name, "local");
          if (recordMap.has(rec.manifest.id) && !this.allowLocalOverride) {
            this.onWarning?.(`已忽略与内置主题冲突的本地主题：${rec.manifest.id}`);
            continue;
          }
          recordMap.set(rec.manifest.id, rec);
        } catch (err) {
          this.onWarning?.(
            `已忽略无效本地主题 ${entry.name}：${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }

    return Array.from(recordMap.values());
  }

  private async ensureRecords(): Promise<DocumentThemeRecord[]> {
    const now = Date.now();
    const expired =
      this.cacheTtlMs !== undefined &&
      this.recordsPromise !== undefined &&
      now - this.recordsFetchedAt >= this.cacheTtlMs;
    if (!this.recordsPromise || expired) {
      if (expired) {
        this.cssCache.clear();
        this.sharedFontCssCache.clear();
      }
      const epoch = ++this.recordsEpoch;
      const pending = this.loadAllRecords()
        .then((records) => {
          if (this.recordsEpoch === epoch) {
            this.recordsFetchedAt = Date.now();
          }
          return records;
        })
        .catch((err) => {
          if (this.recordsPromise === pending) {
            this.recordsPromise = undefined;
          }
          throw err;
        });
      this.recordsFetchedAt = now;
      this.recordsPromise = pending;
    }
    return this.recordsPromise;
  }

  private async loadSharedFontCss(
    cacheKey: string,
    assetUrl: (themeId: string, assetPath: string) => string,
    useCache: boolean
  ): Promise<string> {
    if (!this.sharedAssetsRoot || !existsSync(join(this.sharedAssetsRoot, SHARED_FONT_CSS_PATH))) {
      return "";
    }
    const compute = async () => {
      const root = this.sharedAssetsRoot!;
      const layers = await resolveThemeLayers({
        manifest: {
          manifestVersion: 1,
          id: SHARED_THEME_ASSET_ID,
          entry: SHARED_FONT_CSS_PATH
        },
        sharedAssets: true,
        readCss: async (filePath) => {
          const safe = await resolveThemeFile(root, filePath);
          return readFile(safe, "utf8");
        },
        assetUrl
      });
      return layers.filter(Boolean).join("\n");
    };
    if (!useCache) {
      return compute();
    }
    let pending = this.sharedFontCssCache.get(cacheKey);
    if (!pending) {
      pending = compute().catch((err) => {
        this.sharedFontCssCache.delete(cacheKey);
        throw err;
      });
      this.sharedFontCssCache.set(cacheKey, pending);
    }
    return pending;
  }

  async listThemes(): Promise<DocumentThemeSummary[]> {
    return (await this.ensureRecords()).map(toSummary);
  }

  async getTheme(themeId?: string): Promise<DocumentThemeRecord> {
    const targetId = (themeId ?? this.defaultThemeId).trim() || this.defaultThemeId;
    const records = await this.ensureRecords();
    const hit = records.find((rec) => rec.manifest.id === targetId);
    if (!hit) {
      throw new UnsupportedDocumentThemeError(`不支持的文档主题：${targetId}`);
    }
    return hit;
  }

  async resolveThemeBundle(
    themeId?: string,
    options: ResolveDocumentThemeBundleOptions = {}
  ): Promise<ResolvedDocumentThemeBundle> {
    const rec = await this.getTheme(themeId);
    const registryState = await this.ensureFontPackRegistry();
    const recEpochAtStart = this.recordsEpoch;
    const fpEpochAtStart = this.fontPackEpoch;
    const { cacheKeyPrefix, canCache, assetUrl, fontPackUrl } = createUrlBuilders(options, {
      assetUrl: this.defaultAssetUrl,
      fontPackUrl: this.defaultFontPackUrl
    });
    const cacheKey = `${cacheKeyPrefix}:${registryState.fingerprint}:${rec.manifest.id}`;
    if (canCache) {
      const cached = this.cssCache.get(cacheKey);
      if (cached !== undefined) {
        return { summary: toSummary(rec), css: cached };
      }
    }

    const themeLayers = await resolveThemeLayers({
      manifest: {
        manifestVersion: 1,
        id: rec.manifest.id,
        ...(rec.manifest.base ? { base: rec.manifest.base } : {}),
        entry: rec.manifest.entry,
        ...(rec.manifest.print ? { print: rec.manifest.print } : {})
      },
      sharedAssets: rec.source === "bundled",
      readCss: async (filePath) => {
        const safe = await resolveThemeFile(rec.directory, filePath);
        return readFile(safe, "utf8");
      },
      assetUrl
    });

    const sharedFontCss =
      rec.source === "bundled" && this.sharedAssetsRoot
        ? await this.loadSharedFontCss(cacheKeyPrefix, assetUrl, canCache)
        : "";

    const themeFonts = rec.manifest.docxFonts?.faces ?? rec.manifest.docx?.fonts ?? [];
    // 直接复用同一次打包起点取得的字体包快照，避免异步读 CSS 期间 TTL 过期引发 TOCTOU 错配
    const { matches: matchedFonts } = this.matchFontPackFacesFromRegistry(
      [...themeFonts, ...this.extraCodeFontFaces],
      registryState
    );
    const fontPackCss = createFontPackCss(matchedFonts, fontPackUrl);

    const css = [sharedFontCss, ...themeLayers, fontPackCss, this.sharedPolishCss]
      .filter((part) => Boolean(part && part.trim()))
      .join("\n");

    if (canCache && this.recordsEpoch === recEpochAtStart && this.fontPackEpoch === fpEpochAtStart) {
      this.cssCache.set(cacheKey, css);
    }
    return { summary: toSummary(rec), css };
  }

  async readThemeStaticAsset(
    themeId: string,
    relativePath: string
  ): Promise<{ content: Buffer; contentType: string; filePath: string }> {
    let normalized: string;
    try {
      normalized = normalizeThemePath(relativePath);
    } catch (err) {
      throw new DocumentThemeAssetForbiddenError(err instanceof Error ? err.message : "主题资源路径非法");
    }
    if (!normalized) {
      throw new DocumentThemeAssetForbiddenError("主题资源路径不能为空");
    }
    if (this.allowedAssetExtensions) {
      const ext = extname(normalized).toLowerCase();
      if (!ext || !this.allowedAssetExtensions.has(ext)) {
        throw new DocumentThemeAssetForbiddenError("不支持的主题资源类型");
      }
    }
    let rootDir: string;
    if (themeId === SHARED_THEME_ASSET_ID) {
      if (!this.sharedAssetsRoot) {
        throw new DocumentThemeAssetNotFoundError("未配置共享字体资源根目录");
      }
      rootDir = this.sharedAssetsRoot;
    } else {
      rootDir = (await this.getTheme(themeId)).directory;
    }
    try {
      // 先解析真实路径再二次校验扩展名白名单，彻底封堵同目录 `bg.png -> theme.json` 符号链接绕过
      const resolvedPath = await resolveThemeFile(rootDir, normalized);
      if (this.allowedAssetExtensions) {
        const realExt = extname(resolvedPath).toLowerCase();
        if (!realExt || !this.allowedAssetExtensions.has(realExt)) {
          throw new DocumentThemeAssetForbiddenError("不支持的主题资源类型");
        }
      }
      return await readThemeAsset(rootDir, normalized);
    } catch (err) {
      if (err instanceof DocumentThemeAssetForbiddenError) {
        throw err;
      }
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        throw new DocumentThemeAssetNotFoundError("主题资源不存在");
      }
      if (err instanceof Error && /越界|不允许|不能为空/u.test(err.message)) {
        throw new DocumentThemeAssetForbiddenError(err.message);
      }
      throw err;
    }
  }

  async getInstalledFontPacks(): Promise<InstalledFontPack[]> {
    return this.ensureFontPacks();
  }

  /** 读取受校验字体包的 Web（WOFF2）或 DOCX（TrueType）资产 */
  async readFontPackAsset(
    packId: string,
    packVersion: string,
    faceId: string,
    kind: "web" | "docx"
  ): Promise<{ content: Uint8Array; contentType: string; sha256: string }> {
    const packs = await this.ensureFontPacks();
    const matched = findInstalledFontPackFace(packs, packId, packVersion, faceId);
    if (!matched) {
      throw new DocumentThemeAssetNotFoundError("未找到指定的字体包资源");
    }
    const asset = kind === "docx" ? matched.face.docx : matched.face.web;
    let content: Uint8Array;
    try {
      content = await readInstalledFontPackAsset(asset);
    } catch {
      throw new DocumentThemeAssetNotFoundError(
        `字体包资产缺失或校验失败：${packId}@${packVersion}/${faceId}`
      );
    }
    const fallbackMime = kind === "docx" ? "font/ttf" : "font/woff2";
    const detectedMime = getThemeAssetContentType(asset.path || (kind === "docx" ? "font.ttf" : "font.woff2"));
    return {
      content,
      contentType: detectedMime === "application/octet-stream" ? fallbackMime : detectedMime,
      sha256: asset.sha256
    };
  }

  async readFontPackWebAsset(
    packId: string,
    packVersion: string,
    faceId: string
  ): Promise<{ content: Uint8Array; contentType: string; sha256: string }> {
    return this.readFontPackAsset(packId, packVersion, faceId, "web");
  }

  /** 查询指定主题当前的字体包应用状态与诊断详情 */
  async getFontPackStatus(themeId?: string): Promise<DocumentThemeFontPackStatus> {
    const rec = await this.getTheme(themeId);
    const declaredFaces = rec.manifest.docxFonts?.faces ?? rec.manifest.docx?.fonts ?? [];
    const { registry, resolution } = await this.resolveThemeFontPackState([
      ...declaredFaces,
      ...this.extraCodeFontFaces
    ]);
    return {
      registryFingerprint: registry.fingerprint,
      appliedFaces: resolution.resolved.map((match) => ({
        family: match.request.family,
        weight: match.request.weight,
        style: match.request.style,
        packId: match.pack.id,
        packVersion: match.pack.version,
        faceId: match.face.id,
        webSha256: match.face.web.sha256,
        docxSha256: match.face.docx.sha256
      })),
      diagnostics: [...registry.diagnostics, ...resolution.diagnostics]
    };
  }

  /** 解析并读取主题嵌入式字体字节（合并字体包 TrueType 覆盖、拦截本地主题越权共享字体并校验总体积上限） */
  async readThemeFontAssets(
    themeId?: string,
    options: ReadThemeFontAssetsOptions = {}
  ): Promise<ResolvedThemeFontAsset[]> {
    const rec = await this.getTheme(themeId);
    const declaredFaces = rec.manifest.docxFonts?.faces ?? rec.manifest.docx?.fonts ?? [];
    const candidateFaces = [...declaredFaces, ...this.extraCodeFontFaces];
    if (candidateFaces.length === 0) {
      return [];
    }
    const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_THEME_FONT_TOTAL_BYTES;
    const uniqueCandidates: ThemeFontFaceDeclaration[] = [];
    const seenRefs = new Set<ThemeFontFaceDeclaration>();
    for (const face of [...declaredFaces, ...this.extraCodeFontFaces]) {
      if (!seenRefs.has(face)) {
        seenRefs.add(face);
        uniqueCandidates.push(face);
      }
    }
    const { matches } = await this.resolveThemeFontPackState(uniqueCandidates);
    const declaredSet = new Set(declaredFaces);
    const activeFaces = uniqueCandidates.filter((face) => declaredSet.has(face) || matches.has(face));
    if (activeFaces.length === 0) {
      return [];
    }

    // 串行检查文件体积并累计 totalBytes，超限立即中断，避免先全量读入内存导致 OOM
    const fonts: ResolvedThemeFontAsset[] = [];
    let totalBytes = 0;
    for (const face of activeFaces) {
      const matched = matches.get(face);
      if (matched) {
        totalBytes += matched.face.docx.bytes;
        if (totalBytes > maxTotalBytes) {
          throw new DocumentThemeAssetForbiddenError("DOCX 嵌入式字体资源总大小超出限制");
        }
        let bytes: Uint8Array;
        try {
          bytes = await readInstalledFontPackAsset(matched.face.docx);
        } catch {
          throw new DocumentThemeAssetNotFoundError(
            `字体包 DOCX 资产缺失或校验失败：${matched.pack.id}@${matched.pack.version}/${matched.face.id}`
          );
        }
        fonts.push({
          family: face.family,
          aliases: [...new Set([...(face.aliases ?? []), ...matched.face.targets])],
          source: `font-pack:${matched.pack.id}/${matched.pack.version}/${matched.face.id}/docx`,
          weight: face.weight ?? 400,
          style: face.style ?? "normal",
          license: matched.pack.license,
          content: bytes
        });
        continue;
      }
      const isShared = face.source.startsWith(SHARED_THEME_ASSET_SCHEME);
      if (isShared && rec.source !== "bundled") {
        throw new DocumentThemeAssetForbiddenError("本地主题禁止引用内置共享字体资产");
      }
      const targetRoot = isShared ? this.sharedAssetsRoot : rec.directory;
      const targetRel = isShared ? face.source.slice(SHARED_THEME_ASSET_SCHEME.length) : face.source;
      if (!targetRoot) {
        throw new DocumentThemeAssetNotFoundError("未配置共享字体资源根目录");
      }
      let safePath: string;
      try {
        safePath = await resolveThemeFile(targetRoot, targetRel);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR") {
          throw new DocumentThemeAssetNotFoundError(`DOCX 字体资源无效或缺失：${face.source}`);
        }
        throw new DocumentThemeAssetForbiddenError(err instanceof Error ? err.message : "字体路径非法");
      }
      const fileStat = await stat(safePath);
      totalBytes += fileStat.size;
      if (totalBytes > maxTotalBytes) {
        throw new DocumentThemeAssetForbiddenError("DOCX 嵌入式字体资源总大小超出限制");
      }
      const asset = await this.readThemeStaticAsset(
        isShared ? SHARED_THEME_ASSET_ID : rec.manifest.id,
        targetRel
      );
      if (!asset.contentType.startsWith("font/")) {
        throw new DocumentThemeAssetNotFoundError(`DOCX 字体资源无效或缺失：${face.source}`);
      }
      fonts.push({
        family: face.family,
        aliases: [...(face.aliases ?? [])],
        source: face.source,
        weight: face.weight ?? 400,
        style: face.style ?? "normal",
        ...(face.license ? { license: face.license } : {}),
        content: new Uint8Array(asset.content)
      });
    }
    return fonts;
  }

  invalidateCaches(): void {
    this.recordsEpoch += 1;
    this.fontPackEpoch += 1;
    this.recordsPromise = undefined;
    this.recordsFetchedAt = 0;
    this.fontPackRegistryPromise = undefined;
    this.fontPackRegistryFetchedAt = 0;
    this.lastFontPackFingerprint = "";
    this.reportedDiagnostics.clear();
    this.sharedFontCssCache.clear();
    this.cssCache.clear();
  }
}

/** 工厂函数：创建统一的文档主题与字体包注册表实例 */
export function createDocumentThemeRegistry(
  options: DocumentThemeRegistryOptions = {}
): DocumentThemeRegistry {
  return new DocumentThemeRegistry(options);
}
