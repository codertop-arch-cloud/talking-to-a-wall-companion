export const LIGHT_THEME = {
  dark: false,
  colors: {
    background: '#F9F9FC', // iOS system gray 6 alternative
    card: 'rgba(255, 255, 255, 0.75)', // Frosted look
    border: 'rgba(0, 0, 0, 0.08)', // Thin soft border
    text: '#1C1C1E', // Dark iOS body text
    textSecondary: '#66666E', // iOS label text
    textMuted: '#9999A1', // iOS subtext
    primary: '#4F46E5', // Calm indigo primary color
    primaryMuted: 'rgba(79, 70, 229, 0.1)',
    accent: '#10B981', // Calm emerald green for positives/streaks
    accentMuted: 'rgba(16, 185, 129, 0.1)',
    warn: '#F59E0B', // Muted amber for warnings/drift alerts
    warnMuted: 'rgba(245, 158, 11, 0.1)',
    cardShadow: 'rgba(0, 0, 0, 0.03)',
  },
};

export const DARK_THEME = {
  dark: true,
  colors: {
    background: '#09090B', // Dark charcoal/near black
    card: 'rgba(24, 24, 27, 0.75)', // Frosted dark card
    border: 'rgba(255, 255, 255, 0.08)', // Thin soft dark border
    text: '#F4F4F5', // Off-white
    textSecondary: '#A1A1AA', // Slate gray secondary
    textMuted: '#71717A', // Muted subtext
    primary: '#818CF8', // Light indigo for dark mode readability
    primaryMuted: 'rgba(129, 140, 248, 0.15)',
    accent: '#34D399', // Emerald accent for dark mode
    accentMuted: 'rgba(52, 211, 153, 0.15)',
    warn: '#FBBF24', // Amber warning for dark mode
    warnMuted: 'rgba(251, 191, 36, 0.15)',
    cardShadow: 'rgba(0, 0, 0, 0.2)',
  },
};

export const TYPOGRAPHY = {
  fontFamily: {
    system: 'System',
  },
  sizes: {
    hero: 34,
    h1: 28,
    h2: 22,
    h3: 18,
    body: 16,
    subtext: 14,
    caption: 12,
  },
  weights: {
    bold: '700' as const,
    semibold: '600' as const,
    medium: '500' as const,
    regular: '400' as const,
    light: '300' as const,
  },
  lineHeights: {
    hero: 40,
    h1: 34,
    h2: 28,
    h3: 24,
    body: 22,
    subtext: 18,
    caption: 16,
  },
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const BORDER_RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  round: 9999,
};
