/** The sky behind the app (PLAN 270), and the two marks made of it: the logo and the one horizon line. */
import { useEffect } from "react";
import { placeOf, skyAt } from "../lib/sun";

const kept = new Map<string, Promise<string | null>>();
const idle = (f: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(f, { timeout: 1500 }) : window.setTimeout(f, 200));

/** Puts the real sky on the page and keeps it right: `data-sky` at once (plain colours), the painting when there's time. */
export function useSky() {
  useEffect(() => {
    const root = document.documentElement, wide = window.matchMedia("(min-width: 900px)");
    const place = placeOf(Intl.DateTimeFormat().resolvedOptions().timeZone, new Date().getTimezoneOffset());
    let shown = "", live = true;
    const set = () => {
      const now = new Date(), type = skyAt(now, place), h = now.getHours() + now.getMinutes() / 60;
      const across = Math.max(0, Math.min(1, ((h < 4 ? h + 24 : h) - 7) / 16)), at = Math.round(across * 10) / 10, big = wide.matches;
      root.dataset.sky = type;
      const key = `${type}${at}${big}`;
      if (key === shown) return;
      shown = key;
      idle(async () => {
        if (!kept.has(key)) kept.set(key, import("../lib/skyart").then((m) => m.drawSky(type, big ? 0.21 + 0.76 * at : at, big)).catch(() => null));
        const url = await kept.get(key);
        if (live && url && shown === key) root.style.setProperty("--art", `url(${url})`);
      });
    };
    set();
    const t = setInterval(set, 60_000), see = () => { if (!document.hidden) set(); };
    wide.addEventListener("change", set); document.addEventListener("visibilitychange", see);
    return () => { live = false; clearInterval(t); wide.removeEventListener("change", set); document.removeEventListener("visibilitychange", see); };
  }, []);
}

/** The logo: a low sun on two lines of horizon. */
export const Logo = ({ size = 30 }: { size?: number }) => (
  <svg className="logo" viewBox="2 4 68 50" width={size} height={size * (50 / 68)} aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
    <path fill="currentColor" stroke="none" d="M13 30A22 22 0 0 1 57 33Q47 36 36 31Q25 27 13 30" />
    <path strokeWidth="5.6" d="M5 38Q19 31 34 37T67 36" /><path strokeWidth="5.2" d="M14 48Q24 45 34 49T58 50" />
  </svg>
);

/** The horizon line with its sun: what an empty or loading place shows. */
export const Motif = () => (
  <svg className="motif" viewBox="0 0 180 38" aria-hidden="true"><path d="M1 27C39 27 50 16 84 24S131 29 179 20" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M78 20A13 13 0 0 1 104 24Q85 19 78 20" fill="currentColor" /></svg>
);
