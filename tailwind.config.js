/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        base: {
          950: '#080a0d',
          900: '#0d1117',
          850: '#11161d',
          800: '#161c25',
          750: '#1b2330',
          700: '#222c3a',
        },
        line: '#232c39',
        ink: {
          100: '#e8eef6',
          200: '#cbd5e1',
          300: '#a9b6c7',
          400: '#8290a3',
          500: '#5f6d7f',
        },
        accent: {
          blue: '#4f8cff',
          cyan: '#22d3ee',
          violet: '#a78bfa',
          green: '#34d399',
          amber: '#fbbf24',
          orange: '#fb923c',
          red: '#f87171',
        },
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      boxShadow: {
        panel: '0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -16px rgba(0,0,0,0.8)',
        glow: '0 0 0 1px rgba(79,140,255,0.25), 0 8px 32px -12px rgba(79,140,255,0.35)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 180ms ease-out',
      },
    },
  },
  plugins: [],
};
