import { useEffect, useState } from "react";

const WIDE = "(min-width: 900px)";
/** Is there room for the side bar (a laptop, or a tablet on its side)? */
export function useWide() {
  const [wide, set] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const q = matchMedia(WIDE), f = () => set(q.matches); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, []);
  return wide;
}
