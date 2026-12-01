/**
 * Your day, on Today (PLAN 235; owner, 1 Dec: "i dont like that we have 2 today pages. lets just keep the original layout
 * but w remade stuff … make it real easy for me to start, end, and select task … the prototyped day timeline was nice,
 * make it collapsable … the arch … from left (morning) - middle (midday, top point of arch), then night … fun, creative
 * and visual" + "add a quick custom button where i can search or add a task what i did"). One card at the top of Today:
 * the waking day as the sun's path (lib/arch) — the plan on the outer band, what happened on the inner one in its
 * colour, the phone in coral, the sun (the moon after dark) at now — with what you're doing inside it; Done / Switch /
 * Focus, or Start, or one tap on what's happening; Next and "+ What I did"; the one thing that needs you (drifting, a
 * block that just ended, a block the band spotted); and the day as a list, folded, with + Plan. Tempo is inside: every
 * start, end and plan goes into Tempo's own database.
 */

import { useEffect, useMemo, useState } from "react";
import { useBand } from "../lib/band-client";
import { ASK_WORDS, catOf, contextOf, dayBlocks, doingChoices, nextFree, pendingCheck, type Block } from "../lib/dayline";
import { addPast, addSpotted, finishNow, logDoing, startBlock } from "../lib/dayactions";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { act, useStore } from "../lib/store";
import { tempoDelete, tempoMove, tempoPlan, tempoSkip, useTempoDay } from "../lib/tempo-client";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";
import { colorOf } from "../lib/dial";
import { ARCH, archPath, archPoint, skyOf } from "../lib/arch";
import { flowOf } from "../lib/flow";
import { driftOf, minutesIn, sessionsOf, usualOf, type Drift, type PhoneSession } from "../lib/phone";
import { phoneQuiet, sendPhonePack, setPhoneFocus, usePhone } from "../lib/phone-client";
import { helpsFor, notesOf } from "../lib/notes";

const SKIP_KEY = "healthos.day.skipped", LINE_KEY = "healthos.day.line";
const MIN = 60_000;
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** A small red heart (owner: "small details like the heart icon make it red"). */
export const Heart = () => <svg className="hos-heart" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1 8 3.4 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.6 0 6 3.5 4.5 7.3C19.5 16.4 12 21 12 21z" fill="currentColor" /></svg>;

