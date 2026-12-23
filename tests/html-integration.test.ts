import { describe, expect, it } from "vitest";
import { SHARED_HTML_BASE_CSS, documentBaseCss } from "../src/browser/styles.js";
import {
  extractMarkdownImageSources,
  renderMarkdown
} from "../src/renderer/index.js";

describe("markdown-document 融合 @tidaltolabs/markdown-html", () => {
  it("默认启用安全 HTML 渲染并标注 data-md-html-root，同时彻底拦截高危标签", () => {
    const md = [
      "# <span class=\"tag\">核心</span> 标题",
      "",
      "<div align=\"center\">居中说明</div>",
      "",
      "<script>alert(1)</script>",
      "<iframe src=\"https://evil.example\"></iframe>",
      "<p onclick=\"evil()\">保留安全文本</p>"
    ].join("\n");

    const rendered = renderMarkdown(md);
    expect(rendered.metadata.title).toBe("核心 标题");
    expect(rendered.articleHtml).toContain('data-md-html-root="true"');
    expect(rendered.bodyHtml).toContain('align="center"');
    expect(rendered.bodyHtml).toContain("保留安全文本");
    expect(rendered.bodyHtml).not.toContain("<script");
    expect(rendered.bodyHtml).not.toContain("<iframe");
    expect(rendered.bodyHtml).not.toContain("onclick");
    expect(rendered.htmlDiagnostics?.some((d) => d.code === "HTML_TAG_BLOCKED")).toBe(true);
  });

  it("普通 html 围栏保持代码高亮，显式 html preview 围栏支持 Scoped CSS 与 DOCX 快照属性", () => {
    const md = [
      "```html",
      "<div class=\"code-sample\"><script>alert(1)</script></div>",
      "```",
      "",
      "```html preview",
      "<style>.card { color: #1f5463; border-radius: 6px; }</style>",
      "<div class=\"card\"><strong>卡片正文</strong></div>",
      "```",
      "",
      "<div class=\"md-html-block\" data-md-html-scope=\"hb-docx-1\" data-md-docx-html-snapshot=\"docx-html-1\" data-md-docx-html-alt=\"快照\"><p>测试</p></div>"
    ].join("\n");

    const rendered = renderMarkdown(md);
    expect(rendered.bodyHtml).toContain('lang="html"');
    expect(rendered.bodyHtml).toContain('<span class="hljs-name">script</span>');
    expect(rendered.bodyHtml).not.toContain("<script>");
    expect(rendered.bodyHtml).toContain('data-md-html-scope="hb-1"');
    expect(rendered.bodyHtml).toContain('data-md-html-scoped="hb-1"');
    expect(rendered.bodyHtml).toContain('data-md-docx-html-snapshot="docx-html-1"');
  });

  it("extractMarkdownImageSources 同时提取 Markdown 与安全 HTML 图片，跳过普通代码围栏", () => {
    const md = [
      "![普通图](./a.png)",
      "",
      "```html",
      "<img src=\"./ignored.png\">",
      "```",
      "",
      "<img src=\"./light.png#gh-light-mode-only\">",
      "<img src=\"./dark.png#gh-dark-mode-only\">",
      "",
      "```html render",
      "<img src=\"./card.png\">",
      "```"
    ].join("\n");

    const sources = extractMarkdownImageSources(md);
    expect(sources).toEqual(["./a.png", "./light.png", "./card.png"]);
  });

  it("支持混合嵌套、detailsModes 展开、脚注不重复与 SHARED_HTML_BASE_CSS 内置导出", () => {
    const md = [
      "正文引用[^1]。",
      "",
      "<details>",
      "  <summary>查看 **加粗** 摘要</summary>",
      "  内部 **Markdown** 内容。",
      "</details>",
      "",
      "[^1]: 唯一脚注"
    ].join("\n");

    const native = renderMarkdown(md, { detailsMode: "native" });
    expect(native.bodyHtml).toContain("<details>");
    expect(native.bodyHtml).not.toContain("<details open=");
    expect(native.bodyHtml.match(/id="footnote1"/gu) ?? []).toHaveLength(1);

    const expanded = renderMarkdown(md, { detailsMode: "expand-all" });
    expect(expanded.bodyHtml).toContain('<details open="">');

    expect(SHARED_HTML_BASE_CSS).toContain(".md-html-badge-row");
    expect(documentBaseCss).toContain(".md-html-badge-row");
    expect(documentBaseCss).toContain("height: inherit;");
  });
});
