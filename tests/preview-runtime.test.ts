// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PagedDocumentRuntime as PagingRuntime,
  type PagingResult
} from "@tidaltolabs/paging-engine";
import { ContentBlockRegistry } from "@tidaltolabs/paging-engine/content-blocks";
import { echartsDomContract, listThemes } from "@tidaltolabs/markdown-echarts";
import { defaultExportConfig, type PagedDocumentPayload } from "../src/config/index.js";
import {
  DocumentPreviewRuntime,
  HeadlessPagedRuntime,
  PagedDocumentRuntime,
  continuousDocumentGeometryCss,
  createDocumentContentBlockRegistry,
  createNodeSignature,
  findCommonPrefixLength,
  mountContinuousRenderStage
} from "../src/browser/index.js";

const styles = {
  highlightCss: "pre {}",
  katexCss: ".katex {}",
  echartsCss: ".md-echarts {}"
};

const timing = {
  setupMs: 1,
  mediaMs: 2,
  resourceWaitMs: 3,
  paginationMs: 4,
  finalizeMs: 5,
  totalMs: 15
};

const emptyResult: PagingResult = {
  pageCount: 2,
  sequence: {
    pages: [],
    physicalPageCount: 2,
    bodyPageCount: 2,
    bodyPageNumberStart: 1
  },
  contentBlockDiagnostics: [],
  blockTimings: {},
  timings: timing
};

let root: HTMLElement;
let payload: PagedDocumentPayload;

