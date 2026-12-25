/**
 * "Took which?" (PLAN 261; owner, 15 Dec: "connect it so i can just choose whic ones i took and it checks them done"): the
 * stack reminder opens this sheet (#supps/<slot>), and so does "Vitamins with this?" on Today after a meal. That slot's
 * open supplements, all ticked; untick any you skipped, Done ticks the rest as taken (Undo on the toast). Unticked ones stay
 * open, so the Stack card and the catch-up still ask about them — nothing is marked "didn't" for you.
 */

import { useEffect, useState } from "react";
import { act, offerUndo, useStore } from "../lib/store";
import { SLOTS, type Slot } from "../lib/types";
import { localDay } from "../lib/time";
import { ateNow, openInSlot } from "../lib/supptiming";
import { NeedRow } from "./TodayOne";
import { openSuppSheet, SUPP_SHEET } from "../lib/nav";

const fromHash = (): Slot | null => {
  const m = /^#supps\/(morning|midday|evening)\b/.exec(location.hash);
  return m ? (m[1] as Slot) : null;
};

/** Mounted once in App, on every screen. */
export function SuppSheet() {
  const [slot, setSlot] = useState<Slot | null>(fromHash);
  useEffect(() => {
    const onHash = () => { const s = fromHash(); if (s) setSlot(s); };
    const onOpen = (e: Event) => setSlot((e as CustomEvent<Slot>).detail);
    window.addEventListener("hashchange", onHash);
    window.addEventListener(SUPP_SHEET, onOpen);
    return () => { window.removeEventListener("hashchange", onHash); window.removeEventListener(SUPP_SHEET, onOpen); };
  }, []);
  if (!slot) return null;
  const close = () => { setSlot(null); if (fromHash()) history.replaceState(null, "", "#today"); };
  return <TookWhich key={slot} slot={slot} onClose={close} />;
}

function TookWhich({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const supplements = useStore((s) => s.supplements), entries = useStore((s) => s.entries);
  // the list as it was when the sheet opened: ticking from elsewhere meanwhile doesn't reshuffle it
  const [list] = useState(() => openInSlot(supplements, entries, slot, localDay(Date.now())));
  const [off, setOff] = useState<string[]>([]);
  const name = SLOTS.find((s) => s.id === slot)!.name;
  const took = list.filter((s) => !off.includes(s.id));
  const done = () => {
    const at = Date.now();
    const ids = took.map((s) => act.addEntry({ kind: "supp", at, suppId: s.id, status: "taken", slot }).id);
    if (ids.length) offerUndo(ids, ids.length === 1 ? `${took[0].name} taken` : `${ids.length} supplements taken · ${name.toLowerCase()}`);
    onClose();
  };
  return (
    <>
      <div className="sheet-bg" onClick={onClose} aria-hidden="true" />
      <section className="sheet tk" role="dialog" aria-modal="true" aria-label={`${name} stack: took which?`}>
        <header className="ss-head"><b>{name} stack</b><span>{list.length ? "Took which? Untick any you skipped." : "Nothing left to tick here."}</span>
          <button type="button" className="x" aria-label="Close" onClick={onClose}>✕</button></header>
        {list.length > 0 ? <>
          <div className="tk-list">
            {list.map((s) => {
              const on = !off.includes(s.id);
              return (
                <button type="button" key={s.id} className="tk-row" aria-pressed={on} onClick={() => setOff((o) => (on ? [...o, s.id] : o.filter((x) => x !== s.id)))}>
                  <i aria-hidden="true" /><b>{s.name}</b>{s.dose && <small>{s.dose}</small>}
                </button>
              );
            })}
          </div>
          <div className="tk-foot">
            <button type="button" className="pill-btn" onClick={onClose}>Not now</button>
            <button type="button" className="pill-btn pri" disabled={!took.length} onClick={done}>{took.length === list.length && list.length > 1 ? "Took all" : `Took ${took.length}`}</button>
          </div>
        </> : <div className="tk-foot"><span /><button type="button" className="pill-btn pri" onClick={onClose}>OK</button></div>}
      </section>
    </>
  );
}

/** On Today's For you, for half an hour after you log food: that slot's stack, one tap to the sheet. */
export function MealStackAsk({ now }: { now: number }) {
  const supplements = useStore((s) => s.supplements), entries = useStore((s) => s.entries);
  const slot = ateNow(entries, now);
  const open = slot ? openInSlot(supplements, entries, slot, localDay(now)) : [];
  if (!slot || !open.length) return null;
  return (
    <NeedRow k="mealstack" color="var(--supp)" title="Vitamins with this?" sub={`you just ate · ${open.map((s) => s.name).join(", ")}`}>
      <button type="button" className="pill-btn pri" onClick={() => openSuppSheet(slot)}>Tick them</button>
    </NeedRow>
  );
}
