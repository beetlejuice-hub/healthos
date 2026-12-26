/**
 * The read, on top of Today (PLAN 259; owner, 9 Dec: "put more effort into morning and night read. like if something
 * happens, new research found, something that i should try, new protocol, new finding from my data, the app should send
 * it to me, in clear text, maybe a visual. i shouldnt go to insights or lab page really often").
 *
 * One card that changes with the day. Morning: last night against your usual, the read (Claude's, or the app's own),
 * what's new for you, and the first blocks of the day. Evening: the read, how the day went (blocks, food, training,
 * steps), what's new, and tomorrow's first block. In between, only what's new — and nothing when there's nothing.
 * Each new card says what it is (a finding, research, something to try, a result), in plain words, how sure, the source,
 * and two weeks of the number it's about; "Got it" puts it away, "Try it" starts it as an experiment.
 */
import { useEffect, useMemo, useState } from "react";
import { useBand } from "../lib/band-client";
import { onColumn, short } from "../lib/blocks";
import { claudeLinked, useClaudePosts } from "../lib/claude-client";
import { startExperiment } from "../lib/ai/experiment";
import { dropSettle, settleNext } from "../lib/settle";
import { useEvidence } from "./useEvidence";
import { morningAway, morningShown, nightShown } from "../lib/ai/morning";
import { feedOf, middleOf, seriesOf, type FeedItem, type Metric } from "../lib/feed";
import type { Moment } from "../lib/moment";
import { go } from "../lib/nav";
import { byDay } from "../lib/nutrition";
import { nights } from "../lib/sleep";
import { act, useStore } from "../lib/store";
import { loadDayPlan, useTempoDay } from "../lib/tempo-client";
import type { TempoItem } from "../lib/tempoday";
import { addDays, DAY, localDay } from "../lib/time";
import { AiQuestions, MorningRead, NightRead, useQuestions } from "./Ai";
import { WatchOfferAsk } from "./Watching";
import { watchOffer } from "../lib/watch";
import { Charts, KC, NoteBody, type Pt } from "./FromClaude";

