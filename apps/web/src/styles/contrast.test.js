import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// AKSOFTECH UI Standard 3.4: text must reach WCAG AA (4.5 : 1) on the surfaces it is used on, in
// the light and the dark theme. Every pair below is read from styles/tokens.css, so changing a
// token that breaks contrast fails here.
const css = readFileSync("src/styles/tokens.css", "utf8");
const block = (start) => {
  const from = css.indexOf(start);
  return css.slice(from, css.indexOf("\n}", from));
};
const themes = { light: block(":root {"), dark: block("html.dark {") };

const read = (theme, name) => {
  const m = themes[theme].match(new RegExp(`--${name}: ([\\d. ]+);`));
  if (!m) throw new Error(`--${name} missing in ${theme}`);
  return m[1].trim().split(/\s+/).map(Number);
};
const alpha = (theme, name) => read(theme, `${name}-a`)[0];
/** A colour at some opacity laid over a surface (what the eye sees for the soft fills). */
const over = (fg, a, bg) =>
  fg.map((c, i) => Math.round(c * a + bg[i] * (1 - a)));

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(["light", "dark"])("%s theme contrast", (theme) => {
  const t = (n) => read(theme, n);
  const soft = (n) =>
    over(t(`${n}-soft`), alpha(theme, `${n}-soft`), t("bg-surface"));

  it.each(["text", "text-muted", "brand"])(
    "--%s is readable on the page and on cards",
    (name) => {
      expect(ratio(t(name), t("bg-app"))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t(name), t("bg-surface"))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(["success", "warning", "danger"])(
    "--%s text is readable on the page, on cards and on its own fill",
    (name) => {
      expect(ratio(t(name), t("bg-app"))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t(name), t("bg-surface"))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t(name), soft(name))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("text on a filled brand button is readable", () => {
    expect(ratio(t("on-brand"), t("brand"))).toBeGreaterThanOrEqual(4.5);
  });

  it("brand-ink text on the soft brand surface (selected row, active item) is readable", () => {
    expect(ratio(t("brand-ink"), soft("brand"))).toBeGreaterThanOrEqual(4.5);
  });
});
