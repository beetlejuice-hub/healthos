import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TellAi } from "../components/TellAi";
import { readRoute } from "../lib/nav";
import { swipeTo } from "../lib/swipe";
import { useStore } from "../lib/store";
import { dailyFacts, lanes } from "../lib/insights";
import { MasterGraph } from "../components/MasterGraph";
import { Compare } from "../components/Compare";
import { SleepNights } from "../components/Sleep";
import { HeartPage } from "../components/Heart";
import { MindPage } from "../components/MindPage";
import { SuppAfter } from "../components/SuppAfter";
import { loadBandBefore, useBand } from "../lib/band-client";
import { lastNight } from "../lib/band";
import { Glance } from "../components/Glance";
import { Mind } from "../components/Mind";
import { Connections } from "../components/Connections";
import { Body } from "../components/Body";
import { PARTS, partsOnPage, SectionBar, tabFor, TABS } from "../components/SectionBar";
import { Tip } from "../components/Tip";
import { Top } from "../components/Top";
import { Coverage, Methods, SuppMatrix, TrainingLoad } from "../components/Stack";
import { TrainingPage } from "../components/TrainingPage";
import { BodyLab } from "../components/BodyLab";
import { AiCheckLabel, AiCheckTag, HiddenByYou } from "../components/AiCheck";
import { glanceDays } from "../lib/glance";
import { LineChart } from "../components/Charts";
import type { Range } from "../lib/stats";
import { addDays, atMinute, dayLabel, localDay } from "../lib/time";
import { useNow } from "./Today";
import { notice, WINDOW_DAYS, type Report } from "../lib/findings";
import { noticedClaim } from "../lib/record";
import { Loop } from "../components/Loop";
import { ThreeThings } from "../components/ThreeThings";
import { FindingRow } from "../components/FindingRow";
import { DidntHold, RecordLine, RecordScore, useKeepClaims, useRecord } from "../components/Record";
import { useEnrich } from "../components/useEvidence";
import { StackCheckPanel } from "../components/StackCheck";
import { LeadExtras, useScout, WorthALook, type Scouted } from "../components/Scout";
import { sameAsNoticed } from "../lib/findlist";
import { Experiments, useAiUnread } from "../components/Ai";
import type { GraphFocus } from "../components/MasterGraph";
import { DOSE_MIN_DAYS, doseCompare } from "../lib/dose";
import { ConnectDots } from "../components/ConnectDots";
import { LinkMapCard, LookAt } from "../components/LinkMap";
import { TrendWall } from "../components/TrendWall";
import { SinceLast } from "../components/SinceLast";
import { LookBack } from "../components/LookBack";
import { RecoveryCard } from "../components/RecoveryCard";
import { ForecastCard } from "../components/Forecast";
import { FromClaude } from "../components/FromClaude";
import { HowYouCompare } from "../components/HowYouCompare";
import { WhyToday } from "../components/WhyToday";
import { FromYourData } from "../components/FromYourData";
import { AroundSteps } from "../components/AroundSteps";
import { YouByDoing } from "../components/YouByDoing";
import { Nutrients } from "../components/Nutrients";
import { BestDays } from "../components/BestDays";
import { Ripples } from "../components/Ripples";
import { Combos } from "../components/Combos";
import { currentKg } from "../lib/body";

const f1 = (v: number) => v.toFixed(1);
const sgn = (v: number, f = f1) => `${v >= 0 ? "+" : "−"}${f(Math.abs(v))}`;

/** What each page is about, under its title. */
const PAGE_SUB: Record<string, string> = {
  three: "This week",
  week: "How you're doing: every trend, what to look at, and your week against your own usual weeks.",
  body: "Your nights, your heart, and how you felt.",
  intake: "What you ate and drank, and your weight.",
  training: "What you trained, and what you took.",
  lab: "What goes with what, your body's own numbers, everything on one timeline, and how the numbers are made.",
};
/** The period switch matters on these pages only. */
const PERIOD_PAGES = new Set(["week", "body", "intake", "training"]);

