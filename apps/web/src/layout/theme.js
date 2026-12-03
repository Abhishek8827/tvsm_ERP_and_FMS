import { useCallback, useEffect, useState } from "react";

const KEY = "erp.theme";

/** 'light' | 'dark'. A saved choice wins; otherwise the computer's own setting. */
export function readTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* storage can be blocked: fall through */
  }
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme; // native controls (date pickers, scrollbars) follow
}

/** Theme state for the header button. The choice is remembered on this device. */
export function useTheme() {
  const [theme, setTheme] = useState(readTheme);
  useEffect(() => applyTheme(theme), [theme]);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* a convenience only */
      }
      return next;
    });
  }, []);
  return { theme, toggle };
}

/** The sign-in page is always light; the saved theme comes back after sign-in. */
export function useForceLight() {
  useEffect(() => {
    applyTheme("light");
    return () => applyTheme(readTheme());
  }, []);
}
