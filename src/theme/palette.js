import { useTheme } from './ThemeContext';

// Every color the app renders comes from here, no NativeWind color
// classNames are used anywhere (confirmed: nothing in src/ uses
// bg-primary/text-lost/etc.), so this JS object is the single source of
// truth for theming, not global.css.
//
// Each entry is a full theme "pack": a light and dark variant sharing one
// visual identity (mood, accent colors), the user picks a pack in
// Settings -> Theme, and light/dark mode (Settings -> Color Mode) still
// switches independently within whichever pack they picked.
export const PALETTES = {
  matinee: {
    label: 'Cinewood Original',
    swatch: ['#FF6B4A', '#FFC145', '#2EC4B6'],
    light: {
      bg: '#FFF8ED', surface: '#FFFDF7', border: '#F0DEC2',
      primary: '#FF6B4A', secondary: '#FFC145', tertiary: '#2EC4B6',
      text: '#2E2019', textSecondary: '#8B7355',
      lost: '#E5484D', success: '#2EC47A',
    },
    dark: {
      bg: '#231320', surface: '#33202F', border: '#52374C',
      primary: '#FF7A5C', secondary: '#FFCB61', tertiary: '#3ED9C9',
      text: '#FDF6EC', textSecondary: '#C4A69B',
      lost: '#FF6B6F', success: '#3ED99E',
    },
  },

  // Near-black base, deep violet surfaces, blood-red primary with a muted
  // silver secondary, desaturated enough that it reads moody rather than
  // just "dark mode with a red accent."
  goth: {
    label: 'Goth',
    swatch: ['#8A1F2D', '#6B5B73', '#0D0A0F'],
    light: {
      bg: '#E8E4E6', surface: '#F5F2F3', border: '#C9C0C5',
      primary: '#7A1E2A', secondary: '#5B4B5F', tertiary: '#3E3641',
      text: '#1A1417', textSecondary: '#6B5F65',
      lost: '#B0202E', success: '#3E6E58',
    },
    dark: {
      bg: '#0D0A0F', surface: '#17111C', border: '#2E2530',
      primary: '#B0293A', secondary: '#8A7A91', tertiary: '#5C4F63',
      text: '#EDE7E9', textSecondary: '#9B8C93',
      lost: '#D93E4F', success: '#4E8F71',
    },
  },

  // Soft, low-contrast pastels, dusty pink, lavender, sage, the "coffee
  // shop Pinterest board" palette. Kept gentle in both variants rather
  // than snapping to a normal light/dark contrast ratio, since a harsh
  // dark mode would break the mood.
  aesthetic: {
    label: 'Aesthetic',
    swatch: ['#E8A0BF', '#B8A9D9', '#F5EDE4'],
    light: {
      bg: '#FBF3EC', surface: '#FFFFFF', border: '#EAD9CE',
      primary: '#E8A0BF', secondary: '#B8A9D9', tertiary: '#9ED2C6',
      text: '#4A3B41', textSecondary: '#A6918F',
      lost: '#E08A9B', success: '#8FBFA0',
    },
    dark: {
      bg: '#2B222A', surface: '#372C37', border: '#4E3F4C',
      primary: '#EFB1CC', secondary: '#C7B8E8', tertiary: '#A9DED2',
      text: '#F5EAF0', textSecondary: '#C2AEB9',
      lost: '#EF9FB0', success: '#A0D4B2',
    },
  },

  // Deep navy/teal with a bright cyan accent, clean, cool, "late night
  // streaming session" rather than the warm coral of the default pack.
  ocean: {
    label: 'Ocean',
    swatch: ['#1B98A0', '#0D3B4F', '#EAF6F6'],
    light: {
      bg: '#EAF6F6', surface: '#FFFFFF', border: '#CBE6E6',
      primary: '#1B98A0', secondary: '#2E6E8E', tertiary: '#5AC8C8',
      text: '#0D2B33', textSecondary: '#5C7E85',
      lost: '#D9534F', success: '#2FAE7A',
    },
    dark: {
      bg: '#081B24', surface: '#0F2A36', border: '#1C4653',
      primary: '#2EC4CE', secondary: '#4A8FB5', tertiary: '#6FE0D8',
      text: '#E4F6F6', textSecondary: '#7FA3AB',
      lost: '#FF6B67', success: '#3ED99E',
    },
  },

  // Classic black-and-white film-noir grading with a single warm gold
  // accent, everything else desaturated to near-grayscale so that gold
  // (ratings, primary actions) is the only color that pops.
  noir: {
    label: 'Noir',
    swatch: ['#C9A227', '#1A1A1A', '#E8E6E1'],
    light: {
      bg: '#E8E6E1', surface: '#F7F6F3', border: '#D2CFC7',
      primary: '#8A6D1E', secondary: '#6B6862', tertiary: '#4A4844',
      text: '#1A1A18', textSecondary: '#6B6862',
      lost: '#8C2F2F', success: '#4A6B52',
    },
    dark: {
      bg: '#121212', surface: '#1C1C1C', border: '#333333',
      primary: '#C9A227', secondary: '#9C9C9C', tertiary: '#6E6E6E',
      text: '#EEEEEC', textSecondary: '#9C9C9C',
      lost: '#C24545', success: '#5E9C74',
    },
  },
};

export const DEFAULT_PALETTE = 'matinee';

// Reads the user's manual light/dark/system choice AND their chosen theme
// pack via ThemeContext, so this always matches what's actually on screen.
// Mixes two #RRGGBB colors. `amount` is how much of `b` goes into `a`.
function mix(a, b, amount) {
  const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) => Math.round(channel(a, i) * (1 - amount) + channel(b, i) * amount))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

export function useThemeColors() {
  const { scheme, paletteId } = useTheme();
  const pack = PALETTES[paletteId] || PALETTES[DEFAULT_PALETTE];
  const base = scheme === 'dark' ? pack.dark : pack.light;
  // Derived layers, so every theme pack gets them without extra hand-picked colors.
  return {
    ...base,
    surfaceElevated: mix(base.surface, base.text, 0.06), // sheets, menus
    surfaceSecondary: mix(base.bg, base.surface, 0.5),   // quiet grouping
    separator: mix(base.surface, base.text, 0.1),        // hairlines
  };
}
