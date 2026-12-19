import { EventEmitter } from "node:events";
import { mkdtemp, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage } from "node:http";

const mockHttpsRequest = vi.fn();
vi.mock("node:https", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:https")>();
  return { ...actual, request: (...args: unknown[]) => mockHttpsRequest(...args) };
});
import {
  buildSampleFrontMatter,
  createEmptyFrontMatterForm,
  formatYamlScalar,
  lineIndent,
  parseFrontMatterYaml,
  serializeFrontMatterYaml,
  splitCommaOrList,
  unquoteYamlScalar
} from "../src/front-matter/index.js";
import {
  DocumentThemeAssetForbiddenError,
  DocumentThemeAssetNotFoundError,
  UnsupportedDocumentThemeError,
  assertSafeSvgMarkup,
  createDocumentThemeRegistry,
  createSafeImageResolver,
  detectImageContentType,
  downloadRemoteImage,
  isPrivateIpAddress,
  isRemoteImageUrlAllowed,
  normalizeAssetPath,
  normalizeFrontMatterError,
  parseAndValidateDataImageUri,
  parseIpv6Groups,
  parseUploadedResources,
  resolveShouldHideCover
} from "../src/node/index.js";
import { MarkdownDocumentParseError } from "../src/renderer/render-markdown.js";
import {
  computeMarkdownStats,
  createMarkdownCodeBlock,
  createMarkdownImage,
  createMarkdownLink,
  createMarkdownTable,
  extractEditableBlocks,
  extractMarkdownHeadings,
  findActiveOutlineHeadingId,
  findEditableBlockAtOffset,
  findMarkdownLineForPreviewDoubleClick,
  formatMarkdownBlockInsertion,
  formatStudioApplySnippet,
  getScrollProgress,
  getSyncedScrollTop,
  resolveStudioWritebackEdit,
  setMarkdownHeading,
  toggleMarkdownLinePrefix,
  wrapMarkdownSelection
} from "../src/source/index.js";

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const tempDirs: string[] = [];
async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("front-matter 与 yaml-scalar 边界覆盖", () => {
  it("支持双引号转义、单引号反转义、保留字引号与列表拆分", () => {
    expect(unquoteYamlScalar('"a\\\\b\\"c\\n\\r\\t"')).toBe('a\\b"c\n\r\t');
    expect(unquoteYamlScalar("'it''s'")).toBe("it's");
    expect(unquoteYamlScalar("plain")).toBe("plain");
    expect(formatYamlScalar("")).toBe('""');
    expect(formatYamlScalar("true")).toBe('"true"');
    expect(formatYamlScalar("a: b\nc\t\"d\"\\e")).toBe('"a: b\\nc\\t\\"d\\"\\\\e"');
    expect(formatYamlScalar("normal")).toBe("normal");
    expect(splitCommaOrList("甲，乙, 丙；丁; ")).toEqual(["甲", "乙", "丙", "丁"]);
    expect(lineIndent("   x")).toBe(3);
  });

  it("完整覆盖 front-matter 五种文档画像解析、序列化与未知键透传", () => {
    const empty = createEmptyFrontMatterForm("standard");
    expect(empty.profile).toBe("standard");

    for (const profile of ["standard", "official", "briefing", "project-report", "tender"] as const) {
      const sample = buildSampleFrontMatter(profile);
      const yaml = serializeFrontMatterYaml(sample);
      const roundtrip = parseFrontMatterYaml(yaml);
      expect(roundtrip.profile).toBe(profile);
      expect(roundtrip.title).toBe(sample.title);
    }

    const withExtra = [
      "title: '带''引号'",
      "customKey: keep-me",
      "keywords:",
      "  - 标签A",
      "  - \"标签B\"",
      "document:",
      "  profile: custom-kind",
      "  date: 2026-01-01",
      "  version: v0.9",
      "  issuer: 办公室",
      "  copyTo:",
      "    - 财务部",
      "    - 法务部",
      "  extraDocKey: keep-doc"
    ].join("\n");
    const parsed = parseFrontMatterYaml(`date: 2026-12-19\nversion: v2.0\n${withExtra}`);
    expect(parsed.title).toBe("带'引号");
    expect(parsed.profile).toBe("standard");
    expect(parsed.extraDocumentLines.some((l) => l.includes("custom-kind"))).toBe(true);
    expect(parsed.extraTopLevelLines.some((l) => l.includes("customKey"))).toBe(true);
    expect(parsed.extraDocumentLines.some((l) => l.includes("extraDocKey"))).toBe(true);
    expect(parsed.extraDocumentLines.some((l) => l.includes("2026-01-01"))).toBe(true);
    expect(parsed.extraDocumentLines.some((l) => l.includes("v0.9"))).toBe(true);
    const resOff = parseFrontMatterYaml("document:\n  profile: official\n  issuer: 办公厅\n  copyTo: [财务, 法务]");
    expect(resOff.profile).toBe("official");
    expect(resOff.officialIssuer).toBe("办公厅");
    const reserialized = serializeFrontMatterYaml(parsed);
    expect(reserialized).toContain("customKey: keep-me");
    expect(reserialized).toContain("extraDocKey: keep-doc");
  });
});

