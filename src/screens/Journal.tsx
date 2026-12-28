/**
 * The journal (PLAN 239; owner, 2 Dec: "make it a small button or sum that opens a notes-like infinite big page where i
 * can just jot, note, every part of the day, ai reads it and analyzes from time to tme"). One long page: today at the
 * bottom, ready to type, the days before it above (more load as you scroll up). Saved as you type. Coming back after a
 * while puts the time in. At the top, what the AI noticed the last time it read it — it reads it again on its own when
 * there's enough new (at most every 12 h), or when asked.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { askAi, chatContext, useAiStatus } from "../lib/ai/client";
import { JOURNAL_ASK, journalChars, journalDay, journalDays, journalPages, journalWords, readDue, stampFor } from "../lib/journal";
import { act, getState, useStore } from "../lib/store";
import { addDays, dayLabel, localDay } from "../lib/time";
import { Md } from "../components/Md";
import { openAdd } from "../components/TaskAccess";
import { latestFeel } from "../lib/feel";

const NONE: { at: number; text: string; chars: number }[] = [];

/** The AI's read of the journal, now (as a chat call — through the Mac when it's answering, PLAN 236). */
export async function readJournal(): Promise<string | null> {
  const r = await askAi({ task: "chat", messages: [{ role: "user", text: JOURNAL_ASK }], context: chatContext() });
  if (!r.ok) return r.message;
  const text = (r.answer.reply ?? "").trim();
  if (!text) return "The AI had nothing to say this time.";
  const chars = journalChars(getState().entries);
  act.setAi((a) => ({ journalReads: [...(a.journalReads ?? []), { at: Date.now(), text, chars }].slice(-20) }));
  return null;
}

/** Read on its own now and then (Today and the journal call this). */
export function useJournalReader(now: number): void {
  const entries = useStore((s) => s.entries), reads = useStore((s) => s.ai.journalReads ?? NONE), { on } = useAiStatus();
  const due = useMemo(() => readDue(entries, reads.at(-1), now), [entries, reads, now]);
  const busy = useRef(false);
  useEffect(() => {
    if (!due || !on || busy.current || document.visibilityState !== "visible") return;
    busy.current = true;
    void readJournal().finally(() => { busy.current = false; });
  }, [due, on]);
}

export function Journal() {
  const now = Date.now(), today = localDay(now);
  const entries = useStore((s) => s.entries), reads = useStore((s) => s.ai.journalReads ?? NONE), { on } = useAiStatus();
  const days = useMemo(() => journalDays(entries).filter((d) => d.day < today && d.text.trim()), [entries, today]);
  const [shown, setShown] = useState(7), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  useJournalReader(now);
  // older days as you scroll up
  useEffect(() => {
    const el = top.current; if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setShown((n) => Math.min(n + 7, days.length)); });
    io.observe(el); return () => io.disconnect();
  }, [days.length]);
  // today's page to the top, below the header that stays put (scrolling to the very end hid its first line behind it)
  const past = useRef(days.length > 0);
  useLayoutEffect(() => { if (past.current) document.querySelector(".jr-day[data-today]")?.scrollIntoView({ block: "start" }); }, []);
  const last = reads.at(-1);
  return (
    <div className="calm journal">
      <div ref={top} className="jr-top" aria-hidden="true" />
      {shown < days.length && <p className="jr-more">Scroll up for older days</p>}
      {days.slice(-shown).map((d) => <Day key={d.id} day={d.day} today={today} />)}
      <Day day={today} today={today} />
      <section className="jr-ai" aria-label="What the AI noticed">
        <div className="jr-ai-top"><b>What the AI noticed</b>{last && <small>{dayLabel(last.at)}</small>}</div>
        {last ? <div className="jr-ai-text"><Md text={last.text} /></div> : <p className="note">Write a few lines through the day — it reads the journal now and then, next to your sleep, food, phone and check-ins, and says what it notices.</p>}
        <div className="jr-ai-btns">
          <button type="button" className="linkish" disabled={busy || on === false} onClick={async () => { setBusy(true); setErr(await readJournal()); setBusy(false); }}>{busy ? "Reading…" : on === false ? "The AI is off" : "Read it now"}</button>
        </div>
        {err && <p className="err">{err}</p>}
      </section>
    </div>
  );
}

const NO_ASK = "healthos.ui.journalNoAsk";
/** One question a day, only over an empty page; × puts it away until tomorrow. */
const ASKS = ["What went better than you expected?", "What took the most out of you today?", "What do you want to remember from today?", "What are you putting off, and why?", "Who or what made today easier?", "What would make tomorrow a good day?", "What did your body tell you today?"];

