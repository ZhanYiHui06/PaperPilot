import type { ThemeConfig } from 'antd';
import {
  CONTROL,
  DURATION_MS,
  FONT_MONO,
  FONT_SANS,
  FONT_SIZE,
  PALETTES,
  RADIUS,
  shadows,
  type ThemeMode,
} from './tokens';

/**
 * antd / @lobehub/ui theme derived from the design tokens, so library
 * components share the exact palette, radius and metrics of our own UI.
 * The tactile button and panel treatments that antd cannot express as
 * tokens live in src/styles/components.css.
 */
export function buildAntdTheme(mode: ThemeMode): ThemeConfig {
  const p = PALETTES[mode];
  const s = shadows(p);
  return {
    token: {
      fontFamily: FONT_SANS,
      fontFamilyCode: FONT_MONO,
      fontSize: FONT_SIZE.body,
      fontSizeSM: FONT_SIZE.caption,
      fontSizeLG: FONT_SIZE.bodyLg,
      fontSizeHeading1: 28,
      fontSizeHeading2: 22,
      fontSizeHeading3: 18,
      fontSizeHeading4: 15,
      fontSizeHeading5: 14,
      lineHeight: 1.5,

      borderRadius: RADIUS.sm,
      borderRadiusXS: 2,
      borderRadiusSM: RADIUS.xs,
      borderRadiusLG: RADIUS.lg,
      borderRadiusOuter: RADIUS.sm,

      controlHeight: CONTROL.md,
      controlHeightSM: CONTROL.sm,
      controlHeightLG: CONTROL.lg,

      colorPrimary: p.ink,
      colorPrimaryHover: p.inkHover,
      colorPrimaryActive: p.inkActive,
      colorLink: p.accentText,
      colorLinkHover: p.accentHover,
      colorLinkActive: p.accent,
      colorInfo: p.info,
      colorSuccess: p.success,
      colorWarning: p.warning,
      colorError: p.danger,

      colorBgLayout: p.canvas,
      colorBgContainer: p.surface,
      colorBgElevated: p.surface,
      colorBgSpotlight: p.ink,
      colorBgMask: p.scrim,

      colorBorder: p.line,
      colorBorderSecondary: p.hairline,
      colorSplit: p.hairline,

      colorText: p.textStrong,
      colorTextSecondary: p.textMuted,
      colorTextTertiary: p.textSubtle,
      colorTextQuaternary: p.textSubtle,
      colorTextLightSolid: p.textOnInk,

      colorFill: p.fill,
      colorFillSecondary: p.tint,
      colorFillTertiary: p.tint,
      colorFillQuaternary: p.recessed,

      boxShadow: s.md,
      boxShadowSecondary: s.md,
      boxShadowTertiary: s.xs,

      motionDurationFast: `${DURATION_MS.instant / 1000}s`,
      motionDurationMid: `${DURATION_MS.fast / 1000}s`,
      motionDurationSlow: `${DURATION_MS.base / 1000}s`,
      motionEaseOut: 'cubic-bezier(0.2, 0, 0, 1)',
      motionEaseInOut: 'cubic-bezier(0.4, 0, 0.2, 1)',

      wireframe: false,
    },
    components: {
      Layout: { headerBg: p.surface, siderBg: p.surface, bodyBg: p.canvas },
      Button: {
        primaryColor: p.textOnInk,
        fontWeight: 500,
        primaryShadow: 'none',
        defaultShadow: 'none',
        dangerShadow: 'none',
        paddingInline: 12,
        paddingInlineSM: 8,
        contentFontSizeSM: FONT_SIZE.caption,
      },
      Card: { colorBgContainer: p.surface, headerFontSize: FONT_SIZE.title, paddingLG: 20 },
      Modal: {
        contentBg: p.surface,
        headerBg: p.surface,
        footerBg: p.surface,
        titleFontSize: FONT_SIZE.title,
        borderRadiusLG: RADIUS.lg,
      },
      Segmented: {
        trackBg: p.recessed,
        trackPadding: 3,
        itemSelectedBg: p.surface,
        itemSelectedColor: p.textStrong,
        itemColor: p.textMuted,
        itemHoverColor: p.textStrong,
        itemHoverBg: 'transparent',
        borderRadius: RADIUS.md,
        borderRadiusSM: RADIUS.sm - 1,
      },
      Table: {
        headerBg: p.elevated,
        headerColor: p.textMuted,
        headerSplitColor: 'transparent',
        rowHoverBg: p.elevated,
        borderColor: p.hairline,
        cellPaddingBlock: 10,
        cellPaddingInline: 14,
        headerSortActiveBg: p.recessed,
        headerSortHoverBg: p.recessed,
        bodySortBg: 'transparent',
      },
      Tag: { defaultBg: p.recessed, defaultColor: p.text },
      Input: { activeShadow: `0 0 0 3px ${p.selection}` },
      Select: { optionSelectedBg: p.tint, optionActiveBg: p.tint },
      Dropdown: { controlItemBgHover: p.tint },
      Menu: { itemSelectedBg: p.tint, itemHoverBg: p.tint, itemSelectedColor: p.textStrong },
      Tooltip: { colorBgSpotlight: p.ink, colorTextLightSolid: p.textOnInk },
      Form: { labelColor: p.text, verticalLabelPadding: '0 0 6px', itemMarginBottom: 16 },
    },
  };
}
