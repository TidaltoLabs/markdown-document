import { describe, expect, it, vi } from "vitest";
import {
  estimateTextUnits,
  extractNumericSeriesMax,
  polishEChartsSpecJson
} from "../src/browser/echarts-polish.js";
import {
  resolveMermaidLayout,
  sanitizeMermaidSource
} from "../src/browser/mermaid-adapter.js";
import { preparePdfDocumentLinks } from "../src/browser/pdf-links.js";
import {
  collectStandalonePreviewHtml,
  sanitizePreviewImages
} from "../src/browser/preview-html.js";
import { enablePrintMediaForPreview } from "../src/browser/styles.js";

describe("browser ECharts 自适应润色纯函数", () => {
  it("准确估算 CJK 与 ASCII 宽度单位及系列最大值", () => {
    expect(estimateTextUnits("中文A")).toBeCloseTo(2.56, 2);
    expect(extractNumericSeriesMax([1, { value: 18 }, [3, -25]])).toBe(25);
    expect(extractNumericSeriesMax("invalid")).toBe(0);
  });

  it("规则1：多类目或长标签柱状图自动切换横向条形图", () => {
    const raw = {
      version: 1,
      option: {
        title: { text: "各部门告警统计" },
        legend: { data: ["告警数"] },
        xAxis: {
          type: "category",
          data: [
            "临床医学中心一病区",
            "临床医学中心二病区",
            "放射影像与介入科",
            "病理检验中心实验室",
            "急诊重症监护病房",
            "门诊综合服务大厅",
            "信息数据中心机房"
          ]
        },
        yAxis: { type: "value" },
        series: [{ name: "告警数", type: "bar", data: [12, 18, 25, 9, 30, 14, 22] }]
      }
    };
    const polished = polishEChartsSpecJson(raw);
    const opt = polished.option as Record<string, unknown>;
    expect((opt.yAxis as Record<string, unknown>).type).toBe("category");
    expect((opt.xAxis as Record<string, unknown>).type).toBe("value");
    expect(String(polished.height)).toMatch(/^\d+mm$/);
  });

  it("规则2与3：大数值计数列与小数值比率列自动分流双 Y 轴且支持常规旋转", () => {
    const raw = {
      option: {
        xAxis: {
          type: "category",
          data: ["一月指标", "二月指标", "三月指标", "四月指标", "五月指标"]
        },
        yAxis: { type: "value" },
        series: [
          { name: "访问人次", type: "bar", data: [120, 240, 180, 310, 290] },
          { name: "达标率", type: "bar", data: [0.82, 0.91, 0.87, 0.95, 0.92] }
        ]
      }
    };
    const polished = polishEChartsSpecJson(raw);
    const opt = polished.option as Record<string, unknown>;
    expect(Array.isArray(opt.yAxis)).toBe(true);
    const series = opt.series as Array<Record<string, unknown>>;
    expect(series[0]?.yAxisIndex).toBe(0);
    expect(series[1]?.yAxisIndex).toBe(1);
    expect(series[1]?.type).toBe("line");
    const xAxis = opt.xAxis as { axisLabel?: { rotate?: number } };
    expect(xAxis.axisLabel?.rotate).toBe(25);
  });

  it("遇到缺少 option 或非类目轴时原样返回副本", () => {
    expect(polishEChartsSpecJson({})).toEqual({});
    const pie = { option: { series: [{ type: "pie", data: [] }] } };
    expect(polishEChartsSpecJson(pie)).toEqual(pie);
  });
});