function Day({ day, today }: { day: string; today: string }) {
  const entries = useStore((s) => s.entries), entry = useMemo(() => journalDay(entries, day), [entries, day]);
  // the stored pages whose words are in the box: saving writes over these and no others (another device may have added one)
  const mine = useRef<string[]>(journalPages(entries, day).map((p) => p.id));
  const [text, setText] = useState(entry?.text ?? ""), ref = useRef<HTMLTextAreaElement>(null), saveT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isToday = day === today;
  // grow with the words: one long page, no inner scrolling
  useLayoutEffect(() => { const el = ref.current; if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } }, [text]);
  useEffect(() => { if (entry && entry.text !== text && document.activeElement !== ref.current && !saveT.current) { mine.current = journalPages(getState().entries, day).map((p) => p.id); setText(entry.text); } }, [entry?.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState<"" | "saving" | "saved">("");
  // the words not stored yet, so leaving the page (or the app) a moment after typing keeps them
  const left = useRef<string | null>(null);
  const store = () => {
      if (saveT.current) clearTimeout(saveT.current);
      saveT.current = null;
      const t = left.current; if (t == null) return;
      left.current = null;
      const at = Date.now(), [page, ...rest] = journalPages(getState().entries, day).filter((p) => mine.current.includes(p.id));
      if (page) { act.updateEntry(page.id, { text: t, edited: at } as never); rest.forEach((p) => act.removeEntry(p.id)); mine.current = [page.id]; }
      else if (t.trim()) mine.current = [act.addEntry({ kind: "journal", at, day, text: t, edited: at }).id];
      setState("saved");
  };
  const save = (t: string) => {
    left.current = t; setState("saving");
    if (saveT.current) clearTimeout(saveT.current);
    saveT.current = setTimeout(store, 600);
  };
  const flush = useRef(store); useEffect(() => { flush.current = store; });
  useEffect(() => {
    const go = () => flush.current(), hide = () => { if (document.visibilityState === "hidden") go(); };
    window.addEventListener("pagehide", go); document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("pagehide", go); document.removeEventListener("visibilitychange", hide); go(); };
  }, []);
  const words = journalWords(text), feel = useMemo(() => (isToday ? latestFeel(entries) : null), [entries, isToday]);
  const mood = feel && localDay(feel.at) === day && feel.mood != null ? feel.mood : null;
  const [ask, setAsk] = useState(() => isToday && localStorage.getItem(NO_ASK) !== day);
  // the time goes in when writing starts again after a pause (or the day's first words)
  const onFocus = () => {
    if (!isToday) return;
    const add = stampFor(text, entry?.edited, Date.now());
    // into the box at once, so the first keys typed land after it
    if (add) { const t = text + add, el = ref.current; if (el) { el.value = t; el.setSelectionRange(t.length, t.length); } setText(t); save(t); }
  };
  return (
    <section className="jr-day" data-today={isToday || undefined} aria-label={isToday ? "Today's page" : dayLabel(new Date(`${day}T12:00:00`).getTime())}>
      <h2>{isToday ? "Today" : dayLabel(new Date(`${day}T12:00:00`).getTime())}{day === addDays(today, -1) ? " · yesterday" : ""}</h2>
      {isToday && <div className="jr-tags">
        <button type="button" data-set={mood != null || undefined} onClick={() => openAdd("mood")}>{mood != null ? `Mood ${mood} / 10` : "Add your mood"}</button>
        <span role="status">{[words ? `${words} word${words === 1 ? "" : "s"}` : "", state === "saving" ? "Saving…" : state === "saved" || words ? "Saved" : ""].filter(Boolean).join(" · ")}</span>
      </div>}
      {ask && words === 0 && <div className="jr-ask"><button type="button" onClick={() => ref.current?.focus()}>{ASKS[new Date(`${day}T12:00:00`).getDate() % ASKS.length]}</button>
        <button type="button" aria-label="No question today" onClick={() => { localStorage.setItem(NO_ASK, day); setAsk(false); }}>×</button></div>}
      <textarea ref={ref} value={text} rows={isToday ? 8 : 2} placeholder={isToday ? "Jot anything — how it's going, what happened, what's on your mind…" : ""} aria-label={isToday ? "Today's journal" : `Journal, ${day}`}
        onFocus={onFocus} onBlur={store} onChange={(e) => { setText(e.target.value); save(e.target.value); }} />
    </section>
  );
}
