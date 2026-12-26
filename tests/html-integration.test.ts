import { describe, expect, it } from "vitest";
import { SHARED_HTML_BASE_CSS, documentBaseCss } from "../src/browser/styles.js";
import { markdownPagedBaseStyles } from "../src/browser/shared-runtime.js";
import {
  cjkEmphasisPlugin,
  extractMarkdownImageSources,
  markdownItCjkEmphasis,
  renderMarkdown,
  summarizeHtmlDiagnostics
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
    expect(SHARED_HTML_BASE_CSS).not.toContain("avoid-page");
    expect(SHARED_HTML_BASE_CSS).toContain("details > summary");
    expect(documentBaseCss).toContain(".md-html-badge-row");
    expect(documentBaseCss).toContain("height: inherit;");
    expect(markdownPagedBaseStyles).toContain("#write .md-html-block");
    expect(markdownPagedBaseStyles).toContain("break-inside: avoid; page-break-inside: avoid;");
    expect(markdownPagedBaseStyles).toContain("#write details > summary");
    expect(markdownItCjkEmphasis).toBe(cjkEmphasisPlugin);
    expect(typeof summarizeHtmlDiagnostics).toBe("function");
  });

  it("双模式（safe/off）CJK 强调修复、数学公式共存、嵌套 details 展开与脱敏诊断汇总", () => {
    const sample = [
      "**建议关注优先级：**① 重点人群",
      "",
      "**提示：**1. 建议复查",
      "",
      "**结论（2025年）：**超重率下降",
      "",
      "*备注：*①",
      "",
      "公式 $x = **a：**1 + y$ 与 `**标题：**①`。",
      "",
      "```md",
      "**标题：**①",
      "```"
    ].join("\n");

    for (const rawHtml of ["safe", "off"] as const) {
      const rendered = renderMarkdown(sample, { htmlPolicy: { rawHtml } });
      expect(rendered.bodyHtml).toContain("<strong>建议关注优先级：</strong>① 重点人群");
      expect(rendered.bodyHtml).toContain("<strong>提示：</strong>1. 建议复查");
      expect(rendered.bodyHtml).toContain("<strong>结论（2025年）：</strong>超重率下降");
      expect(rendered.bodyHtml).toContain("<em>备注：</em>①");
      expect(rendered.bodyHtml).toContain("<code>**标题：**①</code>");
      expect(rendered.bodyHtml).toContain("katex");
      expect(rendered.bodyHtml).not.toContain("<strong>标题：</strong>");
      expect(rendered.bodyHtml).not.toContain("\u200b");
    }

    const canary = "CANARY_DOC_SECRET_7788";
    const cardMd = [
      "```html preview",
      "<style>",
      ".grid { display: grid; grid-template-columns: repeat(2, 1fr); }",
      ".card { border-radius: 8px; background-image: linear-gradient(135deg, #1f5463, #2c7a7b); break-inside: avoid; page-break-inside: avoid; }",
      `.bad { position: fixed; z-index: 99999; --${canary}: 1; background: url(https://${canary}.invalid/x.png); }`,
      "</style>",
      `<div class="grid"><div class="card" on${canary}="1">子卡片</div></div>`,
      "```",
      "",
      `<script>window.x="${canary}";</script>`,
      `<a href="javascript:${canary}">坏链</a>`,
      "",
      "<details><summary>外层</summary><details><summary>内层</summary><p>内容</p></details></details>"
    ].join("\n");

    const cardRes = renderMarkdown(cardMd, { detailsMode: "expand-all" });
    expect(cardRes.bodyHtml).toContain("grid-template-columns:");
    expect(cardRes.bodyHtml).toContain("border-radius: 8px");
    expect(cardRes.bodyHtml).toContain("linear-gradient(");
    expect(cardRes.bodyHtml).toContain("break-inside: avoid");
    expect(cardRes.bodyHtml).toContain("page-break-inside: avoid");
    expect(cardRes.bodyHtml.match(/<details open="">/gu) ?? []).toHaveLength(2);
    expect(cardRes.bodyHtml).not.toContain(canary);
    expect(JSON.stringify(cardRes.htmlDiagnostics)).not.toContain(canary);
    expect(cardRes.htmlDiagnosticsSummary).toBeDefined();
    expect(cardRes.htmlDiagnosticsSummary!.categories.blockedTags).toBeGreaterThanOrEqual(1);
    expect(cardRes.htmlDiagnosticsSummary!.categories.blockedEventAttrs).toBeGreaterThanOrEqual(1);
    expect(cardRes.htmlDiagnosticsSummary!.categories.blockedUrls).toBeGreaterThanOrEqual(1);
    expect(cardRes.htmlDiagnosticsSummary!.categories.blockedCss).toBeGreaterThanOrEqual(3);
  });

  it("防止反转义星号二次加粗，同时保留原生 HTML <summary> 内行内 Markdown 补全", () => {
    const escaped = renderMarkdown(String.raw`\*\*提示：\*\*1. 转义`, { breaks: true });
    expect(escaped.bodyHtml).toContain("**提示：**1. 转义");
    expect(escaped.bodyHtml).not.toContain("<strong>");

    const mixed = renderMarkdown(
      [
        "<details>",
        "<summary>点击展开 **详情**</summary>",
        "",
        String.raw`\*\*转义：\*\*1`,
        "",
        "</details>"
      ].join("\n"),
      { breaks: true }
    );
    expect(mixed.bodyHtml).toContain("<summary>点击展开 <strong>详情</strong></summary>");
    expect(mixed.bodyHtml).toContain("<p>**转义：**1</p>");
    expect(mixed.bodyHtml).not.toContain("<strong>转义：</strong>");
  });
});
