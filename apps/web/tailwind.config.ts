import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: {
          950: '#07080b',
          900: '#0b0d12',
          850: '#10131b',
          800: '#161a24',
          700: '#202634',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
