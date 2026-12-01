/**
 * Day — the new first screen (PLAN 231 phase 1; owner, 1 Dec: "make this 100x better, keep it so it wont get distracting but
 * still all the info i need comes through" + "can we add tempo in here? like so i can just use one app … day planning and
 * very easily logging what i do … app knows context of what i am doing, and it can add it to how i feel, bpm, etc.").
 * Canvas v2, screens A–C. The calm rules:
 *   one thing in the middle (now) · one attention slot · colour only means something · a fine number stays small ·
 *   zero-tap context, one tap when a block ends.
 * Top to bottom: the day's few numbers, small; NOW (the running block — Done / Switch — or the planned one — Start — or
 * "What are you doing?"); the one thing that needs him, or a line saying nothing does; the day as one line, each block with
 * its heart rate, what was had in it and how he felt after; the rest of Today one tap away.
 */

import { useEffect, useMemo, useState } from "react";
import { useBand } from "../lib/band-client";
import { caffeineInBlood } from "../lib/caffeine";
import { ASK_WORDS, contextOf, dayBlocks, doingChoices, pendingCheck, type Block } from "../lib/dayline";
import { addSpotted, finishNow, logDoing, startBlock } from "../lib/dayactions";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { caffeineDoses } from "../lib/insights";
import { add, macrosOf, ZERO } from "../lib/nutrition";
import { act, useStore } from "../lib/store";
import { useTempoDay } from "../lib/tempo-client";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { localDay } from "../lib/time";
import { useStackCount } from "../components/TodayParts";
import { driftOf, minutesIn, sessionsOf, usualOf, type Drift, type PhoneSession } from "../lib/phone";
import { phoneQuiet, sendPhonePack, usePhone } from "../lib/phone-client";
import { helpsFor, notesOf } from "../lib/notes";
import { addDays } from "../lib/time";

const SKIP_KEY = "healthos.day.skipped";
const MIN = 60_000;

function useClock(ms = 30_000) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
  return Date.now();
}

