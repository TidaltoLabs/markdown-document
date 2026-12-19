/**
 * 统一文档主题与受校验字体包注册表（Node 运行时）：
 * 聚合 `@tidaltolabs/markdown-themes/node`（内置 15 主题 + 可选外挂本地主题目录）与
 * `@tidaltolabs/markdown-font-pack`（SHA-256 校验发现、WOFF2/TTF 字体面解析与 CSS URL 重写），
 * 消除 `morphdoc-server` 与 `MorphDoc/packages/application` 的双份维护。
 */
import { existsSync } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  discoverFontPacks,
  findInstalledFontPackFace,
  readInstalledFontPackAsset,
  resolveFontPackFaces,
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

export interface DocumentThemeRegistryOptions {
  /** 可选外挂本地主题目录（默认不扫描） */
  localThemesDir?: string | undefined;
  /** 外挂本地主题与内置主题 ID 冲突时是否允许覆盖，默认 false（发出警告并保留内置主题） */
  allowLocalOverride?: boolean | undefined;
  /** 可选字体包安装根目录 */
  fontPackRoot?: string | undefined;
  /** 可选共享字体资源根目录（用于解析 `theme-shared:` 引用） */
  sharedAssetsRoot?: string | undefined;
  /** 可选默认主题 ID（默认 `"formal-report"`） */
  defaultThemeId?: string | undefined;
  /** 可选额外注入的代码/等宽字体声明 */
  extraCodeFontFaces?: readonly ThemeFontFaceDeclaration[] | undefined;
  /** 可选警告回调 */
  onWarning?: ((message: string) => void) | undefined;
  /** 可选额外 CSS 层（拼接在主题样式之后） */
  sharedPolishCss?: string | undefined;
}

interface MatchedFontPackFace {
  pack: InstalledFontPack;
  face: InstalledFontPackFace;
}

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

