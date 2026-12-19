import {
  formatYamlScalar,
  lineIndent,
  splitCommaOrList,
  unquoteYamlScalar
} from "./yaml-scalar.js";

/** Front Matter 扩展文档形态（对齐 `@tidaltolabs/markdown-document` `documentProfileSchema`）。 */
export type FrontMatterProfileKind =
  | "standard"
  | "official"
  | "briefing"
  | "project-report"
  | "tender";

/** Front Matter 结构化表单数据模型。 */
export interface FrontMatterFormValue {
  profile: FrontMatterProfileKind;
  title: string;
  subtitle: string;
  author: string;
  department: string;
  date: string;
  version: string;
  subject: string;
  keywords: string;
  language: string;
  /** 公文 profile (`official`) 专有字段 */
  officialIssuer: string;
  officialNumber: string;
  officialSecrecy: string;
  officialUrgency: string;
  officialSignatory: string;
  officialCopyTo: string;
  officialPrintingOffice: string;
  /** 简报 profile (`briefing`) 专有字段 */
  briefingMasthead: string;
  briefingIssue: string;
  briefingPublisher: string;
  briefingSignatory: string;
  briefingContact: string;
  /** 项目报告 profile (`project-report`) 专有字段 */
  reportProjectName: string;
  reportDocumentType: string;
  reportOwner: string;
  reportPreparedBy: string;
  /** 投标文件 profile (`tender`) 专有字段 */
  tenderCopyMark: string;
  tenderProjectName: string;
  tenderProjectNumber: string;
  tenderVolume: string;
  tenderBidder: string;
  tenderRepresentative: string;
  /** 透传未在表单中展示的既有 YAML 扩展键、嵌套对象/数组与注释 */
  extraTopLevelLines: string[];
  extraDocumentLines: string[];
}

export const FRONT_MATTER_PROFILE_OPTIONS: Array<{
  value: FrontMatterProfileKind;
  label: string;
  desc: string;
}> = [
  { value: "standard", label: "标准文档", desc: "通用标题、作者、部门与摘要信息" },
  { value: "official", label: "红头公文", desc: "发文字号、密级、紧急程度与抄送印制" },
  { value: "briefing", label: "工作简报", desc: "刊头、期号、编印单位与签发人" },
  { value: "project-report", label: "项目报告", desc: "项目名称、报告类别、负责人与编制人" },
  { value: "tender", label: "投标文件", desc: "正副本标识、招标编号、标段与投标人" }
];

export const DEFAULT_FRONT_MATTER_YAML = [
  "title: 文档排版体系规范与设计报告",
  "subtitle: 通用结构化工作台阶段报告",
  "author: 产品研发中心",
  "date: 2026-12-15",
  "version: v1.0",
  "language: zh-CN"
].join("\n");

export function createEmptyFrontMatterForm(
  profile: FrontMatterProfileKind = "standard"
): FrontMatterFormValue {
  return {
    profile,
    title: "",
    subtitle: "",
    author: "",
    department: "",
    date: "",
    version: "",
    subject: "",
    keywords: "",
    language: "zh-CN",
    officialIssuer: "",
    officialNumber: "",
    officialSecrecy: "",
    officialUrgency: "",
    officialSignatory: "",
    officialCopyTo: "",
    officialPrintingOffice: "",
    briefingMasthead: "",
    briefingIssue: "",
    briefingPublisher: "",
    briefingSignatory: "",
    briefingContact: "",
    reportProjectName: "",
    reportDocumentType: "",
    reportOwner: "",
    reportPreparedBy: "",
    tenderCopyMark: "",
    tenderProjectName: "",
    tenderProjectNumber: "",
    tenderVolume: "",
    tenderBidder: "",
    tenderRepresentative: "",
    extraTopLevelLines: [],
    extraDocumentLines: []
  };
}

export function buildSampleFrontMatter(
  profile: FrontMatterProfileKind
): FrontMatterFormValue {
  const base = createEmptyFrontMatterForm(profile);
  base.title = "数字化工作台体系规范与交付报告";
  base.subtitle = "2026 年度阶段性评审与协同标准";
  base.author = "研发架构团队";
  base.department = "数字化工程中心";
  base.date = "2026-12-15";
  base.version = "v1.0";
  base.keywords = "排版规范，可视化图表，协同审校";
  if (profile === "official") {
    base.officialIssuer = "综合办公室";
    base.officialNumber = "研办发〔2026〕18号";
    base.officialSecrecy = "内部公开";
    base.officialUrgency = "平件";
    base.officialSignatory = "李明";
    base.officialCopyTo = "技术委员会，质量保障部";
    base.officialPrintingOffice = "文印中心";
  } else if (profile === "briefing") {
    base.briefingMasthead = "产品技术工作简报";
    base.briefingIssue = "第 18 期";
    base.briefingPublisher = "工程推进小组";
    base.briefingSignatory = "王晨";
    base.briefingContact = "team@example.com";
  } else if (profile === "project-report") {
    base.reportProjectName = "数字化文档平台二期";
    base.reportDocumentType = "架构验收评审报告";
    base.reportOwner = "企业效能平台部";
    base.reportPreparedBy = "系统研发组";
  } else if (profile === "tender") {
    base.tenderCopyMark = "正本";
    base.tenderProjectName = "智慧文档处理平台建设采购项目";
    base.tenderProjectNumber = "ZFCG-2026-089";
    base.tenderVolume = "技术响应文件第一册";
    base.tenderBidder = "示例科技有限公司";
    base.tenderRepresentative = "张伟";
  }
  return base;
}

