import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef3fb', 100: '#d9e4f5', 200: '#b3c8eb', 300: '#83a3db', 400: '#5179c4',
          500: '#2f57a8', 600: '#1f438c', 700: '#183571', 800: '#132a59', 900: '#0f2147', 950: '#0a1630',
        },
      },
      fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
