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
import { ASK_WORDS, catOf, contextOf, dayBlocks, doingChoices, nextFree, pendingCheck, type Block } from "../lib/dayline";
import { addSpotted, finishNow, logDoing, startBlock } from "../lib/dayactions";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { caffeineDoses } from "../lib/insights";
import { add, macrosOf, ZERO } from "../lib/nutrition";
import { act, useStore } from "../lib/store";
import { tempoDelete, tempoMove, tempoPlan, tempoSkip, useTempoDay } from "../lib/tempo-client";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { localDay } from "../lib/time";
import { Pad, UsualPicker, useStackCount } from "../components/TodayParts";
import { HowNow } from "../components/HowNow";
import { Stack } from "./Today";
import { FromClaude } from "../components/FromClaude";
import { colorOf, DIAL, dialArcs, pointAt, type Arc } from "../lib/dial";
import { flowOf } from "../lib/flow";
import { hrvStatus } from "../lib/strain";
import { driftOf, minutesIn, sessionsOf, usualOf, type Drift, type PhoneSession } from "../lib/phone";
import { phoneQuiet, sendPhonePack, setPhoneFocus, usePhone } from "../lib/phone-client";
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

  // the dial (PLAN 233: A + C): the plan outside, the day inside, now as the hand; tap an arc to see what it was
  const sleepToday = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 12 * 3600_000 && x.start < now);
  const arcs = useMemo(() => dialArcs({ blocks, phone, sleep: sleepToday.map((x) => ({ start: x.start, end: x.end })), dayStart, now }), [blocks, phone, sleepToday.length, dayStart, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const selBlock = sel ? blocks.find((b) => b.id === sel) ?? null : null;
  const selArc = sel && !selBlock ? arcs.find((x) => x.id === sel) ?? null : null;
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } void setPhoneFocus(id && runningTempo ? Date.now() + Math.max(5, (runningTempo.start ?? nowMin) + runningTempo.dur - nowMin) * MIN : id ? Date.now() + 60 * MIN : null); };
  useEffect(() => { if (focus && (!running || running.id !== focus)) setFocusOn(null); }, [focus, running?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const planEnd = runningTempo ? (runningTempo.start ?? nowMin) + runningTempo.dur : null;
  const leftMin = planEnd != null ? Math.max(0, planEnd - nowMin) : null;
  const inMin = running ? Math.round((now - running.from) / MIN) : 0;
  const runPhone = running && phone ? minutesIn(phone, running.from, now, now) : null;
  const [panel, setPanel] = useState<"stack" | "feel" | "usual" | null>(null), [planning, setPlanning] = useState(false);

  if (focus && running) return <FocusView title={running.title} leftMin={leftMin} inMin={inMin} total={runningTempo?.dur ?? null} bpm={liveBpm} phoneIn={runPhone} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(runningTempo)); }} />;

  return (
    <div className="calm day-v2">
      <div className="dv-head">
        <span>{new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {clockOf(now)}</span>
        <a href="#settings">Settings</a>
      </div>

      {/* the center: now, inside the day's clock */}
      <section className="dv-now" aria-label="Now">
        <div className="dv-dial">
          <Dial arcs={arcs} nowMin={(now - dayStart) / MIN} sel={sel} onSel={(id) => setSel(sel === id ? null : id)} />
          <div className="dv-dial-in">
            {selBlock ? <button type="button" className="dv-sel" onClick={() => setSel(null)}>
              <span className="dv-lab">{clockOf(selBlock.from)}{selBlock.to ? `–${clockOf(selBlock.to)}` : " – now"}</span>
              <b>{selBlock.title}</b>
              <small>{selContext(selBlock, hr, entries, now, phone)}</small>
            </button>
            : selArc ? <button type="button" className="dv-sel" onClick={() => setSel(null)}><span className="dv-lab">{selArc.kind === "phone" ? "Phone" : selArc.title}</span><b>{selArc.kind === "phone" ? selArc.title : selArc.title}</b><small>tap to close</small></button>
            : running ? <>
              <span className="dv-lab dv-on">Now · {dur(inMin)} in</span>
              <h1>{running.title}</h1>
              <b className="dv-left">{leftMin != null ? hmm(leftMin) : hmm(inMin)}</b>
              <small>{leftMin != null ? `left · till ${hm(planEnd!)}` : "so far"}{liveBpm != null ? ` · ♥ ${liveBpm}` : ""}{runPhone != null ? ` · phone ${runPhone}` : ""}</small>
            </> : due ? <>
              <span className="dv-lab">Planned now</span>
              <h1>{due.title}</h1>
              <small>{hm(due.start!)} – {hm(due.start! + due.dur)} · not started</small>
            </> : <>
              <span className="dv-lab">Now</span>
              <h1>What are you doing?</h1>
              {tn.next && <small>next: {tn.next.title} {hm(tn.next.start!)}</small>}
            </>}
          </div>
        </div>
        <div className="dv-btns">
          {running ? <>
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Switch</button>
            <button type="button" className="pill-btn dv-focus-btn" aria-label="Focus mode" onClick={() => setFocusOn(running.id)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg></button>
          </> : due ? <>
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => startBlock(due))}>Start</button>
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Something else</button>
          </> : !sheet && <button type="button" className="pill-btn hi" onClick={() => setSheet(true)}>Tap what's happening</button>}
        </div>
        {sheet && <DoingSheet entries={entries} onPick={(w, c) => void run(() => logDoing(w, c, t.items))} plannedNow={due?.title ?? tn.next?.title} />}
        {err && <p className="err">{err}</p>}
      </section>

      {/* the one attention slot: drifting first, then the block that just ended, then a block the band spotted */}
      {drift ? <DriftCard d={drift} block={running?.title} helps={helps.map((h) => h.text)} onReset={() => { void phoneQuiet(Date.now() + 30 * MIN); void run(() => logDoing("Reset", "rest", t.items)); }} onQuiet={(m) => void phoneQuiet(Date.now() + m * MIN)} />
        : pending ? <BlockAsk key={pending.block.id} block={pending.block} ask={pending.ask} ctx={contextOf(pending.block, hr, entries, now, phone)} onSkip={() => skip(pending.block.id)} />
        : spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onNo={() => skip(spots[0].id)} />
        : t.status === "off" ? <p className="dv-calm">Your plan lives in Tempo — <a href="#settings">connect it</a> and the day fills in here. Now doing works without it.</p>
        : <p className="dv-calm">Nothing needs you.{tn.next ? <> Next: <b>{tn.next.title}</b> {hm(tn.next.start!)}, in {dur(tn.next.inMin)}.</> : ""}</p>}

      {/* the four numbers that matter, each one tap from its detail */}
      <Tiles blocks={blocks} tn={tn} band={band} day={day} dayStart={dayStart} now={now} liveBpm={liveBpm} phoneToday={phoneToday} line={line} usual={usual} kcal={kcal} kcalGoal={goals.kcal} caf={caf} />

      {/* what Claude wrote on his plan (PLAN 234) */}
      <FromClaude now={now} />

      {/* logging, one tap (Today's pad) */}
      <Pad now={now} stack={stack} onPickUsual={() => setPanel("usual")} onOpen={(id) => setPanel(panel === id ? null : (id as "stack" | "feel"))} />
      {panel === "usual" && <UsualPicker onDone={() => setPanel(null)} />}
      {panel === "stack" && <Stack now={now} onClose={() => setPanel(null)} />}
      {panel === "feel" && <HowNow now={now} always />}

      {/* the day, one line — and the plan, edited here (Tempo inside) */}
      <section className="dv-line" aria-label="The day">
        <div className="dv-line-head"><span className="dv-lab">The day</span>
          {t.status === "ok" || t.status === "error" ? <button type="button" className="pill-btn" aria-expanded={planning} onClick={() => setPlanning(!planning)}>+ Plan</button> : <a href="#settings" className="dv-line-connect">connect Tempo to plan</a>}</div>
        {planning && <PlanForm start={nextFree(blocks, dayStart, now)} onClose={() => setPlanning(false)} onAdd={(title, m, l) => void run(async () => { try { await tempoPlan(title, catOf(title), m, l, day); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}
        {blocks.length > 0 && <ol>{blocks.map((b) => {
          const item = b.tempoId ? t.items.find((i) => i.id === b.tempoId) : undefined;
          const tryIt = (f: () => Promise<unknown>) => void run(async () => { try { await f(); setOpen(null); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } });
          const plan = item && b.state === "plan" ? { start: () => void run(() => startBlock(item)), move: (m: number) => tryIt(() => tempoMove(item.id, m)), skip: () => tryIt(() => tempoSkip(item.id)), del: () => tryIt(() => tempoDelete(item.id)) } : undefined;
          return <LineRow key={b.id} b={b} now={now} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} hr={hr} entries={entries} phone={phone} plan={plan} />;
        })}</ol>}
      </section>

      <a className="dv-more" href="#today">The reads, the brief and everything else — Today's full page ›</a>
    </div>
  );
}

const FOCUS_KEY = "healthos.focus";

function selContext(b: Block, hr: Parameters<typeof contextOf>[1], entries: Parameters<typeof contextOf>[2], now: number, phone: PhoneSession[] | null): string {
  if (b.state === "plan") return "planned · tap to close";
  const c = contextOf(b, hr, entries, now, phone), f = flowOf(b, phone, now);
  return [c.bpm != null ? `♥ ${c.bpm}` : null, f != null ? `flow ${f}%` : null, c.phoneMin ? `phone ${c.phoneMin} min` : null, c.feel ? `${c.feel.k} ${c.feel.v} after` : null].filter(Boolean).join(" · ") || "tap to close";
}

/** The day as a clock (A): 24 h, midnight at the bottom. */
function Dial({ arcs, nowMin, sel, onSel }: { arcs: Arc[]; nowMin: number; sel: string | null; onSel: (id: string) => void }) {
  const [h1, h2] = [pointAt(nowMin, DIAL.inner - 20), pointAt(nowMin, DIAL.outer + 8)];
  const ticks = [[0, "0"], [360, "6"], [720, "12"], [1080, "18"]] as const;
  return (
    <svg className="dv-dial-svg" viewBox={`0 0 ${DIAL.size} ${DIAL.size}`} role="img" aria-label="Today as a clock: the plan on the outside, what happened inside, now as the hand">
      <circle cx={DIAL.size / 2} cy={DIAL.size / 2} r={DIAL.outer} fill="none" stroke="var(--c-card)" strokeWidth={DIAL.outerW} />
      <circle cx={DIAL.size / 2} cy={DIAL.size / 2} r={DIAL.inner} fill="none" stroke="var(--c-card)" strokeWidth={DIAL.innerW} />
      {ticks.map(([m, l]) => { const [x, y] = pointAt(m, DIAL.outer + 15); return <text key={l} x={x} y={y} className="dv-tick" textAnchor="middle" dominantBaseline="middle">{l}</text>; })}
      {arcs.map((a) => <path key={a.id} d={a.d} fill="none" stroke={a.color} strokeWidth={a.kind === "plan" ? DIAL.outerW : DIAL.innerW} className={`dv-arc k-${a.kind}${sel === a.id ? " sel" : ""}`} onClick={() => onSel(a.id)}><title>{a.title}</title></path>)}
      <line x1={h1[0]} y1={h1[1]} x2={h2[0]} y2={h2[1]} stroke="var(--c-ink)" strokeWidth="3" strokeLinecap="round" />
      <circle cx={h2[0]} cy={h2[1]} r="4.5" fill="var(--c-ink)" />
    </svg>
  );
}

/** C's four tiles: the day, the body, the phone, the fuel — small, each a tap from more. */
function Tiles({ blocks, tn, band, day, dayStart, now, liveBpm, phoneToday, line, usual, kcal, kcalGoal, caf }: { blocks: Block[]; tn: ReturnType<typeof tempoNow>; band: ReturnType<typeof useBand>["data"]; day: string; dayStart: number; now: number; liveBpm: number | null; phoneToday: number | null; line: number; usual: number | null; kcal: number; kcalGoal: number; caf: number }) {
  const foods = useStore((s) => s.foods), entries = useStore((s) => s.entries);
  const done = blocks.filter((b) => b.state === "done"), total = blocks.filter((b) => b.state !== "skipped").length;
  const night = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const hrv = band ? hrvStatus(band.hrv ?? {}, band.rhr ?? {}, day) : null;
  const todays = entries.filter((e) => e.kind === "food" && localDay(e.at) === day);
  const protein = Math.round(todays.reduce((a, e) => a + (e.kind === "food" ? e.macros.p : 0), 0));
  const fibre = Math.round(todays.reduce((a, e) => { if (e.kind !== "food" || !e.foodId) return a; const f = foods.find((x) => x.id === e.foodId); return a + (f?.nutri?.fiber ?? 0) * e.grams / 100; }, 0));
  return (
    <div className="dv-tiles">
      <a className="dv-tile" href="#day-line" onClick={(e) => { e.preventDefault(); document.querySelector(".dv-line")?.scrollIntoView({ behavior: "smooth" }); }}>
        <span className="dv-lab">The day</span><b>{done.length} of {total}</b>
        <span className="dv-mini">{done.slice(-8).map((b) => <i key={b.id} style={{ flex: Math.max(1, ((b.to ?? now) - b.from) / 1_800_000), background: colorOf(b) }} />)}{total - done.length > 0 && <i style={{ flex: total - done.length, background: "var(--c-track)" }} />}</span>
        <small>{tn.next ? `next ${tn.next.title} ${hm(tn.next.start!)}` : "nothing planned next"}</small>
      </a>
      <a className="dv-tile" href="#insights/heart">
        <span className="dv-lab">Body</span><b>{night?.asleepMin ? hmm(Math.round(night.asleepMin)) : "—"}<em> slept</em></b>
        <small>{[hrv ? `HRV ${hrv.today.where === "below" ? "under" : hrv.today.where === "above" ? "over" : "in"} band` : null, liveBpm != null ? `♥ ${liveBpm}` : null].filter(Boolean).join(" · ") || "no band data yet"}</small>
      </a>
      <a className="dv-tile" href={phoneToday == null ? "#settings" : "#day"} onClick={(e) => { if (phoneToday != null) e.preventDefault(); }}>
        <span className="dv-lab">Phone</span><b className={phoneToday != null && phoneToday > line ? "dv-over" : ""}>{phoneToday != null ? hmm(phoneToday) : "—"}</b>
        {phoneToday != null && <span className="dv-bar"><i style={{ width: `${Math.min(100, (phoneToday / Math.max(line, 1)) * 100)}%`, background: phoneToday > line ? "var(--hr)" : "var(--c-ink-2)" }} /></span>}
        <small>{phoneToday == null ? "set up in Settings" : usual != null ? `usual ${hmm(usual)} a day` : `line ${hmm(line)}`}</small>
      </a>
      <a className="dv-tile" href="#log/food">
        <span className="dv-lab">Fuel</span><b>{kcal.toLocaleString("en-GB")}<em> / {kcalGoal.toLocaleString("en-GB")}</em></b>
        <span className="dv-bar"><i style={{ width: `${Math.min(100, (kcal / Math.max(1, kcalGoal)) * 100)}%`, background: "var(--kcal)" }} /></span>
        <small>P {protein} g · fibre {fibre} g · caf {caf} mg</small>
      </a>
    </div>
  );
}

/** Focus (idea 9): just the block and its time; everything else waits. A feed opened now gets the Shortcut's nudge. */
function FocusView({ title, leftMin, inMin, total, bpm, phoneIn, onLeave, onDone }: { title: string; leftMin: number | null; inMin: number; total: number | null; bpm: number | null; phoneIn: number | null; onLeave: () => void; onDone: () => void }) {
  const L = 2 * Math.PI * 96, frac = total ? Math.min(1, inMin / total) : 0;
  return (
    <div className="dv-focus" role="dialog" aria-label="Focus">
      <span className="dv-lab dv-on">Focus{phoneIn != null ? " · phone guard on" : ""}</span>
      <div className="dv-focus-mid">
        <span className="dv-focus-title">{title}</span>
        <div className="dv-focus-ring">
          <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c-card)" strokeWidth="8" /><circle cx="110" cy="110" r="96" fill="none" stroke="var(--ok)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform="rotate(-90 110 110)" /></svg>
          <b>{leftMin != null ? hmm(leftMin) : hmm(inMin)}</b>
        </div>
        <small>{leftMin != null ? "left" : "so far"}{bpm != null ? ` · ♥ ${bpm}` : ""}{phoneIn != null ? ` · phone ${phoneIn} min in it` : ""}</small>
      </div>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onDone}>Done</button><button type="button" className="pill-btn" onClick={onLeave}>Leave focus</button></div>
      <small className="dv-focus-note">Nothing else shows until you leave. Heart rate and phone are still counted.</small>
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

function LineRow({ b, now, open, onToggle, hr, entries, phone, plan }: { b: Block; now: number; open: boolean; onToggle: () => void; hr: Parameters<typeof contextOf>[1]; entries: Parameters<typeof contextOf>[2]; phone: PhoneSession[] | null; plan?: { start: () => void; move: (min: number) => void; skip: () => void; del: () => void } }) {
  const ctx = b.state === "plan" || b.state === "skipped" ? null : contextOf(b, hr, entries, now, phone);
  const flow = ctx ? flowOf(b, phone, now) : null;
  const chips = ctx ? [ctx.bpm != null ? `♥ ${ctx.bpm}` : null, flow != null ? `flow ${flow}%` : null, ctx.phoneMin ? `phone ${ctx.phoneMin} min` : null, ctx.feel ? `${ctx.feel.k} ${ctx.feel.v} after` : null, ctx.kcal ? `${ctx.kcal} kcal` : null, ctx.caffeineMg ? `${ctx.caffeineMg} mg` : null, b.unplanned ? "not planned" : null].filter(Boolean) : [];
  const len = b.to != null ? dur(Math.round((b.to - b.from) / MIN)) : "now";
  const line = ctx && ctx.hr.length >= 3 ? (() => {
    const lo = Math.min(...ctx.hr.map((p) => p.v)) - 3, hi = Math.max(...ctx.hr.map((p) => p.v)) + 3, t0 = ctx.hr[0].t, t1 = ctx.hr[ctx.hr.length - 1].t || t0 + 1;
    return ctx.hr.map((p) => `${(((p.t - t0) / Math.max(1, t1 - t0)) * 280).toFixed(1)},${(38 - ((p.v - lo) / Math.max(1, hi - lo)) * 36).toFixed(1)}`).join(" ");
  })() : null;
  return (
    <li className="dv-row" data-state={b.state} data-cat={b.cat}>
      <span className="dv-time">{clockOf(b.from)}</span>
      <span className="dv-rail" aria-hidden="true" style={b.state === "done" || b.state === "running" ? { background: colorOf(b) } : undefined} />
      <button type="button" className="dv-blk" onClick={onToggle} aria-expanded={open} disabled={!ctx && !plan}>
        <span className="dv-blk-top"><span className="dv-title">{b.title}</span><span className="dv-len">{len}</span></span>
        {chips.length > 0 && <span className="dv-chips">{chips.map((c) => <span key={c}>{c}</span>)}</span>}
        {open && ctx && <span className="dv-open">
          {line ? <svg viewBox="0 0 280 40" role="img" aria-label={`Heart rate during ${b.title}`}><polyline points={line} fill="none" stroke="var(--hr)" strokeWidth="1.6" /></svg> : <small>No heart rate from the band for this one.</small>}
          <small>{clockOf(b.from)}–{b.to ? clockOf(b.to) : "now"}{ctx.bpm != null ? ` · average ${ctx.bpm} bpm over ${ctx.hrMin} min` : ""}{ctx.feel ? ` · ${ctx.feel.k} ${ctx.feel.v} after` : ""}</small>
        </span>}
      </button>
      {open && plan && b.state === "plan" && <PlanActions b={b} plan={plan} />}
    </li>
  );
}

/** A planned block, opened: start it now, move it, skip it, delete it (Tempo's own edits). */
function PlanActions({ b, plan }: { b: Block; plan: { start: () => void; move: (min: number) => void; skip: () => void; del: () => void } }) {
  const [t, setT] = useState(clockOf(b.from));
  const min = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; })();
  return (
    <div className="dv-planact">
      <button type="button" className="pill-btn hi" onClick={plan.start}>Start now</button>
      <label className="dv-move"><span>Move to</span><input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label={`Move ${b.title} to`} /></label>
      <button type="button" className="pill-btn" disabled={min == null || t === clockOf(b.from)} onClick={() => min != null && plan.move(min)}>Move</button>
      <button type="button" className="pill-btn" onClick={plan.skip}>Skip</button>
      <button type="button" className="pill-btn dv-del" onClick={() => { if (window.confirm(`Delete "${b.title}" from the plan?`)) plan.del(); }}>Delete</button>
    </div>
  );
}

/** "+ Plan": a block for today — its name, when, how long. Into Tempo. */
function PlanForm({ start, onAdd, onClose }: { start: number; onAdd: (title: string, startMin: number, durMin: number) => void; onClose: () => void }) {
  const [title, setTitle] = useState(""), [t, setT] = useState(hm(start)), [len, setLen] = useState(30);
  const min = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; })();
  return (
    <form className="dv-planform" onSubmit={(e) => { e.preventDefault(); if (title.trim() && min != null) onAdd(title.trim(), min, len); }}>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What: thesis, gym, call mum…" aria-label="What to plan" maxLength={80} />
      <div className="dv-planrow">
        <input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label="Starts at" />
        <div className="dv-lens" role="radiogroup" aria-label="How long">{[15, 30, 45, 60, 90, 120].map((l) => <button key={l} type="button" role="radio" aria-checked={len === l} onClick={() => setLen(l)}>{l < 60 ? `${l}m` : `${l / 60}h`.replace(".5h", "½h")}</button>)}</div>
      </div>
      <div className="dv-btns"><button type="submit" className="pill-btn hi" disabled={!title.trim() || min == null}>Add to the day</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
    </form>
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
