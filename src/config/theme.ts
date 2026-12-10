/**
 * 通用主题清单契约（ThemeManifest）：
 * 与宿主无关地描述主题元信息、CSS 入口、DOM 预设、支持特性及默认版式参数。
 */
import { z } from "zod";
import { documentProfileNameSchema } from "./document-profile.js";
import {
  footerSchema,
  headerSchema,
  pageMarginsSchema
} from "./export-config.js";

export const THEME_MANIFEST_VERSION = 1;

export const themeFeatureSchema = z.enum([
  "code",
  "table",
  "task-list",
  "footnote",
  "katex",
  "mermaid",
  "echarts"
]);

export const themeCategorySchema = z.enum([
  "general",
  "red-letter",
  "formal",
  "tender"
]);

export const themeManifestSchema = z.object({
  manifestVersion: z.literal(THEME_MANIFEST_VERSION),
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1).max(100),
  version: z.string().min(1).max(30),
  description: z.string().max(500),
  author: z.string().max(100),
  license: z.string().max(100),
  base: z.string().endsWith(".css").optional(),
  entry: z.string().endsWith(".css"),
  print: z.string().endsWith(".css").optional(),
  domPreset: z.enum(["typora", "github", "generic"]),
  defaultFontSize: z.string(),
  supportedFeatures: z.array(themeFeatureSchema),
  category: themeCategorySchema.default("general"),
  compatibleProfiles: z
    .array(documentProfileNameSchema)
    .default([]),
  pageDefaults: z
    .object({
      margins: pageMarginsSchema,
      header: headerSchema.optional(),
      footer: footerSchema.optional()
    })
    .optional(),
  bundled: z.boolean().default(true)
});

export type ThemeManifest = z.infer<typeof themeManifestSchema>;
export type ThemeFeature = z.infer<typeof themeFeatureSchema>;
export type ThemeCategory = z.infer<typeof themeCategorySchema>;
