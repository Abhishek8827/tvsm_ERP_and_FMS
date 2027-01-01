import { SOFTWARE } from "@erp/shared";

/** Shown under every page: who made the software and the copyright line. */
export function Footer() {
  return (
    <footer className="px-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-4 text-center text-label font-normal text-ink-muted md:px-8 md:pb-4">
      <p>
        Latest Version: {SOFTWARE.version} © {SOFTWARE.year} · Developed by{" "}
        {SOFTWARE.madeBy} · All rights reserved. Contact: {SOFTWARE.phone}
      </p>
    </footer>
  );
}
