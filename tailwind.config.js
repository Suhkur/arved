/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './index.html',
    './src/**/*.{js,html}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['InterLocal', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        // Design "A / A-dark": airy minimal sheet, hairline dividers,
        // one green accent. Light theme = variant A, dark = variant A-dark.
        day: {
          bg: '#e9ebee',
          sheet: '#fbfbfc',
          field: '#f3f4f6',
          pill: '#eef0f3',
          line: '#e5e7eb',
          muted: '#9ca3af',
          soft: '#6b7280',
        },
        night: {
          bg: '#0b0e13',
          sheet: '#14181f',
          field: '#1c222c',
          pill: '#1e242e',
          active: '#2a323f',
          line: '#262d38',
          muted: '#8b94a3',
          soft: '#9aa3b2',
        },
      },
    },
  },
  plugins: [],
};
