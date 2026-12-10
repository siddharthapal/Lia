/**
 * LifeAdmin Glass — Dark Frosted Glassmorphism Design System (v1)
 * Spec: docs/ui-screens/Design-update-v1/lifeadmin_glass_design_system.md
 *
 * Translucent dark-navy glass shells floating over a vibrant ambient mesh backdrop,
 * with luminous white-to-ice-blue inner cards and rose-crimson reserved strictly
 * for overdue alerts and destructive actions.
 */

export const Palette = {
  // Core Brand & Surfaces
  primary: '#0F172A',
  onPrimary: '#FFFFFF',
  secondary: '#1D4ED8', // Cobalt blue — primary interactive CTAs & active tabs
  onSecondary: '#FFFFFF',
  secondaryContainer: '#DBEAFE', // Ice blue — labels on dark glass & card gradient end
  onSecondaryContainer: '#1E3A8A', // Deep cobalt ink on ice-blue surfaces
  tertiary: '#C2410C', // Warm rust/amber accent
  onTertiary: '#FFFFFF',

  // Error / Overdue (Strictly reserved for overdue & destructive actions)
  error: '#9F1239',
  onError: '#FFFFFF',
  errorContainer: '#FFE4E6',
  onErrorContainer: '#881337',

  // Mesh Backdrop & Glass Shells
  meshNavy: '#0B0F1A',
  meshCobalt: '#1D4ED8',
  meshSand: '#FB923C',
  meshIndigo: '#6366F1',
  meshRose: '#F43F5E',

  glassShell: 'rgba(11, 15, 26, 0.58)',
  glassShellStrong: 'rgba(11, 15, 26, 0.76)',
  glassControl: 'rgba(11, 15, 26, 0.62)',
  glassBorder: 'rgba(255, 255, 255, 0.32)',
  glassBorderSubtle: 'rgba(255, 255, 255, 0.20)',

  // Luminous Inner Cards & Inputs
  surfaceLowest: '#FFFFFF',
  surfaceLowest95: 'rgba(255, 255, 255, 0.96)',
  surfaceLowest90: 'rgba(255, 255, 255, 0.90)',
  surfaceLow: '#F1F5F9',
  surfaceContainer: '#E2E8F0',
  luminousIceEnd: 'rgba(219, 234, 254, 0.95)',
  luminousErrorEnd: 'rgba(255, 228, 230, 0.95)',
  luminousBorder: 'rgba(29, 78, 216, 0.38)',
  luminousErrorBorder: 'rgba(159, 18, 57, 0.35)',

  // Ink Tokens
  onBackground: '#F8FAFC',
  onBackgroundMuted: 'rgba(248, 250, 252, 0.72)',
  onSurface: '#0F172A',
  onSurfaceVariant: '#334155',
  outline: '#64748B',
  outlineVariant: '#CBD5E1',
} as const;

export const Fonts = {
  display: 'Alata_400Regular',
  headline: 'Alata_400Regular',
  title: 'Alata_400Regular',
  body: 'InstrumentSans_400Regular',
  bodyMedium: 'InstrumentSans_500Medium',
  bodySemiBold: 'InstrumentSans_600SemiBold',
  bodyBold: 'InstrumentSans_700Bold',
} as const;

export const Radii = {
  sm: 8,
  default: 12,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 9999,
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  section: 32,
  screenX: 16,
} as const;

export const Shadow = {
  glassShell: {
    shadowColor: '#0B0F1A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.34,
    shadowRadius: 24,
    elevation: 8,
  },
  innerCard: {
    shadowColor: '#0B0F1A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 2,
  },
} as const;
