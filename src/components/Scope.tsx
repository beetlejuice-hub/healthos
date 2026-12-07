/**
 * "Only this day, or all future days?" (owner, 7 Dec: "when adding steps to a habit or something that appears more than
 * once, or changing anything a small popup should pop up asking if i want to change for today only or for all future
 * ones"). A one-off just writes; a habit's copy asks once per field while the sheet is open (adding four steps asks once).
 */

import { useRef, useState } from "react";
import type { TempoItem } from "../lib/tempoday";

export type Scope = "day" | "all";

export function useScope(item: TempoItem) {
  const [ask, setAsk] = useState<null | { what: string; go: (s: Scope) => void }>(null);
  const kept = useRef<Record<string, Scope>>({});
  const scoped = (what: string, go: (s: Scope) => void) => {
    if (!item.recurrenceId) { go("day"); return; }
    const k = kept.current[what];
    if (k) { go(k); return; }
    setAsk({ what, go });
  };
  const pick = (s: Scope) => { if (!ask) return; kept.current[ask.what] = s; setAsk(null); ask.go(s); };
  const popup = ask && (
    <div className="scope-bg" onClick={() => pick("day")}>
      <div className="scope" role="dialog" aria-label="Which days" onClick={(e) => e.stopPropagation()}>
        <p>Change {ask.what} for…</p>
        <div className="scope-btns">
          <button type="button" className="pill-btn" onClick={() => pick("day")}>Only this day</button>
          <button type="button" className="pill-btn hi" onClick={() => pick("all")}>All future days</button>
        </div>
      </div>
    </div>
  );
  return { scoped, popup };
}

/** Steps added, removed or reordered (not just ticked). */
export const stepsChanged = (a: { t: string }[] | null | undefined, b: { t: string }[]) => (a ?? []).map((x) => x.t).join("\n") !== b.map((x) => x.t).join("\n");
