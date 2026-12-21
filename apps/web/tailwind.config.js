/**
 * Tailwind is mapped to the Figma design tokens (styles/tokens.css). Pages never use raw
 * colours or one-off spacing - only these semantic names ("no one-off styling").
 */
import { palette } from "./tailwind.palette.js";

const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ...palette,
        app: v("bg-app"),
        surface: v("bg-surface"),
        muted: v("bg-muted"),
        sidebar: v("bg-sidebar"),
        brand: {
          DEFAULT: v("brand"),
          dark: v("brand-dark"),
          fill: { DEFAULT: v("brand-fill"), hover: v("brand-fill-hover") },
          soft: { DEFAULT: v("brand-soft"), strong: v("brand-soft-strong") },
        },
        accent: { DEFAULT: v("accent"), soft: v("accent-soft") },
        success: { DEFAULT: v("success"), soft: v("success-soft") },
        warning: { DEFAULT: v("warning"), soft: v("warning-soft") },
        danger: {
          DEFAULT: v("danger"),
          soft: v("danger-soft"),
          fill: v("danger-fill"),
        },
        info: v("info"),
        ink: { DEFAULT: v("text"), muted: v("text-muted") },
        line: { DEFAULT: v("border"), input: v("border-input") },
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
      // Smallest readable size (replaces the one-off 10px and 11px).
      fontSize: { "2xs": ["0.6875rem", { lineHeight: "1rem" }] },
      // Swiss: tight, square-ish corners. One scale for the whole app.
      borderRadius: {
        sm: "2px",
        DEFAULT: "4px",
        md: "4px",
        lg: "6px",
        xl: "8px",
        card: "6px",
      },
      // Hairlines, not shadows: flat by default; only floating layers (menus, dialogs) lift.
      boxShadow: {
        sm: "none",
        card: "none",
        lift: "none",
        glow: "none",
        bar: "none",
        md: "0 4px 12px -4px rgb(28 25 23 / 0.18)",
        lg: "0 8px 24px -8px rgb(28 25 23 / 0.22)",
        xl: "0 12px 32px -8px rgb(28 25 23 / 0.26)",
      },
    },
  },
  plugins: [],
};