function createUrlBuilders(options: ResolveDocumentThemeBundleOptions = {}) {
  const mode = options.assetMode ?? "loopback";
  const defaultAssetUrl =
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

  const defaultFontPackUrl =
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

  return {
    cacheKeyPrefix: mode === "public" ? `public:${options.apiPrefix ?? "/api/v1"}` : "loopback",
    assetUrl: options.assetUrl ?? defaultAssetUrl,
    fontPackUrl: options.fontPackUrl ?? defaultFontPackUrl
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
 * 统一文档主题与字体包注册表实例（供 `morphdoc-server` 与 `MorphDoc` 桌面/Web 共用）。
 */
export class DocumentThemeRegistry {
  private readonly defaultThemeId: string;
  private readonly localThemesDir?: string | undefined;
  private readonly allowLocalOverride: boolean;
  private readonly fontPackRoot?: string | undefined;
  private readonly sharedAssetsRoot?: string | undefined;
  private readonly extraCodeFontFaces: readonly ThemeFontFaceDeclaration[];
  private readonly onWarning?: ((message: string) => void) | undefined;
  private readonly sharedPolishCss: string;
  private recordsPromise?: Promise<DocumentThemeRecord[]> | undefined;
  private fontPacksPromise?: Promise<InstalledFontPack[]> | undefined;
  private readonly sharedFontCssCache = new Map<string, Promise<string>>();
  private readonly cssCache = new Map<string, string>();

  constructor(options: DocumentThemeRegistryOptions = {}) {
    this.defaultThemeId = options.defaultThemeId ?? "formal-report";
    this.localThemesDir = options.localThemesDir;
    this.allowLocalOverride = options.allowLocalOverride ?? false;
    this.fontPackRoot = options.fontPackRoot;
    this.sharedAssetsRoot = options.sharedAssetsRoot;
    this.extraCodeFontFaces = options.extraCodeFontFaces ?? [];
    this.onWarning = options.onWarning;
    this.sharedPolishCss = options.sharedPolishCss ?? "";
  }

  private async ensureFontPacks(): Promise<InstalledFontPack[]> {
    if (!this.fontPackRoot) {
      return [];
    }
    if (!this.fontPacksPromise) {
      this.fontPacksPromise = (async () => {
        const result = await discoverFontPacks({ roots: [this.fontPackRoot!] });
        for (const diag of result.diagnostics) {
          if (diag.severity === "error" || diag.severity === "warning") {
            const target = diag.packId
              ? `${diag.packId}${diag.packVersion ? `@${diag.packVersion}` : ""}`
              : diag.root ?? "font-pack";
            this.onWarning?.(`已忽略字体包 ${target}（${diag.code}）：${diag.message}`);
          }
        }
        return result.packs;
      })().catch((error) => {
        this.fontPacksPromise = undefined;
        throw error;
      });
    }
    return this.fontPacksPromise;
  }

  private async matchFontPackFaces(
    faces: readonly ThemeFontFaceDeclaration[]
  ): Promise<Map<ThemeFontFaceDeclaration, MatchedFontPackFace>> {
    const matched = new Map<ThemeFontFaceDeclaration, MatchedFontPackFace>();
    if (faces.length === 0 || !this.fontPackRoot) {
      return matched;
    }
    const packs = await this.ensureFontPacks();
    if (packs.length === 0) {
      return matched;
    }
    const requests = faces.map((face) => ({
      family: face.family,
      aliases: face.aliases as readonly string[] | undefined,
      weight: face.weight ?? 400,
      style: face.style ?? "normal"
    }));
    const resolution = resolveFontPackFaces(requests, packs);
    for (const hit of resolution.resolved) {
      const idx = requests.findIndex(
        (req) => req.family === hit.request.family && req.weight === hit.request.weight && req.style === hit.request.style && req.aliases === hit.request.aliases
      );
      const sourceFace = idx >= 0 ? faces[idx] : undefined;
      if (sourceFace && !matched.has(sourceFace)) {
        matched.set(sourceFace, { pack: hit.pack, face: hit.face });
      }
    }
    return matched;
  }

  private async loadAllRecords(): Promise<DocumentThemeRecord[]> {
    const builtinRoot = getBuiltinThemesRoot();
    const bundled = await Promise.all(
      BUILTIN_THEME_IDS.map((id) => {
        const dirName = BUILTIN_DIR_ALIASES[id] ?? id;
        return readThemeRecord(join(builtinRoot, dirName), id, "bundled");
      })
    );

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
          if (!isInsideDirectory(trustedRoot, actualDir)) {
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
    if (!this.recordsPromise) {
      this.recordsPromise = this.loadAllRecords().catch((err) => {
        this.recordsPromise = undefined;
        throw err;
      });
    }
    return this.recordsPromise;
  }

  private async loadSharedFontCss(
    cacheKey: string,
    assetUrl: (themeId: string, assetPath: string) => string,
    useCache: boolean
  ): Promise<string> {
    if (!this.sharedAssetsRoot) {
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
    const { cacheKeyPrefix, assetUrl, fontPackUrl } = createUrlBuilders(options);
    const canCache = !options.assetUrl && !options.fontPackUrl;
    const cacheKey = `${cacheKeyPrefix}:${rec.manifest.id}`;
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
    const matchedFonts = await this.matchFontPackFaces([
      ...themeFonts,
      ...this.extraCodeFontFaces
    ]);
    const fontPackCss = createFontPackCss(matchedFonts, fontPackUrl);

    const css = [sharedFontCss, ...themeLayers, fontPackCss, this.sharedPolishCss]
      .filter((part) => Boolean(part && part.trim()))
      .join("\n");

    if (canCache) {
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
      return await readThemeAsset(rootDir, normalized);
    } catch (err) {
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

  async readFontPackWebAsset(
    packId: string,
    packVersion: string,
    faceId: string
  ): Promise<{ content: Uint8Array; contentType: string; sha256: string }> {
    const packs = await this.ensureFontPacks();
    const matched = findInstalledFontPackFace(packs, packId, packVersion, faceId);
    if (!matched) {
      throw new DocumentThemeAssetNotFoundError("未找到指定的字体包资源");
    }
    const content = await readInstalledFontPackAsset(matched.face.web);
    return {
      content,
      contentType: getThemeAssetContentType(matched.face.web.path || "font.woff2"),
      sha256: matched.face.web.sha256
    };
  }

  invalidateCaches(): void {
    this.recordsPromise = undefined;
    this.fontPacksPromise = undefined;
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