describe("node/image-resolver 与 constants 安全分支覆盖", () => {
  it("constants 辅助函数覆盖封面开关与错误归一化", () => {
    expect(resolveShouldHideCover(true, false)).toBe(true);
    expect(resolveShouldHideCover(true, true)).toBe(false);
    expect(resolveShouldHideCover(false, false)).toBe(false);
    expect(normalizeFrontMatterError(new Error("YAML 解析失败")).code).toBe("INVALID_FRONT_MATTER");
    expect(normalizeFrontMatterError("raw error").message).toBe("raw error");
    const parseErr = new MarkdownDocumentParseError("解析失败");
    (parseErr as { line?: number }).line = 3;
    expect(normalizeFrontMatterError(parseErr)).toEqual({ code: "INVALID_FRONT_MATTER", message: "解析失败", line: 3 });
  });

  it("SSRF IPv4/IPv6/6to4/NAT64/ZoneID 与白名单边界", () => {
    expect(parseIpv6Groups("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6Groups("[::ffff:192.168.1.1%eth0]")).not.toBeNull();
    expect(parseIpv6Groups("not-an-ip")).toBeNull();
    expect(parseIpv6Groups("1::2::3")).toBeNull();

    expect(isPrivateIpAddress("127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("10.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("172.16.0.1")).toBe(true);
    expect(isPrivateIpAddress("192.168.1.1")).toBe(true);
    expect(isPrivateIpAddress("169.254.169.254")).toBe(true);
    expect(isPrivateIpAddress("100.64.0.1")).toBe(true);
    expect(isPrivateIpAddress("8.8.8.8")).toBe(false);
    expect(isPrivateIpAddress("::")).toBe(true);
    expect(isPrivateIpAddress("fe80::1%en0")).toBe(true);
    expect(isPrivateIpAddress("fc00::1")).toBe(true);
    expect(isPrivateIpAddress("ff02::1")).toBe(true);
    expect(isPrivateIpAddress("2001:db8::1")).toBe(true);
    expect(isPrivateIpAddress("64:ff9b::10.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("2002:0a00:0001::1")).toBe(true);
    expect(isPrivateIpAddress("2606:4700:4700::1111")).toBe(false);

    expect(isRemoteImageUrlAllowed("https://cdn.example.com/a.png", { enabled: false, allowlist: "*" })).toBe(false);
    expect(isRemoteImageUrlAllowed("ftp://cdn.example.com/a.png", { enabled: true, allowlist: "*" })).toBe(false);
    expect(isRemoteImageUrlAllowed("https://user:pass@cdn.example.com/a.png", { enabled: true, allowlist: "*" })).toBe(false);
    expect(isRemoteImageUrlAllowed("not-a-url", { enabled: true, allowlist: "*" })).toBe(false);
    expect(isRemoteImageUrlAllowed("https://cdn.example.com/a.png", { enabled: true, allowlist: [] })).toBe(false);
    expect(isRemoteImageUrlAllowed("https://cdn.example.com/a.png", { enabled: true, allowlist: ["https://cdn.example.com"] })).toBe(true);
    expect(isRemoteImageUrlAllowed("https://cdn.example.com/img/a.png", { enabled: true, allowlist: ["https://cdn.example.com/img/"] })).toBe(true);
    expect(isRemoteImageUrlAllowed("https://cdn.example.com/img/a.png", { enabled: true, allowlist: ["https://cdn.example.com/img"] })).toBe(true);
    expect(isRemoteImageUrlAllowed("https://cdn.example.com/other/a.png", { enabled: true, allowlist: ["invalid", "https://cdn.example.com/img/"] })).toBe(false);
  });

  it("魔数检测、SVG 安全检查、路径规范化与内联 data URI 校验", () => {
    expect(detectImageContentType(VALID_PNG)).toBe("image/png");
    expect(detectImageContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectImageContentType(Buffer.from("GIF89a......"))).toBe("image/gif");
    expect(detectImageContentType(Buffer.from("RIFF\x00\x00\x00\x00WEBP"))).toBe("image/webp");
    expect(detectImageContentType(Buffer.from("\x00\x00\x00\x1cftypavif\x00\x00\x00\x00avif"))).toBe("image/avif");
    expect(detectImageContentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe("image/svg+xml");
    expect(() => assertSafeSvgMarkup("<svg><script>alert(1)</script></svg>")).toThrow("不安全");
    expect(() => assertSafeSvgMarkup('<svg onclick="alert(1)"/>')).toThrow("不安全");
    expect(() => assertSafeSvgMarkup('<!DOCTYPE svg [<!ENTITY xxe "x">]><svg/>')).toThrow("不安全");
    expect(() => assertSafeSvgMarkup('<svg><svg:script>alert(1)</svg:script></svg>')).toThrow("不安全");
    expect(() => assertSafeSvgMarkup('<svg><a href="&#x6a;avascript:alert(1)"/></svg>')).toThrow("不安全");
    expect(() => assertSafeSvgMarkup('<svg><animate attributeName="href" values="javascript:1"/></svg>')).toThrow("不安全");

    expect(normalizeAssetPath("assets/./a%20b.png?v=1")).toBe("assets/a b.png");
    expect(() => normalizeAssetPath("/etc/passwd")).toThrow("绝对");
    expect(() => normalizeAssetPath("../secret.png")).toThrow("越过");
    expect(() => normalizeAssetPath("%E0%A4%A")).toThrow("编码无效");

    expect(parseUploadedResources(undefined).size).toBe(0);
    expect(() => parseUploadedResources("bad")).toThrow("数组");
    expect(() => parseUploadedResources([{}])).toThrow("格式无效");
    expect(() =>
      parseUploadedResources([
        { path: "a.png", data: VALID_PNG.toString("base64") },
        { path: "a.png", data: VALID_PNG.toString("base64") }
      ])
    ).toThrow("重复");

    const svgUri = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(parseAndValidateDataImageUri(svgUri).contentType).toBe("image/svg+xml");
    expect(() => parseAndValidateDataImageUri("bad-uri")).toThrow("格式无效");
    expect(() => parseAndValidateDataImageUri("data:text/html,hi")).toThrow("MIME");
    expect(() => parseAndValidateDataImageUri(`data:image/jpeg;base64,${VALID_PNG.toString("base64")}`)).toThrow("不匹配");
    expect(() => parseAndValidateDataImageUri("data:image/svg+xml,%E0%A4%A")).toThrow("编码无效");
  });

  it("downloadRemoteImage 覆盖重定向、非公网阻断、HTTP 错误与成功流读取", async () => {
    const publicDns = vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) as never;
    const privateDns = vi.fn(async () => [{ address: "10.0.0.1", family: 4 }]) as never;

    await expect(
      downloadRemoteImage(
        "https://cdn.example.com/a.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        vi.fn(),
        privateDns
      )
    ).rejects.toThrow("非公网");

    await expect(
      downloadRemoteImage(
        "http://localhost/a.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        vi.fn(),
        publicDns
      )
    ).rejects.toThrow("本地回环");

    await expect(
      downloadRemoteImage(
        "http://127.0.0.1/a.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        vi.fn(),
        publicDns
      )
    ).rejects.toThrow("非公网");

    let callCount = 0;
    const redirectThenOk = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(null, { status: 302, headers: { location: "https://cdn.example.com/real.png" } });
      }
      return new Response(VALID_PNG, { status: 200, headers: { "content-type": "image/png" } });
    });
    const img = await downloadRemoteImage(
      "https://cdn.example.com/a.png",
      { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
      redirectThenOk as never,
      publicDns
    );
    expect(img.contentType).toBe("image/png");

    await expect(
      downloadRemoteImage(
        "https://cdn.example.com/404.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        vi.fn(async () => new Response("nope", { status: 404 })) as never,
        publicDns
      )
    ).rejects.toThrow("HTTP 404");

    await expect(
      downloadRemoteImage(
        "https://cdn.example.com/loop.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://cdn.example.com/loop.png" } })) as never,
        publicDns
      )
    ).rejects.toThrow("重定向次数过多");

    // 验证默认 fetcher 走 pinned-IP 通道：lookup 严格返回已校验公网 IP，并覆盖 302 / 200 / 404
    const makeFakeResp = (statusCode: number, headers: Record<string, string>, chunks: Buffer[]) => {
      const res = new EventEmitter() as IncomingMessage & EventEmitter;
      res.statusCode = statusCode;
      res.headers = headers;
      res.resume = () => res;
      res.destroy = () => res;
      queueMicrotask(() => {
        for (const c of chunks) res.emit("data", c);
        res.emit("end");
      });
      return res;
    };
    const capturedLookupIps: string[] = [];
    let step = 0;
    mockHttpsRequest.mockImplementation(
      (
        _url: URL,
        opts: {
          lookup: (
            h: string,
            o: { all?: boolean },
            cb: (e: null, addr: string | Array<{ address: string; family: number }>, fam?: number) => void
          ) => void;
        },
        cb: (res: IncomingMessage) => void
      ) => {
        // 验证 Node 20+/22 Happy Eyeballs `{ all: true }` 数组回调与传统单地址回调双兼容
        opts.lookup("cdn.example.com", { all: true }, (_e, addrs) => {
          expect(Array.isArray(addrs)).toBe(true);
          capturedLookupIps.push((addrs as Array<{ address: string }>)[0]!.address);
        });
        opts.lookup("cdn.example.com", {}, (_e, addr) => {
          expect(typeof addr).toBe("string");
        });
        const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
        req.destroy = () => undefined;
        req.end = () => {
          step += 1;
          if (step === 1) {
            cb(makeFakeResp(302, { location: "https://cdn.example.com/final.png" }, []));
          } else if (step === 2) {
            cb(makeFakeResp(200, { "content-type": "image/png" }, [VALID_PNG]));
          } else {
            cb(makeFakeResp(404, {}, []));
          }
        };
        return req;
      }
    );
    const pinnedImg = await downloadRemoteImage(
      "https://cdn.example.com/start.png",
      { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
      fetch,
      publicDns
    );
    expect(pinnedImg.contentType).toBe("image/png");
    expect(capturedLookupIps).toEqual(["93.184.216.34", "93.184.216.34"]);
    await expect(
      downloadRemoteImage(
        "https://cdn.example.com/404.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        fetch,
        publicDns
      )
    ).rejects.toThrow("HTTP 404");

    mockHttpsRequest.mockImplementationOnce((_u: URL, _o: unknown, cb: (r: IncomingMessage) => void) => {
      const req = new EventEmitter() as EventEmitter & { end: () => void; destroy: () => void };
      req.destroy = () => undefined;
      req.end = () => cb(makeFakeResp(200, { "content-length": String(9 * 1024 * 1024) }, []));
      return req;
    });
    await expect(
      downloadRemoteImage(
        "https://cdn.example.com/big.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        fetch,
        publicDns
      )
    ).rejects.toThrow("单文件大小限制");
  });

  it("createSafeImageResolver 覆盖 localRoot、符号链接越界拦截与远程缓存", async () => {
    const root = await makeTempDir("md-doc-img-");
    const outside = await makeTempDir("md-doc-out-");
    await writeFile(join(root, "ok.png"), VALID_PNG);
    await writeFile(join(outside, "secret.png"), VALID_PNG);
    await symlink(join(outside, "secret.png"), join(root, "escape.png"));

    const remoteLoader = vi.fn(async () => ({ content: VALID_PNG, contentType: "image/png" }));
    const resolver = createSafeImageResolver({
      localRoot: root,
      policy: { enabled: true, allowlist: ["https://cdn.example.com/"] },
      remoteLoader
    });
    const res = await resolver(
      [
        "![local](./ok.png)",
        "![escape](./escape.png)",
        "![remote](https://cdn.example.com/a.png)",
        "![blocked](https://evil.example.com/x.png)"
      ].join("\n")
    );
    expect(res.sources.get("./ok.png")).toMatch(/^data:image\/png;base64,/);
    expect(res.sources.get("./escape.png")).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(res.sources.get("https://cdn.example.com/a.png")).toMatch(/^data:image\/png;base64,/);
    expect(res.warnings.length).toBe(2);

    // 二次请求命中缓存
    await resolver("![remote](https://cdn.example.com/a.png)");
    expect(remoteLoader).toHaveBeenCalledTimes(1);
  });
});

