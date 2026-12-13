import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// U3: text colours must reach WCAG AA (4.5 : 1) on the surfaces they are used on.
const css = readFileSync("src/styles/tokens.css", "utf8");
const token = (name) =>
  css
    .match(new RegExp(`--${name}: (\\d+) (\\d+) (\\d+);`))
    .slice(1)
    .map(Number);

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

describe("light theme contrast", () => {
  it.each(["text-muted", "success", "warning", "danger", "brand"])(
    "--%s is readable on the page and on white cards",
    (name) => {
      expect(ratio(token(name), token("bg-app"))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(name), token("bg-surface"))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );
});
