/**
 * The Aksoftech logo (the product's own mark, never a school's). Two files are drawn and the theme
 * shows one: the black-and-gold logo on light pages and the white-and-gold one on dark pages.
 * Size it with `className` (for example "h-28 w-auto").
 */
export function BrandLogo({ className = "h-28 w-auto" }) {
  return (
    <>
      <img
        src="/ak-logo-full.webp"
        alt="Aksoftech"
        className={`brand-logo-light ${className}`}
      />
      <img
        src="/ak-logo-full-white.webp"
        alt="Aksoftech"
        className={`brand-logo-dark ${className}`}
      />
    </>
  );
}