const SEEN_KEY = "healthos.feed.seen";
/** the day "morning read ›" brought the morning read back after it went (a reload keeps it back that day) */
const BACK_KEY = "healthos.read.back";
const readSeen = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]; } catch { return []; } };
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const hmin = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`;
const TYPE: Record<FeedItem["type"], { label: string; color: string }> = {
  finding: { label: "Your data", color: "var(--ok)" }, research: { label: "Research", color: "var(--cat-work)" }, try: { label: "Try this", color: "var(--gym)" },
  protocol: { label: "Protocol", color: "var(--gym)" }, result: { label: "Experiment result", color: "var(--supp)" }, answer: { label: "Answer", color: "var(--mood)" },
};
const SURE = { strong: "strong evidence", some: "some evidence", early: "early evidence" } as const;
/** Who it's from, unless the type already says it (a finding is your data, a result your experiment). */
const FROM: Record<FeedItem["from"], string> = { Claude: "From Claude", "the app": "Found by the app", "your data": "", "your experiment": "" };

/** `onNew`: what's here, for Today's "More for today" row: how many new things, and the read when it's in. */
export function TheRead({ now, moment, onNew }: { now: number; moment: Moment; onNew?: (n: number, read: "morning" | "evening" | null) => void }) {
  const ai = useStore((x) => x.ai), entries = useStore((x) => x.entries), workouts = useStore((x) => x.workouts), goals = useStore((x) => x.goals), via = useStore((x) => x.settings.readsVia);
  const s = { ai, entries, workouts, goals, via };
  const posts = useClaudePosts(), band = useBand().data, tempo = useTempoDay();
  const [seen, setSeen] = useState(readSeen);
  const linked = claudeLinked(), today = localDay(now);
  const ev = useEvidence();
  const settle = useMemo(() => settleNext(ev, s.ai.settleRest ?? {}, today, s.ai.experiments.filter((x) => !x.ended).map((x) => x.name)), [ev, s.ai.settleRest, s.ai.experiments, today]);
  const feed = useMemo(() => feedOf({ posts: linked ? posts.posts : [], researched: s.ai.researched ?? [], inbox: s.ai.inbox ?? [], experiments: s.ai.experiments, seen, now, settle }),
    [linked, posts.posts, s.ai.researched, s.ai.inbox, s.ai.experiments, seen, now, settle]);
  // The morning read outlives the morning moment (reform T3, owner 29 Oct): it stays till noon — never less than 2 hours
  // after it came — then folds to one line, "Read today: morning read ›", a tap away.
  const mPost = linked ? [...posts.posts].reverse().find((p) => p.kind === "morning" && localDay(p.at) === today) : undefined;
  const mDoc = via === "claude" ? (mPost ? { day: today, at: mPost.at } : null) : ai.digest;
  const mLive = moment === "day" && !!mDoc && (via === "claude" || morningShown(mDoc, ai.night, now));
  const [back, setBack] = useState(() => { try { return localStorage.getItem(BACK_KEY); } catch { return null; } });
  const away = mLive && morningAway(mDoc, now) && back !== today;
  const mode = moment === "evening" ? "evening" : moment === "morning" || (mLive && !away) ? "morning" : null;
  const bringBack = () => { try { localStorage.setItem(BACK_KEY, today); } catch { /* this visit only */ } setBack(today); };
  const read = linked ? [...posts.posts].reverse().find((p) => p.kind === mode && localDay(p.at) === today) : undefined;

  const gotIt = (x: FeedItem) => {
    const next = [...seen, x.id].slice(-300);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* private mode: for this visit only */ }
    setSeen(next);
    const src = x.src, t = Date.now();
    if (src.k === "researched") act.setAi((a) => ({ researched: (a.researched ?? []).map((r) => (r.key === src.key && r.at === src.at ? { ...r, seen: t } : r)) }));
    if (src.k === "inbox") act.setAi((a) => ({ inbox: (a.inbox ?? []).map((n) => (n.id === src.id ? { ...n, closed: true } : n)) }));
    if (src.k === "settle") act.setAi((a) => ({ settleRest: dropSettle(a.settleRest ?? {}, src.key) }));
    if (src.k === "xp") act.setAi((a) => ({ experiments: a.experiments.map((e) => (e.id === src.id && e.verdict ? { ...e, verdict: { ...e.verdict, seen: t } } : e)) }));
  };
  const running = s.ai.experiments.filter((e) => !e.ended).map((e) => e.name);

  const asking = useQuestions().length > 0;
  // a low check-in brings your own fix (lib/watch watchOffer; left For you in PLAN 258) — something to try, right now
  const fix = !!watchOffer(ai.watches ?? [], { entries, workouts }, now);
  const isIn = mode && (via === "claude" ? !!read : (mode === "morning" ? ai.digest : ai.night)?.day === today) ? mode : null, fresh = feed.length + (asking ? 1 : 0) + (fix ? 1 : 0);
  useEffect(() => { onNew?.(fresh, isIn); }, [onNew, fresh, isIn]);
  if (!mode && !feed.length && !away && !asking && !fix) return null;
  const dateLine = new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return (
    <section className="brf" data-mode={mode ?? "day"} aria-label={mode === "morning" ? "This morning" : mode === "evening" ? "Tonight" : "New for you"}>
      <header className="brf-head">
        <span>{mode === "morning" || (away && !feed.length) ? "Morning read" : mode === "evening" ? "Tonight" : "New for you"} · {dateLine}</span>
        {read?.verdict && <b className="cn-verdict" data-tone={read.tone}>{read.verdict}</b>}
      </header>
      {away && <p className="fy-reads brf-away">Read today: <button type="button" className="linkish" onClick={bringBack}>morning read ›</button></p>}
      {moment === "morning" && <LastNight now={now} band={band} />}
      {mode && (read
        ? <article className="brf-read" style={{ "--k": KC[read.kind] } as React.CSSProperties}><h3>{read.title}</h3><NoteBody x={read} pts={null} /></article>
        : s.via === "claude" ? <p className="brf-wait">{linked ? `Claude's ${mode} read isn't in yet${mode === "morning" ? " — it comes once last night is." : "."}` : "Claude isn't linked on this phone."}</p>
        : mode === "morning" ? <MorningRead /> : <NightRead />)}
      {/* last night's read stays till noon while this morning's isn't in yet (lib/ai/morning nightShown) */}
      {mode === "morning" && s.via !== "claude" && !!ai.night && nightShown(ai.night, ai.digest, now) && <NightRead />}
      {/* the read's quick question, answered in a tap (left Today's For you in PLAN 258) */}
      {fix && <WatchOfferAsk now={now} />}
      {asking && <AiQuestions />}
      {mode === "evening" && <DayRecap now={now} items={tempo.status === "ok" ? tempo.items : null} s={s} band={band} />}
      {feed.length > 0 && <div className="brf-new">
        {mode && <h4>New for you <small>{feed.length}</small></h4>}
        {feed.slice(0, 6).map((x) => <NewCard key={x.id} x={x} now={now} band={band} entries={s.entries} running={running} onGot={() => gotIt(x)} />)}
        {feed.length > 6 && <p className="brf-more">{feed.length - 6} more after these</p>}
      </div>}
      {moment === "morning" && tempo.status === "ok" && <FirstBlocks items={tempo.items} now={now} />}
      {mode === "evening" && tempo.status === "ok" && <Tomorrow now={now} />}
    </section>
  );
}

/** Last night, three numbers against your two weeks, and the week drawn. */
function LastNight({ now, band }: { now: number; band: ReturnType<typeof useBand>["data"] }) {
  const v = useMemo(() => {
    if (!band) return null;
    const ns = nights(band.sleep, band.hr, band.rhr, band.hrv).filter((n) => n.up <= now && n.up > now - 15 * DAY).sort((a, b) => a.up - b.up);
    const by = new Map<string, Pt>();
    for (const n of ns) by.set(n.day, { day: n.day, asleep: n.asleep, hrv: n.hrv });
    const all = [...by.values()], last = all[all.length - 1];
    if (!last || last.day !== localDay(now)) return null;
    const prior = (f: (p: Pt) => number | null) => middleOf(all.slice(0, -1).map(f));
    const rhrDays = Object.entries(band.rhr).filter(([d]) => d < last.day && d >= addDays(last.day, -14)).map(([, x]) => x);
    return { pts: all.slice(-7), last, sleepMid: prior((p) => p.asleep), hrvMid: prior((p) => p.hrv), rhr: band.rhr[last.day] ?? null, rhrMid: middleOf(rhrDays) };
  }, [band, now]);
  if (!v) return null;
  const tiles = [
    { k: "Asleep", val: hmin(v.last.asleep), mid: v.sleepMid != null ? hmin(v.sleepMid) : null, good: v.sleepMid == null ? undefined : v.last.asleep >= v.sleepMid - 15 },
    ...(v.last.hrv != null ? [{ k: "HRV", val: `${Math.round(v.last.hrv)} ms`, mid: v.hrvMid != null ? `${Math.round(v.hrvMid)}` : null, good: v.hrvMid == null ? undefined : v.last.hrv >= v.hrvMid * 0.95 }] : []),
    ...(v.rhr != null ? [{ k: "Resting HR", val: `${Math.round(v.rhr)}`, mid: v.rhrMid != null ? `${Math.round(v.rhrMid)}` : null, good: v.rhrMid == null ? undefined : v.rhr <= v.rhrMid + 2 }] : []),
  ];
  return (
    <div className="brf-night">
      <div className="cn-stats" data-n={tiles.length}>{tiles.map((t) => (
        <div key={t.k} data-good={t.good == null ? undefined : String(t.good)}><span>{t.k}</span><b>{t.val}</b>{t.mid && <small>usual {t.mid}</small>}</div>))}</div>
      {v.pts.length >= 3 && <Charts pts={v.pts} />}
    </div>
  );
}

/** One new thing: what it is, its words, how sure, the source, its number's two weeks, and what to do with it. */
function NewCard({ x, now, band, entries, running, onGot }: { x: FeedItem; now: number; band: ReturnType<typeof useBand>["data"]; entries: Parameters<typeof seriesOf>[2]; running: string[]; onGot: () => void }) {
  const t = TYPE[x.type], [open, setOpen] = useState(false), long = x.text.length > 220;
  const tryable = x.protocol ?? (x.type === "try" || x.type === "protocol" ? { name: x.title, how: x.text, days: 14, measure: x.metric === "sleep" ? "sleep" : "energy" } : null);
  const on = tryable && running.includes(tryable.name);
  return (
    <article className="brf-card" style={{ "--k": t.color } as React.CSSProperties}>
      <div className="brf-card-top"><span className="brf-type">{t.label}</span><small>{[FROM[x.from], x.evidence && SURE[x.evidence]].filter(Boolean).join(" · ")}</small></div>
      <h5>{x.title}</h5>
      <p className="brf-text" data-clamp={long && !open ? "" : undefined}>{x.text}</p>
      {long && <button type="button" className="cn-read" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "Read all"}</button>}
      {x.metric && <Spark metric={x.metric} now={now} band={band} entries={entries} />}
      <div className="brf-acts">
        {tryable && (on ? <small className="brf-on">Running · see Experiments</small>
          : <button type="button" className="pill-btn pri" onClick={() => { startExperiment(tryable as Parameters<typeof startExperiment>[0]); onGot(); }}>Try it · {tryable.days} days</button>)}
        {x.link && <a className="pill-btn" href={x.link.url} target="_blank" rel="noreferrer noopener">Source</a>}
        {x.src.k === "inbox" && <a className="pill-btn" href="#ai">Answer</a>}
        <button type="button" className="pill-btn" onClick={onGot}>Got it</button>
      </div>
    </article>
  );
}

/** Two weeks of one number as bars: today's (or the last) lit, the middle dashed; gaps where nothing was logged. */
function Spark({ metric, now, band, entries }: { metric: Metric; now: number; band: ReturnType<typeof useBand>["data"]; entries: Parameters<typeof seriesOf>[2] }) {
  const s = useMemo(() => seriesOf(metric, band, entries, now), [metric, band, entries, now]);
  const have = s.vals.filter((v): v is number => v != null);
  if (have.length < 3) return null;
  const W = 210, H = 40, bw = W / s.vals.length, top = Math.max(...have) * 1.08, mid = middleOf(s.vals);
  const y = (v: number) => H - (v / top) * H, lastK = s.vals.map((v, k) => (v != null ? k : -1)).filter((k) => k >= 0).pop()!;
  const fmt = (v: number) => (metric === "sleep" ? hmin(v * 60) : metric === "steps" ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}${s.unit && s.unit !== "h" ? ` ${s.unit}` : ""}`);
  const last = s.vals[lastK]!;
  const good = mid == null ? undefined : s.better === "up" ? last >= mid : last <= mid;
  return (
    <figure className="brf-spark" data-good={good == null ? undefined : String(good)}>
      <figcaption><span>{s.label}, 2 weeks</span><b>{fmt(last)}</b>{mid != null && <small>middle {fmt(mid)}</small>}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${s.label}, the last ${s.vals.length} days: ${s.vals.map((v) => (v == null ? "none" : fmt(v))).join(", ")}`}>
        {s.vals.map((v, k) => v != null && <rect key={s.days[k]} x={k * bw + bw * 0.16} y={y(v)} width={bw * 0.68} height={Math.max(1, H - y(v))} rx={2} data-last={k === lastK || undefined} />)}
        {mid != null && <line x1={0} x2={W} y1={y(mid)} y2={y(mid)} className="cn-u" />}
      </svg>
    </figure>
  );
}

/** Morning: the day's first blocks, a tap opens Plan. */
function FirstBlocks({ items, now }: { items: TempoItem[]; now: number }) {
  const d = new Date(now), nowMin = d.getHours() * 60 + d.getMinutes();
  const up = onColumn(items).filter((i) => i.kind === "task" && i.state !== "done" && i.start! + i.dur > nowMin).sort((a, b) => a.start! - b.start!).slice(0, 3);
  return (
    <button type="button" className="brf-plan" onClick={() => go("plan")}>
      <span className="brf-plan-k">Your day</span>
      {up.length ? <ol>{up.map((i) => <li key={i.id}><b>{hm(i.start!)}</b> {i.title}</li>)}</ol> : <span className="brf-plan-none">Nothing planned yet — plan your day</span>}
      <span className="brf-plan-go" aria-hidden="true">Plan ›</span>
    </button>
  );
}

/** Evening: how the day went, by your own plan and goals. */
function DayRecap({ now, items, s, band }: { now: number; items: TempoItem[] | null; s: { entries: Parameters<typeof byDay>[0]; workouts: { startedAt: number; endedAt?: number | null; name?: string }[]; goals: { kcal: number; p: number } }; band: ReturnType<typeof useBand>["data"] }) {
  const day = localDay(now), start = new Date(`${day}T00:00:00`).getTime();
  const blocks = items ? onColumn(items).filter((i) => i.kind === "task") : [];
  const done = blocks.filter((i) => i.state === "done").length;
  const food = byDay(s.entries).get(day);
  const trained = s.workouts.filter((w) => w.startedAt >= start && w.startedAt <= now);
  const steps = band?.steps?.length ? band.steps.filter(([ts]) => ts >= start).reduce((a, [, , c]) => a + c, 0) : null;
  const rows: { k: string; v: string; good?: boolean }[] = [
    ...(blocks.length ? [{ k: "Blocks", v: `${done} of ${blocks.length} done`, good: done / blocks.length >= 0.6 }] : []),
    ...(food?.logged ? [{ k: "Food", v: `${Math.round(food.totals.kcal)} kcal · ${Math.round(food.totals.p)} g protein`, good: food.totals.p >= s.goals.p * 0.9 && food.totals.kcal <= s.goals.kcal * 1.05 }] : [{ k: "Food", v: "nothing logged" }]),
    { k: "Training", v: trained.length ? trained.map((w) => w.name ?? "workout").join(", ") : "rest day" },
    ...(steps != null ? [{ k: "Steps", v: steps.toLocaleString("en-GB") }] : []),
  ];
  return (
    <dl className="brf-recap">{rows.map((r) => <div key={r.k} data-good={r.good == null ? undefined : String(r.good)}><dt>{r.k}</dt><dd>{r.v}</dd></div>)}</dl>
  );
}

/** Evening: tomorrow's first block, or a nudge to plan it. */
function Tomorrow({ now }: { now: number }) {
  const [first, setFirst] = useState<TempoItem | null | undefined>(undefined);
  const day = addDays(localDay(now), 1);
  useEffect(() => {
    let live = true;
    void loadDayPlan(day).then((xs) => { if (live) setFirst(xs ? onColumn(xs).filter((i) => i.kind === "task").sort((a, b) => a.start! - b.start!)[0] ?? null : null); }).catch(() => live && setFirst(null));
    return () => { live = false; };
  }, [day]);
  if (first === undefined) return null;
  return (
    <button type="button" className="brf-plan" onClick={() => go("plan", day)}>
      <span className="brf-plan-k">Tomorrow</span>
      {first ? <span className="brf-plan-one"><b>{hm(first.start!)}</b> {first.title} · {short(first.dur)}</span> : <span className="brf-plan-none">Nothing planned yet — plan tomorrow</span>}
      <span className="brf-plan-go" aria-hidden="true">Plan ›</span>
    </button>
  );
}
