/**
 * Today's two small rows under the dial (PLAN 243; owner, 2 Dec: "lets brink back the old small icons i think and for coffe
 * it should show how much mg is in me" · "the body watch should show more info, and do not just say usual, say the number too").
 * Icons: six round log buttons, a live number under each — the round one logs (or opens, for the stack and how you feel), the
 * number opens its card under the row. Body: last night's four numbers as numbers, each with your usual.
 */

import type { CSSProperties, ReactNode } from "react";
import { act, offerUndo, useStore } from "../lib/store";
import { go, openCard } from "../lib/nav";
import { localDay } from "../lib/time";
import { useBodyWatch } from "./useBodyWatch";
import { NIGHT } from "../lib/nightcheck";
import { leanOf, type WatchSignal } from "../lib/bodywatch";

const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");
const svg = (d: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
const ICON = {
  coffee: svg(<><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" /><path d="M8 3v3M12 3v3" /></>),
  food: svg(<><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" /><path d="M17 21V3c-2 1.5-3 4-3 7h3" /></>),
  drink: svg(<><path d="M6 3h12l-1.6 16.6A1.6 1.6 0 0 1 14.8 21H9.2a1.6 1.6 0 0 1-1.6-1.4z" /><path d="M6.6 9h10.8" /></>),
  stack: svg(<><rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-35 12 12)" /><path d="M9.6 8.6l4.8 6.8" /></>),
  feel: svg(<><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c1 1.2 2.1 1.8 3.5 1.8s2.5-.6 3.5-1.8" /><path d="M9 9.5h.01M15 9.5h.01" /></>),
  weigh: svg(<><rect x="3" y="4" width="18" height="16" rx="4" /><path d="M8.5 10a5 5 0 0 1 7 0" /><path d="M12 10l1.2-1.6" /></>),
};

export function Icons({ now, kcal, stack, cafNow, rising, cafBed, onPickUsual, opened, onTile }: {
  now: number; kcal: number; stack: { total: number; taken: number }; cafNow: number; rising: boolean; cafBed: number;
  onPickUsual: () => void; opened: string | null; onTile: (card: string) => void;
}) {
  const usual = useStore((s) => s.settings.usualDrink), entries = useStore((s) => s.entries);
  const day = localDay(now);
  const todays = entries.filter((e) => localDay(e.at) === day);
  const drinks = todays.filter((e) => e.kind === "drink" && !(e.caffeineMg ?? 0)).length;
  const lastFeel = todays.filter((e) => e.kind === "feel").at(-1);
  const feelV = lastFeel?.kind === "feel" ? lastFeel.mood ?? lastFeel.energy ?? null : null;
  const weight = todays.filter((e) => e.kind === "weight").at(-1);
  const coffee = () => {
    if (!usual) return onPickUsual();
    const e = act.addEntry({ kind: "drink", at: Date.now(), drinkId: usual.id, name: usual.name, ml: usual.ml, caffeineMg: usual.caffeineMg, alcoholG: usual.alcoholG, kcal: usual.kcal });
    offerUndo([e.id], `Logged ${usual.name} · ${usual.caffeineMg} mg`);
  };
  const one = (key: keyof typeof ICON, name: string, color: string, onLog: () => void, logAria: string, v: ReactNode, unit: string, card: string | null, numAria: string, onNum?: () => void) => (
    <div key={key} className="t2-ic" style={{ "--c": color } as CSSProperties}>
      <button type="button" className={`t2-pad-b p-${key}`} onClick={onLog} aria-label={logAria}><i>{ICON[key]}</i><b className="sr">{name}</b></button>
      <button type="button" className={card ? "t2-tile t2-icn" : "t2-icn"} data-card={card ?? undefined} aria-expanded={card ? opened === card : undefined} aria-label={numAria}
        onClick={card ? () => onTile(card) : onNum ?? onLog}><b>{v}</b><small>{unit}</small></button>
    </div>
  );
  return (
    <section className="t2-status t2-pad t2-icons" aria-label="Log in one tap">
      {one("coffee", "Coffee", "var(--caf)", coffee, usual ? `Log ${usual.name}, ${usual.caffeineMg} mg caffeine · ${cafNow} mg in you now` : "Coffee: choose your usual drink",
        <>{cafNow}{rising ? <span className="t2-up">↑</span> : null}</>, "mg in you", "caffeine", `Caffeine: ${cafNow} mg in you now, ${cafBed} at bedtime`)}
      {one("food", "Food", "var(--kcal)", () => go("log", "food"), `Log food · ${fmt(kcal)} kcal today`, fmt(kcal), "kcal", "fuel", `Food: ${fmt(kcal)} kcal today`)}
      {one("drink", "Drink", "var(--alc)", () => go("log", "drink"), `Log a drink · ${drinks} today`, drinks, drinks === 1 ? "drink" : "drinks", null, `${drinks} drinks today`)}
      {one("stack", "Stack", "var(--supp)", () => (stack.total ? openCard("stack") : go("log", "stack")), stack.total ? `Stack · ${stack.taken} of ${stack.total} taken` : "Stack: set it up",
        stack.total ? `${stack.taken}/${stack.total}` : "–", stack.total ? "taken" : "set up", stack.total ? "stack" : null, stack.total ? `Stack: ${stack.taken} of ${stack.total} taken` : "Stack: set it up")}
      {one("feel", "Feel", "var(--mood)", () => openCard("feel"), lastFeel ? "How you feel · check in again" : "How you feel: check in", feelV ?? "–", lastFeel ? "feel" : "check in", null, "How you feel")}
      {one("weigh", "Weigh", "var(--wt)", () => go("log", "body"), weight?.kind === "weight" ? `Weigh in · ${weight.kg} kg today` : "Weigh in: not yet today",
        weight?.kind === "weight" ? weight.kg : "–", weight ? "kg" : "not yet", null, weight?.kind === "weight" ? `${weight.kg} kg today` : "Weigh in")}
    </section>
  );
}

/** The number with its unit (owner, 2 Dec: "do not just say usual, say the number too"). */
const unitOf = (s: WatchSignal): [string, number] => (s.id === "rhr" ? ["bpm", 0] : s.id === "hrv" ? ["ms", 0] : [NIGHT[s.id].unit.trim(), NIGHT[s.id].dp]);
const n = (v: number, dp: number) => (dp ? v.toFixed(dp) : String(Math.round(v)));
const SHORT: Record<string, string> = { rhr: "resting HR", hrv: "HRV", skin: "skin", breath: "breathing", spo2: "oxygen" };

/** Last night's body as four numbers, each against your usual; off ones in red. On alert mornings the Body watch card shows instead. */
export function BodyNow({ now }: { now: number }) {
  const w = useBodyWatch(now);
  if (!w || w.alert || !w.signals.length) return null;
  const four = w.signals.filter((s) => s.id !== "spo2").slice(0, 4);
  return (
    <section className="card t2-body" aria-label="Your body last night">
      {four.map((s) => {
        const [u, dp] = unitOf(s);
        return (
          <div key={s.id} className="t2-bn" data-id={s.id} data-off={s.off || undefined} data-lean={leanOf(s)}>
            <b>{n(s.value, dp)}<small>{u}</small></b>
            <span>{SHORT[s.id] ?? s.name}</span>
            <em>{leanOf(s) !== "even" ? `${s.say} vs usual ${n(s.usual, dp)}` : `usual ${n(s.usual, dp)}`}</em>
          </div>
        );
      })}
    </section>
  );
}
