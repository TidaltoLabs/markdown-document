import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_THEME_FONT_TOTAL_BYTES,
  DocumentThemeAssetForbiddenError,
  createDocumentThemeRegistry,
  createSafeImageResolver,
  isPrivateIpAddress
} from "../src/node/index.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

function sha256Hex(buf: Buffer | Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}

async function createMinimalFontPack(root: string, packId = "demo-pack", version = "1.0.0", family = "DemoSans") {
  const packDir = join(root, packId, version);
  await mkdir(join(packDir, "fonts"), { recursive: true });
  const webBytes = Buffer.from("wOF2fakewoff2bytes");
  const docxBytes = Buffer.from("\x00\x01\x00\x00fakettfbytes");
  const licenseBytes = Buffer.from("SIL Open Font License 1.1\n", "utf8");
  await writeFile(join(packDir, "LICENSE.txt"), licenseBytes);
  await writeFile(join(packDir, "fonts", "demo.woff2"), webBytes);
  await writeFile(join(packDir, "fonts", "demo.ttf"), docxBytes);
  await writeFile(
    join(packDir, "font-pack.json"),
    JSON.stringify({
      manifestVersion: 1,
      id: packId,
      name: `测试字体包 ${packId}`,
      description: "测试字体包",
      version,
      license: "OFL-1.1",
      licenseFile: "LICENSE.txt",
      licenseSha256: sha256Hex(licenseBytes),
      licenseBytes: licenseBytes.byteLength,
      compatibility: {
        minimumAppVersion: "0.1.0"
      },
      faces: [
        {
          id: "regular",
          targets: [family, `${family} Alt`],
          weight: 400,
          style: "normal",
          web: {
            path: "fonts/demo.woff2",
            format: "woff2",
            sha256: sha256Hex(webBytes),
            bytes: webBytes.byteLength
          },
          docx: {
            path: "fonts/demo.ttf",
            format: "truetype",
            sha256: sha256Hex(docxBytes),
            bytes: docxBytes.byteLength
          }
        }
      ]
    }),
    "utf8"
  );
  return { webBytes, docxBytes, webSha256: sha256Hex(webBytes), docxSha256: sha256Hex(docxBytes) };
}

