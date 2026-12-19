import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  HIDE_COVER_EXTRA_CSS,
  MAXIMUM_MARKDOWN_LENGTH,
  createDocumentThemeRegistry,
  createSafeImageResolver,
  detectImageContentType,
  downloadRemoteImage,
  isPrivateIpAddress,
  isPrivateIpv4,
  isRemoteImageUrlAllowed,
  normalizeAssetPath,
  normalizeFrontMatterError,
  parseAndValidateDataImageUri,
  parseIpv6Groups,
  parseUploadedResources,
  resolveShouldHideCover,
  stripIpHostFormatting
} from "../src/node/index.js";
import {
  buildSampleFrontMatter,
  createEmptyFrontMatterForm,
  parseFrontMatterYaml,
  serializeFrontMatterYaml,
  type FrontMatterProfileKind
} from "../src/front-matter/index.js";
import {
  computeAnchoredPreviewScrollTop,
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
  formatStudioApplySnippet,
  getScrollProgress,
  getSyncedScrollTop,
  resolveStudioWritebackEdit,
  setMarkdownHeading,
  toEditorFenceBlockItems,
  toggleMarkdownLinePrefix,
  wrapMarkdownSelection
} from "../src/source/index.js";
import { MarkdownDocumentParseError } from "../src/renderer/render-markdown.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