function isFrontMatterProfile(value: string): value is FrontMatterProfileKind {
  return (
    value === "standard" ||
    value === "official" ||
    value === "briefing" ||
    value === "project-report" ||
    value === "tender"
  );
}

/** 预先扫描 `document:` 区块内的 `profile` 值，确保不因字段出现顺序导致共用键归属错误 */
function detectDocumentProfileInLines(
  lines: string[]
): FrontMatterProfileKind {
  let inDoc = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed === "---" || trimmed.startsWith("#")) {
      continue;
    }
    const indent = lineIndent(rawLine);
    if (indent === 0) {
      inDoc = /^document\s*:\s*$/u.test(trimmed);
      continue;
    }
    if (inDoc) {
      const m = /^profile\s*:\s*(.+)$/u.exec(trimmed);
      if (m && m[1]) {
        const candidate = unquoteYamlScalar(m[1]);
        if (isFrontMatterProfile(candidate)) {
          return candidate;
        }
      }
    }
  }
  return "standard";
}

function collectIndentedBlock(
  lines: string[],
  startIndex: number,
  parentIndent: number,
  target: string[]
): number {
  let index = startIndex;
  while (index < lines.length) {
    const raw = lines[index] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) {
      index += 1;
      continue;
    }
    if (trimmed === "---") {
      break;
    }
    if (lineIndent(raw) <= parentIndent && !trimmed.startsWith("#")) {
      break;
    }
    target.push(raw.trimEnd());
    index += 1;
  }
  return index;
}

/**
 * 将 YAML Front Matter 文本解析为结构化表单对象：
 * - 完整保留未知顶层嵌套对象/数组/块标量与注释；
 * - 预先确定 `document.profile`，消除字段先后顺序敏感问题。
 */
