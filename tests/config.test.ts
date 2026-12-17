import { describe, expect, it } from "vitest";
import {
  EXPORT_CONFIG_VERSION,
  classifyDocumentLink,
  createPagedDocumentPayload,
  cssPixelsToMillimeters,
  cssPixelsToPdfPoints,
  decodeLocalDocumentLinkFromPdf,
  defaultExportConfig,
  defaultPageMargins,
  documentProfileSchema,
  encodeLocalDocumentLinkForPdf,
  exportConfigSchema,
  getPaperDimensionsMm,
  isSafeDocumentLink,
  lengthToMillimeters,
  millimetersToCssPixels,
  millimetersToPdfPoints,
  normalizeExportConfig,
  resolvePageMargins,
  themeManifestSchema
} from "../src/config/index.js";
import { renderMarkdown } from "../src/renderer/index.js";

describe("config 单位换算与纸张计算", () => {
  it("支持 mm/cm/in 换算及像素/点转换", () => {
    expect(lengthToMillimeters("16mm")).toBe(16);
    expect(lengthToMillimeters("2.5cm")).toBe(25);
    expect(lengthToMillimeters("1in")).toBeCloseTo(25.4, 5);

    expect(millimetersToCssPixels(25.4)).toBeCloseTo(96, 5);
    expect(cssPixelsToMillimeters(96)).toBeCloseTo(25.4, 5);
    expect(cssPixelsToPdfPoints(96)).toBeCloseTo(72, 5);
    expect(millimetersToPdfPoints(25.4)).toBeCloseTo(72, 5);
  });

  it("支持纵横纸张尺寸与边距模式解析", () => {
    expect(getPaperDimensionsMm("A4", "portrait")).toEqual({ width: 210, height: 297 });
    expect(getPaperDimensionsMm("A4", "landscape")).toEqual({ width: 297, height: 210 });

    const themeMargins = { top: "20mm", right: "20mm", bottom: "20mm", left: "20mm" };
    expect(resolvePageMargins({ marginMode: "theme", margins: defaultPageMargins }, themeMargins)).toEqual(themeMargins);
    expect(resolvePageMargins({ marginMode: "theme", margins: defaultPageMargins })).toEqual(defaultPageMargins);
    expect(resolvePageMargins({ marginMode: "custom", margins: { top: "10mm", right: "10mm", bottom: "10mm", left: "10mm" } }, themeMargins)).toEqual({
      top: "10mm",
      right: "10mm",
      bottom: "10mm",
      left: "10mm"
    });
  });

  it("当左右或上下页边距之和超过纸张尺寸时拒绝通过", () => {
    const invalidWidth = exportConfigSchema.safeParse({
      ...defaultExportConfig,
      paper: {
        format: "A5",
        orientation: "portrait",
        marginMode: "custom",
        margins: { top: "10mm", bottom: "10mm", left: "80mm", right: "80mm" }
      }
    });
    expect(invalidWidth.success).toBe(false);

    const invalidHeight = exportConfigSchema.safeParse({
      ...defaultExportConfig,
      paper: {
        format: "A5",
        orientation: "portrait",
        marginMode: "custom",
        margins: { top: "110mm", bottom: "110mm", left: "10mm", right: "10mm" }
      }
    });
    expect(invalidHeight.success).toBe(false);
  });
});