/** True on a phone-width screen, kept current. */
function usePhone() {
  const q = "(max-width: 700px)";
  const [on, setOn] = useState(() => typeof matchMedia !== "undefined" && matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return on;
}

/** A phone tab from the URL; an unknown `#insights/x` keeps the current one. */
const ALL_TABS = TABS.map(([t]) => t);
/** An old page's name (#insights/sleep) opens its new page (Body); the section is jumped to once it's there. */
const tabOf = (t?: string) => (t && ALL_TABS.includes(tabFor(t)) ? tabFor(t) : undefined);
const partOf = (t?: string) => (t && Object.values(PARTS).some((ps) => ps.some(([x]) => x === t)) && !ALL_TABS.includes(t) ? t : undefined);

export function Insights() {
  const now = useNow(60_000), aiNew = useAiUnread();
  const s = useStore((x) => x);
  const band = useBand().data;
  // With the band's nights the Sleep page is the band's (components/Sleep.tsx); the old rating panels are its fallback.
  const bandNights = !!band?.sleep.some((x) => !x.nap);
  const today = localDay(now);
  const data = useMemo(() => lanes(s.entries, s.workouts, s.supplements, s.settings, now), [s.entries, s.workouts, s.supplements, s.settings, now]);
  const facts = useMemo(() => dailyFacts(s.entries, s.workouts, s.settings, addDays(today, -89), today), [s.entries, s.workouts, s.settings, today]);
  const logged = useMemo(() => new Set(facts.filter((f) => f.logged).map((f) => f.day)), [facts]);
  const sample = s.entries.some((e) => e.id.startsWith("sample:"));
  const gdays = useMemo(() => glanceDays(s.entries, s.workouts, s.settings, addDays(today, -119), today), [s.entries, s.workouts, s.settings, today]);
  const scouted = useScout();
  const [focus, setFocus] = useState<GraphFocus | null>(null);
  const [period, setPeriod] = useState<7 | 30 | 84>(30);
  // One page at a time, on a laptop (sidebar) and a phone (tabs); #insights/<page> opens one directly.
  const phone = usePhone();
  const [tab, setTab] = useState<string>(() => tabOf(readRoute()[1]) ?? "three");
  // the section an old page's name pointed at (#insights/heart → Body, at Heart), jumped to once it's drawn
  const [jump, setJump] = useState<string | undefined>(() => partOf(readRoute()[1]));
  const [parts, setParts] = useState<[string, string][]>([]);
  // Tabs with something in them (SectionBar finds out after render; until then assume all, so a phone never paints the whole page first).
  const [tabs, setTabs] = useState<string[]>(ALL_TABS);
  const onTabs = useCallback((ts: string[]) => setTabs((p) => (p.join() === ts.join() ? p : ts)), []);
  const nothing = s.entries.length === 0;
  // The first page is up before the heavy ones behind it are drawn (they're what decides which pages the list has).
  const [rest, setRest] = useState(tab !== "three");
  useEffect(() => { if (rest) return; const t = setTimeout(() => setRest(true), tab === "three" ? 700 : 0); return () => clearTimeout(t); }, [rest, tab]);
  // The open page: one with content (else the first), and none — everything — when there is only one.
  const shown = tab === "three" && !nothing ? "three" : tabs.length >= 2 ? (tabs.includes(tab) ? tab : tabs[0]) : undefined;
  // Timeline: Read (the panes) or Compare (two things against each other) — #insights/timeline/compare.
  const [cmp, setCmp] = useState(() => location.hash.split("/")[2] === "compare");
  const cmpRef = useRef(cmp);
  useEffect(() => { cmpRef.current = cmp; }, [cmp]);
  const openTab = useCallback((t: string) => { setTab(t); history.replaceState(null, "", `#insights/${t}${t === "lab" && cmpRef.current ? "/compare" : ""}`); window.scrollTo(0, 0); }, []);
  // from the first page's lines: a real step, so Back comes home to it
  const openSec = useCallback((sec: string) => { location.hash = `insights/${sec}`; window.scrollTo(0, 0); }, []), slow = Math.floor(now / 600_000) * 600_000;
  const setMode = (on: boolean) => { setCmp(on); cmpRef.current = on; history.replaceState(null, "", `#insights/lab${on ? "/compare" : ""}`); };
  const toPart = (sec: string) => { document.querySelector(`.inst [data-sec="${sec}"]`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  // Swipe sideways to the next or previous tab — but not on anything that already drags sideways
  // (the timeline, its overview, the tab bar, wide tables) or on a form control.
  const inst = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = inst.current; if (!el || !shown || !phone) return;
    let start: { x: number; y: number; t: number } | null = null;
    const sideways = (n: Element | null): boolean => {
      for (; n && n !== el; n = n.parentElement) {
        if (n.matches("canvas, input, select, textarea, [role=slider], .secbar")) return true;
        if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
      }
      return false;
    };
    const down = (e: TouchEvent) => { start = e.touches.length === 1 && !sideways(e.target as Element) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp } : null; };
    const up = (e: TouchEvent) => {
      if (!start) return; const p = e.changedTouches[0];
      const next = swipeTo(tabs, shown, p.clientX - start.x, p.clientY - start.y, e.timeStamp - start.t); start = null;
      if (next) openTab(next);
    };
    el.addEventListener("touchstart", down, { passive: true }); el.addEventListener("touchend", up, { passive: true });
    return () => { el.removeEventListener("touchstart", down); el.removeEventListener("touchend", up); };
  }, [shown, tabs, openTab, phone]);
  useEffect(() => { const on = () => { const [page, r] = readRoute(), t = tabOf(r); if (page !== "insights") return; if (t) setTab(t); else if (!r) setTab("three"); setJump(partOf(r)); if (r === "timeline" || r === "lab") setCmp(location.hash.split("/")[2] === "compare"); }; addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  // the open page's sections with something in them (after it's drawn), and the jump an old page's name asked for
  useEffect(() => { const t = setTimeout(() => setParts(shown ? partsOnPage(shown) : []), 50); return () => clearTimeout(t); }, [shown, s.entries.length, band]);
  useEffect(() => {
    if (!jump || tabFor(jump) !== shown) return;
    const t = setTimeout(() => { toPart(jump); setJump(undefined); }, 250);
    return () => clearTimeout(t);
  }, [jump, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const showOnGraph = (f: GraphFocus) => { setFocus(f); cmpRef.current = false; setCmp(false); openTab("lab"); setJump("timeline"); };
  const enrich = useEnrich();
  const report = useMemo(() => notice(s.entries, s.goals, now, currentKg(s.entries, s.settings.bodyKg, now), { workouts: s.workouts, supplements: s.supplements, settings: s.settings, enrich }), [enrich, s.entries, s.goals, now, s.settings, s.workouts, s.supplements]);
  // Show a section only once there's something in it; list the rest in one line each, so a new
  // account sees a short page instead of ten empty panels (owner: "looks really complex").
  const has = useMemo(() => {
    const kinds = new Set(s.entries.map((e) => e.kind));
    const workoutsPerExercise = new Map<string, Set<string>>();
    s.entries.forEach((e) => { if (e.kind === "set") workoutsPerExercise.set(e.exercise, (workoutsPerExercise.get(e.exercise) ?? new Set()).add(e.workoutId)); });
    return {
      food: kinds.has("food"),
      caffeine: facts.some((d) => d.caffeineMg > 0 || d.alcoholG > 0),
      strength: [...workoutsPerExercise.values()].some((w) => w.size >= 2),
      sets: kinds.has("set"),
      supps: kinds.has("supp"),
      // PLAN 146: cardio on its own is training too
      cardio: s.workouts.some((w) => w.kind === "cardio" && w.endedAt != null),
    };
  }, [s.entries, s.workouts, facts]);
  const locked: [string, string][] = [
    !has.strength && ["Your lifts", "log the same exercise in three workouts"],
    !has.sets && ["Training load", "log a workout"],
    !has.supps && ["Supplements", "tick your stack on Today"],
  ].filter((x): x is [string, string] => !!x);
  // A small live number beside each page in the laptop sidebar.
  const values = useMemo(() => {
    const v: Record<string, string> = {}, todays = s.entries.filter((e) => localDay(e.at) === today);
    const hr = band?.hr.at(-1); if (hr && now - hr[0] < 3 * 3600_000) v.heart = `${Math.round(hr[1])} bpm`;
    const night = band ? lastNight(band.sleep, now) : null;
    const rated = todays.filter((e) => e.kind === "sleep").at(-1);
    if (night?.asleepMin != null) v.sleep = `${Math.floor(night.asleepMin / 60)} h ${String(Math.round(night.asleepMin % 60)).padStart(2, "0")}`;
    else if (rated?.kind === "sleep") v.sleep = `${rated.rating}/10`;
    const moods = todays.flatMap((e) => (e.kind === "feel" && e.mood != null ? [e.mood] : []));
    if (moods.length) v.mind = (moods.reduce((a, b) => a + b, 0) / moods.length).toFixed(1);
    const kcal = todays.reduce((a, e) => a + (e.kind === "food" ? e.macros.kcal : 0), 0);
    if (kcal) v.intake = `${Math.round(kcal).toLocaleString("en-GB")} kcal`;
    const week = s.workouts.filter((w) => now - w.startedAt < 7 * 86_400_000).length;
    if (week) v.training = `${week} this wk`;
    // the five pages (item 2): Body shows last night's sleep, else the heart rate
    if (v.sleep ?? v.heart) v.body = (v.sleep ?? v.heart)!;
    if (report.found.length) v.connections = `${report.found.length} found`;
    return v;
  }, [s.entries, s.workouts, band, now, today, report]);

  return (
    <div className="ins-shell">
    {!nothing && <SectionBar pending={!rest} version={`${s.entries.length}-${period}-${tab}-${band ? 1 : 0}-${rest}`} tab={shown ?? tab} onTabs={onTabs} onTab={openTab} values={values} />}
    <div className="inst" ref={inst} data-tab={nothing ? undefined : shown}>
      {/* item 2: inside Body and Lab, a chip a section — a tap goes to it */}
      {!nothing && parts.length > 1 && <nav className="secparts" aria-label="Sections">{parts.map(([x, name]) => <button type="button" key={x} data-part={x} onClick={() => toPart(x)}>{name}</button>)}</nav>}
      <header>
        <div>
          <h1>{shown && shown !== "three" ? TABS.find(([t]) => t === shown)?.[1] : "Insights"}</h1>
          <p>{shown ? PAGE_SUB[shown] : "Your week against your own usual weeks — never against other people. Then every metric on one timeline, and what goes with better or worse days, with how sure each one is."}</p>
        </div>
        <div className="ins-ctrls">
          {/* PLAN 258 (owner, 9 Dec: "merge the ai tab to insigths, add a button") */}
          <a href="#ai" className="ins-ai">Ask AI{aiNew > 0 && <b aria-label={`${aiNew} new`}>{aiNew > 9 ? "9+" : aiNew}</b>}</a>
          {sample && <span className="badge">INCLUDES SAMPLE DATA · remove it in Settings</span>}
          {!nothing && shown === "lab" && <div className="iseg" role="group" aria-label="Read or compare">
            <button type="button" aria-pressed={!cmp} onClick={() => setMode(false)}>Read</button>
            <button type="button" aria-pressed={cmp} onClick={() => setMode(true)}>Compare</button>
          </div>}
          {!nothing && (!shown || PERIOD_PAGES.has(shown)) && <div className="iseg" role="group" aria-label="Period for the charts">
            {([[7, "7 days"], [30, "30 days"], [84, "12 weeks"]] as const).map(([n, l]) => <button type="button" key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>{l}</button>)}
          </div>}
        </div>
      </header>
      {nothing && <div className="needs">Nothing logged yet. Log food, drinks and supplements for a few days and this fills in — or load sample data in Settings to see what it will look like.</div>}
      {nothing && <Loop days={[]} today={localDay(now)} />}
      {!nothing && (shown ?? tab) === "three" && <ThreeThings now={slow} report={report} onOpen={openSec} />}
      <Tip />
      {rest && <>
      {/* PLAN 207: every trend first (owner, 11 Nov: "nice letsgo. build all") */}
      {/* PLAN 225 (owner, 17 Nov: "3"): what changed since the last visit, first */}
      {!nothing && (shown ?? tab) === "week" && <SinceLast now={now} />}
      {/* PLAN 243: the look-back on the plan (Tempo), then the reads that left Today (owner, 2 Dec: "more about today: i think
          this can be removed. we should focus more on the actually useful info") */}
      {(shown ?? tab) === "week" && <LookBack now={now} />}
      {(shown ?? tab) === "week" && <div className="ins-reads" data-sec="week">
        <RecoveryCard now={now} />
        <ForecastCard now={now} />
        <FromClaude now={now} />
        <HowYouCompare now={now} />
        <WhyToday now={now} />
        <FromYourData now={now} />
      </div>}
      {/* PLAN 229: a step a measure took, what moved with it, and a test */}
      {!nothing && (shown ?? tab) === "week" && <AroundSteps now={now} />}
      {!nothing && (shown ?? tab) === "week" && <YouByDoing now={now} />}
      {!nothing && (shown ?? tab) === "intake" && <Nutrients now={now} />}
      {!nothing && <TrendWall now={now} />}
      {/* renovation part 3: the outcome that's slipping, and what goes with it */}
      {!nothing && <LookAt now={now} />}
      {!nothing && <Glance now={now} trendDays={period} report={report} />}
      {!nothing && <div className="gl" data-sec="week"><Top days={gdays} /></div>}
      {/* item 2 (14 Nov): the page order is the reading order — Body: sleep, heart, mind; Lab: findings, body lab, the timeline, data */}
      {!nothing && <SleepNights data={data} band={band} now={now} entries={s.entries} halfLifeMin={s.settings.halfLifeMin} />}
      {!nothing && <HeartPage data={data} band={band} now={now} entries={s.entries} halfLifeMin={s.settings.halfLifeMin} />}
      {!nothing && <MindPage data={data} band={band} now={now} entries={s.entries} halfLifeMin={s.settings.halfLifeMin} days={gdays} period={period} />}
      {!nothing && <Mind days={gdays} now={now} period={period} />}
      {!nothing && <Connections days={gdays} />}
      {!nothing && <div data-sec="connections" className="sec-wrap"><LinkMapCard now={now} /><ConnectDots now={now} /><BestDays now={now} /><Combos now={now} /><Ripples now={now} /><OneList report={report} items={scouted} onShow={showOnGraph} /></div>}
      {!nothing && <BodyLab band={band} entries={s.entries} now={now} active={shown === "lab" || !shown} />}
      {!nothing && (cmp && shown === "lab" ? <Compare data={data} band={band} now={now} logged={logged} />
        : <MasterGraph data={data} supplements={s.supplements} focus={focus} days={gdays} band={band} onView={loadBandBefore} />)}
      {!nothing && <Body days={gdays} period={period} now={now} bandNights={bandNights} />}
      {!nothing && (has.sets || has.cardio) && <TrainingPage now={now} />}
      {!nothing && (has.sets || has.supps) && <>
        <div className="gl-group" id="ins-training" data-sec="training"><h2>Training &amp; stack</h2><span>what you trained, what you took</span></div>
        <div className="gl" data-sec="training"><TrainingLoad now={now} period={period} /><SuppMatrix days={gdays} period={period} /></div>
      </>}
      <div className="pgrid" data-sec="training">
        <DoseEffects />
        <SuppAfter band={band} data={data} />
        <Experiments />
        <StackCheckPanel />
        {locked.length > 0 && (
          <section className="p w12">
            <h2>Unlocks as you log <span>{locked.length} more sections</span></h2>
            <ul className="notes">{locked.map(([name, how]) => <li key={name}><b>{name}</b>: {how}</li>)}</ul>
          </section>
        )}
      </div>
      {!nothing && <>
        <div className="gl-group" id="ins-data" data-sec="data"><h2>Your data</h2><span>how complete the picture is, and how the numbers are made</span></div>
        <div className="gl" data-sec="data"><Coverage days={gdays} /><Methods /></div>
      </>}
      </>}
    </div>
    </div>
  );
}

/* ------------------------------------------------------------------ One list */

/**
 * Insights → Findings, one list (PLAN 195; owner, 4 Nov: "1" — "this goes with that" was in six places): the app's
 * score, then what it's sure of (Noticed), then what's worth a look (Leads) — a lead Noticed already answers isn't listed
 * again — and at the end what's still being checked, what was checked and does nothing, and what didn't hold. The
 * Connections chart above is the overview of every comparison.
 */
function OneList({ report, items, onShow }: { report: Report; items: Scouted[]; onShow: (f: GraphFocus) => void }) {
  const all = useRecord();
  const { same, lineOf, twinOf, rec } = useMemo(() => {
    // each Noticed card's twins among the leads; the card shows the oldest record of them (a lead said in September keeps
    // its history), and the score and the folds count each finding once
    const same = new Set<string>(), lineOf = new Map<string, string>(), drop = new Set<string>();
    for (const f of report.found) {
      const own = noticedClaim(f, "")?.id, twins = items.filter((x) => sameAsNoticed(x.p, [f]));
      twins.forEach((x) => same.add(x.p.id));
      const ids = [own, ...twins.map((x) => `lead:${x.p.id}`)].filter((id): id is string => !!id && all.has(id))
        .sort((a, b) => all.get(a)!.c.said.localeCompare(all.get(b)!.c.said));
      if (ids.length) { lineOf.set(f.id, ids[0]); ids.slice(1).forEach((id) => drop.add(id)); }
    }
    // the twin lead itself: its drawing and its actions go on the card (the strongest, when more than one says it)
    const twinOf = new Map(report.found.flatMap((f) => { const t = items.filter((x) => sameAsNoticed(x.p, [f])).sort((a, b) => a.p.p - b.p.p)[0]; return t ? [[f.id, t] as const] : []; }));
    return { same, lineOf, twinOf, rec: drop.size ? new Map([...all].filter(([id]) => !drop.has(id))) : all };
  }, [report.found, items, all]);
  // which rows are open: the first — the most sure — to start, then as you tap (PLAN 197, A)
  const first = useMemo(() => {
    const sure = report.found.find((f) => noticedClaim(f, "")), lead = items.find((x) => !same.has(x.p.id));
    return sure ? `n:${sure.id}` : lead ? `s:${lead.p.id}` : report.found[0] ? `n:${report.found[0].id}` : null;
  }, [report.found, items, same]);
  const [opened, setOpened] = useState<Set<string> | null>(null);
  const isOpen = (id: string) => (opened ?? new Set(first ? [first] : [])).has(id);
  const toggle = (id: string) => setOpened((o) => { const s = new Set(o ?? (first ? [first] : [])); if (s.has(id)) s.delete(id); else s.add(id); return s; });
  // Today's line for a finding opens its row here (FindingRow openFinding)
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; setOpened((o) => new Set([...(o ?? (first ? [first] : [])), id])); };
    window.addEventListener("finding:open", on);
    return () => window.removeEventListener("finding:open", on);
  }, [first]);
  if (!report.found.length && items.length === same.size && !report.checking.length && !report.none.length && !rec.size) return null;
  return (
    <section className="findings" id="findings" aria-label="What goes with what">
      <h2>What goes with what <span>from your own days · compared fairly · each one once, most sure first</span></h2>
      <RecordScore rec={rec} />
      <Noticed report={report} lineOf={lineOf} twinOf={twinOf} rec={all} onShow={onShow} isOpen={isOpen} toggle={toggle} />
      <WorthALook items={items} hide={same} rec={all} onShow={onShow} isOpen={isOpen} toggle={toggle} />
      <div className="fl-folds">
        {report.checking.length > 0 && <div className="checking">
          <h3>Still checking</h3>
          {/* the questions' rows fold after three; the other asks (rate more, weigh in…) always show */}
          {(() => { const fx = report.checking.filter((c) => c.id.startsWith("fx-")), shown = new Set([...report.checking.filter((c) => !c.id.startsWith("fx-")), ...fx.slice(0, 3)].map((c) => c.id)), rest = fx.slice(3);
            return <>{report.checking.filter((c) => shown.has(c.id)).map((c) => <CheckRow key={c.id} c={c} />)}
              {rest.length > 0 && <details className="chk-more"><summary>{rest.length} more waiting on days</summary>{rest.map((c) => <CheckRow key={c.id} c={c} />)}</details>}</>; })()}
          <p className="note chk-why">Each needs 5+ days with and 5+ without before it says anything — fewer, and chance looks like a pattern. Other things that changed on the same days can still explain one that shows; an experiment on you can tell.</p>
        </div>}
        {report.none.length > 0 && <details className="checking none">
          <summary>Checked — no effect <span>{report.none.length}</span></summary>
          <ul className="notes">{report.none.map((q) => <li key={q.id}>{q.text}</li>)}</ul>
        </details>}
        <DidntHold rec={rec} />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Noticed */

/** What the findings engine has to say: cards with their evidence, then what it's still checking. */
function Noticed({ report: all, lineOf, twinOf, rec, onShow, isOpen, toggle }: { report: Report; lineOf: Map<string, string>; twinOf: Map<string, Scouted>; rec: ReturnType<typeof useRecord>; onShow: (f: GraphFocus) => void; isOpen: (id: string) => boolean; toggle: (id: string) => void }) {
  // PLAN 137: a finding he hid after the month's overall check stays out, listed under the rest
  const checks = useStore((s) => s.ai.checks);
  const hidden = new Set((checks ?? []).filter((c) => c.hidden).map((c) => c.id));
  const report = { ...all, found: all.found.filter((f) => !hidden.has(`n:${f.id}`)) };
  // each finding shown is kept in the app's record and re-checked on the days since (PLAN 188 phase 3)
  useKeepClaims(useMemo(() => report.found.flatMap((f) => noticedClaim(f, "") ?? []), [report.found.map((f) => f.id).join("|")])); // eslint-disable-line react-hooks/exhaustive-deps
  if (!report.found.length && ![...hidden].some((id) => id.startsWith("n:"))) return null;
  return (
    <section className="noticed" id="noticed" aria-label="Noticed">
      {/* what it's sure goes with what, then your usuals (PLAN 195: one list, grouped) */}
      {([["sure", report.found.filter((f) => noticedClaim(f, ""))], ["you", report.found.filter((f) => !noticedClaim(f, ""))]] as const).map(([g, fs]) => fs.length > 0 && <Fragment key={g}>
      <h3 className="fl-group">{g === "sure" ? <>Clear <span>· {fs.length} · the app is sure</span></> : <>About you <span>· your usuals, worked out from your days</span></>}</h3>
      <div className="ncards">
        {fs.map((f) => { const line = lineOf.get(f.id) ?? noticedClaim(f, "")?.id; return (
          <FindingRow className="ncard" key={f.id} id={`n-${f.id}`} k={`${f.area} · ${f.sure}`} title={f.title} value={<>{f.value}<small>{f.unit}</small></>}
            state={line ? rec.get(line)?.r.state : null} flag={<AiCheckTag id={`n:${f.id}`} />} open={isOpen(`n:${f.id}`)} onToggle={() => toggle(`n:${f.id}`)}>
            {line && <RecordLine id={line} rec={rec} />}
            <p>{f.detail}</p>
            {f.chart?.kind === "trend" && (() => {
              const c = f.chart, days = c.days ?? WINDOW_DAYS;
              const ys = c.pts.map((p) => p[1]);
              const lo = Math.floor(Math.min(...ys) - 0.3), hi = Math.ceil(Math.max(...ys) + 0.3);
              return <LineChart label={f.title} h={120} lo={lo} hi={hi} xs={[0, days - 1]} yfmt={(v) => v.toFixed(1)}
                xlabels={[[0, dayLabel(atMinute(c.firstDay, 720)).slice(4)], [days - 1, "today"]]}
                series={[{ pts: c.pts, color: "var(--wt)", dots: true, line: false, dotOpacity: 0.8 }, { pts: c.fit, color: "var(--i-ink)", width: 1.5, end: true }]} />;
            })()}
            {f.chart?.kind === "compare" && <CompareBars c={f.chart} />}
            <p className="ev">{f.evidence}</p>
            {/* the lead that says the same (PLAN 195): its 4 weeks drawn and its actions, here instead of a second card */}
            {twinOf.get(f.id) && <div className="n-lead"><div className="k">also a lead · {twinOf.get(f.id)!.p.text}</div><LeadExtras x={twinOf.get(f.id)!} onShow={onShow} /></div>}
            <AiCheckLabel id={`n:${f.id}`} />
            <TellAi where="Insights → Noticed" label={f.title} finding={`${f.title} — ${f.value}${f.unit ? ` ${f.unit}` : ""} (${f.area}, ${f.sure}). ${f.detail} Evidence: ${f.evidence}`} />
          </FindingRow>
        ); })}
      </div></Fragment>)}
      <HiddenByYou prefix="n:" />
    </section>
  );
}

/** Two averages side by side: days with the thing vs without, on the outcome's own scale. */
function CompareBars({ c }: { c: Extract<NonNullable<Report["found"][number]["chart"]>, { kind: "compare" }> }) {
  const max = c.unit === "points" ? 10 : Math.max(...c.values) * 1.1;
  const fmt = (v: number) => (c.unit === "points" ? v.toFixed(1) : Math.round(v).toLocaleString("en-GB"));
  return (
    <div className="cmp" role="img" aria-label={`${c.labels[0]} ${fmt(c.values[0])}, ${c.labels[1]} ${fmt(c.values[1])}`}>
      {c.values.map((v, i) => (
        <div className="cmp-row" key={i}>
          <span>{c.labels[i]}</span>
          <span className="cmp-bar"><i className={i ? "off" : "on"} style={{ width: `${Math.max(2, (v / max) * 100)}%` }} /></span>
          <b>{fmt(v)}</b><small>{c.ns[i]} days</small>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ strength */



/* ------------------------------------------------------------------ supplements */

function RangeCell({ r, f = f1, unit = "" }: { r: Range; f?: (v: number) => string; unit?: string }) {
  return <>{sgn(r.value, f)}{unit} <span className="dimt">[{sgn(r.lo, f)}, {sgn(r.hi, f)}]</span></>;
}

/** Higher vs lower dose (lib/dose): shown once a supplement has been taken at two doses. */
function DoseEffects() {
  const entries = useStore((s) => s.entries);
  const supps = useStore((s) => s.supplements);
  const list = useMemo(() => doseCompare(entries, supps), [entries, supps]);
  if (!list.length) return null;
  return (
    <section className="p" id="doses">
      <h2>Higher vs lower dose <span>next day, and that night's sleep</span></h2>
      <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Days on each dose compared, once there are {DOSE_MIN_DAYS}+ of each. A dose change is also a change in time: if something else changed the same week, it shows up here too.</p>
      {list.map((c) => {
        const rows = c.rows.filter((r) => r.hi != null || r.lo != null);
        return (
          <div key={c.suppId} className="sub">
            <h3>{c.name} · {c.hi.dose} ({c.hi.days} days) vs {c.lo.dose} ({c.lo.days} days)</h3>
            {c.need > 0 && <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>Needs {c.need} more day{c.need === 1 ? "" : "s"} on {c.hi.days < c.lo.days ? c.hi.dose : c.lo.dose} before it compares.</p>}
            {rows.length > 0 && <div className="tw"><table><tbody>
              <tr><th /><th className="n">{c.hi.dose}</th><th className="n">{c.lo.dose}</th><th className="n">Diff [95%]</th></tr>
              {rows.map((r) => (
                <tr key={r.metric}><td>{r.metric === "sleep" ? "sleep" : r.metric}</td>
                  <td className="n">{r.hi != null ? f1(r.hi) : "—"}</td><td className="n">{r.lo != null ? f1(r.lo) : "—"}</td>
                  <td className="n">{r.diff ? <><RangeCell r={r.diff} /> <span className={`tag ${r.diff.clear ? "s" : "w"}`}>{r.diff.clear ? (r.diff.value > 0 ? "higher: more" : "higher: less") : "unclear"}</span></> : <span className="dimt">—</span>}</td></tr>
              ))}
            </tbody></table></div>}
          </div>
        );
      })}
    </section>
  );
}

/** One "still checking" row: the question, what it needs, how far along (PLAN 227: all of them, three shown). */
function CheckRow({ c }: { c: { id: string; question: string; missing: string; progress: number } }) {
  return (
    <div className="chk">
      <span>{c.question}<small>needs {c.missing}</small></span>
      <span className="bar" aria-label={`${Math.round(c.progress * 100)}% of the data needed`}><i style={{ width: `${Math.round(c.progress * 100)}%` }} /></span>
    </div>
  );
}