export function parseFrontMatterYaml(yamlText: string): FrontMatterFormValue {
  const lines = yamlText.replace(/\r\n?/gu, "\n").split("\n");
  const preDetectedProfile = detectDocumentProfileInLines(lines);
  const form = createEmptyFrontMatterForm(preDetectedProfile);
  const keywordItems: string[] = [];
  const copyToItems: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = (lines[i] ?? "").trimEnd();
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed === "---") {
      i += 1;
      continue;
    }
    if (trimmed.startsWith("#")) {
      form.extraTopLevelLines.push(rawLine);
      i += 1;
      continue;
    }

    const indent = lineIndent(rawLine);
    if (indent !== 0) {
      // 游离非零缩进行保守归入顶层透传，避免静默丢弃
      form.extraTopLevelLines.push(rawLine);
      i += 1;
      continue;
    }

    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/u.exec(trimmed);
    if (!match) {
      form.extraTopLevelLines.push(rawLine);
      i += 1;
      continue;
    }

    const key = match[1]!;
    const rawVal = (match[2] ?? "").trim();

    if (key === "document" && !rawVal) {
      let j = i + 1;
      let docChildIndent: number | undefined;
      while (j < lines.length) {
        const docRaw = (lines[j] ?? "").trimEnd();
        const docTrimmed = docRaw.trim();
        if (!docTrimmed) {
          j += 1;
          continue;
        }
        if (docTrimmed === "---") {
          break;
        }
        const docIndent = lineIndent(docRaw);
        if (docIndent === 0 && !docTrimmed.startsWith("#")) {
          break;
        }
        if (docTrimmed.startsWith("#")) {
          form.extraDocumentLines.push(docRaw);
          j += 1;
          continue;
        }
        if (docChildIndent === undefined) {
          docChildIndent = docIndent;
        }
        if (docIndent > docChildIndent) {
          form.extraDocumentLines.push(docRaw);
          j += 1;
          continue;
        }

        const docMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/u.exec(docTrimmed);
        if (!docMatch) {
          form.extraDocumentLines.push(docRaw);
          j += 1;
          continue;
        }
        const docKey = docMatch[1]!;
        const docRawVal = (docMatch[2] ?? "").trim();

        if (docKey === "profile") {
          const p = unquoteYamlScalar(docRawVal);
          if (isFrontMatterProfile(p)) {
            form.profile = p;
          } else if (p) {
            form.extraDocumentLines.push(docRaw);
          }
          j += 1;
          continue;
        }

        if (docKey === "copyTo") {
          if (docRawVal.startsWith("[") && docRawVal.endsWith("]")) {
            copyToItems.push(
              ...docRawVal
                .slice(1, -1)
                .split(",")
                .map((s) => unquoteYamlScalar(s))
                .filter(Boolean)
            );
            j += 1;
          } else if (!docRawVal) {
            j += 1;
            while (j < lines.length) {
              const itemRaw = (lines[j] ?? "").trimEnd();
              const itemTrimmed = itemRaw.trim();
              if (!itemTrimmed) {
                j += 1;
                continue;
              }
              if (lineIndent(itemRaw) > docIndent && itemTrimmed.startsWith("- ")) {
                copyToItems.push(unquoteYamlScalar(itemTrimmed.slice(2)));
                j += 1;
              } else {
                break;
              }
            }
          } else {
            copyToItems.push(...splitCommaOrList(unquoteYamlScalar(docRawVal)));
            j += 1;
          }
          continue;
        }

        // 若 `document.<未知键>` 是多行嵌套块或块标量，完整保留整个子区间
        const hasDocChildren =
          !docRawVal || /^[|>][+-]?$/u.test(docRawVal);
        const docScalar = unquoteYamlScalar(docRawVal);

        let handled = true;
        if (docKey === "issuer") form.officialIssuer = docScalar;
        else if (docKey === "number") form.officialNumber = docScalar;
        else if (docKey === "secrecy") form.officialSecrecy = docScalar;
        else if (docKey === "urgency") form.officialUrgency = docScalar;
        else if (docKey === "printingOffice") form.officialPrintingOffice = docScalar;
        else if (docKey === "masthead") form.briefingMasthead = docScalar;
        else if (docKey === "issue") form.briefingIssue = docScalar;
        else if (docKey === "publisher") form.briefingPublisher = docScalar;
        else if (docKey === "contact") form.briefingContact = docScalar;
        else if (docKey === "documentType") form.reportDocumentType = docScalar;
        else if (docKey === "owner") form.reportOwner = docScalar;
        else if (docKey === "preparedBy") form.reportPreparedBy = docScalar;
        else if (docKey === "copyMark") form.tenderCopyMark = docScalar;
        else if (docKey === "projectNumber") form.tenderProjectNumber = docScalar;
        else if (docKey === "volume") form.tenderVolume = docScalar;
        else if (docKey === "bidder") form.tenderBidder = docScalar;
        else if (docKey === "representative") form.tenderRepresentative = docScalar;
        else if (docKey === "signatory") {
          if (form.profile === "briefing") {
            form.briefingSignatory = docScalar;
          } else {
            form.officialSignatory = docScalar;
          }
        } else if (docKey === "projectName") {
          if (form.profile === "tender") {
            form.tenderProjectName = docScalar;
          } else {
            form.reportProjectName = docScalar;
          }
        } else if (docKey === "date" && !form.date) {
          form.date = docScalar;
        } else if (docKey === "version" && !form.version) {
          form.version = docScalar;
        } else if (docKey === "date") {
          if (docScalar !== form.date) {
            form.extraDocumentLines.push(docRaw);
          }
        } else if (docKey === "version") {
          if (docScalar !== form.version) {
            form.extraDocumentLines.push(docRaw);
          }
        } else {
          handled = false;
        }

        if (!handled) {
          form.extraDocumentLines.push(docRaw);
          j += 1;
          if (hasDocChildren) {
            j = collectIndentedBlock(lines, j, docIndent, form.extraDocumentLines);
          }
        } else {
          j += 1;
        }
      }
      i = j;
      continue;
    }

    if (key === "keywords") {
      if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
        keywordItems.push(
          ...rawVal
            .slice(1, -1)
            .split(",")
            .map((s) => unquoteYamlScalar(s))
            .filter(Boolean)
        );
        i += 1;
      } else if (!rawVal) {
        i += 1;
        while (i < lines.length) {
          const itemRaw = (lines[i] ?? "").trimEnd();
          const itemTrimmed = itemRaw.trim();
          if (!itemTrimmed) {
            i += 1;
            continue;
          }
          if (lineIndent(itemRaw) > 0 && itemTrimmed.startsWith("- ")) {
            keywordItems.push(unquoteYamlScalar(itemTrimmed.slice(2)));
            i += 1;
          } else {
            break;
          }
        }
      } else {
        keywordItems.push(...splitCommaOrList(unquoteYamlScalar(rawVal)));
        i += 1;
      }
      continue;
    }

    // 处理已知顶层标量，若是未知顶层键或含嵌套块/块标量，完整保留至 extraTopLevelLines
    const isKnownTopKey =
      key === "title" ||
      key === "subtitle" ||
      key === "author" ||
      key === "department" ||
      key === "date" ||
      key === "version" ||
      key === "subject" ||
      key === "language";

    const isBlockScalar = /^[|>][+-]?$/u.test(rawVal);
    if (!isKnownTopKey || (!rawVal && key !== "language") || isBlockScalar) {
      form.extraTopLevelLines.push(rawLine);
      i += 1;
      if (!rawVal || isBlockScalar) {
        i = collectIndentedBlock(lines, i, 0, form.extraTopLevelLines);
      }
      continue;
    }

    const scalar = unquoteYamlScalar(rawVal);
    switch (key) {
      case "title":
        form.title = scalar;
        break;
      case "subtitle":
        form.subtitle = scalar;
        break;
      case "author":
        form.author = scalar;
        break;
      case "department":
        form.department = scalar;
        break;
      case "date":
        form.date = scalar;
        break;
      case "version":
        form.version = scalar;
        break;
      case "subject":
        form.subject = scalar;
        break;
      case "language":
        form.language = scalar || "zh-CN";
        break;
    }
    i += 1;
  }

  form.keywords = keywordItems.join("，");
  form.officialCopyTo = copyToItems.join("，");
  return form;
}

