/**
 * ECharts 打印排版自适应润色纯函数：
 * 1. 多类目或长中文标识柱状图自动切换横向条形图，消除 X 轴拥挤重叠；
 * 2. 计数列与 0~1.5 比率列混排时自动分流双 Y 轴；
 * 3. 常规竖柱/折线图自动旋转与截断 X 轴标签并预留图例与标题顶部空间。
 */

/** 估算文本展示宽度单位（CJK 宽字符计 1，ASCII 窄字符计 0.56） */
export function estimateTextUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x7f ? 1 : 0.56;
  }
  return units;
}

/** 从系列 data 数组中提取绝对值最大值 */
export function extractNumericSeriesMax(data: unknown): number {
  if (!Array.isArray(data)) return 0;
  let maxVal = 0;
  for (const item of data) {
    const raw =
      item && typeof item === "object" && !Array.isArray(item) && "value" in item
        ? (item as { value?: unknown }).value
        : item;
    if (Array.isArray(raw)) {
      for (const sub of raw) {
        const num = Number(sub);
        if (Number.isFinite(num)) maxVal = Math.max(maxVal, Math.abs(num));
      }
    } else {
      const num = Number(raw);
      if (Number.isFinite(num)) maxVal = Math.max(maxVal, Math.abs(num));
    }
  }
  return maxVal;
}