const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function Day() {
  const now = useClock(), day = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay(), band = useBand().data;
  const entries = useStore((s) => s.entries), settings = useStore((s) => s.settings), goals = useStore((s) => s.goals);
  const stack = useStackCount(now);
  const [sheet, setSheet] = useState(false), [open, setOpen] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(SKIP_KEY) ?? "[]") as string[]; } catch { return []; } });
  const blocks = useMemo(() => dayBlocks(t.items, entries, day, now), [t.items, entries, day, now]);
  const tn = useMemo(() => tempoNow(t.items, nowMin, now), [t.items, nowMin, now]);
  const running = blocks.find((b) => b.state === "running");
  const runningTempo = running?.tempoId ? t.items.find((i) => i.id === running.tempoId) : undefined;
  const due = !running && tn.now?.how === "due" ? tn.now : null;
  const pending = pendingCheck(blocks, entries, now, skipped);
  const hr = band?.hr ?? [];
  // the phone (PLAN 232): sessions from the Shortcut, today's minutes against his line, drift now
  const ph = usePhone();
  const phone = useMemo(() => (ph.key ? sessionsOf(ph.evs, now) : null), [ph.key, ph.evs, now]);
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const { usual, line } = useMemo(() => (phone ? usualOf(phone, Array.from({ length: 14 }, (_, k) => new Date(`${addDays(day, -1 - k)}T00:00:00`).getTime()), now) : { usual: null, line: 120 }), [phone, day, now]);
  const phoneToday = phone ? minutesIn(phone, dayStart, now, now) : null;
  const drift = phone ? driftOf(phone, now, { dayStart, line, quietUntil: ph.quiet }) : null;
  // blocks the band spotted that aren't on the day (idea 6)
  const workouts = useStore((st) => st.workouts);
  const rhr = band?.rhr?.[day] ?? band?.rhr?.[addDays(day, -1)] ?? null;
  const spots = useMemo(() => (band ? spotBlocks({ steps: band.steps ?? [], hr: band.hr ?? [], rhr, taken: blocks, workouts, from: dayStart, now, dismissed: skipped }) : []), [band, rhr, blocks, workouts, dayStart, now, skipped]);
  const helps = useMemo(() => helpsFor(["phone", "drift", "head", "focus"], notesOf(entries), 4), [entries]);
  useEffect(() => { if (ph.key) void sendPhonePack({ helps: helps.map((h) => h.text), line, block: running?.title ?? null }); }, [ph.key, helps, line, running?.title]);
  const liveBpm = (() => { const last = hr[hr.length - 1]; return last && now - last[0] < 15 * MIN ? Math.round(last[1]) : null; })();

  // the few numbers, small
  const todays = entries.filter((e) => localDay(e.at) === day);
  const kcal = Math.round(todays.reduce((a, e) => { const m = macrosOf(e); return m ? add(a, m) : a; }, ZERO).kcal);
  const caf = Math.round(caffeineInBlood(caffeineDoses(entries), now, settings.halfLifeMin));

  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); setSheet(false); };
  const skip = (id: string) => { const s = [...skipped, id].slice(-40); setSkipped(s); try { localStorage.setItem(SKIP_KEY, JSON.stringify(s)); } catch { /* private */ } };

  return (
    <div className="calm day-v2">
      <div className="dv-head">
        <span>{new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {clockOf(now)}</span>
        <a href="#settings">Settings</a>
      </div>
      <div className="dv-quiet" aria-label="Today in numbers">
        <a href="#today">Eaten <b>{kcal.toLocaleString("en-GB")}</b><small> / {goals.kcal.toLocaleString("en-GB")}</small></a>
        <a href="#today">Caffeine <b>{caf}</b><small> mg</small></a>
        <a href="#today">Stack <b>{stack.taken}</b><small> / {stack.total}</small></a>
        {phoneToday != null && <span className={phoneToday > line ? "dv-over" : ""} title={usual != null ? `your usual: ${usual} min a day` : "your line: 2 h until there's a usual"}>Phone <b>{hmm(phoneToday)}</b></span>}
        {liveBpm != null && <span>♥ <b>{liveBpm}</b></span>}
      </div>

      {/* the center: now */}
      <section className="dv-now" aria-label="Now">
        {running ? <>
          <div className="dv-now-top"><span className="dv-lab dv-on">Now · {dur(Math.round((now - running.from) / MIN))} in</span>{runningTempo && <span>{hm(runningTempo.start ?? nowMin)} – {hm((runningTempo.start ?? nowMin) + runningTempo.dur)}</span>}</div>
          <h1>{running.title}</h1>
          {runningTempo && <div className="dv-prog"><span style={{ width: `${Math.min(100, ((now - running.from) / MIN / runningTempo.dur) * 100)}%` }} /></div>}
          <div className="dv-btns">
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Switch</button>
          </div>
        </> : due ? <>
          <div className="dv-now-top"><span className="dv-lab">Planned now · not started</span><span>{hm(due.start!)} – {hm(due.start! + due.dur)}</span></div>
          <h1>{due.title}</h1>
          <div className="dv-btns">
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => startBlock(due))}>Start</button>
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Something else</button>
          </div>
        </> : <>
          <span className="dv-lab">Now</span>
          <h1>What are you doing?</h1>
          {!sheet && <button type="button" className="pill-btn hi" onClick={() => setSheet(true)}>Tap what's happening</button>}
        </>}
        {sheet && <DoingSheet entries={entries} onPick={(w, c) => void run(() => logDoing(w, c, t.items))} plannedNow={due?.title ?? tn.next?.title} />}
        {err && <p className="err">{err}</p>}
      </section>

      {/* the one attention slot: drifting first, then the block that just ended */}
      {drift ? <DriftCard d={drift} block={running?.title} helps={helps.map((h) => h.text)} onReset={() => { void phoneQuiet(Date.now() + 30 * MIN); void run(() => logDoing("Reset", "rest", t.items)); }} onQuiet={(m) => void phoneQuiet(Date.now() + m * MIN)} />
        : pending ? <BlockAsk key={pending.block.id} block={pending.block} ask={pending.ask} ctx={contextOf(pending.block, hr, entries, now, phone)} onSkip={() => skip(pending.block.id)} />
        : spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onNo={() => skip(spots[0].id)} />
        : t.status === "off" ? <p className="dv-calm">Your plan lives in Tempo — <a href="#settings">connect it</a> and the day fills in here. Now doing works without it.</p>
        : <p className="dv-calm">Nothing needs you.{tn.next ? <> Next: <b>{tn.next.title}</b> {hm(tn.next.start!)}, in {dur(tn.next.inMin)}.</> : ""}</p>}

      {/* the day, one line */}
      {blocks.length > 0 && <section className="dv-line" aria-label="The day">
        <span className="dv-lab">The day</span>
        <ol>{blocks.map((b) => <LineRow key={b.id} b={b} now={now} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} hr={hr} entries={entries} phone={phone} />)}</ol>
      </section>}

      <a className="dv-more" href="#today">Food, stack, check-in and the reads — Today's full page ›</a>
    </div>
  );
}

