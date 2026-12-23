import { describe, expect, it } from "vitest";
import {
  MarkdownDocumentParseError,
  extractMarkdownImageSources,
  parseDocumentFrontMatter,
  renderMarkdown,
  sanitizeRenderedHtml
} from "../src/renderer/index.js";
import { createSemanticDocumentModel } from "../src/semantic/index.js";

describe("semantic 语义文档建模与结构 HTML", () => {
  it("支持 official / briefing / project-report / tender 四类画像与标题去重", () => {
    const officialMd = `---
title: 关于印发工作方案的通知
document:
  profile: official
  issuer: 办公室
  number: 文〔2026〕1号
  secrecy: 秘密
  urgency: 特急
  signatory: 张三
  date: 2026-12-10
  copyTo: [部门A, 部门B]
  printingOffice: 文印室
---
# 关于印发工作方案的通知

正文内容
`;
    const officialDoc = renderMarkdown(officialMd);
    expect(officialDoc.semanticDocument.profile).toBe("official");
    expect(officialDoc.semanticDocument.titlePolicy).toEqual({
      metadataTitle: "suppress",
      firstBodyHeading: "suppress"
    });
    expect(officialDoc.articleHtml).toContain('data-document-profile="official"');
    expect(officialDoc.articleHtml).toContain("doc-masthead-official");
    expect(officialDoc.articleHtml).toContain("签发人：");
    expect(officialDoc.articleHtml).toContain("2026-12-10印发");

    const briefingDoc = renderMarkdown(`---
title: 生态周报
document:
  profile: briefing
  masthead: 技术简报
  issue: 第12期
  publisher: 研发部
  signatory: 李四
  date: 2026-12-10
  contact: contact@tidalto.com
---
正文`);
    expect(briefingDoc.articleHtml).toContain("doc-masthead-briefing");
    expect(briefingDoc.articleHtml).toContain("doc-briefing-contact");

    const reportDoc = renderMarkdown(`---
title: 可行性研究报告
document:
  profile: project-report
  projectName: 智慧数据中台
  documentType: 专题论证报告
  owner: 甲方集团
  preparedBy: 研究院
  version: v1.0
  date: 2026-12-10
---
# 概述`);
    expect(reportDoc.articleHtml).toContain('data-semantic-region="cover"');
    expect(reportDoc.articleHtml).toContain('data-semantic-break-after="next-page"');
    expect(reportDoc.articleHtml).toContain("专题论证报告");

    const tenderDoc = renderMarkdown(`---
title: 投标文件
document:
  profile: tender
  copyMark: 正本
  projectName: 招标项目
  projectNumber: ZB-001
  volume: 第一册
  bidder: 某科技有限公司
  representative: 王五
  date: 2026-12-10
---
正文`);
    expect(tenderDoc.articleHtml).toContain("doc-cover-tender");
    expect(tenderDoc.articleHtml).toContain("法定代表人或授权代表：");
  });

  it("支持普通文档封面兜底（includeFallbackCover）与标题去重", () => {
    const doc = renderMarkdown(
      `---
title: 专题深度报告
subtitle: 季度运行分析
department: 数据平台组
author: 王五
version: 1.2.0
date: 2026-12-10
theme: formal-feasibility
---
# 第一章`,
      { includeFallbackCover: true }
    );
    expect(doc.frontMatterTheme).toBe("formal-feasibility");
    expect(doc.semanticDocument.profile).toBeUndefined();
    expect(doc.semanticDocument.regions).toHaveLength(1);
    expect(doc.semanticDocument.regions[0]).toMatchObject({
      kind: "cover",
      section: {
        headerFooter: "none",
        pageNumber: "hidden",
        breakAfter: "next-page",
        followingPageNumberStart: 1
      }
    });
    expect(doc.articleHtml).toContain('data-semantic-region="cover"');
    expect(doc.articleHtml).toContain("doc-cover-subtitle");
    expect(doc.articleHtml).toContain("编制：王五");

    const parsedMeta = parseDocumentFrontMatter(
      `---
title: 轻量预解析标题
theme: slate
---
# 标题一

正文`
    );
    expect(parsedMeta.frontMatterTheme).toBe("slate");
    expect(parsedMeta.metadata.title).toBe("轻量预解析标题");
    expect(parsedMeta.markdownBody).toContain("正文");
    expect(() => parseDocumentFrontMatter("---\ntitle: [broken\n---\n")).toThrow(
      MarkdownDocumentParseError
    );

    const emptyMeta = createSemanticDocumentModel({
      metadata: {
        title: "同一标题",
        author: "",
        subject: "",
        keywords: [],
        language: "zh-CN"
      },
      firstBodyHeading: "同一标题"
    });
    expect(emptyMeta.titlePolicy.metadataTitle).toBe("suppress");
    expect(emptyMeta.regions).toEqual([]);
  });
});

