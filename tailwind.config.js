/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./App.js', './src/**/*.{js,jsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--color-bg) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        'surface-raised': 'rgb(var(--color-surface-raised) / <alpha-value>)',
        border: 'rgb(var(--color-border) / <alpha-value>)',

        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        secondary: 'rgb(var(--color-secondary) / <alpha-value>)',
        tertiary: 'rgb(var(--color-tertiary) / <alpha-value>)',

        text: 'rgb(var(--color-text) / <alpha-value>)',
        'text-secondary': 'rgb(var(--color-text-secondary) / <alpha-value>)',

        star: 'rgb(var(--color-star) / <alpha-value>)',
        lost: 'rgb(var(--color-lost) / <alpha-value>)',
        success: 'rgb(var(--color-success) / <alpha-value>)',
      },
      fontFamily: {
        // Registered via expo-font in App.js — see load calls there.
        display: ['Fredoka'],
        'display-semibold': ['Fredoka-SemiBold'],
        body: ['Nunito'],
        'body-bold': ['Nunito-Bold'],
      },
      borderRadius: {
        xl: '20px',
        '2xl': '28px',
        blob: '32px',
      },
    },
  },
  plugins: [],
};
