import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../api/client";
import { setSchoolImage, setSchoolProfile } from "./school";

const loaded = { logo: null, signature: null }; // the imagesVersion each picture was last fetched at

/**
 * Keeps lib/school.js up to date: loads the School Profile (small) and, only when a picture is new
 * or changed, the picture itself (big). Mount it once, inside the signed-in app.
 */
export function useSchoolSync() {
  const q = useQuery({
    queryKey: ["school"],
    queryFn: () => api("/api/school"),
    staleTime: 5 * 60_000,
  });
  const d = q.data;
  useEffect(() => {
    if (!d) return;
    setSchoolProfile(d);
    for (const [kind, has] of [
      ["logo", d.hasLogo],
      ["signature", d.hasSignature],
    ]) {
      if (!has) {
        loaded[kind] = null;
        setSchoolImage(kind, null);
      } else if (loaded[kind] !== d.imagesVersion) {
        loaded[kind] = d.imagesVersion;
        api(`/api/school/image/${kind}`)
          .then((r) => setSchoolImage(kind, r.dataUrl))
          .catch(() => {
            loaded[kind] = null; // try again next time the profile loads
          });
      }
    }
  }, [d]);
  return q;
}