describe("browser Mermaid 与样式/预览工具", () => {
  it("清洗危险指令与 click 绑定，并正确解析 ELK / Dagre 布局", () => {
    const dirty = `%%{init: {'securityLevel': 'loose'}}%%
flowchart LR
  A --> B
  click A "javascript:alert(1)"`;
    const clean = sanitizeMermaidSource(dirty);
    expect(clean).not.toContain("%%{");
    expect(clean).not.toContain("javascript:");

    expect(resolveMermaidLayout("%% comment\nflowchart TD\nA-->B", "elk")).toBe("elk");
    expect(resolveMermaidLayout("sequenceDiagram\nA->>B: hi", "elk")).toBe("dagre");
    expect(resolveMermaidLayout("flowchart TD\nA-->B", "dagre")).toBe("dagre");
    expect(resolveMermaidLayout("---\nconfig:\n  layout: elk\n---\nflowchart LR\n  A[输入] --> B[输出]", "elk")).toBe("elk");
    expect(resolveMermaidLayout("---\nconfig:\n  theme: neutral\n---\nsequenceDiagram\n  U->>S: 请求", "elk")).toBe("dagre");
    expect(resolveMermaidLayout("---\nconfig:\n  layout: elk\nflowchart LR\n  A --> B", "elk")).toBe("dagre");
    expect(resolveMermaidLayout("%% comment\n---\nconfig:\n  layout: elk\n---\nstateDiagram-v2\n  [*] --> A", "elk")).toBe("elk");
  });

  it("sequenceDiagram 切换 dagre 后立即恢复 baseConfig，并支持禁用 autoFallback", async () => {
    vi.resetModules();
    const initializedConfigs: Array<Record<string, unknown>> = [];
    let failFlowchartOnce = true;

    vi.doMock("@mermaid-js/layout-elk", () => ({
      default: []
    }));
    vi.doMock("mermaid", () => ({
      default: {
        registerLayoutLoaders: vi.fn(),
        initialize: vi.fn((cfg: Record<string, unknown>) => {
          initializedConfigs.push({ ...cfg });
        }),
        render: vi.fn(async (_id: string, text: string) => {
          if (text.startsWith("flowchart") && failFlowchartOnce) {
            failFlowchartOnce = false;
            throw new Error("ELK edge failure");
          }
          return { svg: "<svg></svg>" };
        })
      }
    }));

    const { createMermaidLoader } = await import("../src/browser/mermaid-adapter.js");
    let allowFallback = true;
    const loader = createMermaidLoader(() => ({ autoFallback: allowFallback }));
    const lib = await loader();
    lib.initialize({ startOnLoad: false, layout: "elk" });

    // 1. sequenceDiagram 临时切 dagre，完成后必须恢复 layout: "elk"
    await lib.render("m1", "sequenceDiagram\nA->>B: hi");
    expect(initializedConfigs.at(-2)?.layout).toBe("dagre");
    expect(initializedConfigs.at(-1)?.layout).toBe("elk");

    // 2. 开启 autoFallback 时，ELK 异常降级 dagre 并恢复 elk
    await lib.render("m2", "flowchart LR\nA-->B");
    expect(initializedConfigs.at(-2)?.layout).toBe("dagre");
    expect(initializedConfigs.at(-1)?.layout).toBe("elk");

    // 3. 动态关闭 autoFallback 时，直接抛错不降级
    failFlowchartOnce = true;
    allowFallback = false;
    const beforeLen = initializedConfigs.length;
    await expect(lib.render("m3", "flowchart LR\nA-->B")).rejects.toThrow("ELK edge failure");
    expect(initializedConfigs.length).toBe(beforeLen);

    vi.doUnmock("mermaid");
    vi.doUnmock("@mermaid-js/layout-elk");
  });

  it("正确转换 @media print 为 @media screen 供分页预览使用", () => {
    const css = "@media print { body { color: #000; } } @media only print and (color) { h1 {} }";
    const preview = enablePrintMediaForPreview(css);
    expect(preview).toContain("@media screen");
    expect(preview).toContain("@media only screen and (color)");
  });

  it("在 DOM 中清理外链图片、重写 PDF 本地链接并生成独立 CSP 预览 HTML", () => {
    const attrs = new Map<string, string>([["href", "./appendix.md"]]);
    const fakeLink = {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        attrs.set(k, v);
      }
    };
    const fakeRoot = {
      querySelectorAll: () => [fakeLink]
    } as unknown as ParentNode;
    expect(preparePdfDocumentLinks(fakeRoot)).toBe(1);
    expect(attrs.get("href")).toContain("https://markdown-document.local.invalid/document-link");

    let removedCount = 0;
    const imgs = [
      { getAttribute: () => "data:image/png;base64,AAA", remove: () => { removedCount += 1; } },
      { getAttribute: () => "https://evil.example.com/tracker.png", remove: () => { removedCount += 1; } }
    ];
    const fakeOutputRoot = {
      innerHTML: "<div class=\"pagedjs_pages\">页面</div>",
      querySelectorAll: (sel: string) => (sel === "img" ? imgs : []),
      ownerDocument: {
        head: {
          querySelectorAll: () => [{ textContent: "body { margin: 0; }" }]
        }
      }
    } as unknown as HTMLElement;

    expect(sanitizePreviewImages(fakeOutputRoot)).toBe(1);
    expect(removedCount).toBe(1);

    const html = collectStandalonePreviewHtml(fakeOutputRoot, '测试<标题>');
    expect(html).toContain("<title>测试&lt;标题&gt;</title>");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("data-md-preview-viewport");
    expect(html).toContain("body { margin: 0; }");
  });
});
