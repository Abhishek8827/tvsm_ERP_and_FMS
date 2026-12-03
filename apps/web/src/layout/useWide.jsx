import { useEffect, useState } from "react";

/** True on wide screens (where the profile panel is visible). False where matchMedia is missing. */
export function useWide(query = "(min-width: 1280px)") {
  const get = () =>
    typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return wide;
}