export function YourDay({ now }: { now: number }) {
  const day = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay(), band = useBand().data;
  const entries = useStore((s) => s.entries), workouts = useStore((s) => s.workouts);
  const [sheet, setSheet] = useState(false), [open, setOpen] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(SKIP_KEY) ?? "[]") as string[]; } catch { return []; } });
  const blocks = useMemo(() => dayBlocks(t.items, entries, day, now), [t.items, entries, day, now]);
  const tn = useMemo(() => tempoNow(t.items, nowMin, now), [t.items, nowMin, now]);
  const running = blocks.find((b) => b.state === "running");
  const runningTempo = running?.tempoId ? t.items.find((i) => i.id === running.tempoId) : undefined;
  const due = !running && tn.now?.how === "due" ? tn.now : null;
  const pending = pendingCheck(blocks, entries, now, skipped);
  const hr = band?.hr ?? [];
  const liveBpm = (() => { const last = hr[hr.length - 1]; return last && now - last[0] < 15 * MIN ? Math.round(last[1]) : null; })();
  // the phone (PLAN 232)
  const ph = usePhone();
  const phone = useMemo(() => (ph.key ? sessionsOf(ph.evs, now) : null), [ph.key, ph.evs, now]);
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const { line } = useMemo(() => (phone ? usualOf(phone, Array.from({ length: 14 }, (_, k) => new Date(`${addDays(day, -1 - k)}T00:00:00`).getTime()), now) : { line: 120 }), [phone, day, now]);
  const phoneToday = phone ? minutesIn(phone, dayStart, now, now) : null;
  const drift = phone ? driftOf(phone, now, { dayStart, line, quietUntil: ph.quiet }) : null;
  const helps = useMemo(() => helpsFor(["phone", "drift", "head", "focus"], notesOf(entries), 4), [entries]);
  useEffect(() => { if (ph.key) void sendPhonePack({ helps: helps.map((h) => h.text), line, block: running?.title ?? null }); }, [ph.key, helps, line, running?.title]);
  // blocks the band spotted (idea 6)
  const rhr = band?.rhr?.[day] ?? band?.rhr?.[addDays(day, -1)] ?? null;
  const spots = useMemo(() => (band ? spotBlocks({ steps: band.steps ?? [], hr: band.hr ?? [], rhr, taken: blocks, workouts, from: dayStart, now, dismissed: skipped }) : []), [band, rhr, blocks, workouts, dayStart, now, skipped]);
  const [sel, setSel] = useState<string | null>(null);
  const selBlock = sel ? blocks.find((b) => b.id === sel) ?? null : null;
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } void setPhoneFocus(id && runningTempo ? Date.now() + Math.max(5, (runningTempo.start ?? nowMin) + runningTempo.dur - nowMin) * MIN : id ? Date.now() + 60 * MIN : null); };
  useEffect(() => { if (focus && running && running.id !== focus) setFocusOn(null); }, [focus, running?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const planEnd = runningTempo ? (runningTempo.start ?? nowMin) + runningTempo.dur : null;
  const leftMin = planEnd != null ? Math.max(0, planEnd - nowMin) : null;
  const inMin = running ? Math.round((now - running.from) / MIN) : 0;
  const runPhone = running && phone ? minutesIn(phone, running.from, now, now) : null;
  const [planning, setPlanning] = useState(false), [past, setPast] = useState<{ what?: string; from: number; to: number } | null>(null);
  const [lineOpen, setLineOpen] = useState(() => { try { return localStorage.getItem(LINE_KEY) === "1"; } catch { return false; } });
  const toggleLine = () => { const o = !lineOpen; setLineOpen(o); try { localStorage.setItem(LINE_KEY, o ? "1" : "0"); } catch { /* private */ } };
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); setSheet(false); };
  const skip = (id: string) => { const s = [...skipped, id].slice(-40); setSkipped(s); try { localStorage.setItem(SKIP_KEY, JSON.stringify(s)); } catch { /* private */ } };
  const planned = t.items.filter((i) => i.state === "planned" && i.kind !== "buffer").sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).map((i) => ({ title: i.title, cat: i.category, at: i.start != null ? hm(i.start) : "no time" }));
  const sleep = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const tempoOn = t.status === "ok" || t.status === "error";

  if (focus && running) return <FocusView title={running.title} leftMin={leftMin} inMin={inMin} total={runningTempo?.dur ?? null} bpm={liveBpm} phoneIn={runPhone} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(runningTempo)); }} />;

  return (
    <section className="card dcard dv-now" data-sky={skyOf(nowMin)} aria-label="Your day">
      <div className="yd-arch">
        <Arch blocks={blocks} phone={phone} dayStart={dayStart} nowMin={(now - dayStart) / MIN} sel={sel} onSel={(id) => setSel(sel === id ? null : id)} />
        <div className="yd-in">
          {selBlock ? <button type="button" className="dv-sel" onClick={() => setSel(null)}>
            <span className="dv-lab">{clockOf(selBlock.from)}{selBlock.to ? `–${clockOf(selBlock.to)}` : " – now"}</span>
            <b>{selBlock.title}</b><small>{selContext(selBlock, hr, entries, now, phone)}</small>
          </button>
          : running ? <>
            <span className="dv-lab dv-on">Now · {dur(inMin)} in</span>
            <h1>{running.title}</h1>
            <span className="yd-left"><b>{leftMin != null ? hmm(leftMin) : hmm(inMin)}</b> {leftMin != null ? `left · till ${hm(planEnd!)}` : "so far"}</span>
          </> : due ? <>
            <span className="dv-lab">Planned now</span>
            <h1>{due.title}</h1>
            <span className="yd-left">{hm(due.start!)} – {hm(due.start! + due.dur)} · not started</span>
          </> : <>
            <span className="dv-lab">Now</span>
            <h1>What are you doing?</h1>
          </>}
        </div>
      </div>
      <div className="yd-stats">
        {liveBpm != null && <span className="yd-bpm"><Heart /> {liveBpm}</span>}
        {sleep?.asleepMin ? <span>slept <b>{hmm(Math.round(sleep.asleepMin))}</b></span> : null}
        {phoneToday != null && <span className={phoneToday > line ? "dv-over" : ""}>phone <b>{hmm(phoneToday)}</b>{runPhone ? ` · ${runPhone} in this` : ""}</span>}
        {running && flowOf(running, phone, now) != null && <span>flow <b>{flowOf(running, phone, now)}%</b></span>}
      </div>
      <div className="dv-btns">
        {running ? <>
          <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>
          <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Switch</button>
          <button type="button" className="pill-btn dv-focus-btn" aria-label="Focus mode" onClick={() => setFocusOn(running.id)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg></button>
        </> : due ? <>
          <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => startBlock(due))}>Start {due.title.length < 18 ? due.title : ""}</button>
          <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>Something else</button>
        </> : <button type="button" className="pill-btn hi" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Start something"}</button>}
      </div>
      {sheet && <DoingSheet entries={entries} planned={planned} onPick={(w, c) => void run(() => logDoing(w, c, t.items))} />}
      {err && <p className="err">{err}</p>}
      <div className="yd-next">
        {tn.next ? <span>Next <b>{tn.next.title}</b> {hm(tn.next.start!)} · in {dur(tn.next.inMin)}</span> : <span className="yd-dim">{tempoOn ? "Nothing planned next" : <a href="#settings">Connect Tempo for your plan</a>}</span>}
        <button type="button" className="linkish" aria-expanded={!!past} onClick={() => setPast(past ? null : { from: Math.floor((now - 60 * MIN) / (15 * MIN)) * 15 * MIN, to: Math.floor(now / (5 * MIN)) * 5 * MIN })}>+ What I did</button>
      </div>
      {past && <PastForm key={`${past.from}${past.what ?? ""}`} entries={entries} init={past} onClose={() => setPast(null)} onSave={(w, a, z) => { setPast(null); void run(() => addPast(w, catOf(w), a, z)); }} />}

      {/* the one thing that needs you */}
      {drift ? <DriftCard d={drift} block={running?.title} helps={helps.map((h) => h.text)} onReset={() => { void phoneQuiet(Date.now() + 30 * MIN); void run(() => logDoing("Reset", "rest", t.items)); }} onQuiet={(m) => void phoneQuiet(Date.now() + m * MIN)} />
        : pending ? <BlockAsk key={pending.block.id} block={pending.block} ask={pending.ask} ctx={contextOf(pending.block, hr, entries, now, phone)} onSkip={() => skip(pending.block.id)} />
        : spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onOther={() => { setPast({ from: spots[0].from, to: spots[0].to }); skip(spots[0].id); }} onNo={() => skip(spots[0].id)} />
        : null}

      {/* the day as a list, folded */}
      <section className="dv-line yd-line" aria-label="The day">
        <div className="dv-line-head">
          <button type="button" className="yd-fold" aria-expanded={lineOpen} onClick={toggleLine}>The day <span>{blocks.filter((b) => b.state === "done").length} done · {blocks.filter((b) => b.state === "plan").length} to come</span><i aria-hidden="true">{lineOpen ? "▴" : "▾"}</i></button>
          {tempoOn && <button type="button" className="pill-btn" aria-expanded={planning} onClick={() => { setPlanning(!planning); setLineOpen(true); }}>+ Plan</button>}
        </div>
        {planning && <PlanForm start={nextFree(blocks, dayStart, now)} onClose={() => setPlanning(false)} onAdd={(title, m, l) => void run(async () => { try { await tempoPlan(title, catOf(title), m, l, day); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}
        {lineOpen && blocks.length > 0 && <ol>{blocks.map((b) => {
          const item = b.tempoId ? t.items.find((i) => i.id === b.tempoId) : undefined;
          const tryIt = (f: () => Promise<unknown>) => void run(async () => { try { await f(); setOpen(null); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } });
          const plan = item && b.state === "plan" ? { start: () => void run(() => startBlock(item)), move: (m: number) => tryIt(() => tempoMove(item.id, m)), skip: () => tryIt(() => tempoSkip(item.id)), del: () => tryIt(() => tempoDelete(item.id)) } : undefined;
          return <LineRow key={b.id} b={b} now={now} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} hr={hr} entries={entries} phone={phone} plan={plan} />;
        })}</ol>}
      </section>
    </section>
  );
}

/** The sun's path: plan outside, the day inside in its colours, the phone in coral, the sun (or moon) at now. */
function Arch({ blocks, phone, dayStart, nowMin, sel, onSel }: { blocks: Block[]; phone: PhoneSession[] | null; dayStart: number; nowMin: number; sel: string | null; onSel: (id: string) => void }) {
  const m = (t: number) => (t - dayStart) / MIN;
  const [sx, sy] = archPoint(nowMin, ARCH.rReal);
  const moon = nowMin >= 1170 || nowMin < 360;
  const label = (min: number, text: string, r = ARCH.rPlan + 16) => { const [x, y] = archPoint(min, r); return <text x={x} y={Math.min(y, ARCH.cy + 12)} className="yd-tick" textAnchor="middle" dominantBaseline="middle">{text}</text>; };
  return (
    <svg className="yd-svg" viewBox={`0 -14 ${ARCH.w} ${ARCH.h + 22}`} role="img" aria-label="Your day as the sun's path: morning on the left, midday on top, night on the right">
      <defs>
        <linearGradient id="yd-sky" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#f6a86b" /><stop offset=".38" stopColor="#ffd166" /><stop offset=".5" stopColor="#6fc3e8" /><stop offset=".8" stopColor="#f08a6b" /><stop offset="1" stopColor="#7b6be0" /></linearGradient>
        <radialGradient id="yd-sun"><stop offset="0" stopColor="#fff3c4" /><stop offset=".6" stopColor="#ffd166" /><stop offset="1" stopColor="#ffb347" /></radialGradient>
      </defs>
      <path d={archPath(ARCH.start, ARCH.end, ARCH.rReal)} fill="none" stroke="url(#yd-sky)" strokeOpacity=".34" strokeWidth={ARCH.wReal} strokeLinecap="round" />
      <path d={archPath(ARCH.start, ARCH.end, ARCH.rPlan)} fill="none" stroke="var(--c-card-2)" strokeWidth={ARCH.wPlan} strokeLinecap="round" />
      <path d={archPath(ARCH.start, Math.min(ARCH.end, nowMin), ARCH.rReal)} fill="none" stroke="url(#yd-sky)" strokeOpacity=".16" strokeWidth={ARCH.wReal + 10} />
      {blocks.map((b) => {
        const plan = b.state === "plan" || b.state === "skipped";
        const d = archPath(m(b.from), m(b.to ?? dayStart + nowMin * MIN), plan ? ARCH.rPlan : ARCH.rReal);
        return d ? <path key={b.id} d={d} fill="none" stroke={plan ? "var(--c-dim)" : colorOf(b)} strokeWidth={plan ? ARCH.wPlan : ARCH.wReal} className={`yd-arc${b.state === "running" ? " now" : ""}${sel === b.id ? " sel" : ""}`} onClick={() => onSel(b.id)}><title>{b.title}</title></path> : null;
      })}
      {(phone ?? []).map((s) => { const d = archPath(m(s.from), m(s.to ?? dayStart + nowMin * MIN), ARCH.rReal); return d ? <path key={s.from} d={d} fill="none" stroke="#ff6b6b" strokeWidth="6" className="yd-phone"><title>{s.app}</title></path> : null; })}
      <line x1="4" y1={ARCH.cy} x2={ARCH.w - 4} y2={ARCH.cy} className="yd-horizon" />
      <text x={ARCH.cx - ARCH.rReal} y={ARCH.cy + 13} className="yd-tick" textAnchor="middle">morning</text>
      {label(780, "midday", ARCH.rPlan + 12)}
      <text x={ARCH.cx + ARCH.rReal} y={ARCH.cy + 13} className="yd-tick" textAnchor="middle">night</text>
      {moon ? <g className="yd-moon"><circle cx={sx} cy={sy} r="9" fill="#e9e6ff" /><circle cx={sx + 4} cy={sy - 3} r="8" fill="var(--c-card)" /></g>
        : <g className="yd-sun"><circle cx={sx} cy={sy} r="15" fill="#ffd166" opacity=".18" /><circle cx={sx} cy={sy} r="9" fill="url(#yd-sun)" /></g>}
    </svg>
  );
}

const FOCUS_KEY = "healthos.focus";

function selContext(b: Block, hr: Parameters<typeof contextOf>[1], entries: Parameters<typeof contextOf>[2], now: number, phone: PhoneSession[] | null): string {
  if (b.state === "plan") return "planned · tap to close";
  const c = contextOf(b, hr, entries, now, phone), f = flowOf(b, phone, now);
  return [c.bpm != null ? `♥ ${c.bpm}` : null, f != null ? `flow ${f}%` : null, c.phoneMin ? `phone ${c.phoneMin} min` : null, c.feel ? `${c.feel.k} ${c.feel.v} after` : null].filter(Boolean).join(" · ") || "tap to close";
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

function DoingSheet({ entries, onPick, planned }: { entries: Parameters<typeof doingChoices>[0]; onPick: (what: string, cat: string) => void; planned: { title: string; cat: string; at: string }[] }) {
  const [q, setQ] = useState("");
  const f = q.trim().toLowerCase();
  const plan = planned.filter((p) => !f || p.title.toLowerCase().includes(f)).slice(0, 4);
  const choices = doingChoices(entries, 15).filter((c) => !planned.some((p) => p.title.toLowerCase() === c.what.toLowerCase()) && (!f || c.what.toLowerCase().includes(f))).slice(0, f ? 9 : 9);
  const exact = f && [...plan.map((p) => p.title), ...choices.map((c) => c.what)].some((w) => w.toLowerCase() === f);
  return (
    <div className="dv-sheet">
      <input className="dv-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or type what you're doing…" aria-label="Doing, in your words" maxLength={60} onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) onPick(q.trim(), catOf(q)); }} />
      {plan.length > 0 && <div className="dv-grid dv-plan" role="group" aria-label="From your plan">{plan.map((p) => <button key={p.title} type="button" data-cat={p.cat} onClick={() => onPick(p.title, p.cat)}><b>{p.title}</b><small>plan · {p.at}</small></button>)}</div>}
      <div className="dv-grid" role="group" aria-label="What are you doing">
        {choices.map((c) => <button key={c.what} type="button" data-cat={catOf(c.what)} onClick={() => onPick(c.what, c.cat)}>{c.what}</button>)}
        {f && !exact && <button type="button" className="dv-new" onClick={() => onPick(q.trim(), catOf(q))}>+ “{q.trim()}”</button>}
      </div>
    </div>
  );
}

