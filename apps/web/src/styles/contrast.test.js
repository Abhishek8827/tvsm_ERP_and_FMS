import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// U3: text colours must reach WCAG AA (4.5 : 1) on the surfaces they are used on, in light AND dark.
// Controls and focus rings need 3 : 1 (WCAG 1.4.11). Read straight from the tokens, so a changed token fails here.
const css = readFileSync("src/styles/tokens.css", "utf8");
const root = css.slice(0, css.indexOf("html.dark"));
const dark = css.slice(css.indexOf("html.dark"));
const tokenIn = (block) => (name) => {
  const m = block.match(new RegExp(`--${name}: (\\d+) (\\d+) (\\d+);`));
  if (!m) throw new Error(`--${name} not found`);
  return m.slice(1).map(Number);
};
const light = tokenIn(root);
const night = (name) => {
  try {
    return tokenIn(dark)(name);
  } catch {
    return light(name); // not redefined in dark mode: same value
  }
};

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
const WHITE = [255, 255, 255];

describe.each([
  ["light", light],
  ["dark", night],
])("%s theme contrast", (_mode, t) => {
  it.each(["text", "text-muted", "success", "warning", "danger", "brand"])(
    "text --%s is readable (4.5:1) on the page, on cards and on quiet fills",
    (name) => {
      for (const bg of ["bg-app", "bg-surface", "bg-muted"])
        expect(ratio(t(name), t(bg))).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each([
    ["success", "success-soft"],
    ["warning", "warning-soft"],
    ["danger", "danger-soft"],
    ["brand", "brand-soft"],
    ["brand-dark", "brand-soft-strong"],
  ])("--%s text is readable on its own tint --%s", (fg, bg) => {
    expect(ratio(t(fg), t(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it("white text on filled buttons is readable (brand, danger)", () => {
    expect(ratio(WHITE, t("brand-fill"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(WHITE, t("brand-fill-hover"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(WHITE, t("danger-fill"))).toBeGreaterThanOrEqual(4.5);
  });
  it("form control borders and the focus ring are visible (3:1) on cards and the page", () => {
    for (const bg of ["bg-surface", "bg-app"]) {
      expect(ratio(t("border-input"), t(bg))).toBeGreaterThanOrEqual(3);
      expect(ratio(t("brand"), t(bg))).toBeGreaterThanOrEqual(3);
    }
  });
  it("the ochre accent is visible as a rule or fill (3:1) on cards", () => {
    expect(ratio(t("accent"), t("bg-surface"))).toBeGreaterThanOrEqual(3);
  });
});
