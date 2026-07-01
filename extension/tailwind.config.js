/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: [
    "./index.html",
    "./popup.html",
    "./options.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        "on-primary-container": "#ffe0ec",
        "primary-fixed": "#ffe0ec",
        "on-secondary-container": "#c0fff4",
        "on-tertiary-container": "#fff0c0",
        "background": "#0a0a12",
        "primary": "#ff2d78",
        "on-tertiary": "#1a1000",
        "on-secondary-fixed-variant": "#004d4d",
        "secondary-fixed": "#c0fff4",
        "error-container": "#3d0f0f",
        "tertiary-fixed": "#fff0c0",
        "surface-container-highest": "#28283e",
        "on-tertiary-fixed": "#1a1000",
        "secondary-fixed-dim": "#00e6b8",
        "on-primary": "#1a0010",
        "on-secondary": "#001a1a",
        "error": "#ff4444",
        "surface-container-lowest": "#0a0a12",
        "on-surface-variant": "#a098b0",
        "on-primary-fixed-variant": "#8c0038",
        "surface-container": "#141422",
        "surface-dim": "#0f0f1a",
        "inverse-surface": "#e8e0f0",
        "outline": "#5a5068",
        "surface-tint": "#ff2d78",
        "surface": "#0f0f1a",
        "on-primary-fixed": "#3d0020",
        "on-secondary-fixed": "#001a1a",
        "surface-container-low": "#111118",
        "secondary": "#00ffcc",
        "on-tertiary-fixed-variant": "#665200",
        "on-error-container": "#ffa0a0",
        "inverse-on-surface": "#0a0a12",
        "surface-bright": "#1a1a2e",
        "primary-fixed-dim": "#ff80aa",
        "primary-container": "#b3004e",
        "on-surface": "#e8e0f0",
        "outline-variant": "#302840",
        "secondary-container": "#004d3d",
        "on-error": "#1a0000",
        "tertiary-fixed-dim": "#ffe04a",
        "surface-container-high": "#1e1e30",
        "inverse-primary": "#8c0038",
        "tertiary-container": "#665200",
        "on-background": "#e8e0f0",
        "tertiary": "#ffe04a",
        "surface-variant": "#1e1e30"
      },
      borderRadius: {
        "DEFAULT": "0.125rem",
        "lg": "0.25rem",
        "xl": "0.5rem",
        "full": "0.75rem"
      },
      spacing: {
        "margin-mobile": "16px",
        "gutter-mobile": "12px",
        "xl": "32px",
        "sm": "8px",
        "unit": "4px",
        "md": "16px",
        "xs": "4px",
        "lg": "24px"
      },
      fontFamily: {
        "headline": ["Sora"],
        "display": ["Sora"],
        "body": ["Inter"],
        "label": ["Space Grotesk"]
      }
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/container-queries')
  ],
}
