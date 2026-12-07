// PaperPilot design tokens — the single source of truth for colour, type,
// radius, elevation and motion.
//
// The same values feed two consumers:
//   1. CSS custom properties (`--pp-*`), written to <html> by applyCssVariables()
//      and used by our own components and global CSS.
//   2. The antd / @lobehub/ui theme (see antdTheme.ts), so library components
//      render with exactly the same palette and metrics.
//
// Direction: "paper & ink". Warm, low-chroma neutrals (stone), near-black ink
// for primary actions, and a single restrained accent (vermilion, like a
// seal stamp) used only where the eye should land: the current phase, the
// active nav item, key numbers. Status colours are muted so they inform
// without shouting.

export type ThemeMode = 'light' | 'dark';

export interface Palette {
  /** App background behind everything. */
  canvas: string;
  /** Default surface: cards, inputs, menus. */
  surface: string;
  /** Raised-from-canvas container that holds surfaces (panel shell, headers). */
  elevated: string;
  /** Sunken areas: wells, table headers, code, segmented tracks. */
  recessed: string;
  /** Hover / selected fill for neutral items. */
  tint: string;
  /** Stronger fill: pressed, selected-and-hovered, progress tracks. */
  fill: string;

  /** Default 1px border / ring. */
  line: string;
  /** Hairline divider inside a surface. */
  hairline: string;
  /** Border on hover / focus of neutral controls. */
  lineStrong: string;

  textStrong: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  textOnInk: string;

  /** Primary action colour (buttons, selected controls). */
  ink: string;
  inkHover: string;
  inkActive: string;
  /** Top stop of the primary button gradient. */
  inkHighlight: string;

  accent: string;
  accentHover: string;
  accentSoft: string;
  accentLine: string;
  accentText: string;

  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;

  /** Categorical series for charts — ordered, muted, distinguishable. */
  series: readonly string[];

  shadowEdge: string;
  shadowDrop: string;
  /** Inner top highlight on raised controls. */
  highlight: string;
  scrim: string;
  selection: string;
}

const light: Palette = {
  canvas: '#f6f5f2',
  surface: '#ffffff',
  elevated: '#fbfaf8',
  recessed: '#f1efeb',
  tint: '#efede8',
  fill: '#e6e3dd',

  line: 'rgba(41, 37, 36, 0.12)',
  hairline: '#ebe8e3',
  lineStrong: 'rgba(41, 37, 36, 0.24)',

  textStrong: '#1c1917',
  text: '#3a3532',
  textMuted: '#6f6a64',
  textSubtle: '#a39e97',
  textOnInk: '#fafaf9',

  ink: '#1c1917',
  inkHover: '#2c2825',
  inkActive: '#0f0d0c',
  inkHighlight: '#45403b',

  accent: '#c2410c',
  accentHover: '#a8380a',
  accentSoft: '#fbeee6',
  accentLine: 'rgba(194, 65, 12, 0.28)',
  accentText: '#b13c0c',

  success: '#3d7a4f',
  successSoft: '#ebf3ec',
  warning: '#a86b12',
  warningSoft: '#f8f0e0',
  danger: '#b42318',
  dangerSoft: '#f9ebe9',
  info: '#45658a',
  infoSoft: '#ebf0f5',

  series: ['#1c1917', '#c2410c', '#6f8a9e', '#a3925f', '#7d6a8a', '#5f8a6b'],

  shadowEdge: 'rgba(41, 37, 36, 0.10)',
  shadowDrop: 'rgba(41, 37, 36, 0.06)',
  highlight: 'rgba(255, 255, 255, 0.9)',
  scrim: 'rgba(28, 25, 23, 0.32)',
  selection: 'rgba(194, 65, 12, 0.16)',
};

const dark: Palette = {
  canvas: '#121110',
  surface: '#1c1a18',
  elevated: '#171514',
  recessed: '#0f0e0d',
  tint: '#26231f',
  fill: '#302c28',

  line: 'rgba(250, 245, 240, 0.10)',
  hairline: '#272421',
  lineStrong: 'rgba(250, 245, 240, 0.22)',

  textStrong: '#f5f3f0',
  text: '#d9d5cf',
  textMuted: '#9d978f',
  textSubtle: '#6b665f',
  textOnInk: '#1c1917',

  ink: '#f2efea',
  inkHover: '#ffffff',
  inkActive: '#dcd8d1',
  inkHighlight: '#ffffff',

  accent: '#ea6a33',
  accentHover: '#f07d4a',
  accentSoft: 'rgba(234, 106, 51, 0.12)',
  accentLine: 'rgba(234, 106, 51, 0.36)',
  accentText: '#f08a5d',

  success: '#6fae80',
  successSoft: 'rgba(111, 174, 128, 0.12)',
  warning: '#d7a24a',
  warningSoft: 'rgba(215, 162, 74, 0.12)',
  danger: '#e5675b',
  dangerSoft: 'rgba(229, 103, 91, 0.12)',
  info: '#8aa8c8',
  infoSoft: 'rgba(138, 168, 200, 0.12)',

  series: ['#e7e3dd', '#ea6a33', '#8aa8c8', '#c9b67e', '#a993b8', '#83b592'],

  shadowEdge: 'rgba(0, 0, 0, 0.5)',
  shadowDrop: 'rgba(0, 0, 0, 0.35)',
  highlight: 'rgba(255, 255, 255, 0.06)',
  scrim: 'rgba(0, 0, 0, 0.55)',
  selection: 'rgba(234, 106, 51, 0.28)',
};