/** "+ What I did": something already done, with when — a search of the usual things, or your own words. */
function PastForm({ entries, init, onSave, onClose }: { entries: Parameters<typeof doingChoices>[0]; init: { what?: string; from: number; to: number }; onSave: (what: string, from: number, to: number) => void; onClose: () => void }) {
  const [what, setWhat] = useState(init.what ?? ""), [a, setA] = useState(clockOf(init.from)), [z, setZ] = useState(clockOf(init.to));
  const day0 = new Date(init.to); day0.setHours(0, 0, 0, 0);
  const ms = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? day0.getTime() + (+m[1] * 60 + +m[2]) * MIN : null; };
  const from = ms(a), to = ms(z), ok = what.trim() && from != null && to != null && to > from && to <= Date.now() + MIN;
  const f = what.trim().toLowerCase(), sugg = doingChoices(entries, 15).filter((c) => !f || (c.what.toLowerCase().includes(f) && c.what.toLowerCase() !== f)).slice(0, 6);
  return (
    <form className="dv-past" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(what.trim(), from!, to!); }}>
      <input autoFocus value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What: outside, work, gaming…" aria-label="What you did" maxLength={60} />
      {sugg.length > 0 && <div className="dv-chips-pick">{sugg.map((c) => <button key={c.what} type="button" data-cat={catOf(c.what)} onClick={() => setWhat(c.what)}>{c.what}</button>)}</div>}
      <div className="dv-planrow"><label>from <input type="time" value={a} onChange={(e) => setA(e.target.value)} aria-label="From" /></label><label>till <input type="time" value={z} onChange={(e) => setZ(e.target.value)} aria-label="Till" /></label></div>
      <div className="dv-btns"><button type="submit" className="pill-btn hi" disabled={!ok}>Add to the day</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
    </form>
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
function SpotCard({ s, onAdd, onNo, onOther }: { s: Spot; onAdd: () => void; onNo: () => void; onOther: () => void }) {
  return (
    <section className="dv-ask dv-spot" aria-label="Spotted">
      <div className="dv-ask-top"><span>Looks like a <b>{SPOT_NAME[s.kind].toLowerCase()}</b>, {clockOf(s.from)}–{clockOf(s.to)}</span></div>
      <small>{[s.steps ? `${s.steps.toLocaleString("en-GB")} steps` : null, s.bpm != null ? `${s.bpm} bpm avg` : null, "from your band"].filter(Boolean).join(" · ")}</small>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onAdd}>Add it</button><button type="button" className="pill-btn" onClick={onOther}>Something else</button><button type="button" className="pill-btn" onClick={onNo}>No</button></div>
    </section>
  );
}