/** 对 ECharts JSON 规格执行非破坏性的打印布局润色 */
export function polishEChartsSpecJson(
  rawSpec: Record<string, unknown>
): Record<string, unknown> {
  const spec = structuredClone(rawSpec);
  const option = spec.option;
  if (!option || typeof option !== "object" || Array.isArray(option)) {
    return spec;
  }
  const opt = option as Record<string, unknown>;
  const rawSeries = Array.isArray(opt.series) ? opt.series : [];
  if (rawSeries.length === 0) return spec;

  const series = rawSeries.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object" && !Array.isArray(item))
  );
  if (series.length === 0) return spec;

  const xAxisObj = Array.isArray(opt.xAxis)
    ? (opt.xAxis[0] as Record<string, unknown> | undefined)
    : (opt.xAxis as Record<string, unknown> | undefined);
  const yAxisObj = Array.isArray(opt.yAxis)
    ? (opt.yAxis[0] as Record<string, unknown> | undefined)
    : (opt.yAxis as Record<string, unknown> | undefined);

  const titleObj =
    opt.title && typeof opt.title === "object" && !Array.isArray(opt.title)
      ? (opt.title as Record<string, unknown>)
      : undefined;
  const hasTitle = Boolean(
    titleObj && titleObj.show !== false && String(titleObj.text ?? "").trim().length > 0
  );

  const legendRaw = opt.legend;
  const legendData =
    legendRaw &&
    typeof legendRaw === "object" &&
    !Array.isArray(legendRaw) &&
    Array.isArray((legendRaw as Record<string, unknown>).data)
      ? ((legendRaw as Record<string, unknown>).data as unknown[])
      : [];
  const hasLegend = Boolean(legendRaw) || series.length > 1;
  if (hasLegend && legendRaw && typeof legendRaw === "object" && !Array.isArray(legendRaw)) {
    const lg = legendRaw as Record<string, unknown>;
    opt.legend = {
      type: "plain",
      top: hasTitle ? 26 : 4,
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { fontSize: 10 },
      ...lg
    };
  }

  const isXCategory = xAxisObj?.type === "category" && Array.isArray(xAxisObj.data);
  if (!isXCategory || !xAxisObj) {
    return spec;
  }

  const categories = (xAxisObj.data as unknown[]).map((v) =>
    v && typeof v === "object" && "value" in v
      ? String((v as { value?: unknown }).value ?? "")
      : String(v ?? "")
  );
  const catCount = categories.length;
  const maxUnits = categories.reduce(
    (mx, label) => Math.max(mx, estimateTextUnits(label)),
    0
  );
  const allBarSeries = series.every((s) => (s.type ?? "bar") === "bar");
  const yAxisCount = Array.isArray(opt.yAxis) ? opt.yAxis.length : 1;

  // 规则 1：多类目或长标识柱状图自动转横向条形图
  if (allBarSeries && yAxisCount <= 1 && ((catCount >= 7 && maxUnits >= 6.5) || catCount >= 10)) {
    const prevY: Record<string, unknown> = yAxisObj ? { ...yAxisObj } : { type: "value" };
    delete prevY.data;
    const prevXLabel =
      xAxisObj.axisLabel &&
      typeof xAxisObj.axisLabel === "object" &&
      !Array.isArray(xAxisObj.axisLabel)
        ? (xAxisObj.axisLabel as Record<string, unknown>)
        : {};
    opt.yAxis = {
      type: "category",
      data: xAxisObj.data,
      inverse: true,
      axisTick: { alignWithLabel: true },
      axisLabel: {
        ...prevXLabel,
        interval: 0,
        rotate: 0,
        width: 152,
        overflow: "truncate",
        fontSize: 10.5
      }
    };
    opt.xAxis = {
      ...prevY,
      type: "value",
      splitNumber: 4,
      axisLabel: {
        fontSize: 10,
        ...(prevY.axisLabel && typeof prevY.axisLabel === "object"
          ? (prevY.axisLabel as Record<string, unknown>)
          : {})
      }
    };
    opt.series = series.map((s) => {
      const next = { ...s };
      delete next.xAxisIndex;
      delete next.yAxisIndex;
      return { barMaxWidth: 16, ...next };
    });
    const gridPrev =
      opt.grid && typeof opt.grid === "object" && !Array.isArray(opt.grid)
        ? (opt.grid as Record<string, unknown>)
        : {};
    opt.grid = {
      ...gridPrev,
      containLabel: true,
      left: 12,
      right: 26,
      top:
        hasTitle && hasLegend
          ? legendData.length > 4
            ? 64
            : 56
          : hasLegend
            ? legendData.length > 4
              ? 46
              : 36
            : hasTitle
              ? 36
              : 20,
      bottom: 16
    };
    const heightMm = Math.min(180, Math.max(76, Math.round(catCount * 9.5 + 26)));
    spec.height = `${heightMm}mm`;
    return spec;
  }

  // 规则 2：混合 0~1.5 比率列与 >=20 计数列时自动分流双 Y 轴
  if (yAxisCount <= 1 && series.length >= 2) {
    const seriesMaxes = series.map((s) => ({
      isRate: /率|比例|占比|%/.test(String(s.name ?? "")),
      maxVal: extractNumericSeriesMax(s.data)
    }));
    const hasLargeCount = seriesMaxes.some((m) => m.maxVal >= 20);
    const hasSmallRate = seriesMaxes.some((m) => m.isRate && m.maxVal > 0 && m.maxVal <= 1.5);
    if (hasLargeCount && hasSmallRate) {
      const baseY: Record<string, unknown> = yAxisObj ? { ...yAxisObj } : { type: "value" };
      opt.yAxis = [
        {
          type: "value",
          ...baseY,
          axisLabel: {
            fontSize: 10,
            ...((baseY.axisLabel as Record<string, unknown> | undefined) ?? {})
          }
        },
        { type: "value", name: "比例", axisLabel: { fontSize: 10 } }
      ];
      opt.series = series.map((s, idx) => {
        const meta = seriesMaxes[idx]!;
        if (meta.isRate && meta.maxVal > 0 && meta.maxVal <= 1.5) {
          return { ...s, type: "line", yAxisIndex: 1 };
        }
        return { ...s, yAxisIndex: 0 };
      });
    }
  }

  // 规则 3：常规竖柱/折线图 X 轴旋转与网格保护
  const rotate = catCount >= 8 || maxUnits >= 5 ? 35 : catCount >= 5 && maxUnits >= 4 ? 25 : 0;
  const xLabelPrev =
    xAxisObj.axisLabel &&
    typeof xAxisObj.axisLabel === "object" &&
    !Array.isArray(xAxisObj.axisLabel)
      ? (xAxisObj.axisLabel as Record<string, unknown>)
      : {};
  const nextXAxis: Record<string, unknown> = {
    ...xAxisObj,
    axisLabel: {
      ...xLabelPrev,
      ...(rotate > 0 ? { rotate, align: "right" } : {}),
      overflow: "truncate",
      width: catCount >= 10 ? 76 : 96,
      hideOverlap: true,
      interval: catCount > 14 ? "auto" : 0,
      fontSize: 10
    }
  };
  opt.xAxis = Array.isArray(opt.xAxis)
    ? [nextXAxis, ...opt.xAxis.slice(1)]
    : nextXAxis;
  opt.series = (opt.series as Record<string, unknown>[]).map((s) =>
    (s.type ?? "bar") === "bar" ? { barMaxWidth: 26, ...s } : s
  );
  const gridPrev =
    opt.grid && typeof opt.grid === "object" && !Array.isArray(opt.grid)
      ? (opt.grid as Record<string, unknown>)
      : {};
  opt.grid = {
    ...gridPrev,
    containLabel: true,
    left: 16,
    right: 22,
    top:
      hasTitle && hasLegend
        ? legendData.length > 4
          ? 72
          : 62
        : hasLegend
          ? legendData.length > 4
            ? 52
            : 42
          : hasTitle
            ? 40
            : 24,
    bottom: rotate > 0 ? 18 : 14
  };
  if (hasLegend && legendData.length >= 4 && !spec.height) {
    spec.height = "90mm";
  }
  return spec;
}
