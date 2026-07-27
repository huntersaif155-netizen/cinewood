export const colors = {
  background: '#080f1a',
  surface: '#0f1e30',
  surfaceElevated: '#162840',
  surfaceGlass: 'rgba(30, 60, 95, 0.55)',
  border: '#1e3a55',
  borderGlow: 'rgba(62, 166, 255, 0.35)',
  textPrimary: '#eaf2ff',
  textSecondary: '#7a9dbf',
  accentBlue: '#3ea6ff',
  accentBlueDim: '#1a4a7a',
  accentBlueLight: '#72c2ff',
  starEarned: '#3ea6ff',
  starLost: '#e5484d',
  success: '#2ecf6b',
};

export const gradients = {
  blueButton: ['#4db8ff', '#1a6fc4'],
  blueButtonPressed: ['#3aa0f0', '#1258a8'],
  card: ['#111e2e', '#0d1927'],
  fab: ['#5bbfff', '#1565c0'],
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  sm: 10,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
};

export const typography = {
  h1: { fontSize: 28, fontWeight: '700', color: colors.textPrimary, letterSpacing: -0.3 },
  h2: { fontSize: 20, fontWeight: '600', color: colors.textPrimary },
  body: { fontSize: 15, color: colors.textPrimary },
  caption: { fontSize: 13, color: colors.textSecondary },
};

// Reusable glass card style
export const glass = {
  backgroundColor: colors.surfaceGlass,
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: colors.border,
};
