/** The frame every page shares (PLAN 270): the same header under the sky, the tabs, and on a laptop the side bar. */
import type { ReactNode } from "react";
import type { Route } from "../lib/nav";
import { dayLabel } from "../lib/time";
import { useWide } from "../lib/wide";
import { useNow } from "../screens/Today";
import { DayBar } from "./DayLine";
import { Logo } from "./Sky";

const line = (d: ReactNode, size = 24) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);
export const TABS = ["today", "plan", "log", "workout", "insights"] as const;
const ICON: Record<(typeof TABS)[number], ReactNode> = {
  today: line(<><path d="M7 14.5a5 5 0 0 1 10 0" fill="currentColor" stroke="none" /><path d="M7 14.5a5 5 0 0 1 10 0M12 4.5v2M4.9 7.6l1.4 1.3M19.1 7.6l-1.4 1.3M3 14.5h18M7 18.5h10" /></>),
  plan: line(<><rect x="4" y="5.5" width="16" height="14.5" rx="3.5" /><path d="M8 3.5v3.6M16 3.5v3.6M8 11.5h5M8 15.5h8" /></>),
  log: line(<><rect x="5" y="4.5" width="14" height="16" rx="3.5" /><path d="M9.5 3.4h5M9 10h6M9 14h4" /></>),
  workout: line(<path d="M8 12h8M8 6.5v11M4.8 8.8v6.4M16 6.5v11M19.2 8.8v6.4M2.5 11v2M21.5 11v2" />),
  insights: line(<><path d="M4 18.5l4.6-6.2 3.9 3.2 6.8-9" /><path d="M15.2 6h4.3v4.3" /></>),
};
export const TabIcon = ({ of }: { of: (typeof TABS)[number] }) => <span className="tab-ic">{ICON[of]}</span>;

/** Settings: at the top of each page on a phone, at the foot of the side bar on a laptop. One of them is on the page at a time. */
export function Gear({ side = false }: { side?: boolean }) {
  if (useWide() !== side) return null;
  return (<a className="t2-gear" href="#settings" aria-label="Settings">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 8h8M18 8h2M4 16h2M12 16h8" /><circle cx="15" cy="8" r="2.6" /><circle cx="9" cy="16" r="2.6" /></svg>
    <span>Settings</span>
  </a>);
}

const TITLE: Partial<Record<Route, string>> = { log: "Log", workout: "Workout", insights: "Insights", ai: "Your AI", journal: "Journal", settings: "Settings", dev: "Dev tools" };
const BACK: Partial<Record<Route, [href: string, name: string]>> = { ai: ["#insights", "Insights"], journal: ["#today", "Today"], settings: ["#today", "Today"], dev: ["#settings", "Settings"] };

/** Title, the date (the phone already has a clock), the day score, Settings. Today and Plan carry their own. */
export function PageTop({ route }: { route: Route }) {
  const now = useNow(60_000), title = TITLE[route], back = BACK[route];
  if (!title) return null;
  return (
    <header className="ptop" data-back={back ? "" : undefined}>
      {back && <a className="ptop-back" href={back[0]} aria-label={`Back to ${back[1]}`}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 5.5 8 12l6.5 6.5" /></svg>
      </a>}
      <div><h1>{title}</h1><span>{dayLabel(now)}</span></div>
      {route !== "settings" && route !== "dev" && <><DayBar /><Gear /></>}
    </header>
  );
}

/** The app's name at the head of the side bar; phones don't show it. */
export const Brand = () => <div className="brand"><Logo size={34} /><b>HealthOS</b></div>;
