/**
 * Today: one ask at a time (owner, 28 Oct, review part 1: "one at a time", picked A on the canvas). Everything Today asks —
 * the stack when it's due, the morning read, a quick question, yesterday, cigarettes, the weigh-in, the two-week
 * check-in — comes in one card, in that order: the first that has something to ask is shown, the rest wait. A cycle you
 * step through both ways (owner, 28 Oct: "i should be able to cycle through it - rn i said skip to a couple items and they
 * disappeared"): Later (was Skip) moves on and it comes round again, ‹ goes back; only a read's "Done" puts it away, and
 * "Done today: morning read ›" brings it back. "2 of 5": where you are among what's still open.
 * Each ask is its own component and says for itself whether it has anything (it renders nothing when it hasn't): the
 * card reads which ones rendered, so no ask's rules are copied here.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export type Ask = { key: string; name: string; node: ReactNode; /** a read: "Got it" puts it away for today */ read?: boolean;
  /** a read that's had its time goes to "Done today" by itself (reform T3: the morning read at noon) */ away?: boolean;
  /** can't wait (a band that stopped, a workout left running): goes to the front whenever it's there */ urgent?: boolean;
  /** the small coloured tag over the card; from the key when not given */ tag?: Tag };
export type Tag = { label: string; color: string };

/** What each kind of card is, by its key (PLAN 248): one tag shape, a colour per kind. */
export function tagOf(a: Pick<Ask, "key" | "read" | "tag">): Tag {
  if (a.tag) return a.tag;
  const k = a.key, T = (label: string, color: string) => ({ label, color });
  if (k === "band") return T("Your band", "var(--hr)");
  if (k === "workout") return T("Workout running", "var(--gym)");
  if (k === "brief") return T("Now", "var(--gym)");
  if (k === "gap") return T("Gap to fill", "var(--caf)");
  if (k === "reminders") return T("Reminder", "var(--gym)");
  if (k === "rec:coffee") return T("Coffee cut-off", "var(--caf)");
  if (k.startsWith("rec:")) return T("Worth fitting in", "var(--ok)");
  if (k === "rest") return T("Rest day", "var(--ok)");
  if (k === "lastnight") return T("Last night", "var(--alc)");
  if (k === "tonight") return T("Tonight", "var(--alc)");
  if (k === "morning" || k === "readwait") return T("Morning read", "var(--kcal)");
  if (k === "night") return T("Your day, read back", "var(--kcal)");
  if (k === "week") return T("Your week", "var(--kcal)");
  if (k === "heart") return T("Your heart", "var(--hr)");
  if (/^(watch|watchdone|watchoffer|tip)\b/.test(k)) return T("Watching", "var(--mood)");
  if (/^(xpdid|experiment)\b/.test(k)) return T("Experiment", "var(--supp)");
  if (/^(due|stackcheck)\b/.test(k)) return T("Due", "var(--supp)");
  if (/^(suspect|pattern|settle)\b/.test(k)) return T("Noticed", "var(--mood)");
  return a.read ? T("To read", "var(--kcal)") : T("Question", "var(--gym)");
}

/** `away`: reads marked Done (a skip used to land here too; those are ignored now and come back). `kept`: reads that went
 * by themselves and were tapped back. `cur`: the ask on show. */
type Day = { day: string; seen: string[]; away: string[]; kept?: string[]; cur?: string; /** an urgent one you tapped Later on */ past?: string };
const KEY = "healthos.foryou";
const load = (day: string): Day => {
  try { const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Day | null; if (d?.day === day) return d; } catch { /* blocked storage: today only, in memory */ }
  return { day, seen: [], away: [] };
};
const save = (d: Day) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* blocked storage */ } };
/** An ask has something when its component drew something with words in it (a wrapper with nothing inside doesn't count). */
const drawn = (x: HTMLElement) => x.childElementCount > 0 && (x.textContent ?? "").trim().length > 0;