/**
 * 将结构化表单序列化回规范 YAML Front Matter 正文（保留全部透传未知键、嵌套块与注释）。
 */
export function serializeFrontMatterYaml(form: FrontMatterFormValue): string {
  const lines: string[] = [];
  const pushScalar = (key: string, val: string, prefix = "") => {
    if (val.trim()) {
      lines.push(`${prefix}${key}: ${formatYamlScalar(val)}`);
    }
  };

  pushScalar("title", form.title);
  pushScalar("subtitle", form.subtitle);
  pushScalar("author", form.author);
  pushScalar("department", form.department);
  pushScalar("date", form.date);
  pushScalar("version", form.version);
  pushScalar("subject", form.subject);
  if (form.keywords.trim()) {
    const kwList = splitCommaOrList(form.keywords);
    if (kwList.length > 0) {
      lines.push(
        `keywords: [${kwList.map((k) => formatYamlScalar(k)).join(", ")}]`
      );
    }
  }
  pushScalar("language", form.language);

  for (const extra of form.extraTopLevelLines) {
    if (extra.trim()) {
      lines.push(extra);
    }
  }

  const hasExtraDocLines = form.extraDocumentLines.some((line) => line.trim());
  if (form.profile !== "standard" || hasExtraDocLines) {
    lines.push("document:");
    if (form.profile !== "standard") {
      lines.push(`  profile: ${form.profile}`);
    }
    if (form.profile === "official") {
      pushScalar("issuer", form.officialIssuer, "  ");
      pushScalar("number", form.officialNumber, "  ");
      pushScalar("secrecy", form.officialSecrecy, "  ");
      pushScalar("urgency", form.officialUrgency, "  ");
      pushScalar("signatory", form.officialSignatory, "  ");
      pushScalar("date", form.date, "  ");
      const copyList = splitCommaOrList(form.officialCopyTo);
      if (copyList.length > 0) {
        lines.push(
          `  copyTo: [${copyList.map((c) => formatYamlScalar(c)).join(", ")}]`
        );
      }
      pushScalar("printingOffice", form.officialPrintingOffice, "  ");
    } else if (form.profile === "briefing") {
      pushScalar("masthead", form.briefingMasthead, "  ");
      pushScalar("issue", form.briefingIssue, "  ");
      pushScalar("publisher", form.briefingPublisher, "  ");
      pushScalar("signatory", form.briefingSignatory, "  ");
      pushScalar("date", form.date, "  ");
      pushScalar("contact", form.briefingContact, "  ");
    } else if (form.profile === "project-report") {
      pushScalar("projectName", form.reportProjectName, "  ");
      pushScalar("documentType", form.reportDocumentType, "  ");
      pushScalar("owner", form.reportOwner, "  ");
      pushScalar("preparedBy", form.reportPreparedBy, "  ");
      pushScalar("version", form.version, "  ");
      pushScalar("date", form.date, "  ");
    } else if (form.profile === "tender") {
      pushScalar("copyMark", form.tenderCopyMark, "  ");
      pushScalar("projectName", form.tenderProjectName, "  ");
      pushScalar("projectNumber", form.tenderProjectNumber, "  ");
      pushScalar("volume", form.tenderVolume, "  ");
      pushScalar("bidder", form.tenderBidder, "  ");
      pushScalar("representative", form.tenderRepresentative, "  ");
      pushScalar("date", form.date, "  ");
    }
    for (const extraDoc of form.extraDocumentLines) {
      if (extraDoc.trim()) {
        lines.push(extraDoc);
      }
    }
  }

  return lines.join("\n");
}
