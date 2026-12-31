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
        sidebar: v("bg-sidebar"),
        brand: { DEFAULT: v("brand"), dark: v("brand-dark") },
        "on-brand": v("on-brand"),
        "brand-soft": "rgb(var(--brand-soft) / var(--brand-soft-a))",
        "brand-ink": v("brand-ink"),
        track: v("track"),
        success: {
          DEFAULT: v("success"),
          soft: "rgb(var(--success-soft) / var(--success-soft-a))",
        },
        warning: {
          DEFAULT: v("warning"),
          soft: "rgb(var(--warning-soft) / var(--warning-soft-a))",
        },
        danger: {
          DEFAULT: v("danger"),
          soft: "rgb(var(--danger-soft) / var(--danger-soft-a))",
        },
        info: v("info"),
        ink: { DEFAULT: v("text"), muted: v("text-muted") },
        line: v("border"),
      },
      fontFamily: {
        sans: ["Inter", "Roboto", "Helvetica", "Arial", "sans-serif"],
      },
      // Radius scale (standard 5.2): cards 22, compact cards 16, menus 14, inputs 12, small cells 9.
      borderRadius: {
        card: "22px",
        compact: "16px",
        menu: "14px",
        input: "12px",
        cell: "9px",
      },
      // Type scale (standard 4.2): role names, so pages do not pick sizes by hand.
      fontSize: {
        hero: ["1.625rem", { lineHeight: "1.2", fontWeight: "800" }],
        "hero-wide": ["2rem", { lineHeight: "1.2", fontWeight: "800" }],
        "page-title": ["1.25rem", { lineHeight: "1.3", fontWeight: "700" }],
        "page-title-wide": ["1.5rem", { lineHeight: "1.3", fontWeight: "700" }],
        section: ["1.125rem", { lineHeight: "1.35", fontWeight: "700" }],
        "card-title": ["1rem", { lineHeight: "1.4", fontWeight: "700" }],
        body: ["0.9375rem", { lineHeight: "1.5" }],
        secondary: ["0.84375rem", { lineHeight: "1.45" }],
        label: ["0.75rem", { lineHeight: "1.3", fontWeight: "600" }],
        "big-number": ["1.75rem", { lineHeight: "1.15", fontWeight: "800" }],
      },
      // One shadow scale for the whole app (soft, layered, blue-tinted): pages never invent their own.
      boxShadow: {
        card: "var(--shadow-card)",
        lift: "0 2px 4px rgb(0 0 0 / 0.06), 0 16px 32px -10px rgb(0 0 0 / 0.16)",
        glow: "0 6px 18px -4px rgb(101 78 163 / 0.45)",
        bar: "0 10px 30px -12px rgb(15 30 80 / 0.7)",
      },
    },
  },
  plugins: [],
};