beforeEach(() => {
  Object.defineProperty(document, "fonts", {
    value: { ready: Promise.resolve() },
    configurable: true
  });
  root = document.createElement("main");
  root.id = "preview-root";
  document.body.replaceChildren(root);
  payload = {
    articleHtml: '<article id="write"><h1>标题</h1><p>正文</p></article>',
    exportConfig: structuredClone(defaultExportConfig),
    features: [],
    fileName: "样例.md",
    metadata: {
      title: "报告",
      language: "zh-CN",
      author: "",
      keywords: [],
      subject: ""
    },
    semanticDocument: {
      schemaVersion: 1,
      titlePolicy: { metadataTitle: "suppress", firstBodyHeading: "keep" },
      regions: []
    },
    themeCss: "@media print { #write { color: black; } }"
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelector("style[data-continuous-preview-style]")?.remove();
  document.head.querySelectorAll("style[data-pagedjs-inserted-styles]").forEach((el) => el.remove());
});

describe("browser 连续预览与双模式运行时", () => {
  it("导出连续预览工具函数、别名与标准舞台样式", () => {
    expect(PagedDocumentRuntime).toBe(DocumentPreviewRuntime);
    expect(continuousDocumentGeometryCss).toContain("data-continuous-render-stage");
    expect(findCommonPrefixLength(["a", "b", "c"], ["a", "b", "d"])).toBe(2);

    const p = document.createElement("p");
    p.textContent = "文本";
    const text = document.createTextNode("纯文本");
    expect(createNodeSignature(p)).toContain("element:<p>文本</p>");
    expect(createNodeSignature(text)).toBe("node:3:纯文本");

    const tpl = document.createElement("article");
    tpl.id = "write";
    const frag = document.createDocumentFragment();
    frag.append(p.cloneNode(true));
    const stage = mountContinuousRenderStage(root, tpl, frag);
    expect(root.querySelector("[data-continuous-render-stage='true']")).toBe(stage.article);
    const taken = stage.takeContent();
    expect(taken.childNodes.length).toBe(1);
    stage.dispose();
    expect(root.querySelector("[data-continuous-render-stage='true']")).toBeNull();
  });

  it("分页预览把宿主 CSS、纸张和媒体策略交给独立分页包", async () => {
    const render = vi
      .spyOn(PagingRuntime.prototype, "render")
      .mockResolvedValue(emptyResult);
    const runtime = new DocumentPreviewRuntime(root, styles);
    await expect(
      runtime.render(payload, { target: "preview" })
    ).resolves.toMatchObject({
      pageCount: 2,
      bodyPageCount: 2,
      echartsErrors: [],
      mermaidErrors: [],
      timings: {
        echartsMs: 0,
        echartsFitMs: 0,
        mermaidMs: 0,
        mermaidFitMs: 0,
        mermaidConversionMs: 0
      }
    });
    const [documentNode, options] = render.mock.calls[0]!;
    expect(documentNode.id).toBe("write");
    expect(options).toMatchObject({
      page: payload.exportConfig,
      metadata: payload.metadata,
      target: "preview",
      documentSelector: "#write",
      outputSelector: "#preview-root",
      blockConfiguration: { echarts: { output: "svg" } }
    });
    expect(options?.measurementStyles).not.toContain("@media print");
    expect(options?.styles).toContain(payload.themeCss);
  });

  it("导出映射封面、链接、媒体诊断和 DOCX 表格选项", async () => {
    const runtime = new DocumentPreviewRuntime(root, styles);
    const result: PagingResult = {
      ...emptyResult,
      contentBlockDiagnostics: [
        { extensionId: "echarts", blockId: "1", phase: "render", message: "图表无效" },
        { extensionId: "mermaid", blockId: "2", phase: "load", message: "解析失败" }
      ],
      blockTimings: {
        echarts: { renderMs: 3, fitMs: 1, finalizeMs: 2 },
        mermaid: { renderMs: 4, fitMs: 5, finalizeMs: 6 }
      }
    };
    const render = vi
      .spyOn(PagingRuntime.prototype, "render")
      .mockResolvedValue(result);
    const signal = new AbortController().signal;
    payload.articleHtml = '<article id="write"><a href="./附件.md">本地文件</a></article>';
    payload.metadata.title = "";
    payload.metadata.language = "";
    payload.semanticDocument.regions = [
      {
        kind: "cover",
        nodes: [{ kind: "text", role: "project-report-title", text: "封面" }],
        section: {
          headerFooter: "none",
          pageNumber: "hidden",
          breakAfter: "next-page",
          followingPageNumberStart: 7
        }
      }
    ];
    payload.exportConfig.echartsOutput = "png";
    await expect(
      runtime.render(payload, {
        target: "pdf",
        signal,
        mermaidOutput: "svg-image",
        allowIncompleteTableGeometry: true,
        fitTablesToPageWidth: false
      })
    ).resolves.toMatchObject({
      echartsErrors: ["图表 1：图表无效"],
      mermaidErrors: ["图表 1：解析失败"],
      timings: {
        echartsMs: 3,
        echartsFitMs: 3,
        mermaidMs: 4,
        mermaidFitMs: 5,
        mermaidConversionMs: 6
      }
    });
    const [documentNode, options] = render.mock.calls[0]!;
    expect(documentNode.querySelector("a")?.href).toContain(
      "https://markdown-document.local.invalid/"
    );
    expect(options).toMatchObject({
      cover: { followingPageNumberStart: 7 },
      metadata: { title: "Markdown 分页文档", language: "zh-CN" },
      signal,
      allowIncompleteTableGeometry: true,
      fitTablesToPageWidth: false,
      blockConfiguration: {
        mermaid: { output: "svg-image" },
        echarts: { output: "png" }
      }
    });
    expect(options?.measurementStyles).toContain(payload.themeCss);
  });

  it("在分页前后识别取消并拒绝缺少正文容器的输入", async () => {
    const runtime = new DocumentPreviewRuntime(root, styles);
    const render = vi
      .spyOn(PagingRuntime.prototype, "render")
      .mockResolvedValue(undefined);
    await expect(
      runtime.render(payload, { target: "preview", signal: AbortSignal.abort() })
    ).resolves.toBeUndefined();
    await expect(
      runtime.render(payload, { target: "preview", shouldContinue: () => false })
    ).resolves.toBeUndefined();
    expect(render).not.toHaveBeenCalled();
    await expect(
      runtime.render({ ...payload, articleHtml: "<div></div>" }, { target: "preview" })
    ).rejects.toThrow("#write");
    await expect(runtime.render(payload, { target: "preview" })).resolves.toBeUndefined();
  });

  it("从分页切回连续预览后复用正文前缀，主题媒体变化时重建", async () => {
    vi.spyOn(PagingRuntime.prototype, "render").mockResolvedValue(emptyResult);
    const destroy = vi.spyOn(PagingRuntime.prototype, "destroy");
    const runtime = new DocumentPreviewRuntime(root, styles);
    await runtime.render(payload, { target: "preview" });
    await expect(runtime.renderContinuous(payload)).resolves.toMatchObject({
      pageCount: 0,
      bodyPageCount: 0
    });
    expect(destroy).toHaveBeenCalledOnce();
    const title = root.querySelector("h1");
    const next = {
      ...payload,
      articleHtml: payload.articleHtml.replace("正文", "修改后正文")
    };
    await runtime.renderContinuous(next);
    expect(root.querySelector("h1")).toBe(title);
    expect(root.querySelector("p")?.textContent).toBe("修改后正文");
    await runtime.renderContinuous(next, {
      themeMedia: "print",
      geometryCss: ".custom {}"
    });
    expect(root.querySelector("h1")).not.toBe(title);
    expect(
      document.querySelector("style[data-continuous-preview-style]")?.textContent
    ).toContain(".custom {}");
  });

  it("连续预览在取消时清理隐藏舞台", async () => {
    const registry = new ContentBlockRegistry();
    const controller = new AbortController();
    vi.spyOn(registry, "render").mockImplementation(async (_root, options) => {
      if (options.phase === "measurement") controller.abort();
      return new Map();
    });
    const runtime = new DocumentPreviewRuntime(root, styles, registry);
    await expect(
      runtime.renderContinuous(payload, { signal: controller.signal })
    ).resolves.toBeUndefined();
    expect(root.querySelector("[data-continuous-render-stage]")).toBeNull();
    await expect(
      runtime.renderContinuous({ ...payload, articleHtml: "" })
    ).rejects.toThrow("#write");
    await expect(
      runtime.renderContinuous(payload, { signal: AbortSignal.abort() })
    ).resolves.toBeUndefined();
  });

  it("HeadlessPagedRuntime 共用共享基元并支持 previewHtml 与阶段回调", async () => {
    const render = vi
      .spyOn(PagingRuntime.prototype, "render")
      .mockImplementation(async () => {
        const pages = document.createElement("div");
        pages.className = "pagedjs_pages";
        root.append(pages);
        return emptyResult;
      });
    const destroy = vi.spyOn(PagingRuntime.prototype, "destroy").mockResolvedValue();
    const stages: string[] = [];
    const headless = new HeadlessPagedRuntime(root, {
      outputSelector: "#preview-root",
      onStage: (stage) => {
        stages.push(stage);
      }
    });
    const previewRes = await headless.render({
      ...payload,
      runtimeOptions: { target: "preview", echartsAutoPolish: true }
    });
    expect(render).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
    expect(stages).toContain("paginating");
    expect(previewRes.pageCount).toBe(2);
    expect(previewRes.previewHtml).toContain("pagedjs_pages");
  });

  it("HeadlessPagedRuntime 在含媒体内容时按 rendering_media 阶段流转并在未产结果时抛错", async () => {
    const stages: string[] = [];
    vi.spyOn(PagingRuntime.prototype, "render").mockResolvedValueOnce(undefined);
    const headless = new HeadlessPagedRuntime(root, {
      outputSelector: "#preview-root",
      onStage: (stage) => {
        stages.push(stage);
      }
    });
    await expect(
      headless.render({
        ...payload,
        articleHtml: "<div></div>",
        runtimeOptions: { target: "pdf" }
      })
    ).rejects.toThrow("#write");
    await expect(
      headless.render({
        ...payload,
        articleHtml: '<article id="write"><img src="data:image/png;base64,AAA" /></article>',
        runtimeOptions: { target: "pdf" }
      })
    ).rejects.toThrow("分页运行时被中断或未产生分页结果");
    expect(stages[0]).toBe("rendering_media");
  });

  it("createDocumentContentBlockRegistry 改写 ECharts document 主题并在无 canvas 时不阻断", async () => {
    const registry = createDocumentContentBlockRegistry();
    const targetTheme = listThemes().find((t) => t.name !== "default")?.name ?? listThemes()[0]!.name;
    const container = document.createElement("div");
    const el = document.createElement("div");
    el.className = "md-echarts";
    el.dataset.echartsPending = "true";
    const def = document.createElement("pre");
    def.className = echartsDomContract.definitionClass;
    def.textContent = JSON.stringify({
      theme: "document",
      option: {
        xAxis: { type: "category", data: ["A"] },
        yAxis: { type: "value" },
        series: [{ type: "bar", data: [1] }]
      }
    });
    el.append(def);
    const badEl = document.createElement("div");
    badEl.className = "md-echarts";
    badEl.dataset.echartsPending = "true";
    const badDef = document.createElement("pre");
    badDef.className = echartsDomContract.definitionClass;
    badDef.textContent = "{invalid-json";
    badEl.append(badDef);
    container.append(el, badEl);

    registry.identify(container);
    for (const phase of ["before-measurement", "measurement"] as const) {
      await registry
        .render(container, {
          target: "pdf",
          width: 640,
          height: 900,
          phase,
          configuration: {
            echarts: { theme: targetTheme, autoPolish: true, output: "svg" }
          }
        })
        .catch(() => undefined);
    }
    const updated = JSON.parse(def.textContent!);
    expect(updated.theme).toBe(targetTheme);
    expect(badDef.textContent).toBe("{invalid-json");
  });
});
