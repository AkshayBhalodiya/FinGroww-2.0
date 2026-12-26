// Design tokens — "Midnight Ink" theme: near-black cool canvas, soft layered surfaces,
// electric-violet brand, mint/coral market colours. Semantic names stay stable so every
// screen picks up the theme without edits.
export const colors = {
  bgPrimary: '#07080D',
  bgSurface: '#10121B',
  bgElevated: '#181B27',
  borderSubtle: '#232637',
  textPrimary: '#F4F5FB',
  textSecondary: '#9EA3B8',
  textMuted: '#6B7089',
  brandPrimary: '#7C6CFF',
  brandPrimaryHover: '#A59BFF',
  brandAccent: '#22D3EE',
  bullish: '#2DD4A0',
  bearish: '#FF5C7A',
  warning: '#FBBF24',
  info: '#60A5FA',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 14,
  lg: 20,
  full: 9999,
} as const;

export const typography = {
  fontSans: 'Inter, system-ui, -apple-system, sans-serif',
  fontMono: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace',
} as const;

/** Translucent tints for badges / chips (RGBA of the semantic colours). */
export const tints = {
  brand: 'rgba(124, 108, 255, 0.16)',
  bullish: 'rgba(45, 212, 160, 0.14)',
  bearish: 'rgba(255, 92, 122, 0.14)',
  warning: 'rgba(251, 191, 36, 0.14)',
  info: 'rgba(96, 165, 250, 0.14)',
  glass: 'rgba(255, 255, 255, 0.04)',
} as const;

/**
 * Categorical chart palette (dark-surface steps, fixed order — never cycled).
 * Validated slots from the data-viz reference palette; a 8th+ series folds into "Other".
 */
export const chartPalette = [
  '#338ced', // blue
  '#e76624', // orange
  '#00a888', // aqua
  '#d28e05', // yellow
  '#e24d8b', // magenta
  '#0aac23', // green
  '#9887ef', // violet
] as const;
export const chartOther = '#6b7089';