describe("node/theme-registry 覆盖本地主题、缓存、资源读取与错误类型", () => {
  it("支持内置主题读取、public/loopback 模式、外挂本地主题覆盖与越界防护", async () => {
    const localRoot = await makeTempDir("md-doc-themes-");
    const outside = await makeTempDir("md-doc-theme-out-");
    const customDir = join(localRoot, "custom-sample");
    await mkdir(customDir);
    await writeFile(
      join(customDir, "theme.json"),
      JSON.stringify({
        manifestVersion: 1,
        id: "custom-sample",
        name: "自定义示例",
        version: "1.0.0",
        description: "测试主题",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        domPreset: "generic",
        defaultFontSize: "16px",
        supportedFeatures: ["code", "table"],
        category: "general",
        compatibleProfiles: ["project-report"],
        entry: "theme.css"
      })
    );
    await writeFile(join(customDir, "theme.css"), "body { color: #123456; }");
    await writeFile(join(customDir, "logo.png"), VALID_PNG);
    await symlink(outside, join(localRoot, "escape-link"));

    const warnings: string[] = [];
    const registry = createDocumentThemeRegistry({
      localThemesDir: localRoot,
      onWarning: (msg) => warnings.push(msg)
    });

    const list = await registry.listThemes();
    expect(list.some((t) => t.id === "custom-sample" && t.source === "local")).toBe(true);
    expect(warnings.some((w) => w.includes("越界"))).toBe(true);

    const loopback = await registry.resolveThemeBundle("custom-sample", { assetMode: "loopback" });
    const cached = await registry.resolveThemeBundle("custom-sample", { assetMode: "loopback" });
    expect(loopback.css).toBe(cached.css);
    const pub = await registry.resolveThemeBundle("formal-report", { assetMode: "public", apiPrefix: "/api" });
    expect(pub.css.length).toBeGreaterThan(0);

    const asset = await registry.readThemeStaticAsset("custom-sample", "logo.png");
    expect(asset.contentType).toBe("image/png");

    await expect(registry.getTheme("non-existent-theme")).rejects.toBeInstanceOf(UnsupportedDocumentThemeError);
    await expect(registry.readThemeStaticAsset("custom-sample", "")).rejects.toBeInstanceOf(DocumentThemeAssetForbiddenError);
    await expect(registry.readThemeStaticAsset("custom-sample", "missing.png")).rejects.toBeInstanceOf(DocumentThemeAssetNotFoundError);
    await expect(registry.readThemeStaticAsset("_shared", "x.css")).rejects.toBeInstanceOf(DocumentThemeAssetNotFoundError);

    expect(await registry.getInstalledFontPacks()).toEqual([]);
    await expect(registry.readFontPackWebAsset("p", "1.0.0", "f")).rejects.toBeInstanceOf(DocumentThemeAssetNotFoundError);

    registry.invalidateCaches();
    expect((await registry.listThemes()).length).toBeGreaterThan(15);

    // 覆盖 sharedAssetsRoot、allowLocalOverride、本地冲突警告与 fontPackRoot 发现路径
    const sharedRoot = await makeTempDir("md-doc-shared-");
    await mkdir(join(sharedRoot, "official-fonts"), { recursive: true });
    await writeFile(join(sharedRoot, "official-fonts", "fonts.css"), '@font-face { src: url("./test.woff2"); } /* shared fonts */');
    const fontPackRoot = await makeTempDir("md-doc-fp-");
    const overrideDir = join(localRoot, "formal-report");
    await mkdir(overrideDir);
    await writeFile(
      join(overrideDir, "theme.json"),
      JSON.stringify({
        manifestVersion: 1,
        id: "formal-report",
        name: "覆盖正式报告",
        version: "1.0.0",
        description: "覆盖测试",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        domPreset: "generic",
        defaultFontSize: "16px",
        supportedFeatures: ["code"],
        category: "formal",
        compatibleProfiles: ["project-report"],
        entry: "theme.css"
      })
    );
    await writeFile(join(overrideDir, "theme.css"), "body { font-size: 15px; }");
    const badDir = join(localRoot, "broken-theme");
    await mkdir(badDir);
    await writeFile(join(badDir, "theme.json"), "{invalid json");

    const warn2: string[] = [];
    const strictReg = createDocumentThemeRegistry({
      localThemesDir: localRoot,
      allowLocalOverride: false,
      sharedAssetsRoot: sharedRoot,
      fontPackRoot,
      onWarning: (msg) => warn2.push(msg)
    });
    const bundledRes = await strictReg.resolveThemeBundle("formal-report", { assetMode: "loopback" });
    expect(bundledRes.css).toContain("shared fonts");
    expect(warn2.some((w) => w.includes("冲突"))).toBe(true);
    expect(warn2.some((w) => w.includes("无效本地主题"))).toBe(true);
    const sharedAsset = await strictReg.readThemeStaticAsset("_shared", "official-fonts/fonts.css");
    expect(sharedAsset.contentType).toContain("css");
    // 路径穿越必须包装为 403 DocumentThemeAssetForbiddenError
    await expect(strictReg.readThemeStaticAsset("custom-sample", "../secret.css")).rejects.toBeInstanceOf(
      DocumentThemeAssetForbiddenError
    );

    // 验证自定义 assetUrl 不污染 sharedFontCssCache
    const customBundle = await strictReg.resolveThemeBundle("formal-report", {
      assetMode: "loopback",
      assetUrl: (id, p) => `/custom-prefix/${id}/${p}`
    });
    expect(customBundle.css).toContain("/custom-prefix/");
    const defaultBundleAfter = await strictReg.resolveThemeBundle("formal-report", { assetMode: "loopback" });
    expect(defaultBundleAfter.css).not.toContain("/custom-prefix/");

    const overrideReg = createDocumentThemeRegistry({
      localThemesDir: localRoot,
      allowLocalOverride: true,
      sharedAssetsRoot: sharedRoot,
      extraCodeFontFaces: [{ family: "MissingMono", source: "x.woff2" }]
    });
    const overridden = await overrideReg.getTheme("formal-report");
    expect(overridden.source).toBe("local");
    expect((await overrideReg.resolveThemeBundle("formal-report")).css).toContain("15px");
    expect((await overrideReg.resolveThemeBundle("formal-report", { assetUrl: (id, p) => `/c/${id}/${p}` })).css).toContain("15px");
  });
});