describe("normalizeExportConfig 归一化", () => {
  it("支持默认、主题版式合并与快捷参数优先级覆写", () => {
    const themeDefaults = {
      margins: { top: "22mm", right: "18mm", bottom: "22mm", left: "18mm" },
      header: {
        ...defaultExportConfig.header,
        enabled: true,
        center: { enabled: true, content: "主题页眉" }
      },
      footer: {
        ...defaultExportConfig.footer,
        format: "chinese-page-total" as const
      }
    };

    const withTheme = normalizeExportConfig({
      themeDefaults,
      fallbackThemeId: "formal-feasibility"
    });
    expect(withTheme.version).toBe(EXPORT_CONFIG_VERSION);
    expect(withTheme.themeId).toBe("formal-feasibility");
    expect(withTheme.paper.margins).toEqual(themeDefaults.margins);
    expect(withTheme.header.center.content).toBe("主题页眉");
    expect(withTheme.footer.format).toBe("chinese-page-total");

    const overridden = normalizeExportConfig({
      themeDefaults,
      exportConfig: {
        themeId: "slate",
        echartsOutput: "png",
        mermaid: { layout: "elk", theme: "base" },
        header: { left: { enabled: true, content: "左标" } },
        metadata: { title: "测试报告" }
      },
      shorthand: {
        theme: "formal-report",
        paperSize: "A3",
        orientation: "landscape",
        margins: { left: "12mm" },
        scale: 0.9,
        printBackground: false,
        pageBreakBeforeH1: true,
        headerText: "快捷页眉",
        footerText: "第 {page} 页"
      }
    });
    expect(overridden.themeId).toBe("formal-report");
    expect(overridden.paper.format).toBe("A3");
    expect(overridden.paper.orientation).toBe("landscape");
    expect(overridden.paper.marginMode).toBe("custom");
    expect(overridden.paper.margins.left).toBe("12mm");
    expect(overridden.paper.margins.top).toBe("16mm");
    expect(overridden.echartsOutput).toBe("png");
    expect(overridden.mermaid.layout).toBe("elk");
    expect(overridden.header.enabled).toBe(true);
    expect(overridden.header.center.content).toBe("快捷页眉");
    expect(overridden.header.left.content).toBe("左标");
    expect(overridden.footer.format).toBe("custom");
    expect(overridden.footer.template).toBe("第 {page} 页");
    expect(overridden.print).toEqual({
      background: false,
      scale: 0.9,
      pageBreakBeforeH1: true
    });

    const clearedHeaderFooter = normalizeExportConfig({
      shorthand: { headerText: "", footerText: "" }
    });
    expect(clearedHeaderFooter.header.enabled).toBe(false);
    expect(clearedHeaderFooter.footer.enabled).toBe(false);
  });

  it("支持局部 margins 隐式切换为 custom 模式并能校验 ThemeManifest 与 Payload", () => {
    const partialMargins = normalizeExportConfig({
      exportConfig: {
        paper: { margins: { top: "25mm" } }
      }
    });
    expect(partialMargins.paper.marginMode).toBe("custom");
    expect(partialMargins.paper.margins.top).toBe("25mm");

    // P0-4：当 MorphDoc 等调用方传入完整兜底配置且保留 theme 模式时，不得覆写主题默认值
    const govThemeDefaults = {
      margins: { top: "37mm", right: "26mm", bottom: "35mm", left: "28mm" },
      header: {
        ...defaultExportConfig.header,
        enabled: true,
        center: { enabled: true, content: "公文页眉" }
      },
      footer: {
        ...defaultExportConfig.footer,
        format: "official-page" as const
      }
    };
    const preservedTheme = normalizeExportConfig({
      themeDefaults: govThemeDefaults,
      exportConfig: {
        ...defaultExportConfig,
        paper: {
          ...defaultExportConfig.paper,
          marginMode: "theme",
          margins: { top: "16mm", right: "16mm", bottom: "16mm", left: "16mm" }
        },
        pageDecorationsMode: "theme"
      }
    });
    expect(preservedTheme.paper.marginMode).toBe("theme");
    expect(preservedTheme.paper.margins).toEqual(govThemeDefaults.margins);
    expect(preservedTheme.pageDecorationsMode).toBe("theme");
    expect(preservedTheme.header.center.content).toBe("公文页眉");
    expect(preservedTheme.footer.format).toBe("official-page");

    // P1-6：页眉页脚 CSS 颜色在配置入口即被拦截
    expect(() =>
      normalizeExportConfig({
        exportConfig: {
          pageDecorationsMode: "custom",
          header: { color: "red; position: fixed" }
        }
      })
    ).toThrow();
    expect(() =>
      normalizeExportConfig({
        exportConfig: {
          pageDecorationsMode: "custom",
          footer: { color: "#12345" }
        }
      })
    ).toThrow();
    const validRgba = normalizeExportConfig({
      exportConfig: {
        pageDecorationsMode: "custom",
        header: { color: "rgba(0, 0, 0, 0.55)" },
        footer: { color: "#fff" }
      }
    });
    expect(validRgba.header.color).toBe("rgba(0, 0, 0, 0.55)");

    const manifest = themeManifestSchema.parse({
      manifestVersion: 1,
      id: "formal-feasibility",
      name: "政企正式·可研报告",
      version: "0.2.0",
      description: "测试主题",
      author: "TidaltoLabs",
      license: "Apache-2.0",
      entry: "theme.css",
      domPreset: "generic",
      defaultFontSize: "14px",
      supportedFeatures: ["table", "echarts"],
      compatibleProfiles: ["project-report"]
    });
    expect(manifest.bundled).toBe(true);

    const doc = renderMarkdown("# 测试标题\n\n正文");
    const payload = createPagedDocumentPayload({
      document: doc,
      fileName: "test.pdf",
      themeCss: "body{}",
      extraCss: ".extra{}",
      exportConfig: partialMargins,
      runtimeOptions: { target: "preview", echartsAutoPolish: true }
    });
    expect(payload.extraCss).toBe(".extra{}");
    expect(payload.runtimeOptions?.echartsAutoPolish).toBe(true);
  });

  it("校验四类 DocumentProfile 字符串/布尔预处理", () => {
    const official = documentProfileSchema.parse({
      profile: "official",
      issuer: "办公厅",
      number: 2026,
      copyTo: "甲单位，乙单位,丙单位"
    });
    if (official.profile === "official") {
      expect(official.number).toBe("2026");
      expect(official.copyTo).toEqual(["甲单位", "乙单位", "丙单位"]);
    }
  });
});

