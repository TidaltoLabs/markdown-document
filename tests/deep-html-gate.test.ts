// @vitest-environment happy-dom
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { collectStandalonePreviewHtml } from "../src/browser/preview-html.js";
import { createSafeImageResolver } from "../src/node/index.js";
import {
  extractMarkdownImageSources,
  renderMarkdown
} from "../src/renderer/index.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

describe("markdown-document 深度测试门禁（HTML 融合、安全红队、SSRF 闭环与并发隔离）", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("门禁 1：围栏保护与全插件共存（KaTeX/Mermaid frontmatter/ECharts/Tasklist/Footnote/Alerts/BlockStyler）", () => {
    const md = [
      "---",
      "title: 全生态深度门禁",
      "---",
      "",
      "# 全生态深度门禁",
      "",
      "```html",
      "<script>window.evil = 1;</script><img src=\"./nope.png\">",
      "```",
      "",
      "```xml",
      "<root><secret>1</secret></root>",
      "```",
      "",
      "```jsx",
      "export const Demo = () => <div onClick={fn}>Hi</div>;",
      "```",
      "",
      "```vue",
      "<template><button @click=\"ok\">OK</button></template>",
      "```",
      "",
      "````markdown",
      "```html preview",
      "<div>嵌套代码示例不得渲染</div>",
      "```",
      "````",
      "",
      "```html preview",
      "<style>.card { color: #1f5463; padding: 12px; border-radius: 8px; }</style>",
      "<div class=\"card\"><strong>Preview 卡片</strong></div>",
      "```",
      "",
      "```html render",
      "<div class=\"render-box\">Render 区块</div>",
      "```",
      "",
      "```{=html}",
      "<div class=\"pandoc-box\">Pandoc Raw 区块</div>",
      "```",
      "",
      "行内根号 $\\sqrt{x^2 + 1}$ 与块级公式：",
      "",
      "$$",
      "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
      "$$",
      "",
      "```mermaid",
      "---",
      "title: 网关架构",
      "---",
      "flowchart LR",
      "  A --> B",
      "```",
      "",
      "```mmd",
      "flowchart TD",
      "  C --> D",
      "```",
      "",
      "```echarts",
      "version: 1",
      "option:",
      "  xAxis: { type: category, data: [A, B] }",
      "  yAxis: { type: value }",
      "  series: [{ type: bar, data: [1, 2] }]",
      "```",
      "",
      "- [x] 完成围栏保护",
      "- [ ] 补充压测[^1]",
      "",
      "> [!TIP]",
      "> 提示内容",
      "",
      "<details>",
      "  <summary>展开查看 **加粗** 详情</summary>",
      "  详情内部 **粗体** 正文。",
      "</details>",
      "",
      "[^1]: 全篇唯一脚注说明"
    ].join("\n");

    const rendered = renderMarkdown(md, { enableBlockStyler: true, breaks: true });
    // 普通代码围栏全部保持代码高亮
    expect(rendered.bodyHtml).toContain('lang="html"');
    expect(rendered.bodyHtml).toContain('lang="xml"');
    expect(rendered.bodyHtml).toContain('lang="jsx"');
    expect(rendered.bodyHtml).toContain('lang="vue"');
    expect(rendered.bodyHtml).toContain('lang="markdown"');
    // 显式渲染围栏全部接管为 .md-html-block
    expect(rendered.bodyHtml.match(/<div class="md-html-block" data-md-html-scope="hb-\d+"/gu) ?? []).toHaveLength(3);
    expect(rendered.bodyHtml).toContain("Preview 卡片");
    expect(rendered.bodyHtml).toContain("Render 区块");
    expect(rendered.bodyHtml).toContain("Pandoc Raw 区块");
    // 全插件共存与脚注唯一性
    expect(rendered.features).toEqual(
      expect.arrayContaining(["code", "task-list", "footnote", "katex", "mermaid", "echarts"])
    );
    expect(rendered.bodyHtml.match(/id="footnote1"/gu) ?? []).toHaveLength(1);
    expect(rendered.bodyHtml).toContain('data-callout="tip"');
    expect(rendered.bodyHtml).not.toContain("<script>");
  });

  it("门禁 2：安全红队与混淆穿透测试（15+ 攻击向量全部拦截）", () => {
    const deepOpen = "<div>".repeat(120);
    const deepClose = "</div>".repeat(120);
    const evilSvgDataUri = `data:image/svg+xml;base64,${Buffer.from(
      '<!DOCTYPE svg [<!ENTITY xxe "boom">]><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><style>@import url(https://evil.example/x.css);</style></svg>'
    ).toString("base64")}`;

    const attacks = [
      "<script>alert(1)</script>",
      "<iframe src=\"https://evil.example\"></iframe>",
      "<object data=\"evil.swf\"></object>",
      "<embed src=\"evil.swf\">",
      "<svg viewBox=\"0 0 10 10\"><foreignObject><body><img src=x onerror=alert(1)></body></foreignObject><animate attributeName=\"x\" values=\"0;10\"/><animateMotion path=\"M0,0 L10,10\"/><circle cx=\"5\" cy=\"5\" r=\"4\"/></svg>",
      "<p onclick=\"evil()\" onmouseover=\"evil()\">保留文本</p>",
      "<a href=\"javascript:alert(1)\">JS 协议</a>",
      "<a href=\"java&#x09;script:alert(1)\">数字实体混淆</a>",
      "<a href=\"java&tab;script&colon;alert(1)\">命名实体混淆</a>",
      "<a href=\"data:text/html,<script>alert(1)</script>\">Data HTML</a>",
      `<img src="${evilSvgDataUri}" alt="恶意 SVG">`,
      "<a href=\"https://outer.example\">外层<a href=\"https://inner.example\">内层</a></a>",
      "<div data-md-docx-html-snapshot=\"evil-id\">伪造快照</div>",
      "",
      "```html preview",
      "<style>.a { background: u/*x*/rl(https://evil.example/t.png); color: red !important; background-image: u\\72l(https://evil.example/u.png); }</style>",
      "<style>.b { content: \"</style><script>alert(1)</script>\"; }</style>",
      "<div class=\"a\">CSS 清洗验证</div>",
      "```",
      "",
      `${deepOpen}深层文本${deepClose}`
    ].join("\n");

    const rendered = renderMarkdown(attacks);
    expect(rendered.bodyHtml).not.toContain("<script");
    expect(rendered.bodyHtml).not.toContain("<iframe");
    expect(rendered.bodyHtml).not.toContain("<object");
    expect(rendered.bodyHtml).not.toContain("<embed");
    expect(rendered.bodyHtml).not.toContain("foreignObject");
    expect(rendered.bodyHtml).not.toContain("<animate");
    expect(rendered.bodyHtml).not.toContain("onclick");
    expect(rendered.bodyHtml).not.toContain("onmouseover");
    expect(rendered.bodyHtml).not.toContain("onerror");
    expect(rendered.bodyHtml).not.toContain("javascript:");
    expect(rendered.bodyHtml).not.toContain("data:text/html");
    expect(rendered.bodyHtml).not.toContain("evil-id");
    expect(rendered.bodyHtml).not.toContain("!important");
    expect(rendered.bodyHtml).not.toContain("evil.example/t.png");
    expect(rendered.bodyHtml).not.toContain("evil.example/u.png");
    expect(rendered.bodyHtml).toContain("保留文本");
    expect(rendered.bodyHtml).toContain("深层文本");
    // HTML5 解析器自动拍平嵌套 <a>，或由清洗器降级为 span，二者均确保零嵌套 <a>
    expect(rendered.bodyHtml).not.toMatch(/<a\b[^>]*>[^<]*<a\b/iu);
    expect(rendered.bodyHtml).toContain('viewBox="0 0 10 10"');
    expect(rendered.htmlDiagnostics?.some((d) => d.code === "HTML_MAX_DEPTH_EXCEEDED")).toBe(true);
  });

  it("门禁 3：SafeImageResolver 与 HTML 图片提取/SSRF/占位 SVG 回环闭环验证", async () => {
    const localRoot = await mkdtemp(path.join(os.tmpdir(), "md-doc-gate-img-"));
    const outsideDir = await mkdtemp(path.join(os.tmpdir(), "md-doc-gate-out-"));
    tempDirs.push(localRoot, outsideDir);

    await writeFile(path.join(localRoot, "md.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "light.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "dark.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "card.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "table-a.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "table-b.png"), TINY_PNG);
    await writeFile(path.join(localRoot, "pic-light.png"), TINY_PNG);
    await writeFile(path.join(outsideDir, "secret.png"), TINY_PNG);
    await symlink(path.join(outsideDir, "secret.png"), path.join(localRoot, "escape.png"));

    const md = [
      "![Markdown 图](./md.png)",
      "",
      "```html",
      "<img src=\"./code-only.png\">",
      "```",
      "",
      "    <img src=\"./indented-code.png\">",
      "",
      "<img src=\"./light.png#gh-light-mode-only\" alt=\"浅色\">",
      "<img src=\"./dark.png#gh-dark-mode-only\" alt=\"深色\">",
      "",
      "<table>",
      "  <tr>",
      "    <td><img src=\"./table-a.png\" alt=\"表格图A\"></td>",
      "\t\t<td><img src=\"./table-b.png\" alt=\"表格图B\"></td>",
      "  </tr>",
      "</table>",
      "",
      "<picture>",
      "    <source media=\"(prefers-color-scheme: light)\" srcset=\"./pic-light.png\">",
      "    <img src=\"./dark.png\" alt=\"回退\">",
      "</picture>",
      "",
      "```html preview",
      "<img src=\"./card.png\" alt=\"卡片图\">",
      "```",
      "",
      "<img src=\"./escape.png\" alt=\"越界图\">",
      "<img src=\"http://127.0.0.1:9999/secret.png\" alt=\"私网图\">"
    ].join("\n");

    const extracted = extractMarkdownImageSources(md);
    expect(extracted).toEqual([
      "./md.png",
      "./light.png",
      "./table-a.png",
      "./table-b.png",
      "./pic-light.png",
      "./card.png",
      "./escape.png",
      "http://127.0.0.1:9999/secret.png"
    ]);
    expect(extracted).not.toContain("./code-only.png");
    expect(extracted).not.toContain("./indented-code.png");
    expect(extracted).not.toContain("./dark.png");

    const resolver = createSafeImageResolver({
      localRoot,
      policy: {
        enabled: true,
        allowlist: "*",
        allowPrivateIp: false,
        timeoutMs: 2_000
      }
    });
    const resolved = await resolver(md);
    expect(resolved.sources.get("./md.png")).toMatch(/^data:image\/png;base64,/);
    expect(resolved.sources.get("./light.png")).toMatch(/^data:image\/png;base64,/);
    expect(resolved.sources.get("./card.png")).toMatch(/^data:image\/png;base64,/);
    // 越界符号链接与私网 SSRF 均返回失败占位 SVG，且渲染后必须完整保留该安全占位 SVG
    expect(resolved.sources.get("./escape.png")).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(resolved.sources.get("http://127.0.0.1:9999/secret.png")).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(resolved.warnings.length).toBeGreaterThanOrEqual(2);

    const rendered = renderMarkdown(md, { imageSourceMap: resolved.sources });
    const allSrcs = [...rendered.bodyHtml.matchAll(/<img\b[^>]*src="([^"]*)"/giu)].map((m) => m[1] ?? "");
    // 全部 <img> 均已解析为 data:image/*，零残留相对路径
    expect(allSrcs.every((src) => src.startsWith("data:image/"))).toBe(true);
    expect(rendered.bodyHtml.match(/data:image\/png;base64,/gu) ?? []).toHaveLength(6);
    expect(rendered.bodyHtml.match(/data:image\/svg\+xml;base64,/gu) ?? []).toHaveLength(2);
  });

  it("门禁 4：高定制 GitHub README 样本与 collectStandalonePreviewHtml 离线 CSP 校验", () => {
    const readme = [
      "<div align=\"center\">",
      "  <picture>",
      "    <source media=\"(prefers-color-scheme: dark)\" srcset=\"data:image/png;base64,DARK\">",
      "    <img src=\"data:image/png;base64,LIGHT\" alt=\"MorphDoc Logo\" width=\"120\">",
      "  </picture>",
      "  <h1># MorphDoc 排版引擎</h1>",
      "  <p>",
      "    <a href=\"https://example.com\"><img src=\"data:image/png;base64,B1\" alt=\"CI\"></a>",
      "    <a href=\"https://example.com\"><img src=\"data:image/png;base64,B2\" alt=\"License\"></a>",
      "    <a href=\"https://example.com\"><img src=\"https://remote.example/ext.png\" alt=\"Ext\"></a>",
      "  </p>",
      "  <p><a href=\"#arch\">架构</a> · <a href=\"#usage\">用法</a></p>",
      "</div>",
      "",
      "<table>",
      "  <thead><tr><th>模块</th><th>定位</th></tr></thead>",
      "  <tbody><tr><td>markdown-html</td><td>安全 HTML 引擎</td></tr></tbody>",
      "</table>",
      "",
      "<video src=\"https://example.com/demo.mp4\" controls>演示视频</video>"
    ].join("\n");

    const rendered = renderMarkdown(readme);
    expect(rendered.metadata.title).toBe("");
    expect(rendered.bodyHtml).toContain("md-html-badge-row");
    expect(rendered.bodyHtml).toContain("data:image/png;base64,LIGHT");
    expect(rendered.bodyHtml).not.toContain("DARK");
    expect(rendered.bodyHtml).toContain("<h1>MorphDoc 排版引擎</h1>");
    expect(rendered.bodyHtml).toContain("md-html-media-fallback");

    // 模拟离线独立预览 HTML 打包：外链图片被剥离，data:image/* 完整保留，CSP 严格生效
    const outputRoot = document.createElement("div");
    outputRoot.innerHTML = rendered.articleHtml;
    const standalone = collectStandalonePreviewHtml(outputRoot, "README 预览");
    expect(standalone).toContain("Content-Security-Policy");
    expect(standalone).toContain("img-src data:;");
    expect(standalone).toContain("data:image/png;base64,LIGHT");
    expect(standalone).not.toContain("https://remote.example/ext.png");
    expect(standalone).toContain("md-html-badge-row");
  });

  it("门禁 5：40 次高并发交错多策略隔离压测（零缓存串台、零作用域编号污染）", async () => {
    const tasks = Array.from({ length: 40 }, (_, index) =>
      Promise.resolve().then(() => {
        const isPlain = index % 4 === 0;
        const expand = index % 2 === 0;
        const breaks = index % 3 === 0;
        const useStyler = index % 5 === 0;
        const src = [
          `<div data-idx="${index}">请求-${index}</div>`,
          "<details><summary>摘要</summary>正文\n第二行</details>",
          "```html preview",
          `<style>.box-${index} { color: #1f5463; }</style>`,
          `<div class="box-${index}">卡片-${index}</div>`,
          "```",
          `<img src="./img-${index}.png" alt="图">`
        ].join("\n");

        const result = renderMarkdown(src, {
          breaks,
          enableBlockStyler: useStyler,
          detailsMode: expand ? "expand-all" : "native",
          htmlPolicy: isPlain ? { rawHtml: "off", fencedHtml: "code" } : undefined,
          imageSourceMap: new Map([[`./img-${index}.png`, `data:image/png;base64,REQ${index}`]])
        });

        return { index, isPlain, expand, result };
      })
    );

    const results = await Promise.all(tasks);
    for (const { index, isPlain, expand, result } of results) {
      if (isPlain) {
        expect(result.bodyHtml).not.toContain("data-md-html-scope=");
        expect(result.bodyHtml).toContain("&lt;details&gt;");
      } else {
        expect(result.bodyHtml).toContain('data-md-html-scope="hb-1"');
        expect(result.bodyHtml).not.toContain('data-md-html-scope="hb-2"');
        expect(result.bodyHtml).toContain(`卡片-${index}`);
        expect(result.bodyHtml).toContain(`data:image/png;base64,REQ${index}`);
        if (expand) {
          expect(result.bodyHtml).toContain('<details open="">');
        } else {
          expect(result.bodyHtml).toContain("<details>");
        }
      }
    }
  });
});
