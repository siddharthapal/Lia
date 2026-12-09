/**
 * LifeAdmin (Lia) — Editorial Porcelain & Obsidian Design System
 * Inspired by Copilot Money, Things 3, and Wealthsimple:
 * warm alabaster canvas, crisp elevated white surfaces, obsidian primary actions,
 * restrained editorial semantic tones, and generous breathing room.
 */

export const Palette = {
  // Canvas & Surfaces
  canvas: '#F6F5F0',
  canvasBottom: '#EFECE6',
  surface: '#FFFFFF',
  surfaceElevated: 'rgba(255, 255, 255, 0.94)',
  surfaceMuted: '#F3F2EE',
  surfaceSubtle: 'rgba(24, 24, 27, 0.04)',

  // Borders & Hairlines
  border: 'rgba(24, 24, 27, 0.07)',
  borderStrong: 'rgba(24, 24, 27, 0.13)',
  hairline: 'rgba(24, 24, 27, 0.08)',

  // Ink
  ink: '#18181B',
  inkSecondary: '#52525B',
  inkMuted: '#71717A',
  inkFaint: '#A1A1AA',
  inkInverse: '#FAFAF9',

  // Primary Brand Chrome (Obsidian Luxury)
  primary: '#18181B',
  primaryPressed: '#27272A',

  // Restrained Editorial Semantic Accents
  sage: '#0F766E',
  sageSoft: 'rgba(15, 118, 110, 0.10)',

  crimson: '#BE123C',
  crimsonSoft: 'rgba(190, 18, 60, 0.09)',

  ochre: '#B45309',
  ochreSoft: 'rgba(180, 83, 9, 0.10)',

  indigo: '#3730A3',
  indigoSoft: 'rgba(55, 48, 163, 0.09)',

  plum: '#6D28D9',
  plumSoft: 'rgba(109, 40, 217, 0.09)',
} as const;

export const Radii = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  pill: 999,
} as const;

export const Spacing = {
  screenX: 20,
  cardPad: 18,
  sectionGap: 16,
} as const;

export const Shadow = {
  card: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  floatingBar: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.09,
    shadowRadius: 24,
    elevation: 6,
  },
  pill: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 1,
  },
} as const;
