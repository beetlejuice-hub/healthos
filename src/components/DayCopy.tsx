/**
 * "Same as today" and "A usual Thursday" (PLAN 265, part 2): a day ahead filled in two taps. The first shows what would
 * go on it, each one a tap to leave out; the second adds them, with one Undo. On today it's there while the morning is
 * still empty, so a night without planning isn't a day without a plan.
 */
import { useMemo, useState } from "react";
import { placeCopies, sameAsToday, usualDay, type CopyRow } from "../lib/daycopy";
import { errText } from "../lib/errtext";
import { colorOf } from "../lib/dial";
import { names } from "../lib/planmoves";
import { offerUndo } from "../lib/store";
import { hm, type TempoItem } from "../lib/tempoday";
import { tempoDeleteMany, tempoPlanMany } from "../lib/tempo-client";
import { addDays } from "../lib/time";
import { pastItems, useDay } from "./useDayMark";

const MORNING_ENDS = 12 * 60;
type Kind = "same" | "usual";

export function DayCopy({ view, today, nowMin, todays, there, dayEnd, run, landed, reload }: {
  view: string; today: string; nowMin: number; todays: TempoItem[]; there: TempoItem[]; dayEnd: number;
  run: (f: () => Promise<string | null>) => Promise<string | null>; /** Written: a read that began before it is old. */ landed: () => void; reload: () => Promise<void>;
}) {
  useDay(); // tells when the days before are read
  const past = pastItems(), isToday = view === today;
  const [open, setOpen] = useState<Kind | null>(null), [flip, setFlip] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false);
  const { same, usual } = useMemo(() => {
    const ahead = (l: CopyRow[]) => (isToday ? l.filter((r) => r.start >= nowMin) : l), p = past ?? [];
    if (isToday && (nowMin >= MORNING_ENDS || there.some((i) => i.start != null && !i.recurrenceId && i.kind === "task" && i.state !== "skipped"))) return { same: [], usual: [] };
    const yest = addDays(today, -1);
    return { same: ahead(isToday ? sameAsToday(p.filter((i) => i.day === yest), there, p.filter((i) => i.day !== yest)) : sameAsToday(todays, there, p)), usual: ahead(usualDay(view, there, p)) };
  }, [past, todays, there, view, today, isToday, nowMin]);
  if (!same.length && !usual.length) return null;

  const weekday = new Date(`${view}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" });
  const label: Record<Kind, string> = { same: `Same as ${isToday ? "yesterday" : "today"}`, usual: `A usual ${weekday}` };
  const rows = open === "same" ? same : open === "usual" ? usual : [];
  const on = (r: CopyRow) => r.on !== flip.has(r.title), picked = rows.filter(on);
  const show = (k: Kind) => { setFlip(new Set()); setOpen(open === k ? null : k); };
  const add = async () => {
    setBusy(true);
    await run(async () => {
      try {
        const { put, left } = placeCopies(picked, there, dayEnd);
        if (!put.length) return `No room left for ${names(left)}.`;
        const ids = await tempoPlanMany(put, view);
        landed(); setOpen(null);
        await reload();
        offerUndo([], `Added ${put.length === 1 ? put[0].title : `${put.length} blocks`}${left.length ? ` · no room for ${names(left)}` : ""}`, undefined,
          () => void run(async () => { try { await tempoDeleteMany(ids); landed(); await reload(); return null; } catch (e) { return `Didn't undo (${errText(e)}).`; } }));
        return null;
      } catch (e) { return `Didn't save (${errText(e)}).`; }
    });
    setBusy(false);
  };
  return (
    <section className="dc" aria-label="Fill this day">
      <div className="dc-by">
        {([["same", same], ["usual", usual]] as const).filter(([, l]) => l.length > 0).map(([k, l]) =>
          <button key={k} type="button" className="pill-btn" aria-expanded={open === k} onClick={() => show(k)}>{label[k]} <small>{l.length}</small></button>)}
      </div>
      {open && rows.length > 0 && <div className="dc-list">
        {rows.map((r) => <button key={r.title} type="button" role="checkbox" aria-checked={on(r)} style={{ "--c": colorOf({ cat: r.cat, title: r.title, state: "plan" }) } as React.CSSProperties}
          onClick={() => setFlip((f) => { const n = new Set(f); if (!n.delete(r.title)) n.add(r.title); return n; })}>
          <i aria-hidden="true">{on(r) ? "✓" : ""}</i><time>{hm(r.start)}</time><b>{r.title}</b><small>{r.dur < 60 ? `${r.dur} min` : `${Math.floor(r.dur / 60)} h${r.dur % 60 ? ` ${r.dur % 60}` : ""}`}</small></button>)}
        <button type="button" className="pill-btn pri dc-go" disabled={busy || !picked.length} onClick={() => void add()}>{busy ? "Adding…" : picked.length ? `Add ${picked.length === 1 ? "it" : `these ${picked.length}`}` : "Nothing picked"}</button>
      </div>}
    </section>
  );
}
