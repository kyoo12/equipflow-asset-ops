/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      colors: {
        zinc: {
          950: '#0B0C0E',
          900: '#111317',
          850: '#17191E',
          800: '#22252E',
          700: '#2F3340',
          500: '#9498A1',
        },
        sandstone: {
          DEFAULT: '#D99B52',
          hover: '#E3AA66',
          soft: '#F3D2A2',
        },
      },
    },
  },
  plugins: [],
};
