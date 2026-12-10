/**
 * npm 发布包（.tgz）真实消费者冒烟验证脚本：
 * 在完全隔离的临时目录中安装本地打包的 `.tgz`，依次验证 5 个子路径导出是否完整可用。
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [archive] = process.argv.slice(2);
if (!archive) {
  throw new Error("请指定待验证的 npm 压缩包路径");
}

const consumer = mkdtempSync(join(tmpdir(), "markdown-document-consumer-"));
try {
  writeFileSync(
    join(consumer, "package.json"),
    '{"private":true,"type":"module"}\n',
    "utf8"
  );
  execFileSync("pnpm", ["add", "--ignore-scripts", resolve(archive)], {
    cwd: consumer,
    stdio: "inherit"
  });

  execFileSync(process.execPath, ["--input-type=module", "-"], {
    cwd: consumer,
    stdio: ["pipe", "inherit", "inherit"],
    input: `
      import assert from "node:assert/strict";
      import {
        normalizeExportConfig,
        parseDocumentFrontMatter,
        renderMarkdown as rootRenderMarkdown
      } from "@tidaltolabs/markdown-document";
      import {
        EXPORT_CONFIG_VERSION,
        defaultExportConfig
      } from "@tidaltolabs/markdown-document/config";
      import { createSemanticDocumentModel } from "@tidaltolabs/markdown-document/semantic";
      import {
        renderMarkdown,
        sanitizeRenderedHtml
      } from "@tidaltolabs/markdown-document/renderer";
      import {
        DocumentPreviewRuntime,
        HeadlessPagedRuntime,
        PagedDocumentRuntime,
        continuousDocumentGeometryCss,
        createDocumentContentBlockRegistry,
        findCommonPrefixLength,
        protectFittableInlineCodeParagraphs,
        removeInheritedPagedSplitJustification,
        sanitizeMermaidSource
      } from "@tidaltolabs/markdown-document/browser";

      assert.equal(EXPORT_CONFIG_VERSION, 4);
      const cfg = normalizeExportConfig({
        fallbackThemeId: defaultExportConfig.themeId
      });
      assert.equal(cfg.version, 4);

      const fm = parseDocumentFrontMatter("---\\ntitle: 冒烟标题\\ntheme: slate\\n---\\n# 正文");
      assert.equal(fm.frontMatterTheme, "slate");

      const doc = renderMarkdown("---\\ntitle: 归档测试\\n---\\n# 章节一\\n\\n内容", {
        includeFallbackCover: true
      });
      assert.equal(typeof rootRenderMarkdown, "function");
      assert.ok(doc.articleHtml.includes('data-semantic-region="cover"'));
      assert.ok(!sanitizeRenderedHtml('<p onclick="alert(1)">安全</p>').includes("onclick"));

      const model = createSemanticDocumentModel({ metadata: doc.metadata });
      assert.equal(model.schemaVersion, 1);

      assert.equal(typeof HeadlessPagedRuntime, "function");
      assert.equal(typeof DocumentPreviewRuntime, "function");
      assert.equal(PagedDocumentRuntime, DocumentPreviewRuntime);
      assert.equal(typeof findCommonPrefixLength, "function");
      assert.equal(typeof createDocumentContentBlockRegistry, "function");
      assert.equal(typeof protectFittableInlineCodeParagraphs, "function");
      assert.equal(typeof removeInheritedPagedSplitJustification, "function");
      assert.ok(continuousDocumentGeometryCss.includes("data-continuous-render-stage"));
      assert.ok(!sanitizeMermaidSource('%%{init:{}}%%\\nflowchart LR').includes("%%{"));
    `
  });

  console.log("已从 npm 压缩包验证 @tidaltolabs/markdown-document 全部 5 个子路径导出");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