export const PALETTES: Record<ThemeMode, Palette> = { light, dark };

// ─── Type ──────────────────────────────────────────────────────────────
// Geist (bundled) for Latin and numerals, the platform CJK face for Chinese.
export const FONT_SANS =
  '"Geist", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", system-ui, sans-serif';
export const FONT_MONO =
  '"Geist Mono", "SF Mono", "Cascadia Mono", "JetBrains Mono", Consolas, "PingFang SC", "Microsoft YaHei", monospace';

/** Type scale (px). UI copy defaults to `body` (13px) — a dense desktop tool. */
export const FONT_SIZE = {
  caption: 12,
  body: 13,
  bodyLg: 14,
  title: 15,
  heading: 18,
  display: 22,
} as const;

export const FONT_WEIGHT = { regular: 400, medium: 500, semibold: 600 } as const;

// ─── Shape ─────────────────────────────────────────────────────────────
// Concentric rule: a container's radius = its child's radius + the gap
// between them. Panels (12) hold inner surfaces (8) with a 4px inset; inner
// surfaces hold controls (6) — so corners stay parallel at every level.
export const RADIUS = {
  xs: 4, // tags, badges, kbd, small chips
  sm: 6, // buttons, inputs, menu items, nav items
  md: 8, // inner cards, list rows, popovers
  lg: 12, // panels, modals
  full: 999,
} as const;

export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

/** Control heights (px). */
export const CONTROL = { sm: 26, md: 32, lg: 36 } as const;

// ─── Motion ────────────────────────────────────────────────────────────
// Short, decelerating, no overshoot. One curve for entering/moving, one for
// leaving. Everything interactive uses these and nothing else.
export const DURATION_MS = { instant: 90, fast: 140, base: 200, slow: 280 } as const;
export const EASE = {
  out: [0.2, 0, 0, 1] as const,
  in: [0.4, 0, 1, 1] as const,
  inOut: [0.4, 0, 0.2, 1] as const,
};
export const EASE_CSS = {
  out: 'cubic-bezier(0.2, 0, 0, 1)',
  in: 'cubic-bezier(0.4, 0, 1, 1)',
  inOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
};

// ─── Elevation ─────────────────────────────────────────────────────────
export function shadows(p: Palette): Record<'xs' | 'sm' | 'md' | 'lg', string> {
  return {
    // Resting controls and cards: a crisp edge plus a hint of drop.
    xs: `0 1px 2px ${p.shadowDrop}`,
    sm: `0 1px 2px ${p.shadowDrop}, 0 1px 1px ${p.shadowDrop}`,
    // Popovers, dropdowns, toasts.
    md: `0 0 0 1px ${p.line}, 0 4px 12px -2px ${p.shadowEdge}, 0 2px 4px -2px ${p.shadowDrop}`,
    // Modals.
    lg: `0 0 0 1px ${p.line}, 0 16px 40px -8px ${p.shadowEdge}, 0 4px 12px -4px ${p.shadowDrop}`,
  };
}

// ─── CSS variables ─────────────────────────────────────────────────────
function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function cssVariables(mode: ThemeMode): Record<string, string> {
  const p = PALETTES[mode];
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(p)) {
    if (key === 'series') continue;
    vars[`--pp-${kebab(key)}`] = value as string;
  }
  p.series.forEach((c, i) => {
    vars[`--pp-series-${i + 1}`] = c;
  });
  for (const [key, value] of Object.entries(shadows(p))) {
    vars[`--pp-shadow-${key}`] = value;
  }
  for (const [key, value] of Object.entries(RADIUS)) {
    vars[`--pp-radius-${key}`] = `${value}px`;
  }
  for (const [key, value] of Object.entries(FONT_SIZE)) {
    vars[`--pp-text-${kebab(key)}`] = `${value}px`;
  }
  for (const [key, value] of Object.entries(DURATION_MS)) {
    vars[`--pp-duration-${key}`] = `${value}ms`;
  }
  for (const [key, value] of Object.entries(EASE_CSS)) {
    vars[`--pp-ease-${key}`] = value;
  }
  vars['--pp-font-sans'] = FONT_SANS;
  vars['--pp-font-mono'] = FONT_MONO;
  return vars;
}

export function applyCssVariables(mode: ThemeMode, el: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(cssVariables(mode))) {
    el.style.setProperty(name, value);
  }
  el.setAttribute('data-theme', mode);
  el.style.colorScheme = mode;
}