function DoingSheet({ entries, onPick, plannedNow }: { entries: Parameters<typeof doingChoices>[0]; onPick: (what: string, cat: string) => void; plannedNow?: string }) {
  const [own, setOwn] = useState("");
  const choices = doingChoices(entries);
  const list = plannedNow && !choices.some((c) => c.what.toLowerCase() === plannedNow.toLowerCase()) ? [{ what: plannedNow, cat: "work" }, ...choices.slice(0, 11)] : choices;
  return (
    <div className="dv-sheet">
      <div className="dv-grid" role="group" aria-label="What are you doing">
        {list.map((c) => <button key={c.what} type="button" onClick={() => onPick(c.what, c.cat)}>{c.what}</button>)}
      </div>
      <form className="row-add" onSubmit={(e) => { e.preventDefault(); if (own.trim()) onPick(own.trim(), "rest"); }}>
        <input value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Your own: sauna, gaming…" aria-label="Doing, in your words" maxLength={60} />
        <button type="submit" className="pill-btn" disabled={!own.trim()}>Start</button>
      </form>
    </div>
  );
}

/** A block just ended: one tap, the rest is already known (idea 3). */
function BlockAsk({ block, ask, ctx, onSkip }: { block: Block; ask: keyof typeof ASK_WORDS; ctx: ReturnType<typeof contextOf>; onSkip: () => void }) {
  const w = ASK_WORDS[ask];
  const save = (v: number) => act.addEntry({ kind: "feel", at: Date.now(), [ask]: v, doing: [block.title] });
  return (
    <section className="dv-ask" aria-label="How was it">
      <div className="dv-ask-top"><span><b>{block.title}</b> ended {clockOf(block.to!)} · {w.q}</span><button type="button" className="linkish" onClick={onSkip}>Skip</button></div>
      <div className="dv-faces">{w.scale.map(([v, word]) => <button key={v} type="button" onClick={() => save(v)}><b>{v}</b>{word}</button>)}</div>
      <small>{[ctx.bpm != null ? `♥ ${ctx.bpm} avg` : null, `${dur(Math.round((block.to! - block.from) / MIN))}`, ctx.caffeineMg ? `${ctx.caffeineMg} mg caffeine in it` : null].filter(Boolean).join(" · ")} — saved with your answer</small>
    </section>
  );
}