describe("markdown-document/node v0.8.1 增强", () => {
  const tempDirs: string[] = [];
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("createSafeImageResolver 支持按次切换 localRoot、保留 remoteCache 与修复传 signal 缓存穿透", async () => {
    const dirA = await mkdtemp(join(tmpdir(), "md-doc-a-"));
    const dirB = await mkdtemp(join(tmpdir(), "md-doc-b-"));
    tempDirs.push(dirA, dirB);
    await writeFile(join(dirA, "a.png"), TINY_PNG);
    await writeFile(join(dirB, "b.png"), TINY_PNG);

    const remoteLoader = vi.fn(async () => ({ content: TINY_PNG, contentType: "image/png" }));
    const resolver = createSafeImageResolver({
      policy: { enabled: true, allowlist: ["https://cdn.example.com/"] },
      remoteLoader
    });

    const controller1 = new AbortController();
    const res1 = await resolver("![a](a.png)\n![r](https://cdn.example.com/x.png)", undefined, {
      localRoot: dirA,
      signal: controller1.signal
    });
    expect(res1.warnings).toEqual([]);
    expect(res1.sources.get("a.png")).toMatch(/^data:image\/png;base64,/u);

    const res2 = await resolver("![b](b.png)\n![r](https://cdn.example.com/x.png)", undefined, {
      localRoot: dirB,
      signal: new AbortController().signal
    });
    expect(res2.warnings).toEqual([]);
    expect(res2.sources.get("b.png")).toMatch(/^data:image\/png;base64,/u);
    // 两次调用均传入了 AbortSignal，但仍命中同一 remoteCache，只触发一次远程下载
    expect(remoteLoader).toHaveBeenCalledTimes(1);

    // 兼容旧 3 参数直接传 AbortSignal 的调用方式（未传 localRoot 默认禁止读盘）
    const res3 = await resolver("![a](a.png)", undefined, new AbortController().signal);
    expect(res3.warnings.length).toBe(1);
    expect(res3.warnings[0]).toContain("禁止读取本地磁盘路径");
  });

  it("allowUnrestrictedLocalFiles 与 localLoader 支持 file:// / ../ 且仍强制执行安全校验", async () => {
    const base = await mkdtemp(join(tmpdir(), "md-doc-unrest-"));
    tempDirs.push(base);
    const docDir = join(base, "docs");
    const sharedDir = join(base, "shared");
    await mkdir(docDir, { recursive: true });
    await mkdir(sharedDir, { recursive: true });
    const sharedPng = join(sharedDir, "logo.png");
    await writeFile(sharedPng, TINY_PNG);
    const evilSvg = join(sharedDir, "evil.svg");
    await writeFile(evilSvg, "<svg><script>alert(1)</script></svg>", "utf8");

    const resolver = createSafeImageResolver();
    const fileUrl = pathToFileURL(sharedPng).href;

    // 默认关闭态严格拦截 file:// 与 ../
    const blocked = await resolver(`![rel](../shared/logo.png)\n![url](${fileUrl})`, undefined, {
      localRoot: docDir
    });
    expect(blocked.warnings.length).toBe(2);

    // 显式开启 allowUnrestrictedLocalFiles 后允许读取合法文件，仍拦截恶意 SVG
    const allowed = await resolver(
      `![rel](../shared/logo.png)\n![url](${fileUrl})\n![bad](../shared/evil.svg)`,
      undefined,
      { localRoot: docDir, allowUnrestrictedLocalFiles: true }
    );
    expect(allowed.sources.get("../shared/logo.png")).toMatch(/^data:image\/png;base64,/u);
    expect(allowed.sources.get(fileUrl)).toMatch(/^data:image\/png;base64,/u);
    expect(allowed.warnings.length).toBe(1);
    expect(allowed.warnings[0]).toContain("不安全");

    // 自定义 localLoader 返回非法字节也必须被魔数校验拦截
    const loaded = await resolver("![ok](custom://ok)\n![bad](custom://bad)", undefined, {
      localLoader: async (src) =>
        src === "custom://ok"
          ? { content: TINY_PNG, contentType: "image/png" }
          : { content: Buffer.from("not-an-image"), contentType: "image/png" }
    });
    expect(loaded.sources.get("custom://ok")).toMatch(/^data:image\/png;base64,/u);
    expect(loaded.warnings.length).toBe(1);
    expect(loaded.warnings[0]).toContain("不是受支持的图片格式");
  });

  it("allowProxyBenchmarkRange 默认拦截 198.18.0.0/15，显式开启后放行", () => {
    expect(isPrivateIpAddress("198.18.0.1")).toBe(true);
    expect(isPrivateIpAddress("198.19.255.255")).toBe(true);
    expect(isPrivateIpAddress("198.17.255.255")).toBe(false);
    expect(isPrivateIpAddress("198.20.0.0")).toBe(false);
    expect(isPrivateIpAddress("::ffff:198.18.0.1")).toBe(true);
    expect(isPrivateIpAddress("198.18.0.1", true)).toBe(false);
    expect(isPrivateIpAddress("::ffff:198.18.0.1", true)).toBe(false);
    expect(isPrivateIpAddress("127.0.0.1", true)).toBe(true);
  });

  it("DocumentThemeRegistry 支持多 fontPackRoots、bundledRoot、readFontPackAsset、readThemeFontAssets 与默认 URL 缓存", async () => {
    const root = await mkdtemp(join(tmpdir(), "md-doc-reg-"));
    tempDirs.push(root);
    const bundledRoot = join(root, "bundled");
    const sharedRoot = join(bundledRoot, "_shared");
    const themeDir = join(bundledRoot, "custom-report");
    const localThemesDir = join(root, "local");
    const localThemeDir = join(localThemesDir, "local-evil");
    const fpRoot1 = join(root, "fp1");
    const fpRoot2 = join(root, "fp2");
    await mkdir(sharedRoot, { recursive: true });
    await mkdir(themeDir, { recursive: true });
    await mkdir(localThemeDir, { recursive: true });
    await mkdir(fpRoot1, { recursive: true });
    await mkdir(fpRoot2, { recursive: true });

    await mkdir(join(sharedRoot, "official-fonts"), { recursive: true });
    await writeFile(join(sharedRoot, "official-fonts", "fonts.css"), "/* shared fonts */", "utf8");
    await writeFile(join(sharedRoot, "shared.ttf"), Buffer.from("\x00\x01\x00\x00sharedttf"));
    await writeFile(join(themeDir, "theme.css"), "body{background:url('./bg.png')}", "utf8");
    await writeFile(join(themeDir, "bg.png"), TINY_PNG);
    await writeFile(
      join(themeDir, "theme.json"),
      JSON.stringify({
        manifestVersion: 1,
        id: "custom-report",
        name: "自定义报告",
        version: "1.0.0",
        description: "测试",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        category: "formal",
        domPreset: "generic",
        defaultFontSize: "14px",
        supportedFeatures: ["table"],
        compatibleProfiles: ["project-report"],
        entry: "theme.css",
        bundled: true,
        docxFonts: {
          faces: [
            { family: "DemoSans", aliases: ["DemoSansFallback"], source: "theme-shared:shared.ttf", weight: 400, style: "normal" }
          ]
        }
      }),
      "utf8"
    );

    await writeFile(join(localThemeDir, "theme.css"), "body{color:#000}", "utf8");
    await writeFile(
      join(localThemeDir, "theme.json"),
      JSON.stringify({
        manifestVersion: 1,
        id: "local-evil",
        name: "本地越权主题",
        version: "1.0.0",
        description: "测试",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        category: "general",
        domPreset: "generic",
        defaultFontSize: "14px",
        supportedFeatures: ["table"],
        compatibleProfiles: ["project-report"],
        entry: "theme.css",
        bundled: false,
        docxFonts: {
          faces: [{ family: "OtherFont", source: "theme-shared:shared.ttf", weight: 400, style: "normal" }]
        }
      }),
      "utf8"
    );

    const fp = await createMinimalFontPack(fpRoot2, "demo-pack", "1.0.0", "DemoSans");
    let assetUrlCalls = 0;
    const registry = createDocumentThemeRegistry({
      bundledRoot,
      localThemesDir,
      defaultThemeId: "custom-report",
      fontPackRoots: [fpRoot1, fpRoot2],
      fontPackAppVersion: "0.8.1",
      preferredPackIds: ["demo-pack"],
      defaultAssetUrl: (tid, p) => {
        assetUrlCalls += 1;
        return `custom-theme://${tid}/${p}`;
      },
      defaultFontPackUrl: (m) => `custom-font://${m.pack.id}/${m.face.id}`,
      allowedAssetExtensions: new Set([".png", ".ttf", ".woff2"]),
      cacheTtlMs: 60_000,
      fontPackCacheTtlMs: 60_000
    });

    const themes = await registry.listThemes();
    expect(themes.map((t) => t.id).sort()).toEqual(["custom-report", "local-evil"]);

    // 默认自定义 URL 生成器必须命中 cssCache
    const b1 = await registry.resolveThemeBundle("custom-report");
    const callsAfterFirst = assetUrlCalls;
    const b2 = await registry.resolveThemeBundle("custom-report");
    expect(b1.css).toContain("custom-theme://custom-report/bg.png");
    expect(b1.css).toContain("custom-font://demo-pack/regular");
    expect(b2.css).toBe(b1.css);
    expect(assetUrlCalls).toBe(callsAfterFirst);

    // 静态资源扩展名白名单拦截 theme.json 及同目录符号链接绕过（bg.png -> theme.json）
    await symlink(join(themeDir, "theme.json"), join(themeDir, "fake-bg.png"));
    await expect(registry.readThemeStaticAsset("custom-report", "theme.json")).rejects.toThrow(
      DocumentThemeAssetForbiddenError
    );
    await expect(registry.readThemeStaticAsset("custom-report", "fake-bg.png")).rejects.toThrow(
      DocumentThemeAssetForbiddenError
    );

    // 字体包 web / docx 双模式读取
    const web = await registry.readFontPackAsset("demo-pack", "1.0.0", "regular", "web");
    const docx = await registry.readFontPackAsset("demo-pack", "1.0.0", "regular", "docx");
    expect(web.sha256).toBe(fp.webSha256);
    expect(docx.sha256).toBe(fp.docxSha256);
    expect(docx.contentType).toBe("font/ttf");

    // 字体包状态诊断
    const status = await registry.getFontPackStatus("custom-report");
    expect(status.registryFingerprint.length).toBeGreaterThan(0);
    expect(status.appliedFaces).toHaveLength(1);
    expect(status.appliedFaces[0]?.packId).toBe("demo-pack");

    // readThemeFontAssets 合并 targets 并校验总大小上限
    const fontAssets = await registry.readThemeFontAssets("custom-report");
    expect(fontAssets).toHaveLength(1);
    expect(fontAssets[0]?.source).toBe("font-pack:demo-pack/1.0.0/regular/docx");
    expect(fontAssets[0]?.aliases).toContain("DemoSans Alt");
    expect(DEFAULT_MAX_THEME_FONT_TOTAL_BYTES).toBe(24 * 1024 * 1024);

    await expect(registry.readThemeFontAssets("custom-report", { maxTotalBytes: 4 })).rejects.toThrow(
      DocumentThemeAssetForbiddenError
    );

    // 本地主题严禁引用 theme-shared:
    await expect(registry.readThemeFontAssets("local-evil")).rejects.toThrow(
      DocumentThemeAssetForbiddenError
    );

    // 不存在的字体包返回 404 错误
    await expect(registry.readFontPackAsset("no-pack", "1.0.0", "regular", "web")).rejects.toThrow(
      /未找到指定的字体包资源/u
    );
  });

  it("DocumentThemeRegistry 覆盖内置共享字体、无 fontPack 路径、TTL 刷新与本地越界符号链接", async () => {
    const root = await mkdtemp(join(tmpdir(), "md-doc-reg2-"));
    tempDirs.push(root);
    const bundledRoot = join(root, "bundled");
    const sharedRoot = join(bundledRoot, "_shared");
    const t1 = join(bundledRoot, "t1");
    const t2 = join(bundledRoot, "t2-dup");
    const emptyDir = join(bundledRoot, "not-a-theme");
    const localDir = join(root, "local");
    await mkdir(sharedRoot, { recursive: true });
    await mkdir(t1, { recursive: true });
    await mkdir(t2, { recursive: true });
    await mkdir(emptyDir, { recursive: true });
    await mkdir(localDir, { recursive: true });

    const ttfBytes = Buffer.from("\x00\x01\x00\x00sharedttfcontent");
    await writeFile(join(sharedRoot, "body.ttf"), ttfBytes);
    await writeFile(join(sharedRoot, "bad.txt"), "not a font", "utf8");
    const mkManifest = (id: string, faces: unknown[]) =>
      JSON.stringify({
        manifestVersion: 1,
        id,
        name: id,
        version: "1.0.0",
        description: "测试",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        category: "formal",
        domPreset: "generic",
        defaultFontSize: "14px",
        supportedFeatures: ["table"],
        compatibleProfiles: ["project-report"],
        entry: "theme.css",
        bundled: true,
        docxFonts: { faces }
      });
    await writeFile(join(t1, "theme.css"), "body{color:#111}", "utf8");
    // 故意构造重复 id 以覆盖重复告警分支（保持 faces 一致以供后续内置共享字体读取）
    const sharedFace = [
      { family: "BodyFont", source: "theme-shared:body.ttf", weight: 400, style: "normal", license: "OFL-1.1" }
    ];
    await writeFile(join(t1, "theme.json"), mkManifest("t1", sharedFace), "utf8");
    await writeFile(join(t2, "theme.css"), "body{color:#222}", "utf8");
    await writeFile(join(t2, "theme.json"), mkManifest("t1", sharedFace), "utf8");
    // 故意构造指向根目录自身的符号链接以覆盖拦截分支
    await symlink(localDir, join(localDir, "self-loop"));

    const warnings: string[] = [];
    const extraFace = {
      family: "CodeFont",
      source: "theme-shared:body.ttf",
      weight: 400,
      style: "normal" as const
    };
    const registry = createDocumentThemeRegistry({
      bundledRoot,
      localThemesDir: localDir,
      defaultThemeId: "t1",
      extraCodeFontFaces: [extraFace, extraFace],
      onWarning: (msg) => warnings.push(msg),
      cacheTtlMs: 0,
      fontPackCacheTtlMs: 0
    });

    const list = await registry.listThemes();
    expect(list.map((t) => t.id)).toEqual(["t1"]);
    expect(warnings.some((w) => w.includes("重复主题 ID"))).toBe(true);
    expect(warnings.some((w) => w.includes("越界本地主题符号链接"))).toBe(true);

    // 非字体包内置共享字体直接走磁盘读取并保留 license
    const fonts = await registry.readThemeFontAssets("t1");
    expect(fonts).toHaveLength(1);
    expect(fonts[0]?.source).toBe("theme-shared:body.ttf");
    expect(fonts[0]?.license).toBe("OFL-1.1");
    await expect(registry.readThemeFontAssets("t1", { maxTotalBytes: 2 })).rejects.toThrow(
      DocumentThemeAssetForbiddenError
    );

    // 显式 apiPrefix 非法值与 override URL、以及 TTL 过期刷新
    const pub = await registry.resolveThemeBundle("t1", { assetMode: "public", apiPrefix: "/api" });
    expect(pub.summary.id).toBe("t1");
    const custom = await registry.resolveThemeBundle("t1", {
      assetUrl: (tid, p) => `x://${tid}/${p}`,
      fontPackUrl: () => "x://fp"
    });
    expect(custom.css).toContain("color:#222");

    // 非字体 MIME 与缺失共享文件分支
    await writeFile(
      join(t2, "theme.json"),
      mkManifest("t1", [{ family: "Bad", source: "theme-shared:bad.txt", weight: 400, style: "normal" }]),
      "utf8"
    );
    registry.invalidateCaches();
    await expect(registry.readThemeFontAssets("t1")).rejects.toThrow(/无效或缺失/u);

    await writeFile(
      join(t2, "theme.json"),
      mkManifest("t1", [{ family: "Miss", source: "theme-shared:missing.ttf", weight: 400, style: "normal" }]),
      "utf8"
    );
    registry.invalidateCaches();
    await expect(registry.readThemeFontAssets("t1")).rejects.toThrow(/无效或缺失/u);
  });

  it("createSafeImageResolver 覆盖并发取消隔离、uploaded 优先级与最小 AbortSignal polyfill", async () => {
    let resolveRemote!: (img: { content: Buffer; contentType: string }) => void;
    const remoteLoader = vi.fn(
      () =>
        new Promise<{ content: Buffer; contentType: string }>((r) => {
          resolveRemote = r;
        })
    );
    const resolver = createSafeImageResolver({
      policy: { enabled: true, allowlist: ["https://cdn.example.com/"] },
      remoteLoader
    });
    const fakeAborted = {
      aborted: true,
      reason: new Error("aborted-polyfill"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    } as unknown as AbortSignal;
    await expect(resolver("![x](https://cdn.example.com/slow.png)", undefined, fakeAborted)).rejects.toThrow(
      "aborted-polyfill"
    );

    const ctrlA = new AbortController();
    const pA = resolver("![x](https://cdn.example.com/slow.png)", undefined, ctrlA.signal);
    const pB = resolver("![x](https://cdn.example.com/slow.png)", undefined, new AbortController().signal);
    ctrlA.abort(new Error("cancel-A"));
    await expect(pA).rejects.toThrow("cancel-A");
    resolveRemote({ content: TINY_PNG, contentType: "image/png" });
    const resB = await pB;
    expect(resB.warnings).toEqual([]);
    expect(resB.sources.get("https://cdn.example.com/slow.png")).toMatch(/^data:image\/png;base64,/u);

    // localLoader 与 allowUnrestricted 下优先命中 uploaded 资源
    const loader = vi.fn(async () => ({ content: new Uint8Array(TINY_PNG), contentType: "image/png" }));
    const resU = await resolver(
      "![up](a.png)\n![dyn](b.png)",
      [{ path: "a.png", data: TINY_PNG.toString("base64") }],
      { localLoader: loader }
    );
    expect(resU.warnings).toEqual([]);
    expect(loader).toHaveBeenCalledTimes(1);
    const resUnrest = await resolver(
      "![up](a.png)\n![bad](rel.png)",
      [{ path: "a.png", data: TINY_PNG.toString("base64") }],
      { allowUnrestrictedLocalFiles: true }
    );
    expect(resUnrest.sources.get("a.png")).toMatch(/^data:image\/png;base64,/u);
    expect(resUnrest.warnings[0]).toContain("localRoot");
  });
});
