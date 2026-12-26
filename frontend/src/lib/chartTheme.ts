/**
 * Theme-aware Chart.js styling shared by PerformanceCharts and
 * YieldProjectionChart.
 *
 * Axis ticks and legend labels must stay readable in both light and dark
 * modes (issue #1736). Chart.js draws ticks as canvas text, so Tailwind
 * `dark:` variants cannot style them — colours are resolved from the active
 * theme (ThemeProvider's `resolvedTheme`) and passed into chart options.
 *
 * Contrast targets (WCAG AA, >= 4.5:1 against the chart surface):
 *   light: #3f3f46 (zinc-700) on #ffffff  -> ~9.9:1
 *   dark:  #d4d4d8 (zinc-300) on #18181b   -> ~10.8:1
 */

export interface ChartThemeColors {
  /** X/Y axis tick label colour */
  tickColor: string;
  /** Legend label colour */
  legendColor: string;
  /** Gridline colour (decorative, kept subtle per theme) */
  gridColor: string;
  /** Tooltip surface colours */
  tooltipBackgroundColor: string;
  tooltipTitleColor: string;
  tooltipBodyColor: string;
  tooltipBorderColor: string;
}

/** Chart card surfaces the contrast targets above are measured against. */
export const CHART_SURFACES = { light: "#ffffff", dark: "#18181b" } as const;

const LIGHT_THEME: ChartThemeColors = {
  tickColor: "#3f3f46",
  legendColor: "#3f3f46",
  gridColor: "rgba(0, 0, 0, 0.08)",
  tooltipBackgroundColor: "#18181b",
  tooltipTitleColor: "#fafafa",
  tooltipBodyColor: "#fafafa",
  tooltipBorderColor: "rgba(255, 255, 255, 0.2)",
};

const DARK_THEME: ChartThemeColors = {
  tickColor: "#d4d4d8",
  legendColor: "#d4d4d8",
  gridColor: "rgba(255, 255, 255, 0.1)",
  tooltipBackgroundColor: "#fafafa",
  tooltipTitleColor: "#18181b",
  tooltipBodyColor: "#18181b",
  tooltipBorderColor: "rgba(0, 0, 0, 0.2)",
};

/** Resolve chart colours for the active theme. Unknown values fall back to light. */
export function chartThemeFor(resolvedTheme: string | undefined): ChartThemeColors {
  return resolvedTheme === "dark" ? DARK_THEME : LIGHT_THEME;
}

function channel(hex: string): number {
  const value = parseInt(hex, 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance for a #rrggbb colour. */
export function relativeLuminance(hex: string): number {
  const expanded = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const r = channel(expanded.slice(1, 3));
  const g = channel(expanded.slice(3, 5));
  const b = channel(expanded.slice(5, 7));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colours (1..21). */
export function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Contrast ratios of the tick colours against their theme surface. */
export const CHART_TICK_CONTRAST = {
  light: Number(contrastRatio(LIGHT_THEME.tickColor, CHART_SURFACES.light).toFixed(2)),
  dark: Number(contrastRatio(DARK_THEME.tickColor, CHART_SURFACES.dark).toFixed(2)),
} as const;