function LineRow({ b, now, open, onToggle, hr, entries, phone }: { b: Block; now: number; open: boolean; onToggle: () => void; hr: Parameters<typeof contextOf>[1]; entries: Parameters<typeof contextOf>[2]; phone: PhoneSession[] | null }) {
  const ctx = b.state === "plan" || b.state === "skipped" ? null : contextOf(b, hr, entries, now, phone);
  const chips = ctx ? [ctx.bpm != null ? `♥ ${ctx.bpm}` : null, ctx.phoneMin ? `phone ${ctx.phoneMin} min` : null, ctx.feel ? `${ctx.feel.k} ${ctx.feel.v} after` : null, ctx.kcal ? `${ctx.kcal} kcal` : null, ctx.caffeineMg ? `${ctx.caffeineMg} mg` : null, b.unplanned ? "not planned" : null].filter(Boolean) : [];
  const len = b.to != null ? dur(Math.round((b.to - b.from) / MIN)) : "now";
  const line = ctx && ctx.hr.length >= 3 ? (() => {
    const lo = Math.min(...ctx.hr.map((p) => p.v)) - 3, hi = Math.max(...ctx.hr.map((p) => p.v)) + 3, t0 = ctx.hr[0].t, t1 = ctx.hr[ctx.hr.length - 1].t || t0 + 1;
    return ctx.hr.map((p) => `${(((p.t - t0) / Math.max(1, t1 - t0)) * 280).toFixed(1)},${(38 - ((p.v - lo) / Math.max(1, hi - lo)) * 36).toFixed(1)}`).join(" ");
  })() : null;
  return (
    <li className="dv-row" data-state={b.state} data-cat={b.cat}>
      <span className="dv-time">{clockOf(b.from)}</span>
      <span className="dv-rail" aria-hidden="true" />
      <button type="button" className="dv-blk" onClick={onToggle} aria-expanded={open} disabled={!ctx}>
        <span className="dv-blk-top"><span className="dv-title">{b.title}</span><span className="dv-len">{len}</span></span>
        {chips.length > 0 && <span className="dv-chips">{chips.map((c) => <span key={c}>{c}</span>)}</span>}
        {open && ctx && <span className="dv-open">
          {line ? <svg viewBox="0 0 280 40" role="img" aria-label={`Heart rate during ${b.title}`}><polyline points={line} fill="none" stroke="var(--hr)" strokeWidth="1.6" /></svg> : <small>No heart rate from the band for this one.</small>}
          <small>{clockOf(b.from)}–{b.to ? clockOf(b.to) : "now"}{ctx.bpm != null ? ` · average ${ctx.bpm} bpm over ${ctx.hrMin} min` : ""}{ctx.feel ? ` · ${ctx.feel.k} ${ctx.feel.v} after` : ""}</small>
        </span>}
      </button>
    </li>
  );
}

/** Drifting (idea 7): what it saw, his own words, and three ways out — none of them a scolding. */
function DriftCard({ d, block, helps, onReset, onQuiet }: { d: Drift; block?: string; helps: string[]; onReset: () => void; onQuiet: (min: number) => void }) {
  const what = d.kind === "long" ? `${d.min} min on ${d.app}${block ? `, inside ${block}` : ""}` : d.kind === "often" ? `${d.opens} opens in 15 min${block ? `, inside ${block}` : ""}` : `${hmm(d.min)} on the phone today — past your ${hmm(d.line)}`;
  return (
    <section className="dv-drift" aria-label="Drifting">
      <b>{what}</b>
      {helps.length > 0 ? <ul>{helps.slice(0, 2).map((h) => <li key={h}>“{h}”</li>)}</ul> : <p>Write what resets you in Notes ("a walk clears my head") and it'll show here.</p>}
      <div className="dv-btns">
        <button type="button" className="pill-btn hi" onClick={onReset}>Reset, 10 min</button>
        <button type="button" className="pill-btn" onClick={() => onQuiet(45)}>On purpose</button>
        <button type="button" className="pill-btn" onClick={() => onQuiet(30)}>Not now</button>
      </div>
    </section>
  );
}

/** A block the band spotted (idea 6): one tap adds it, one tap waves it off. */
function SpotCard({ s, onAdd, onNo }: { s: Spot; onAdd: () => void; onNo: () => void }) {
  return (
    <section className="dv-ask dv-spot" aria-label="Spotted">
      <div className="dv-ask-top"><span>Looks like a <b>{SPOT_NAME[s.kind].toLowerCase()}</b>, {clockOf(s.from)}–{clockOf(s.to)}</span></div>
      <small>{[s.steps ? `${s.steps.toLocaleString("en-GB")} steps` : null, s.bpm != null ? `♥ ${s.bpm} avg` : null, "from your band"].filter(Boolean).join(" · ")}</small>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onAdd}>Add it</button><button type="button" className="pill-btn" onClick={onNo}>No</button></div>
    </section>
  );
}