/** `onLeft`: how many still wait (Today's "More for today" says it). One that can't wait shows even while that's closed. */
export function ForYou({ asks, day, onLeft }: { asks: Ask[]; day: string; onLeft?: (n: number) => void }) {
  const [state, setState] = useState<Day>(() => load(day));
  const st = state.day === day ? state : { day, seen: [], away: [] };
  const box = useRef<HTMLDivElement>(null), dayRef = useRef(day);
  useLayoutEffect(() => { dayRef.current = day; }, [day]);
  // which asks have something right now (their component rendered), read from the page — re-read whenever any of them
  // changes on its own (answering a question re-renders just that question); everything ever here today is "seen", so
  // what's gone since was answered
  const [present, setPresent] = useState<string[]>([]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const read = () => {
      const ks = [...el.querySelectorAll<HTMLElement>(":scope > .fy-item")].filter(drawn).map((x) => x.dataset.key!);
      setPresent((p) => (p.join() === ks.join() ? p : ks));
      setState((prev) => {
        const base = prev.day === dayRef.current ? prev : { day: dayRef.current, seen: [], away: [] };
        const add = ks.filter((k) => !base.seen.includes(k));
        if (!add.length) return base === prev ? prev : base;
        const n = { ...base, seen: [...base.seen, ...add] }; save(n); return n;
      });
    };
    read();
    const mo = new MutationObserver(read); mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  const isRead = (k: string) => asks.some((a) => a.key === k && a.read);
  const gone = (k: string) => st.away.includes(k) || (asks.some((a) => a.key === k && a.away) && !(st.kept ?? []).includes(k));
  const left = present.filter((k) => !(isRead(k) && gone(k)));
  // the ask on show: one that can't wait; else the one you left it on; once that's answered, the one after it in Today's order
  const order = asks.map((a) => a.key), after = st.cur ? order.slice(order.indexOf(st.cur) + 1) : [];
  const urgent = asks.find((a) => a.urgent && left.includes(a.key) && a.key !== st.past)?.key;
  const cur = urgent ?? (st.cur && left.includes(st.cur) ? st.cur : (after.find((k) => left.includes(k)) ?? left[0]));
  const waiting = left.length;
  useEffect(() => { onLeft?.(waiting); }, [onLeft, waiting]);
  const i = Math.max(0, left.indexOf(cur)), many = left.length > 1;
  const ask = asks.find((a) => a.key === cur), next = many ? asks.find((a) => a.key === left[(i + 1) % left.length]) : undefined;
  const put = (n: Day) => { setState(n); save(n); };
  // Later on an urgent one moves on like any other: it stays in the cycle, just no longer pulled to the front
  const step = (d: 1 | -1) => put({ ...st, cur: left[(i + d + left.length) % left.length], past: asks.some((a) => a.key === cur && a.urgent) ? cur : st.past });
  const done = (k: string) => put({ ...st, away: [...st.away, k], cur: many ? left[(i + 1) % left.length] : undefined, seen: st.seen.includes(k) ? st.seen : [...st.seen, k] });
  const back = (k: string) => put({ ...st, away: st.away.filter((x) => x !== k), kept: [...(st.kept ?? []).filter((x) => x !== k), k], cur: k });
  const reads = asks.filter((a) => a.read && gone(a.key) && present.includes(a.key));
  // answered today: what was here and isn't any more (or a read put away) — the green dots, and "All caught up"
  const answered = st.seen.filter((k) => !left.includes(k) && order.includes(k)).length;
  const tag = ask ? tagOf(ask) : null;
  return (
    <section className="card fy" aria-label="For you" data-n={left.length} data-urgent={urgent ? "" : undefined} data-clear={!left.length || undefined} hidden={!left.length && !reads.length && !answered}>
      {cur ? <div className="fy-top">
        <span className="fy-k">For you <span>· {i + 1} of {left.length}</span></span>
        <span className="fy-dots" aria-hidden="true">{Array.from({ length: Math.min(answered, 4) }, (_, n) => <i key={`d${n}`} data-done />)}{left.slice(0, 8).map((k, n) => <i key={k} data-on={n === i || undefined} />)}</span>
      </div> : <div className="fy-clear" role="status"><i aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></i>
        <span><b>All caught up</b>{answered > 0 && <small>{answered} done today · new ones come here</small>}</span></div>}
      <div className="fy-deck" data-more={left.length > 2 ? 2 : left.length > 1 ? 1 : undefined} hidden={!cur}>
        {tag && <span key={`t${cur}`} className="fy-tag" style={{ "--c": tag.color } as CSSProperties}><i aria-hidden="true" />{tag.label}</span>}
        <div className="fy-items" ref={box}>
          {asks.map((a) => <div key={a.key} className="fy-item" data-key={a.key} data-current={a.key === cur || undefined}>{a.node}</div>)}
        </div>
        {cur && ask && <div className="fy-foot">
          {many ? <button type="button" className="fy-back" aria-label="Back to the one before" onClick={() => step(-1)}>‹</button> : <span />}
          <span className="fy-next">{next ? `next: ${next.name}` : "the only one"}</span>
          {many && <button type="button" className="fy-skip" onClick={() => step(1)}>Later</button>}
          {ask.read && <button type="button" className="fy-done" onClick={() => done(cur)}>Got it</button>}
        </div>}
      </div>
      {reads.length > 0 && <p className="fy-reads">Read today: {reads.map((a, i) => <span key={a.key}>{i ? " · " : ""}<button type="button" className="linkish" onClick={() => back(a.key)}>{a.name} ›</button></span>)}</p>}
    </section>
  );
}