describe("renderer Markdown 渲染、插件、图片抽取与安全过滤", () => {
  it("渲染 KaTeX、代码高亮、脚注、任务列表、表格换行、GitHub Alerts、ECharts 与 mmd/Mermaid", () => {
    const md = `---
title: 全特性样例
keywords: 标签A, 标签B
---
# 全特性样例

行内公式 $a^2 + b^2 = c^2$ 与块级公式：

$$
\\frac{x}{y}
$$

- [x] 已完成
- [ ] 待办[^1]

[^1]: 脚注说明

| 指标 | 说明 |
| --- | --- |
| QPS | 第一行<br/>第二行 |

段落里的 <br> 不应变成 HTML 换行。

> [!WARNING]
> 注意检查边界条件

\`\`\`ts
const x: number = 1;
\`\`\`

\`\`\`unknownlang
plain <tag>
\`\`\`

\`\`\`mmd
flowchart LR
  A --> B
\`\`\`

\`\`\`echarts
version: 1
option:
  xAxis:
    type: category
    data: [A, B]
  yAxis:
    type: value
  series:
    - type: bar
      data: [10, 20]
\`\`\`

\`\`\`echarts
type: invalid_unknown
\`\`\`
`;
    const rendered = renderMarkdown(md);
    expect(rendered.metadata.keywords).toEqual(["标签A", "标签B"]);
    expect(rendered.features).toEqual(
      expect.arrayContaining(["code", "table", "task-list", "footnote", "katex", "mermaid", "echarts"])
    );
    expect(rendered.bodyHtml).toContain("hljs-keyword");
    expect(rendered.bodyHtml).toContain("md-alert-warning");
    expect(rendered.bodyHtml).toContain("<td>第一行<br>第二行</td>");
    expect(rendered.bodyHtml).toContain("段落里的 &lt;br&gt; 不应变成 HTML 换行。");
    expect(rendered.bodyHtml).toContain("data-mermaid-pending");
    expect(rendered.bodyHtml).toContain("data-echarts-pending");
    expect(rendered.warnings.length).toBeGreaterThan(0);

    // 验证 block-styler 启用模式与 breaks 模式缓存隔离
    const styled = renderMarkdown("> [!NOTE]\n> 提示内容\n\n第一行\n第二行", {
      breaks: true,
      enableBlockStyler: true
    });
    expect(styled.bodyHtml).toContain("<br>");
    expect(styled.bodyHtml).toContain('data-callout="note"');
    expect(styled.bodyHtml).toContain("md-bs-callout-title");

    // 显式关闭原生 HTML 时保持纯文本转义行为（兼容旧版策略）
    const plain = renderMarkdown("段落里的 <br> 不应变成 HTML 换行。", {
      htmlPolicy: { rawHtml: "off", fencedHtml: "code" }
    });
    expect(plain.bodyHtml).toContain("&lt;br&gt;");
  });

  it("规避 gray-matter 缓存污染并在非法 YAML / 非法 document 时抛出规范错误", () => {
    const brokenYaml = "---\ntitle: [unclosed\n---\n正文";
    expect(() => renderMarkdown(brokenYaml)).toThrow(MarkdownDocumentParseError);
    // 同一非法输入第二次调用仍应稳定抛错，而非被缓存吞掉
    expect(() => renderMarkdown(brokenYaml)).toThrow(MarkdownDocumentParseError);

    expect(() =>
      renderMarkdown("---\ndocument:\n  profile: unknown\n---\n正文")
    ).toThrow(MarkdownDocumentParseError);
  });

  it("抽取 Markdown 图片路径并在渲染中应用 imageSourceMap 映射", () => {
    const md = "![图1](./img/a.png)\n\n正文 ![图2](https://cdn.example.com/b.jpg)";
    expect(extractMarkdownImageSources(md)).toEqual([
      "./img/a.png",
      "https://cdn.example.com/b.jpg"
    ]);

    const mapped = renderMarkdown(md, {
      imageSourceMap: new Map([["./img/a.png", "data:image/png;base64,AAAA"]])
    });
    expect(mapped.bodyHtml).toContain('src="data:image/png;base64,AAAA"');
  });

  it("sanitizeRenderedHtml 严格剥离 XSS 脚本、事件、危险协议与非白名单 SVG", () => {
    const dirty = [
      '<p onclick="alert(1)">安全文本</p>',
      "<script>alert(1)</script>",
      '<a href="javascript:alert(1)">危险链接</a>',
      '<a href="https://example.com">正常链接</a>',
      '<img src="ftp://bad.example.com/a.png" onerror="alert(1)">',
      '<svg width="1em" height="1em"><foreignObject><body onload="alert(1)"></body></foreignObject><path d="M0 0"></path></svg>'
    ].join("\n");

    const clean = sanitizeRenderedHtml(dirty);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("foreignObject");
    expect(clean).not.toContain("ftp://");
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(clean).toContain('<path d="M0 0"></path>');
  });

  it("KaTeX 依赖与 0.19 渲染结构保持一致", async () => {
    const { readFileSync } = await import("node:fs");
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    const katexPkg = JSON.parse(
      readFileSync(require.resolve("katex/package.json"), "utf-8")
    ) as { version: string };

    expect(katexPkg.version.startsWith("0.19.")).toBe(true);

    const mathRendered = renderMarkdown("$$x^2 + \\frac{a+b}{c}$$");
    expect(mathRendered.bodyHtml).toContain("katex-display");
    expect(mathRendered.bodyHtml).toContain("katex-base");
    expect(mathRendered.bodyHtml).toContain("katex-strut");
    expect(mathRendered.bodyHtml).toContain("katex-sizing");
  });
});