describe("markdown-document/node v0.8.0", () => {
  const tempDirs: string[] = [];
  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
  });

  it("导出常量、封面开关与 Front Matter 错误归一化", () => {
    expect(HIDE_COVER_EXTRA_CSS).toContain("display: none");
    expect(MAXIMUM_MARKDOWN_LENGTH).toBe(1_500_000);
    expect(resolveShouldHideCover(false, false)).toBe(false);
    expect(resolveShouldHideCover(true, undefined)).toBe(false);
    expect(resolveShouldHideCover(true, false)).toBe(true);
    expect(normalizeFrontMatterError(new MarkdownDocumentParseError("bad"))).toMatchObject({
      code: "INVALID_FRONT_MATTER"
    });
    expect(normalizeFrontMatterError("boom").message).toBe("boom");
  });

  it("严格执行 IPv4/IPv6/6to4/NAT64 SSRF 与 SVG 安全校验", () => {
    expect(stripIpHostFormatting("[fe80::1%eth0]")).toBe("fe80::1");
    expect(parseIpv6Groups("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6Groups("not-ip")).toBeNull();
    expect(isPrivateIpv4("127.0.0.1")).toBe(true);
    expect(isPrivateIpv4("10.0.0.1")).toBe(true);
    expect(isPrivateIpv4("172.16.0.5")).toBe(true);
    expect(isPrivateIpv4("192.168.1.1")).toBe(true);
    expect(isPrivateIpv4("8.8.8.8")).toBe(false);
    expect(isPrivateIpAddress("[::1]")).toBe(true);
    expect(isPrivateIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("64:ff9b::10.0.0.1")).toBe(true);
    expect(isPrivateIpAddress("2002:0a00:0001::")).toBe(true);
    expect(isPrivateIpAddress("2606:4700:4700::1111")).toBe(false);

    expect(
      isRemoteImageUrlAllowed("https://cdn.example.com/img/a.png", {
        enabled: true,
        allowlist: ["https://cdn.example.com/img"]
      })
    ).toBe(true);
    expect(
      isRemoteImageUrlAllowed("https://cdn.example.com.evil/img/a.png", {
        enabled: true,
        allowlist: ["https://cdn.example.com/img"]
      })
    ).toBe(false);
    expect(
      isRemoteImageUrlAllowed("https://user:pass@cdn.example.com/a.png", {
        enabled: true,
        allowlist: "*"
      })
    ).toBe(false);

    expect(detectImageContentType(TINY_PNG)).toBe("image/png");
    expect(detectImageContentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectImageContentType(Buffer.from("GIF89a......"))).toBe("image/gif");
    expect(detectImageContentType(Buffer.from("RIFF\x00\x00\x00\x00WEBP"))).toBe("image/webp");
    expect(detectImageContentType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBe("image/svg+xml");
    expect(() => detectImageContentType(Buffer.from("<svg><script>alert(1)</script></svg>"))).toThrow(/不安全/);
    expect(() => detectImageContentType(Buffer.from("hello"))).toThrow(/不是受支持的图片格式/);

    expect(normalizeAssetPath("./assets/a%20b.png?v=1")).toBe("assets/a b.png");
    expect(() => normalizeAssetPath("../secret.png")).toThrow(/越过/);
    expect(() => normalizeAssetPath("/etc/passwd")).toThrow(/绝对/);
  });

  it("createSafeImageResolver 支持 data URI、resources、远程 SSRF 防护与受控 localRoot", async () => {
    const dataUri = `data:image/png;base64,${TINY_PNG.toString("base64")}`;
    expect(parseAndValidateDataImageUri(dataUri).contentType).toBe("image/png");
    expect(() => parseAndValidateDataImageUri(`data:image/jpeg;base64,${TINY_PNG.toString("base64")}`)).toThrow(/不匹配/);

    const uploaded = parseUploadedResources([{ path: "a.png", data: TINY_PNG.toString("base64") }]);
    expect(uploaded.get("a.png")?.contentType).toBe("image/png");

    // 服务端默认禁用 localRoot 读盘
    const serverResolver = createSafeImageResolver();
    const res1 = await serverResolver(`![ok](${dataUri})\n![u](a.png)\n![miss](disk.png)`, [
      { path: "a.png", data: TINY_PNG.toString("base64") }
    ]);
    expect(res1.sources.get(dataUri)?.startsWith("data:image/png;base64,")).toBe(true);
    expect(res1.sources.get("a.png")?.startsWith("data:image/png;base64,")).toBe(true);
    expect(res1.warnings).toHaveLength(1);

    // 桌面端受控 localRoot + 符号链接越界拦截
    const root = await mkdtemp(join(tmpdir(), "md-doc-img-"));
    const outside = await mkdtemp(join(tmpdir(), "md-doc-out-"));
    tempDirs.push(root, outside);
    await writeFile(join(root, "disk.png"), TINY_PNG);
    await writeFile(join(outside, "secret.png"), TINY_PNG);
    await symlink(join(outside, "secret.png"), join(root, "evil.png"));

    const desktopResolver = createSafeImageResolver({ localRoot: root });
    const res2 = await desktopResolver("![ok](disk.png)\n![bad](evil.png)");
    expect(res2.sources.get("disk.png")?.startsWith("data:image/png;base64,")).toBe(true);
    expect(res2.warnings.some((w) => w.includes("evil.png"))).toBe(true);

    // downloadRemoteImage 拦截私网域名解析
    await expect(
      downloadRemoteImage(
        "https://img.example.com/a.png",
        { enabled: true, allowlist: "*", allowPrivateIp: false, timeoutMs: 2000 },
        async () => new Response(TINY_PNG, { status: 200 }),
        (async () => [{ address: "127.0.0.1", family: 4 }]) as never
      )
    ).rejects.toThrow(/非公网 IP/);
  });

  it("createDocumentThemeRegistry 聚合内置 15 主题、外挂主题冲突保护与资源读取", async () => {
    const warnings: string[] = [];
    const localRoot = await mkdtemp(join(tmpdir(), "md-doc-theme-"));
    tempDirs.push(localRoot);

    const customDir = join(localRoot, "corp-custom");
    await mkdir(customDir, { recursive: true });
    await writeFile(
      join(customDir, "theme.json"),
      JSON.stringify({
        manifestVersion: 1,
        id: "corp-custom",
        name: "企业定制",
        version: "0.8.0",
        description: "测试主题",
        author: "TidaltoLabs",
        license: "Apache-2.0",
        entry: "theme.css",
        domPreset: "generic",
        defaultFontSize: "14px",
        supportedFeatures: ["code", "table"]
      })
    );
    await writeFile(join(customDir, "theme.css"), "#write { color: #004488; }");

    const reg = createDocumentThemeRegistry({
      localThemesDir: localRoot,
      onWarning: (msg) => warnings.push(msg),
      sharedPolishCss: "#write p { text-wrap: pretty; }"
    });
    const list = await reg.listThemes();
    expect(list.length).toBe(16);
    const bundle = await reg.resolveThemeBundle("corp-custom", { assetMode: "public", apiPrefix: "/api/v1" });
    expect(bundle.css).toContain("#004488");
    expect(bundle.css).toContain("text-wrap: pretty");
    const asset = await reg.readThemeStaticAsset("corp-custom", "theme.css");
    expect(asset.contentType).toBe("text/css; charset=utf-8");
    await expect(reg.readThemeStaticAsset("unknown-theme", "a.css")).rejects.toThrow(/不支持/);
    reg.invalidateCaches();
    expect(warnings).toEqual([]);
  });
});

describe("markdown-document/front-matter 与 ./source v0.8.0", () => {
  it("支持 5 类 Profile 往返解析序列化与未知键/注释保真", () => {
    const profiles: FrontMatterProfileKind[] = ["standard", "official", "briefing", "project-report", "tender"];
    for (const profile of profiles) {
      const sample = buildSampleFrontMatter(profile);
      const serialized = serializeFrontMatterYaml(sample);
      const reparsed = parseFrontMatterYaml(serialized);
      expect(reparsed.profile).toBe(profile);
      expect(reparsed.title).toBe(sample.title);
    }
    expect(createEmptyFrontMatterForm("tender").profile).toBe("tender");

    const complex = parseFrontMatterYaml(
      "---\n# 注释\ntitle: \"标题: 1\"\nunknownKey: keep\ndocument:\n  profile: official\n  issuer: 办公室\n---"
    );
    expect(complex.extraTopLevelLines.join("\n")).toContain("unknownKey: keep");
    expect(serializeFrontMatterYaml(complex)).toContain("# 注释");
  });

  it("./source 支持围栏扫描、大纲锚点同步滚动、原子写回与纯文本编辑变换", () => {
    const md = [
      "---",
      "title: 测试文档",
      "---",
      "",
      "# 第一章",
      "",
      "```mermaid",
      "flowchart LR",
      "  A --> B",
      "```",
      "",
      "## 第二节",
      "正文内容"
    ].join("\n");

    const blocks = extractEditableBlocks(md);
    expect(blocks.map((b) => b.kind)).toEqual(["front-matter", "mermaid"]);
    expect(toEditorFenceBlockItems(blocks)).toHaveLength(2);
    expect(findEditableBlockAtOffset(blocks, md.indexOf("flowchart"))?.kind).toBe("mermaid");

    const fmMermaidMd = [
      "```mermaid",
      "%% 注释",
      "---",
      "config:",
      "  layout: elk",
      "---",
      "flowchart LR",
      "  A --> B",
      "```",
      "",
      "```mermaid",
      "---",
      "config:",
      "  theme: neutral",
      "---",
      "sequenceDiagram",
      "  U->>S: 请求",
      "```",
      "",
      "```mermaid",
      "---",
      "config:",
      "  layout: elk",
      "flowchart LR",
      "  A --> B",
      "```"
    ].join("\n");
    const fmBlocks = extractEditableBlocks(fmMermaidMd);
    expect(fmBlocks.map((b) => b.label)).toEqual(["Mermaid · 流程图", "Mermaid · 时序图", "Mermaid · Mermaid"]);
    const stats = computeMarkdownStats(md);
    expect(stats.lines).toBe(13);
    expect(stats.words).toBeGreaterThan(0);

    const headings = extractMarkdownHeadings(md);
    expect(headings.map((h) => h.text)).toEqual(["第一章", "第二节"]);
    expect(getScrollProgress({ scrollTop: 50, scrollHeight: 200, clientHeight: 100 })).toBe(0.5);
    expect(getSyncedScrollTop({ scrollTop: 50, scrollHeight: 200, clientHeight: 100 }, { scrollTop: 0, scrollHeight: 400, clientHeight: 100 })).toBe(150);
    expect(
      computeAnchoredPreviewScrollTop(
        100,
        { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 },
        { scrollTop: 0, scrollHeight: 1000, clientHeight: 200 },
        [
          { editorTop: 0, previewTop: 0 },
          { editorTop: 200, previewTop: 400 }
        ]
      )
    ).toBe(200);
    expect(findActiveOutlineHeadingId(250, [{ id: "h1", top: 10 }, { id: "h2", top: 300 }])).toBe("h2");
    expect(findActiveOutlineHeadingId(100, [{ id: "h1", top: 10 }, { id: "h2", top: 300 }])).toBe("h1");
    expect(findMarkdownLineForPreviewDoubleClick(md, { headingIndex: 1 })).toBe(headings[1]!.line);

    expect(formatStudioApplySnippet({ kind: "mermaid", code: "graph LR\nA-->B" })).toContain("```mermaid");
    const edit = resolveStudioWritebackEdit(md, { kind: "mermaid", code: "flowchart TD\nA-->B" }, blocks[1]!, { from: 0, to: 0 });
    expect(edit.isExisting).toBe(true);
    expect(edit.insert).toContain("flowchart TD");

    expect(wrapMarkdownSelection("hi", "**").insert).toBe("**hi**");
    expect(wrapMarkdownSelection("**hi**", "**").insert).toBe("hi");
    expect(toggleMarkdownLinePrefix("a\nb", "ordered-list")).toBe("1. a\n2. b");
    expect(setMarkdownHeading("标题", 2)).toBe("## 标题");
    expect(createMarkdownTable(2, 2).insert).toContain("| 列 1 | 列 2 |");
    expect(createMarkdownCodeBlock("x", { lang: "ts" }).insert).toContain("```ts");
    expect(createMarkdownLink("https://example.com").insert).toBe("[链接描述](https://example.com)");
    expect(createMarkdownImage("图").insert).toBe("![图](./assets/image.png)");
  });
});
