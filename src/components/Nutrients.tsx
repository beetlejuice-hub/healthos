/**
 * What's in it (PLAN 234; canvas v1 "Food, deeper"). On Fuel: today's fibre and micronutrients — from food (labels and the
 * AI's estimates) and from the stack — against the usual reference, with how much of the day's food had the data; and the
 * ones low on most days of the last fortnight (lib/micros). Not a diagnosis: what the logs add up to.
 */

import { useMemo, useState } from "react";
import { askAi, useAiStatus } from "../lib/ai/client";
import { fillPatches, fillText, usualMissing } from "../lib/microfill";
import { dayNutrients, lowMost, NUTRIENTS } from "../lib/micros";
import { act, useStore } from "../lib/store";
import { addDays, localDay } from "../lib/time";

const fmt = (v: number, u: string) => (u === "g" ? (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) : Math.round(v)).toLocaleString("en-GB") + ` ${u}`;

export function Nutrients({ now }: { now: number }) {
  const entries = useStore((s) => s.entries), foods = useStore((s) => s.foods), supps = useStore((s) => s.supplements);
  const today = localDay(now);
  const start = (d: string) => new Date(`${d}T00:00:00`).getTime();
  const day = useMemo(() => dayNutrients(entries, foods, supps, start(today), start(addDays(today, 1))), [entries, foods, supps, today]);
  const low = useMemo(() => lowMost(Array.from({ length: 14 }, (_, k) => addDays(today, -1 - k)).map((d) => dayNutrients(entries, foods, supps, start(d), start(addDays(d, 1))))), [entries, foods, supps, today]);
  const ate = entries.some((e) => e.kind === "food" && localDay(e.at) === today);
  const cover = Math.max(...day.filter((d) => d.key !== "fiber").map((d) => d.cover), 0);
  return (
    <section className="p w12 nutrients" aria-label="What's in it" data-sec="intake">
      <h2>What's in it <span>fibre, minerals and vitamins today · food + your stack, against the usual reference</span></h2>
      {!ate ? <p className="note">Nothing eaten logged yet today.</p> : <>
        <ul className="nu-list">{day.map((d) => { const n = NUTRIENTS.find((x) => x.key === d.key)!; return (
          <li key={d.key} data-key={d.key} data-tone={d.cover === 0 && d.supp === 0 ? "none" : n.limit ? (d.pct > 100 ? "over" : "ok") : d.pct < 60 ? "low" : "ok"}>
            <span className="nu-name">{n.name}</span>
            <span className="nu-track" aria-hidden="true"><i className="nu-food" style={{ width: `${Math.min(100, (d.food / n.ref) * 66.7)}%` }} /><i className="nu-supp" style={{ left: `${Math.min(100, (d.food / n.ref) * 66.7)}%`, width: `${Math.max(0, Math.min(100 - (d.food / n.ref) * 66.7, (d.supp / n.ref) * 66.7))}%` }} /><em /></span>
            <span className="nu-pct">{d.cover === 0 && d.supp === 0 ? "—" : `${d.pct}%`}</span>
            <small>{d.cover === 0 && d.supp === 0 ? "no data in today's food" : `${fmt(d.total, n.unit)} of ${fmt(n.ref, n.unit)}${n.limit ? " (a limit)" : ""}${d.supp ? ` · ${fmt(d.supp, n.unit)} from your stack` : ""}`}</small>
          </li>); })}</ul>
        <p className="note">{cover < 100 ? `${cover}% of today's calories have this data (labels and AI estimates); the rest aren't counted, so a short bar can just be a gap in the data.` : "All of today's food has this data."} The white line is 100%.</p>
      </>}
      <FillUsual now={now} />
      {low.length > 0 && <p className="nu-low">Low most days: {low.map((l) => <b key={l.key}>{NUTRIENTS.find((n) => n.key === l.key)!.name.toLowerCase()} <small>({l.low} of {l.of})</small></b>)}</p>}
    </section>
  );
}

/** PLAN 236 ("3 can do the usual foods"): the foods eaten most that have no minerals or fibre yet, filled in by one AI call. */
function FillUsual({ now }: { now: number }) {
  const entries = useStore((s) => s.entries), foods = useStore((s) => s.foods), { on } = useAiStatus();
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<string | null>(null);
  const missing = useMemo(() => usualMissing(entries, foods, now), [entries, foods, now]);
  if (!missing.length) return msg ? <p className="note nu-fill-msg">{msg}</p> : null;
  const go = async () => {
    setBusy(true); setMsg(null);
    const list = missing.map((m) => m.food);
    const r = await askAi({ task: "describe", text: fillText(list) });
    if (!r.ok) { setMsg(r.message); setBusy(false); return; }
    const ps = fillPatches(list, r.answer.items);
    act.patchFoods(ps);
    setMsg(ps.length ? `Filled in ${ps.length} of your usual foods — AI estimates, typical values; a label you scan later wins.` : "The AI didn't give usable numbers this time — nothing changed.");
    setBusy(false);
  };
  return (
    <div className="nu-fill">
      <p className="note">{missing.length} food{missing.length === 1 ? "" : "s"} you eat often {missing.length === 1 ? "has" : "have"} no minerals or fibre yet: {missing.slice(0, 4).map((m) => m.food.name).join(", ")}{missing.length > 4 ? "…" : ""}</p>
      <button type="button" className="pill-btn" disabled={busy || on === false} onClick={() => void go()}>{busy ? "Filling in…" : on === false ? "Needs the AI on" : "Fill them in"}</button>
      {msg && <p className="note nu-fill-msg">{msg}</p>}
    </div>
  );
}