describe("source 模块完整分支覆盖", () => {
  it("覆盖 studio-writeback 增改删、front-matter、inline math 与换行拼接", () => {
    // 新增与删除 front-matter
    const addFm = resolveStudioWritebackEdit("正文", { kind: "front-matter", code: "title: A" }, null, { from: 0, to: 0 });
    expect(addFm.insert).toBe("---\ntitle: A\n---\n\n");
    const emptyAdd = resolveStudioWritebackEdit("正文", { kind: "front-matter", code: "  " }, null, { from: 0, to: 0 });
    expect(emptyAdd.insert).toBe("");

    const withFm = "---\ntitle: A\n---\n\n正文";
    const blocks = extractEditableBlocks(withFm);
    const delFm = resolveStudioWritebackEdit(withFm, { kind: "front-matter", code: "" }, blocks[0]!, { from: 0, to: 0 });
    expect(delFm.isExisting).toBe(true);
    expect(delFm.insert).toBe("");
    const updFm = resolveStudioWritebackEdit(withFm, { kind: "front-matter", code: "title: B" }, blocks[0]!, { from: 0, to: 0 });
    expect(updFm.insert).toContain("title: B");

    // inline math / echarts / block math
    expect(formatStudioApplySnippet({ kind: "math", code: "a+b\nc", mathMode: "inline" })).toBe("$a+b c$");
    expect(formatStudioApplySnippet({ kind: "math", code: "x^2", mathMode: "block" })).toBe("$$\nx^2\n$$");
    expect(formatStudioApplySnippet({ kind: "echarts", code: "chart: bar" })).toContain("```echarts");
    const inlineEdit = resolveStudioWritebackEdit("a b", { kind: "math", code: "x", mathMode: "inline" }, null, { from: 2, to: 2 });
    expect(inlineEdit.insert).toBe("$x$");
    const blockEdit = resolveStudioWritebackEdit("前文\n后文", { kind: "mermaid", code: "graph TD\nA-->B" }, null, { from: 3, to: 3 });
    expect(blockEdit.insert.startsWith("\n")).toBe(true);

    expect(findEditableBlockAtOffset(blocks, 0, "front-matter")?.kind).toBe("front-matter");
    expect(findEditableBlockAtOffset(blocks, 100, "mermaid")).toBeUndefined();
  });

  it("覆盖 markdown-fences、scroll-sync、text-transforms 剩余分支", async () => {
    const complexMd = [
      "---",
      "title: 测试",
      "---",
      "# H1",
      "```echarts",
      "type: bar",
      "```",
      "$$",
      "E=mc^2",
      "$$",
      "```ts",
      "const a = 1;",
      "```",
      "## H2"
    ].join("\n");
    const blocks = extractEditableBlocks(complexMd);
    expect(blocks.map((b) => b.kind)).toEqual(["front-matter", "echarts", "math"]);
    expect(computeMarkdownStats(complexMd).lines).toBe(14);
    expect(extractMarkdownHeadings(complexMd).map((h) => h.level)).toEqual([1, 2]);
    expect(getScrollProgress({ scrollTop: 0, scrollHeight: 100, clientHeight: 100 })).toBe(0);
    expect(getSyncedScrollTop({ scrollTop: 0, scrollHeight: 100, clientHeight: 100 }, { scrollTop: 0, scrollHeight: 400, clientHeight: 100 })).toBe(0);
    expect(findActiveOutlineHeadingId(100, [])).toBeUndefined();
    expect(findMarkdownLineForPreviewDoubleClick(complexMd, { textSnippet: "const a = 1" })).toBeGreaterThan(0);
    expect(findMarkdownLineForPreviewDoubleClick(complexMd, { textSnippet: "不存在的片段XYZ" })).toBeUndefined();
    expect(findMarkdownLineForPreviewDoubleClick("", { textSnippet: "x" })).toBeUndefined();
    expect(findMarkdownLineForPreviewDoubleClick("# **加粗标题内容**\n正文", { textSnippet: "加粗标题内容" })).toBe(1);
    const singleMathBlocks = extractEditableBlocks("前文\n\n$$ a^2 + b^2 = c^2 $$\n\n后文");
    expect(singleMathBlocks).toHaveLength(1);
    expect(singleMathBlocks[0]?.kind).toBe("math");
    expect(findEditableBlockAtOffset(singleMathBlocks, 10)?.kind).toBe("math");
    expect(resolveStudioWritebackEdit("前\n\n后", { kind: "mermaid", code: "graph LR\nA-->B" }, null, { from: 0, to: 0 }).insert).toContain("```mermaid");
    expect(resolveStudioWritebackEdit("", { kind: "front-matter", code: "title: X" }, null, { from: 0, to: 0 }).insert).toBe("---\ntitle: X\n---");
    expect(resolveStudioWritebackEdit("\n正文", { kind: "front-matter", code: "title: X" }, null, { from: 0, to: 0 }).insert).toBe("---\ntitle: X\n---\n");
    expect(resolveStudioWritebackEdit("\uFEFF正文", { kind: "front-matter", code: "title: X" }, null, { from: 0, to: 0 }).from).toBe(1);
    expect(resolveStudioWritebackEdit("前\n后", { kind: "mermaid", code: "graph TD" }, null, { from: 2, to: 2 }).insert).toContain("\n```mermaid");
    expect(extractEditableBlocks("")).toEqual([]);
    expect(extractEditableBlocks("```mermaid\n未闭合")).toEqual([]);
    expect(extractEditableBlocks("```ts\n未闭合\n```mermaid\ngraph TD\nA-->B\n```")).toEqual([]);
    expect(extractEditableBlocks("$$\n未闭合公式")).toEqual([]);
    expect(findMarkdownLineForPreviewDoubleClick(complexMd, { textSnippet: "   " })).toBeUndefined();
    expect(toggleMarkdownLinePrefix("1. a\n2. b", "ordered-list")).toBe("a\nb");
    expect(formatMarkdownBlockInsertion("X", "a\n", "\nb").insert).toBe("\nX\n");
    expect(createMarkdownCodeBlock("x", { before: "a\n", after: "\nb" }).insert).toContain("```\nx\n```");
    const noLocalResolver = createSafeImageResolver({ policy: { enabled: false } });
    const noLocalRes = await noLocalResolver("![missing](a.png)\n![off](https://cdn.example.com/a.png)");
    expect(noLocalRes.warnings).toHaveLength(2);
    expect(parseAndValidateDataImageUri(`data:image/png;base64,${VALID_PNG.toString("base64")}`).contentType).toBe("image/png");
    expect(() => detectImageContentType(Buffer.from("plain text"))).toThrow("不是受支持");
    expect(isPrivateIpAddress("172.32.0.1")).toBe(false);
    expect(isPrivateIpAddress("198.18.0.1")).toBe(true);
    expect(isPrivateIpAddress("224.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("::ffff:8.8.8.8")).toBe(false);
    expect(isPrivateIpAddress("2001:0000::1")).toBe(true);
    expect(isPrivateIpAddress("fec0::1")).toBe(true);
    expect(isPrivateIpAddress("64:ff9b:1::1")).toBe(true);
    expect(isPrivateIpAddress("192.0.2.1")).toBe(true);
    expect(isPrivateIpAddress("198.51.100.1")).toBe(true);
    expect(isPrivateIpAddress("203.0.113.1")).toBe(true);
    const dataPrefixRes = parseUploadedResources([
      { path: "prefixed.png", data: `data:image/png;charset=utf-8;base64,${VALID_PNG.toString("base64")}` }
    ]);
    expect(dataPrefixRes.get("prefixed.png")?.contentType).toBe("image/png");

    expect(toggleMarkdownLinePrefix("> a\n> b", "quote")).toBe("a\nb");
    expect(toggleMarkdownLinePrefix("a\n\nb", "quote")).toBe("> a\n\n> b");
    expect(toggleMarkdownLinePrefix("a", "task-list")).toBe("- [ ] a");
    expect(toggleMarkdownLinePrefix("a", "unordered-list")).toBe("- a");
    expect(setMarkdownHeading("## 标题", 0)).toBe("标题");
    expect(() => createMarkdownTable(0, 2)).toThrow(RangeError);
    expect(formatMarkdownBlockInsertion("X", "a", "b").insert).toBe("\n\nX\n\n");
    expect(createMarkdownCodeBlock("```ts\nconst x = 1;\n```").insert).toBe("const x = 1;");
    expect(createMarkdownLink("文字").insert).toBe("[文字](https://example.com)");
    expect(createMarkdownImage("").insert).toContain("图片描述");
    expect(wrapMarkdownSelection("", "*").insert).toBe("*文本*");
  });
});