describe("document-link 安全分类与编解码", () => {
  it("正确分类锚点、本地、网络、协议与不安全链接", () => {
    expect(classifyDocumentLink("")).toMatchObject({ kind: "invalid" });
    expect(classifyDocumentLink("bad\u0000href")).toMatchObject({ kind: "invalid" });
    expect(classifyDocumentLink("#section-1")).toMatchObject({ kind: "anchor" });
    expect(classifyDocumentLink("C:\\docs\\a.md")).toMatchObject({ kind: "local" });
    expect(classifyDocumentLink("\\\\server\\share\\a.md")).toMatchObject({ kind: "local" });
    expect(classifyDocumentLink("./sub/a.md")).toMatchObject({ kind: "local" });
    expect(classifyDocumentLink("file:///tmp/a.md")).toMatchObject({ kind: "local", scheme: "file" });
    expect(classifyDocumentLink("//cdn.example.com/a.pdf")).toMatchObject({
      kind: "network",
      normalizedHref: "https://cdn.example.com/a.pdf"
    });
    expect(classifyDocumentLink("https://example.com/a")).toMatchObject({ kind: "network" });
    expect(classifyDocumentLink("https://")).toMatchObject({ kind: "invalid" });
    expect(classifyDocumentLink("http://[invalid")).toMatchObject({ kind: "invalid" });
    expect(classifyDocumentLink("mailto:test@example.com")).toMatchObject({ kind: "protocol" });

    expect(isSafeDocumentLink("javascript:alert(1)")).toBe(false);
    expect(isSafeDocumentLink("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeDocumentLink("data:text/html,<script>")).toBe(false);
    expect(isSafeDocumentLink("https://example.com")).toBe(true);
  });

  it("对本地链接执行可逆的 PDF 占位编码与还原", () => {
    const encoded = encodeLocalDocumentLinkForPdf("./appendix.md");
    expect(encoded).toContain("https://markdown-document.local.invalid/document-link");
    expect(decodeLocalDocumentLinkFromPdf(encoded!)).toBe("./appendix.md");
    expect(decodeLocalDocumentLinkFromPdf("https://morphdoc.local.invalid/document-link?href=./legacy.md")).toBe("./legacy.md");

    expect(encodeLocalDocumentLinkForPdf("https://example.com")).toBeUndefined();
    expect(decodeLocalDocumentLinkFromPdf("not-a-url")).toBeUndefined();
    expect(decodeLocalDocumentLinkFromPdf("https://evil.com/document-link?href=a")).toBeUndefined();
    expect(decodeLocalDocumentLinkFromPdf("https://markdown-document.local.invalid/document-link?href=https://x.com")).toBeUndefined();
  });
});
