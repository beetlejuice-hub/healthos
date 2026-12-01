/**
 * Questions from patterns, in For you (PLAN 236; lib/patternask). A run of low days and the one thing that was out of the
 * usual on each of them — "notice that?". The answer is kept (an "answer" entry the AI reads and the record of these
 * questions is scored on); yes puts it on the app's list to look into; "something else" asks what, and that becomes a
 * note. One question at a time, and never the same run twice.
 */

import { useMemo, useState } from "react";
import { addThreads } from "../lib/ai/said";
import { patternQuestion } from "../lib/patternask";
import { sessionsOf, minutesIn } from "../lib/phone";
import { usePhone } from "../lib/phone-client";
import { act, newId, useStore } from "../lib/store";
import { addDays, localDay } from "../lib/time";
import { useDayTable } from "./useDayTable";

export function PatternAsk({ now }: { now: number }) {
  const { rows, today } = useDayTable(now);
  const entries = useStore((s) => s.entries), phone = usePhone();
  const [said, setSaid] = useState<string | null>(null), [other, setOther] = useState<string | null>(null);
  const asked = useMemo(() => new Set(entries.filter((e) => e.kind === "answer" && e.key.startsWith("pattern:")).map((e) => (e as { key: string }).key)), [entries]);
  // phone minutes by day, only for days the Shortcut sent anything (a day with none may be the Shortcut off, not zero)
  const perDay = useMemo(() => {
    if (!phone.evs.length) return undefined;
    const ss = sessionsOf(phone.evs, now), out: Record<string, number> = {};
    const seen = new Set(phone.evs.map((e) => localDay(e.t)));
    for (let d = addDays(today, -60); d <= today; d = addDays(d, 1)) if (seen.has(d)) { const a = new Date(`${d}T00:00:00`).getTime(); out[d] = minutesIn(ss, a, a + 86_400_000, now); }
    return out;
  }, [phone.evs, now, today]);
  const q = useMemo(() => patternQuestion(rows, today, { phone: perDay, asked }), [rows, today, perDay, asked]);
  if (said) return <div className="card pattern-ask"><p className="note" aria-live="polite">{said}</p></div>;
  if (!q) return null;
  const answer = (a: "yes" | "no" | "other", text?: string) => {
    const at = Date.now();
    act.addEntry({ kind: "answer", at, key: q.key, question: `${q.lead} ${q.also} Notice that?`, answer: a === "other" ? `something else: ${text}` : a });
    if (a === "other" && text) act.addEntry({ kind: "notice", at, text: `${q.lead.replace(/\.$/, "")} — ${text}` });
    if (a !== "no") act.setAi((x) => ({ threads: addThreads(x.threads ?? [], [a === "yes" ? `${q.lead} ${q.also} He says they go together — what else those days share, and what's known` : `${q.lead} He says it was ${text} — look at that against these days`], at, () => newId().slice(0, 6)) }));
    setSaid(a === "yes" ? "Kept. The app looks into those days with that in mind." : a === "no" ? "Kept — not that. It won't ask about these days again." : "Kept as a note too — the AI reads it with those days.");
  };
  return (
    <div className="card pattern-ask" data-key={q.key}>
      <h3>Notice this? <span>a pattern in your days</span></h3>
      <p className="pa-lead">{q.lead}</p>
      <p className="pa-also">{q.also}</p>
      <p className="note">It only goes with it — could be the other way round, or something else behind both.</p>
      {other == null ? <div className="cu-btns">
        <button type="button" className="pill-btn pri" onClick={() => answer("yes")}>Yes, goes together</button>
        <button type="button" className="pill-btn" onClick={() => answer("no")}>Not that</button>
        <button type="button" className="pill-btn" onClick={() => setOther("")}>Something else…</button>
      </div> : <form className="row-add" onSubmit={(e) => { e.preventDefault(); if (other.trim()) answer("other", other.trim()); }}>
        <input autoFocus aria-label="What it was" placeholder="e.g. exams, bad news, ill" value={other} maxLength={200} onChange={(e) => setOther(e.target.value)} />
        <button type="submit" className="pill-btn pri" disabled={!other.trim()}>Save</button>
      </form>}
    </div>
  );
}
