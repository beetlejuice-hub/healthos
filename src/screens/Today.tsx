import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GapPrompt } from "../components/TaskAccess";
import { SayBox } from "../components/SayBox";
import { dayScore, weakest, type DayScore } from "../lib/dayscore";
import { ExperimentDid, ExperimentStrip } from "../components/ExperimentStrip";
import { CheckInCard } from "../components/CheckIn";
import { AUTO_END } from "../lib/training";
import { NoticeBox } from "../components/NoticeBox";
import { DayLine, DayMore } from "../components/DayLine";
import { TheRead } from "../components/TheRead";
import { useJournalReader } from "./Journal";
import { useAutoThreads } from "../components/useAutoThreads";
import { FoodGapAsk } from "../components/FoodGapAsk";
import { SmokeAsk } from "../components/SmokeAsk";
import { GuardBox } from "../components/GuardBox";
import { checkWeight, type Guard } from "../lib/sanity";
import { act, offerUndo, useStore } from "../lib/store";
import { DRINKS } from "../lib/drinks";
import { nowItems, QUIET_MS } from "../lib/today";
import { StackAlert } from "../components/StackCheck";
import { bloodMg, caffeineAt, caffeineInBlood, latestDoseFor } from "../lib/caffeine";
import { bedtimeVerdict, CAF_SLEEP, chartMax, personalSleep, ratedNights, tierOf, tonightsBed, type Personal } from "../lib/caffeine-sleep";
import { caffeineDoses } from "../lib/insights";
import { add, byDay, macrosOf, ZERO } from "../lib/nutrition";
import { atMinute, clock, dayLabel, localDay, MIN, addDays, quarterDown } from "../lib/time";
import { go, OPEN_CARD, openCard } from "../lib/nav";
import { ForYou, type Ask } from "../components/ForYou";
import { BodyWatch } from "../components/BodyWatch";
import { NightCheckAsk } from "../components/NightCheckAsk";
import { BreakOrDone, RateWorkout, useAutoFinish } from "../components/AutoFinish";
import { BandAlarm } from "../components/BandAlarm";
import { TipAsk } from "../components/TipAsk";
import { WeekAsk } from "../components/WeekReport";
import { WatchAsk, WatchDoneAsk } from "../components/Watching";
import { FoldCard } from "../components/FoldCard";
import type { Drink, Entry, EntryOf, Slot } from "../lib/types";
import { answerSlot, SLOTS, slotsOf } from "../lib/types";
import { dueOn, scheduleToday } from "../lib/schedule";
import { parseFat } from "../lib/bodyfat";
import { HowNow } from "../components/HowNow";
import { openSuppAfter } from "../components/SuppAfter";
import { SuppAmount } from "../components/SuppAmount";
import { SuppQuick } from "../components/SuppQuick";
import { Tonight } from "../components/Tonight";
import { extrasOn } from "../lib/supplog";
import { CatchUp } from "../components/CatchUp";
import { MealStackAsk } from "../components/SuppSheet";
import { UsualPicker, useStackCount } from "../components/TodayParts";
import { BodyNow } from "../components/HomeParts";
import { NeedRow, SoFar, type Tile } from "../components/TodayOne";
import type { Rec as RecLine } from "../components/TodayTop";
import { STEPS_GOAL } from "../lib/startnext";
import { ASK_AGAIN_MS, FEEL_KEYS, latestFeel } from "../lib/feel";
import { nights } from "../lib/sleep";
import { FoodDay } from "../components/FoodDay";
import { momentOf } from "../lib/moment";
import { restDay } from "../lib/programs";
import { balance } from "../lib/burn";
import { useBand } from "../lib/band-client";
import { Brief, type BriefStack } from "../components/Brief";
import { useWeekStory, WeekStory } from "../components/WeekStory";

/**
 * The current time, re-read on every render and re-rendered every `ms` while open. Read fresh
 * rather than cached in state: a coffee logged a second ago must count as already drunk, not as
 * a dose from the future (found in the first click-through: "+ Usual coffee" left the card at 2 mg).
 */
export function useNow(ms = 30_000) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
  return Date.now();
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");
/** A due item's name in "next: …": "Morning stack", not the whole list of what's in it. */
const shortTitle = (t: string) => (t.length <= 28 ? t : t.split(":")[0].trim());
/** The cards a tile opens under the tiles (owner, 28 Oct, review part 1: "tiles, tap for details"). */
const TILE_CARDS = ["fuel", "caffeine", "stack", "feel"];
/** "More for today" stays open this long, so a look at another page and back doesn't close it; then Today is one screen again. */
const MORE_KEY = "healthos.today.more", MORE_MS = 30 * MIN;
/** Opened from the Home Screen of a phone: no browser bars, but the clock and the home bar are drawn over the page. */
const onHome = (navigator as { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone) and (max-width: 500px)").matches;
const moreOpen = () => { try { const v = localStorage.getItem(MORE_KEY); return v === "always" || Date.now() < Number(v); } catch { return false; } };

/** caffeineAt already counts under 10 mg as none (CLEAR_MG), so 0 means cleared. */
const mgText = (mg: number) => (mg === 0 ? "none" : `${mg} mg`);

export function Today() {
  const earlier = useRef<(title: string, at: number) => void>(null);
  const now = useNow();
  const s = useStore((x) => x);
  const day = localDay(now);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [pickUsual, setPickUsual] = useState(false);
  const [foodDay, setFoodDay] = useState<string | null>(null);
  // the card that's open, and which row of tiles it's under: the four on the first screen, or the ones under "More"
  const [open1, setOpen1] = useState<{ card: string; under: "top" | "more" } | null>(null), opened = open1?.card ?? null;
  const [more, setMoreOpen] = useState(moreOpen);
  const setMore = (on: boolean) => { setMoreOpen(on); if (!on && open1?.under === "more") setOpen1(null); try { if (on) localStorage.setItem(MORE_KEY, String(Date.now() + MORE_MS)); else localStorage.removeItem(MORE_KEY); } catch { /* this visit only */ } };
  const [waiting, setWaiting] = useState(0), [fresh, setFresh] = useState<{ n: number; read: "morning" | "evening" | null }>({ n: 0, read: null });
  const onNew = useCallback((n: number, read: "morning" | "evening" | null) => setFresh((f) => (f.n === n && f.read === read ? f : { n, read })), []);
  // "Pick…" and anything else that sends you to the stack, caffeine or food card opens it under the tiles
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (TILE_CARDS.includes(id)) setOpen1({ card: id, under: "top" }); };
    window.addEventListener(OPEN_CARD, on);
    return () => window.removeEventListener(OPEN_CARD, on);
  }, []);
  const moment = momentOf(now);
  const stack = useStackCount(now);

  // "Another one now" is phrased around the drink you'd actually have next: your usual one if chosen.
  const coffeeMg = s.settings.usualDrink?.caffeineMg || s.settings.coffeeMg;
  const items = useMemo(() => nowItems({ now, entries: s.entries, supplements: s.supplements, goals: s.goals, ...s.settings }), [now, s.entries, s.supplements, s.goals, s.settings]);
  const shown = items.filter((i) => !dismissed.includes(i.id));
  const todays = s.entries.filter((e) => localDay(e.at) === day);
  const totals = todays.reduce((a, e) => { const m = macrosOf(e); return m ? add(a, m) : a; }, ZERO);
  const doses = caffeineDoses(s.entries);
  const bed = tonightsBed(now, s.settings.bedMinute);
  const personal = useMemo(() => personalSleep(ratedNights(s.entries, s.settings.halfLifeMin, s.settings.bedMinute)), [s.entries, s.settings.halfLifeMin, s.settings.bedMinute]);
  // now: what's reached your blood; a drink is sipped and absorbed over the hour after it's logged (PLAN 86)
  const cafNow = Math.round(caffeineInBlood(doses, now, s.settings.halfLifeMin));
  const cafComing = Math.round(caffeineAt(doses, now, s.settings.halfLifeMin)) - cafNow;
  const cafBed = Math.round(caffeineAt(doses.filter((d) => d.at <= now), bed, s.settings.halfLifeMin));
  // calories burned from the band, today so far and yesterday's whole day (PLAN 83)
  const band = useBand().data, bandKcal = band?.kcal;
  const burned = bandKcal?.[day] ?? null;
  // yesterday's whole-day food score (lib/dayscore): a finished day — today's isn't over
  const yScore = useMemo(() => dayScore(s.entries, s.foods, s.goals, s.settings.bedMinute, addDays(localDay(now), -1)), [s.entries, s.foods, s.goals, s.settings.bedMinute, now]);
  const yday = (() => {
    const y = addDays(day, -1), b = bandKcal?.[y], d = byDay(s.entries).get(y);
    return b != null && d?.logged ? { ate: d.totals.kcal, burned: b } : null;
  })();
  const usual = (() => {
    const d = [...byDay(s.entries).values()].filter((x) => x.logged && x.day < day).slice(-14);
    return d.length ? d.reduce((a, x) => a + x.totals.kcal, 0) / d.length : null;
  })();

  const answer = (suppIds: string[], status: "taken" | "skipped", slot: Slot) => {
    const ids = suppIds.map((suppId) => act.addEntry({ kind: "supp", at: Date.now(), suppId, status, slot }).id);
    offerUndo(ids, `${status === "taken" ? "Ticked" : "Skipped"} ${suppIds.length} supplement${suppIds.length > 1 ? "s" : ""}`);
  };

  // what's due, as before, minus "rate it" (the check-in is the Now card itself): each one ask in "For you"
  // the morning stack not ticked by the evening isn't for now any more; the Vitamins tile still takes it (PLAN 264)
  const due = shown.filter((it) => it.kind !== "feel" && !(moment === "evening" && it.kind === "supp-missed" && it.slot === "morning"));
  const dueNode = (it: (typeof due)[number]) => (
    <div className="t2-items">
        <div key={it.id} className={`item ${it.kind.startsWith("supp") || it.kind === "restock" ? "supp" : it.kind === "caffeine" ? (it.tone === "notice" ? "warn" : "caf") : it.kind}`}>
          <span className="ic" aria-hidden="true">{it.kind.startsWith("supp") ? "✓" : it.kind === "caffeine" ? (it.tone === "notice" ? "!" : "☾") : it.kind === "food" ? "+" : it.kind === "weight" ? "kg" : it.kind === "restock" ? "↻" : "~"}</span>
          <div><b>{it.title}</b><p>{it.body}</p></div>
          <div className="acts">
            {(it.kind === "supp-missed" || it.kind === "supp-due") && <>
              <button type="button" className="pill-btn pri" onClick={() => answer(it.suppIds, "taken", it.slot)}>{it.suppIds.length > 1 ? "Took all" : "Took it"}</button>
              {it.suppIds.length > 1
                ? <button type="button" className="pill-btn" onClick={() => openCard("stack")}>Pick…</button>
                : <button type="button" className="pill-btn" onClick={() => answer(it.suppIds, "skipped", it.slot)}>Skip</button>}
            </>}
            {it.kind === "caffeine" && <button type="button" className="pill-btn" onClick={() => setDismissed((d) => [...d, it.id])}>Got it</button>}
            {it.kind === "food" && <button type="button" className="pill-btn pri" onClick={() => go("log", "food")}>Log food</button>}
            {it.kind === "weight" && <WeighIn lastKg={it.lastKg} />}
            {it.kind === "restock" && <>
              {it.out.length > 0 && <button type="button" className="pill-btn pri" onClick={() => act.setSupplements(s.supplements.map((x) => (it.out.includes(x.id) || it.low.includes(x.id) ? { ...x, active: true, status: undefined, quietUntil: undefined } : x)))}>Restocked</button>}
              {it.out.length === 0 && <button type="button" className="pill-btn" onClick={() => act.setSupplements(s.supplements.map((x) => (it.low.includes(x.id) ? { ...x, active: true, status: undefined, quietUntil: undefined } : x)))}>Bought more</button>}
              {it.out.length === 0 && <button type="button" className="pill-btn" onClick={() => act.setSupplements(s.supplements.map((x) => (it.low.includes(x.id) ? { ...x, active: false, status: "out" } : x)))}>It's out</button>}
              <button type="button" className="pill-btn" title="Today stays quiet about these for a week" onClick={() => act.setSupplements(s.supplements.map((x) => (it.out.includes(x.id) || it.low.includes(x.id) ? { ...x, quietUntil: Date.now() + QUIET_MS } : x)))}>I know · quiet for a week</button>
            </>}
          </div>
        </div>
    </div>
  );
  // the stack that's due leads the brief's rows (renovation, canvas A) — and so isn't asked again in For you
  const lead = due.find((it): it is Extract<(typeof due)[number], { kind: "supp-due" | "supp-missed" }> => it.kind === "supp-due" || it.kind === "supp-missed") ?? null;
  const widgetIn = useMemo(() => ({ stack, doses, halfLifeMin: s.settings.halfLifeMin }), [stack.taken, stack.total, doses.length, s.settings.halfLifeMin]); // eslint-disable-line react-hooks/exhaustive-deps
  const briefStack: BriefStack | null = lead ? { title: lead.title, body: lead.body, many: lead.suppIds.length > 1, onTook: () => answer(lead.suppIds, "taken", lead.slot), onPick: () => openCard("stack") } : null;
  const dueAsk = (it: (typeof due)[number]): Ask => ({ key: `due:${it.id}`, name: shortTitle(it.title), node: dueNode(it) });
  const later = (it: (typeof due)[number]) => it.kind === "weight" || it.kind === "food";
  // One ask at a time, in this order (owner, 28 Oct, review part 1: "one at a time"; picked A): your own tip when a
  // feeling's low (owner, 28 Oct: "whenever my focus is low it should recommend to put on my focus music") → what's due → last
  // week's report, the first day of a new week → the morning
  // read → a quick question → your heart → yesterday (the stack, your usual things, then how you ate) → cigarettes →
  // last night's check → the weigh-in → nothing eaten yet → the two-week check-in → an experiment → the stack check.
  // The reads are on the read card at the top now (PLAN 259).
  const asks: Ask[] = [
    // a low check-in: the watch about that feeling first, your data and the studies with it (Watching phase 3)
    { key: "tip", name: "your own tip", node: <TipAsk now={now} /> },
    ...due.filter((it) => !later(it) && it !== lead).map(dueAsk),
    { key: "week", name: "your week", node: <WeekAsk now={now} />, read: true },
    // each morning, each running experiment: yesterday — did you? (PLAN 189)
    ...s.ai.experiments.filter((x) => !x.ended && !x.verdict).map((x) => ({ key: `xpdid:${x.id}`, name: `did you: ${x.name.toLowerCase()}`, node: <ExperimentDid x={x} now={now} /> })),
    // what you asked it to look out for: its evening question (lib/watch; owner, 28 Oct: "give me followup questions")
    ...(s.ai.watches ?? []).filter((w) => !w.stopped).map((w) => ({ key: `watch:${w.id}`, name: w.what.toLowerCase(), node: <WatchAsk w={w} now={now} /> })),
    // a finished one: what it showed (a read: Done puts it away for today; "Done" on the card for good)
    ...(s.ai.watches ?? []).filter((w) => !w.stopped && !w.closed).map((w) => ({ key: `watchdone:${w.id}`, name: `what ${w.what.toLowerCase()} showed`, node: <WatchDoneAsk w={w} now={now} />, read: true })),
    { key: "catchup", name: "yesterday", node: <CatchUp now={now} /> },
    { key: "foodgap", name: "how you ate", node: <FoodGapAsk now={now} /> },
    { key: "smoke", name: "cigarettes", node: <SmokeAsk now={now} /> },
    { key: "rateworkout", name: "how the workout went", node: <RateWorkout now={now} /> },
    { key: "nightcheck", name: "last night's check", node: <NightCheckAsk now={now} /> },
    ...due.filter(later).map(dueAsk),
    { key: "checkin", name: "two-week check-in", node: <CheckInCard now={now} /> },
    { key: "experiment", name: "your experiment", node: <ExperimentStrip now={now} /> },
    { key: "stackcheck", name: "stack check", node: <StackAlert /> },
  ];
  useAutoThreads(now);
  useJournalReader(now); // PLAN 239: the AI reads the journal now and then
  const tile = (under: "top" | "more") => (card: string) => setOpen1((o) => (o?.card === card ? null : { card, under }));
  const close = () => setOpen1(null);
  // today, recommended (PLAN 244): the last coffee that still leaves bedtime low
  const cafWindow = latestDoseFor(doses.filter((d) => d.at <= now), bed, coffeeMg, CAF_SLEEP.lowBelowMg, s.settings.halfLifeMin);
  const cafRecs = cafWindow != null && cafWindow > now ? [{ id: "coffee", title: `Last coffee by ${clock(quarterDown(cafWindow))}`, color: "var(--caf)",
    sub: `bed ${clock(bed)} · a coffee after that still leaves ${CAF_SLEEP.lowBelowMg}+ mg in you at bedtime` }] : [];
  const story = useWeekStory(now);
  const [storyOpen, setStoryOpen] = useState(() => typeof location !== "undefined" && location.hash === "#today/story");

  // PLAN 247 (owner, 2 Dec, picked A "One sheet"): the task card, the day under it, then sections on one surface — the
  // numbers in one row, what needs you, one ask at a time, how you are, notes. Last night sits under the day in the
  // morning, at the end later on.
  const dayStart = new Date(`${day}T00:00:00`).getTime(), nowMin = Math.round((now - dayStart) / MIN);
  const woke = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const steps = band?.steps?.length ? band.steps.filter(([ts]) => ts >= dayStart).reduce((a, [, , c]) => a + c, 0) : null;
  const usualDrink = s.settings.usualDrink;
  const coffeeNow = () => {
    if (!usualDrink) return setPickUsual(true);
    const e = act.addEntry({ kind: "drink", at: Date.now(), drinkId: usualDrink.id, name: usualDrink.name, ml: usualDrink.ml, caffeineMg: usualDrink.caffeineMg, alcoholG: usualDrink.alcoholG, kcal: usualDrink.kcal });
    offerUndo([e.id], `Logged ${usualDrink.name} · ${usualDrink.caffeineMg} mg`);
  };
  const food = { aria: "Log food", on: () => go("log", "food") };
  const tier = tierOf(cafBed);
  const all: Record<"p" | "kcal" | "caf" | "stack", Tile> = {
    p: { id: "p", label: "Protein", val: totals.p, goal: s.goals.p, unit: "g", kind: "atLeast", color: "var(--pro)", card: "fuel", plus: food },
    kcal: { id: "kcal", label: "Kcal", val: totals.kcal, goal: s.goals.kcal, kind: "atMost", color: "var(--kcal)", card: "fuel", plus: food },
    caf: { id: "caf", label: "Caffeine", val: cafNow, text: `${cafNow}${cafComing >= 10 ? "↑" : ""}`, unit: "mg", color: "var(--caf)", card: "caffeine", fill: Math.min(1, cafNow / 300),
      say: `${cafNow} mg in you now${cafComing >= 10 ? ", rising" : ""} · ${cafBed === 0 ? "none" : `${cafBed} mg`} at bed`, tone: tier === "low" ? undefined : "warn",
      plus: { aria: usualDrink ? `Log ${usualDrink.name}, ${usualDrink.caffeineMg} mg caffeine` : "Coffee: choose your usual drink", on: coffeeNow } },
    stack: stack.total ? { id: "stack", label: "Stack", val: stack.taken, text: `${stack.taken}/${stack.total}`, fill: stack.taken / stack.total, say: `${stack.taken} of ${stack.total} taken`, color: "var(--supp)", card: "stack" }
      : { id: "stack", label: "Stack", val: 0, text: "–", say: "not set up", color: "var(--supp)", plus: { aria: "Stack: set it up", on: () => go("log", "stack") } },
  };
  // the four on the first screen: protein, steps, last night, how you are. Without a band: calories and caffeine instead
  const nightMin = woke ? Math.round(nights([woke], [], {}, {})[0]?.asleep ?? 0) : 0, feeling = latestFeel(s.entries);
  const feelNow = feeling && now >= feeling.at && now - feeling.at < ASK_AGAIN_MS ? FEEL_KEYS.map((k) => ({ k, v: feeling[k] })).find((x) => x.v != null) ?? null : null;
  const top: Tile[] = [
    all.p,
    steps != null ? { id: "steps", label: "Steps", val: steps, text: fmt(steps), goal: STEPS_GOAL, kind: "atLeast", color: "var(--ok)" } : all.kcal,
    nightMin > 0 ? { id: "sleep", label: "Sleep", val: nightMin, text: `${Math.floor(nightMin / 60)} h ${String(nightMin % 60).padStart(2, "0")}`, fill: Math.min(1, nightMin / 480), color: "var(--ok)", say: "last night", href: "#insights/sleep" } : all.caf,
    { id: "feel", label: feelNow ? feelNow.k[0].toUpperCase() + feelNow.k.slice(1) : "Feeling", val: feelNow?.v ?? 0, text: feelNow ? `${feelNow.v}/10` : "Rate it", fill: (feelNow?.v ?? 0) / 10, color: "var(--mood)", card: "feel", say: feelNow ? "" : "not rated lately" },
  ];
  const others = Object.values(all).filter((t) => !top.includes(t));
  const rest = moment === "evening" ? restDay(s.templates, s.workouts, now) : null;
  const lastNight: Ask = { key: "lastnight", name: "last night", read: true, node: <><BodyNow now={now} /><BodyWatch now={now} /></> };
  // PLAN 248 (owner, 3 Dec: "put all questions or stuff to see in one place where i can check one after another"): what
  // used to sit in "Needs you", the reads' status, last night and tonight all go in the one For you stack — a band that
  // stopped and a workout left running jump the queue; logging (the tiles, How you are, notes) stays on the page
  const stackOf = (recLines: RecLine[]): Ask[] => [
    { key: "band", name: "your band", node: <BandAlarm now={now} />, urgent: true },
    { key: "workout", name: "the workout running", node: <WorkoutRunning now={now} />, urgent: true },
    // PLAN 261: for half an hour after you log food, that slot's open stack (one tap to "Took which?")
    { key: "mealstack", name: "vitamins with the meal", node: <MealStackAsk now={now} />, urgent: true },
    { key: "brief", name: "now", node: <Brief quiet noFeel now={now} moment={moment} cafBed={cafBed} bed={bed} stack={briefStack} widget={widgetIn} onStory={story.length >= 2 ? () => setStoryOpen(true) : undefined} /> },
    ...recLines.map((r): Ask => ({ key: `rec:${r.id}`, name: r.id === "coffee" ? "coffee cut-off" : r.title.toLowerCase(), node: <>
      <NeedRow k={r.id} color={r.color} title={r.title} sub={r.sub}>{r.act && <button type="button" className="pill-btn" onClick={r.act.on}>{r.act.label}</button>}</NeedRow>
      {r.id === "coffee" && cafWindow != null && <CafCurve doses={doses} now={now} bed={bed} cut={quarterDown(cafWindow)} halfLife={s.settings.halfLifeMin} />}
    </> })),
    { key: "rest", name: "rest day", node: rest && <NeedRow k="rest" color="var(--ok)" title="Rest day" sub={rest.toLowerCase()} /> },
    ...asks,
    { key: "tonight", name: "tonight", read: true, node: moment === "evening" && <Tonight now={now} /> },
    lastNight,
  ];
  const pacing = { nowMin, wakeMin: woke ? Math.round((woke.end - dayStart) / MIN) : undefined, bedMin: s.settings.bedMinute < 360 ? s.settings.bedMinute + 1440 : s.settings.bedMinute };
  const cards = (under: "top" | "more") => open1?.under === under && <>
    {opened === "stack" && <Stack now={now} onClose={close} />}
    {opened === "caffeine" && <CaffeineCard doses={doses} now={now} bed={bed} halfLife={s.settings.halfLifeMin} cafNow={cafNow} cafComing={cafComing} cafBed={cafBed} personal={personal} coffeeMg={coffeeMg} onClose={close} />}
    {opened === "fuel" && <Fuel totals={totals} goals={s.goals} usual={usual} burned={burned} yday={yday} items={todays.filter((e) => macrosOf(e)).length} onOpen={() => setFoodDay(day)} yScore={yScore} onClose={close} />}
    {opened === "feel" && <HowNow now={now} lean />}
  </>;
  return (
    <div className="calm today2 t3" data-more={more ? "open" : "closed"} data-app={onHome || undefined}>
      <div className="t2-head">
        <div><span>{dayLabel(now)} · {clock(now)}</span><h1>Today</h1></div>
        <GapPrompt />
        <a href="#settings" className="t2-gear"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></svg><span>Settings</span></a>
      </div>
      {/* PLAN 265 (owner, 26 Dec, picked "One screen, no scrolling"): the score, the line, the one thing, say it (PLAN 262), four
          numbers and the week fit a phone; everything else is under "More for today" */}
      <DayLine onEarlier={(title, at) => earlier.current?.(title, at)} say={<SayBox earlier={earlier} />} tiles={<><SoFar bare tiles={top} {...pacing} opened={opened} onTile={tile("top")} />{pickUsual && <UsualPicker onDone={() => setPickUsual(false)} />}{cards("top")}</>} />
      <button type="button" className="card t2-more" aria-expanded={more} onClick={() => setMore(!more)}>
        <b>{more ? "Less" : fresh.read ? `${fresh.read === "morning" ? "Morning read" : "Tonight's read"} and more` : "More for today"}</b>
        {!more && <span>{[waiting ? `${waiting} to check` : "", fresh.n ? `${fresh.n} new` : ""].filter(Boolean).join(", ") || "calories, vitamins, notes"} ›</span>}
      </button>
      {/* always there, so what's in it can say what it has (and one that can't wait shows anyway); closed, the page is one screen */}
      <div className="t2-fold">
        {/* PLAN 259: the read — last night, Claude's or the app's read, what's new, the day */}
        <TheRead now={now} moment={moment} onNew={onNew} />
        <DayMore />
        <SoFar tiles={others} {...pacing} opened={opened} onTile={tile("more")} />
        {cards("more")}
        {opened !== "feel" && <HowNow now={now} lean />}
        <ForYou asks={stackOf(cafRecs)} day={day} onLeft={setWaiting} />
        <NoticeBox />
        <nav className="t2-links" aria-label="Also"><a href="#journal" className="t2-journal" aria-label="Journal"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6" /></svg>Journal</a></nav>
      </div>
      {/* the Sunday story (item 12): full screen, from the brief or the Sunday push (#today/story) */}
      {storyOpen && story.length >= 2 && <WeekStory cards={story} onClose={() => { setStoryOpen(false); if (location.hash === "#today/story") history.replaceState(null, "", "#today"); }} />}
      {foodDay && <FoodDay day={foodDay} onClose={() => setFoodDay(null)} />}
    </div>
  );
}

function Fuel({ totals, goals, usual, burned, yday, items, onOpen, yScore, onClose }: { totals: { kcal: number; p: number; c: number; f: number }; goals: { kcal: number; p: number; c: number; f: number }; usual: number | null; burned: number | null; yday: { ate: number; burned: number } | null; items: number; onOpen: () => void; yScore: DayScore | null; onClose: () => void }) {
  const pct = Math.min(1, totals.kcal / goals.kcal);
  return (
    <FoldCard id="fuel" startOpen onClose={onClose} title="Food" read={<>goal {fmt(goals.kcal)} kcal{usual ? ` · usual day ${fmt(usual)}` : ""}{yScore ? ` · yesterday ${yScore.word}` : ""}</>}
      more={<><b>{fmt(totals.kcal)}</b> kcal eaten · {totals.kcal <= goals.kcal ? `${fmt(goals.kcal - totals.kcal)} left` : `${fmt(totals.kcal - goals.kcal)} over`} · protein <b>{fmt(totals.p)}</b> / {goals.p} g{items ? ` · ${items} item${items === 1 ? "" : "s"}` : ""}</>}>
      <div className="fuel">
        <div className="ring">
          <svg viewBox="0 0 112 112" width="112" height="112" aria-hidden="true">
            <circle cx="56" cy="56" r="48" fill="none" stroke="var(--c-track)" strokeWidth="9" />
            <circle cx="56" cy="56" r="48" fill="none" stroke="var(--kcal)" strokeWidth="9" strokeLinecap="round" transform="rotate(-90 56 56)" strokeDasharray={`${(pct * 301.6).toFixed(1)} 302`} />
          </svg>
          <div><b>{fmt(totals.kcal)}</b><span>{totals.kcal <= goals.kcal ? `${fmt(goals.kcal - totals.kcal)} left` : `${fmt(totals.kcal - goals.kcal)} over`}</span></div>
        </div>
        <div className="macros">
          {([["Protein", totals.p, goals.p, "var(--pro)"], ["Carbs", totals.c, goals.c, "var(--carb)"], ["Fat", totals.f, goals.f, "var(--fat)"]] as const).map(([n, v, g, c]) => (
            <div className="mac" key={n}>
              <div><span>{n}</span><span><b>{fmt(v)}</b> / {g} g</span></div>
              <div className="track"><i style={{ width: `${Math.min(100, (v / g) * 100)}%`, background: c }} /></div>
            </div>
          ))}
        </div>
      </div>
      {/* Calories burned, from the band (PLAN 83) — today so far, and yesterday's whole day */}
      {burned != null && <div className="burn" data-burned={burned}>
        <span>Burned <b>{fmt(burned)}</b> so far <i>· band</i></span>
        <span>Eaten {fmt(totals.kcal)} — {balance(totals.kcal, burned).words} so far</span>
        {yday && <span className="dimt">Yesterday: ate {fmt(yday.ate)} · burned {fmt(yday.burned)} — {balance(yday.ate, yday.burned).words}</span>}
      </div>}
      {/* yesterday's food as a whole day, out of 100 (owner, 21 Oct: "food notrution score can be bult too") — its parts on Insights → Intake */}
      {yScore && <button type="button" className="linkish fuel-score" data-score={yScore.score} onClick={() => go("insights", "intake")}>
        {/* a word, not a number (owner, 14 Nov, item 3: "fewer scores") */}
        Yesterday's food: <b>{yScore.word}</b>{weakest(yScore) ? `, ${weakest(yScore)}` : ""} ›</button>}
      {/* what you ate, meal by meal — change or delete any of it, and yesterday's too (PLAN 128, #113) */}
      <button type="button" className="pill-btn fuel-open" onClick={onOpen}>What I ate{items ? ` · ${items} item${items === 1 ? "" : "s"}` : ""} ›</button>
    </FoldCard>
  );
}

function CaffeineCard({ doses, now, bed, halfLife, cafNow, cafComing, cafBed, personal, coffeeMg, onClose }: { doses: { at: number; mg: number }[]; now: number; bed: number; halfLife: number; cafNow: number; cafComing: number; cafBed: number; personal: Personal; coffeeMg: number; onClose: () => void }) {
  const d0 = new Date(now); d0.setHours(6, 0, 0, 0);
  const t0 = d0.getTime(), t1 = t0 + 18 * 60 * MIN;
  const W = 320, H = 110, pl = 26, pr = 6, pt = 18, pb = 16;
  // the curve is what's in your blood: it rises over the hour after a drink instead of jumping (PLAN 86) — drawn before
  // "under 10 mg is none", so on a light day's scale it fades out rather than dropping off a ledge at 10
  const blood = (t: number) => bloodMg(doses, t, halfLife);
  const peak = Math.max(...Array.from({ length: 217 }, (_, i) => blood(t0 + i * 5 * MIN)));
  const max = chartMax(peak);
  const x = (t: number) => pl + ((t - t0) / (t1 - t0)) * (W - pl - pr), y = (mg: number) => pt + (1 - mg / max) * (H - pt - pb);
  // Always end exactly on `b`, so the solid past meets the "now" dot instead of stopping up to 5 min short.
  const pts = (a: number, b: number) => { const p: string[] = []; const push = (t: number) => p.push(`${x(t).toFixed(1)},${y(blood(t)).toFixed(1)}`); for (let t = a; t < b; t += 5 * MIN) push(t); push(b); return p.join(" "); };
  const cut = Math.min(Math.max(now, t0), t1);
  // Touch or hover anywhere on the curve to read it: "14:20 · 119 mg". A finger lifting "leaves" the curve, so on a phone
  // the reading stays until the next touch — it used to vanish the moment a tap ended.
  const [probe, setProbe] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((vx - pl) / (W - pl - pr)) * (t1 - t0);
    setProbe(Math.round(Math.max(t0, Math.min(t1, t)) / (5 * MIN)) * 5 * MIN);
  };
  const pmg = probe != null ? Math.round(blood(probe)) : 0;
  const px = probe != null ? x(probe) : 0;
  const tier = tierOf(cafBed);
  return (
    <FoldCard id="caffeine" startOpen onClose={onClose} title="Caffeine" read={<>{mgText(cafNow)} now{cafComing >= 10 ? ", rising" : ""} · {mgText(cafBed)} at {clock(bed)}</>}
      more={now < bed ? <><b className={`tier-${tier}`}>{tier === "low" ? "Low" : tier === "possible" ? "Possible effect on sleep" : "Higher chance of an effect on sleep"}</b> at bedtime{cafComing >= 10 ? ` · ${cafComing} mg still going in` : ""}</> : undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" data-max={max} role="img" aria-label={`Caffeine in your body today: ${cafNow} mg now, ${cafBed} mg at your planned bedtime`}
        style={{ touchAction: "pan-y", cursor: "crosshair" }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={(e) => { if (e.pointerType !== "touch") setProbe(null); }}>
        {[0, max / 2, max].map((v) => <g key={v}><line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--c-track)" /><text x={pl - 4} y={y(v) + 3} textAnchor="end" fontSize="9" fill="var(--c-dim)">{v}</text></g>)}
        {/* Where sleep effects become possible (30 mg) and more likely (100 mg) — CAF_SLEEP, faint. */}
        {[CAF_SLEEP.lowBelowMg, CAF_SLEEP.higherFromMg].filter((v) => v < max).map((v) => <line key={`t${v}`} x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} stroke="var(--caf)" strokeOpacity=".3" strokeDasharray="1 3" />)}
        {[6, 12, 18, 24].map((h) => <text key={h} x={x(t0 + (h - 6) * 60 * MIN)} y={H - 3} textAnchor="middle" fontSize="9" fill="var(--c-dim)">{String(h % 24).padStart(2, "0")}</text>)}
        <polygon points={`${x(t0)},${y(0)} ${pts(t0, cut)} ${x(cut)},${y(0)}`} fill="var(--caf)" fillOpacity=".18" />
        <polyline points={pts(t0, cut)} fill="none" stroke="var(--caf)" strokeWidth="2.2" />
        <polyline points={pts(cut, t1)} fill="none" stroke="var(--caf)" strokeWidth="2" strokeDasharray="3 3" strokeOpacity=".7" />
        {doses.filter((d) => d.at >= t0 && d.at <= t1).map((d) => <line key={d.at} x1={x(d.at)} x2={x(d.at)} y1={y(0)} y2={y(0) + 4} stroke="var(--caf)" strokeWidth="2" />)}
        {now >= t0 && now <= t1 && <circle cx={x(now)} cy={y(blood(now))} r="3.5" fill="var(--caf)" />}
        {bed <= t1 && <circle cx={x(bed)} cy={y(blood(bed))} r="3" fill="none" stroke="var(--caf)" strokeWidth="1.5" />}
        {probe != null && <g pointerEvents="none">
          <line x1={px} x2={px} y1={pt - 4} y2={y(0)} stroke="var(--c-ink)" strokeOpacity=".45" />
          <circle cx={px} cy={y(pmg)} r="3.5" fill="var(--c-bg)" stroke="var(--caf)" strokeWidth="2" />
          {/* Anchored toward the middle near either edge, so "21:55 · 16 mg (forecast)" is never cut off. */}
          <text x={px > W * 0.66 ? W - pr : px < W * 0.33 ? pl : px} y={10} textAnchor={px > W * 0.66 ? "end" : px < W * 0.33 ? "start" : "middle"} fontSize="10.5" fontWeight="600" fill="var(--c-ink)">{clock(probe)} · {pmg} mg{probe > now ? " (forecast)" : ""}</text>
        </g>}
      </svg>
      {cafComing >= 10 && <p className="note caf-coming">About {cafComing} mg still on its way in — a drink is sipped over ~15 min and takes about 45 more to reach your blood.</p>}
      {doses.some((d) => d.at > now - 24 * 60 * MIN) && <BedtimeRead doses={doses.filter((d) => d.at <= now)} now={now} bed={bed} halfLife={halfLife} personal={personal} coffeeMg={coffeeMg} />}
      <UsualDrink />
    </FoldCard>
  );
}

/**
 * Under the curve, three separate answers (caffeine-sleep.ts): how much is likely left at bedtime
 * (with a range), whether that amount could matter for sleep in general, and what your own nights say.
 * Plus one planning line: what another coffee now would do, or until when one keeps bedtime low.
 */
function BedtimeRead({ doses, now, bed, halfLife, personal, coffeeMg }: { doses: { at: number; mg: number }[]; now: number; bed: number; halfLife: number; personal: Personal; coffeeMg: number }) {
  if (now >= bed) return null;
  const v = bedtimeVerdict(doses, bed, clock(bed), halfLife, personal);
  const P = CAF_SLEEP.personal, low = CAF_SLEEP.lowBelowMg;
  const withOne = Math.round(caffeineAt([...doses, { at: now, mg: coffeeMg }], bed, halfLife));
  const window = latestDoseFor(doses, bed, coffeeMg, low, halfLife);
  const plan = window != null && window > now && v.tier === "low"
    ? `A coffee (${coffeeMg} mg) before ${clock(quarterDown(window))} keeps bedtime under ${low} mg.`
    : `Another one now (${coffeeMg} mg): about ${withOne} mg at ${clock(bed)}.`;
  const own = personal.state === "learning"
    ? `Rate last night's sleep in the morning check-in and this learns whether it matters for you — ${Math.min(personal.withN, P.minNights)} of ${P.minNights} nights with ${low}+ mg, ${Math.min(personal.withoutN, P.minNights)} of ${P.minNights} under.`
    : personal.state === "unclear" ? `Your own nights: no clear pattern yet (${personal.withN} vs ${personal.withoutN} nights).` : null;
  return (
    <div className="bedread" aria-label="Caffeine at bedtime">
      <p><b>{v.tier === "low" ? "Low" : v.tier === "possible" ? "Possible effect" : "Higher chance of an effect"}</b> · {v.mg === 0 ? "none" : `about ${v.mg} mg`} at {clock(bed)}. {v.body}</p>
      <p className="note">{plan}{own ? ` ${own}` : ""}</p>
    </div>
  );
}

/**
 * One tap for the drink you have most. Empty at first; tapping it lets you pick (or make) your
 * usual, which stays until you ✕ it. Owner: "keep the button, but at first it's clear".
 */
function UsualDrink() {
  const usual = useStore((s) => s.settings.usualDrink);
  const custom = useStore((s) => s.drinks);
  const [picking, setPicking] = useState(false);
  const log = (d: Drink) => {
    const e = act.addEntry({ kind: "drink", at: Date.now(), drinkId: d.id, name: d.name, ml: d.ml, caffeineMg: d.caffeineMg, alcoholG: d.alcoholG, kcal: d.kcal, p: d.p, c: d.c, f: d.f });
    offerUndo([e.id], `Logged ${d.name}`);
  };
  if (picking) return (
    <div className="card" style={{ background: "var(--c-card-2)", padding: 12 }}>
      <h3>Choose your usual drink <span>stays until you ✕ it</span></h3>
      <div className="drinks">
        {[...custom, ...DRINKS].filter((d) => d.caffeineMg > 0).map((d) => (
          <button key={d.id} type="button" style={{ background: "var(--c-card)" }} onClick={() => { act.setSettings({ usualDrink: d }); setPicking(false); }}>
            <b>{d.name}</b><span>{d.caffeineMg} mg caffeine</span>
          </button>
        ))}
      </div>
      <div className="row2">
        <button type="button" className="pill-btn" onClick={() => setPicking(false)}>Cancel</button>
        <button type="button" className="pill-btn" onClick={() => go("log", "drink")}>Make your own…</button>
      </div>
    </div>
  );
  return (
    <div className="row2">
      <button type="button" className="pill-btn" onClick={() => go("log", "drink")}>+ Drink</button>
      {usual
        ? <div style={{ display: "flex", gap: 4 }}>
            <button type="button" className="pill-btn pri" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} onClick={() => log(usual)}>+ {usual.name}</button>
            <button type="button" className="pill-btn" aria-label={`Clear usual drink (${usual.name})`} onClick={() => act.setSettings({ usualDrink: null })}>✕</button>
          </div>
        : <button type="button" className="pill-btn" onClick={() => setPicking(true)}>☆ Set usual drink</button>}
    </div>
  );
}

/** The daily stack as three short lists — morning, midday, evening — each ✓ took / ✗ skipped. */
export function Stack({ now, onClose }: { now: number; onClose: () => void }) {
  const all = useStore((s) => s.supplements);
  const entries = useStore((s) => s.entries);
  const day = localDay(now);
  // today's list: not one taken when needed, nor a cycle's off days (lib/schedule; PLAN 190)
  const supps = all.filter((x) => x.active && dueOn(x, day)), aside = all.filter((x) => x.active && x.status !== "stopped" && !dueOn(x, day));
  // One answer per supplement per slot: theanine at breakfast and again at lunch are two ticks.
  const key = (id: string, slot: Slot) => `${id}|${slot}`;
  // the plan's answers only: another intake logged on top (`again`) never stands in for the tick
  const answers = new Map(entries.filter((e): e is EntryOf<"supp"> => e.kind === "supp" && !e.again && localDay(e.at) === day).map((e) => [key(e.suppId, answerSlot(e, all.find((x) => x.id === e.suppId))), e]));
  // taken on top of the plan, or when it isn't planned (PLAN 87): listed in the slot it was taken in
  const extras = extrasOn(entries, all, day);
  const set = (id: string, slot: Slot, status: "taken" | "skipped") => {
    const cur = answers.get(key(id, slot));
    if (cur && cur.status === status) act.removeEntry(cur.id);
    // a "didn't" turned "took" was taken now (PLAN 226: the time is what the hours-after look reads)
    else if (cur) act.updateEntry(cur.id, (status === "taken" ? { status, at: Date.now() } : { status }) as Partial<Entry>);
    else act.addEntry({ kind: "supp", at: Date.now(), suppId: id, status, slot });
  };
  const doses = supps.flatMap((s) => slotsOf(s).map((slot) => key(s.id, slot)));
  const taken = doses.filter((k) => answers.get(k)?.status === "taken").length;
  // folded: what's still to tick, slot by slot (owner, 21 Oct: supplements "in one place" — Now asks for what's due)
  const left = SLOTS.map((slot) => ({ name: slot.name, n: supps.filter((s) => slotsOf(s).includes(slot.id) && !answers.has(key(s.id, slot.id))).length })).filter((x) => x.n);
  return (
    <FoldCard id="stack" startOpen onClose={onClose} title="Stack" read={supps.length ? <>{taken} of {doses.length} taken{extras.length ? ` · +${extras.length} more` : ""}</> : "none set up"}
      more={supps.length ? (left.length ? left.map((x) => `${x.name}: ${x.n} to tick`).join(" · ") : "Everything answered today") : "Add your stack in Log → Stack"}>
      {SLOTS.map((slot) => {
        const list = supps.filter((s) => slotsOf(s).includes(slot.id));
        const more = extras.filter((e) => answerSlot(e, all.find((x) => x.id === e.suppId)) === slot.id);
        if (!list.length && !more.length) return null;
        const open = list.filter((s) => !answers.has(key(s.id, slot.id)));
        return (
          <div key={slot.id} style={{ display: "grid", gap: 8 }}>
            <div className="h" style={{ padding: 0 }}>
              <span>{slot.name} · {clock(atMinute(day, slot.at))}</span>
              {open.length > 1 && <button type="button" className="pill-btn" style={{ padding: "3px 10px", fontSize: 11 }} onClick={() => { const ids = open.map((s) => act.addEntry({ kind: "supp", at: Date.now(), suppId: s.id, status: "taken", slot: slot.id }).id); offerUndo(ids, `Ticked ${ids.length} supplements`); }}>Took all</button>}
            </div>
            {list.map((s) => {
              const a = answers.get(key(s.id, slot.id));
              return (
                <div className="stack-row" key={s.id}>
                  <span style={{ opacity: a && a.status !== "taken" ? 0.6 : 1 }}><button type="button" className="linkish stack-name" aria-label={`What happens after ${s.name}`} onClick={() => openSuppAfter(s.id)}>{s.name}</button> {a?.status === "taken" ? <SuppAmount s={s} e={a} /> : <span style={{ color: "var(--c-dim)", fontSize: 12.5 }}>{s.dose}</span>}</span>
                  <div className="tick">
                    <button type="button" className="yes" aria-pressed={a?.status === "taken"} aria-label={`Took ${s.name}`} onClick={() => set(s.id, slot.id, "taken")}>✓</button>
                    <button type="button" className="no" aria-pressed={a?.status === "skipped"} aria-label={`Skipped ${s.name}`} onClick={() => set(s.id, slot.id, "skipped")}>✗</button>
                  </div>
                </div>
              );
            })}
            {more.map((e) => { const s = all.find((x) => x.id === e.suppId)!; return (
              <div className="stack-row extra" key={e.id}>
                <span>{s.name} <small className="sq-when">{clock(e.at)} · {e.again ? "again" : "extra"}</small> <SuppAmount s={s} e={e} /></span>
                <button type="button" className="x" aria-label={`Remove ${s.name} at ${clock(e.at)}`} onClick={() => act.removeEntry(e.id)}>×</button>
              </div>
            ); })}
          </div>
        );
      })}
      {aside.length > 0 && <p className="note stack-aside">{aside.map((s) => `${s.name}: ${scheduleToday(s, day)}`).join(" · ")}</p>}
      <SuppQuick now={now} />
      {supps.length === 0 && !aside.length && <p className="note">No supplements set up. Add your stack in Log → Stack.</p>}
    </FoldCard>
  );
}

/**
 * The coffee cut-off, drawn (PLAN 248; owner, 3 Dec: "i really like graphs and data"): what's in you from now to bed,
 * the 30 mg line it has to be under by then, and the last time one more coffee still gets there.
 */
function CafCurve({ doses, now, bed, cut, halfLife }: { doses: { at: number; mg: number }[]; now: number; bed: number; cut: number; halfLife: number }) {
  const t0 = now - 2 * 60 * MIN, t1 = bed + 30 * MIN, W = 300, H = 74, pl = 4, pr = 4, pt = 12, pb = 14;
  const blood = (t: number) => bloodMg(doses.filter((d) => d.at <= now), t, halfLife);
  const ts = Array.from({ length: 61 }, (_, i) => t0 + ((t1 - t0) * i) / 60);
  const max = Math.max(CAF_SLEEP.lowBelowMg * 2.2, ...ts.map(blood)) * 1.1;
  const x = (t: number) => pl + ((t - t0) / (t1 - t0)) * (W - pl - pr), y = (mg: number) => pt + (1 - mg / max) * (H - pt - pb);
  const line = (a: number, b: number) => ts.filter((t) => t >= a && t <= b).map((t) => `${x(t).toFixed(1)},${y(blood(t)).toFixed(1)}`).join(" ");
  const bedMg = Math.round(blood(bed));
  return (
    <svg className="caf-curve" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Caffeine from now to bed: about ${bedMg} mg at ${clock(bed)}; one more by ${clock(cut)} keeps it under ${CAF_SLEEP.lowBelowMg} mg`}>
      <rect x={x(cut)} y={pt - 6} width={Math.max(0, x(bed) - x(cut))} height={H - pt - pb + 6} rx="6" fill="var(--caf)" fillOpacity=".07" />
      <line x1={pl} x2={W - pr} y1={y(CAF_SLEEP.lowBelowMg)} y2={y(CAF_SLEEP.lowBelowMg)} stroke="var(--caf)" strokeOpacity=".45" strokeDasharray="2 3" />
      <text x={W - pr} y={y(CAF_SLEEP.lowBelowMg) - 3} textAnchor="end" fontSize="8.5" fill="var(--c-dim)">{CAF_SLEEP.lowBelowMg} mg</text>
      <polygon points={`${x(t0)},${y(0)} ${line(t0, now)} ${x(now)},${y(0)}`} fill="var(--caf)" fillOpacity=".16" />
      <polyline points={line(t0, now)} fill="none" stroke="var(--caf)" strokeWidth="2" strokeLinecap="round" />
      <polyline points={line(now, t1)} fill="none" stroke="var(--caf)" strokeWidth="1.6" strokeDasharray="3 3" strokeOpacity=".7" />
      <circle cx={x(now)} cy={y(blood(now))} r="3.2" fill="var(--caf)" />
      <line x1={x(cut)} x2={x(cut)} y1={pt - 6} y2={y(0)} stroke="var(--caf)" strokeWidth="1.4" />
      <text x={x(cut) + 4} y={pt + 1} fontSize="9" fontWeight="600" fill="var(--caf)">last one {clock(cut)}</text>
      <circle cx={x(bed)} cy={y(blood(bed))} r="3" fill="var(--c-card)" stroke="var(--caf)" strokeWidth="1.5" />
      {[[now, "now"], [bed, `bed ${clock(bed)}`]].map(([t, l]) => <text key={String(l)} x={Math.min(W - pr, Math.max(pl, x(t as number)))} y={H - 2} textAnchor={t === bed ? "end" : "middle"} fontSize="8.5" fill="var(--c-dim)">{l}</text>)}
    </svg>
  );
}

/** A workout left open shows here too, so it isn't only visible from the Workout tab. */
function WorkoutRunning({ now }: { now: number }) {
  const w = useStore((x) => x.workouts.find((v) => v.endedAt === null));
  const entries = useStore((x) => x.entries);
  const ending = useAutoFinish(w, now); // PLAN 202: heart rate down → finished, or "a break, or done?"
  if (!w) return null;
  // a cardio session (PLAN 130): its timer, no sets — it only ends itself after 3 h
  if (w.kind === "cardio") return (
    <div className="noticed-line running">
      <span><small>Cardio running</small>{w.cardio?.what || "Cardio"} · {Math.max(0, Math.floor((now - w.startedAt) / MIN))} min so far<small className="sub">started {clock(w.startedAt)} · ends by itself at {clock(w.startedAt + AUTO_END.cardioMaxMin * MIN)} if you forget</small></span>
      <span className="acts"><button type="button" className="pill-btn" onClick={() => go("workout")}>Open</button><button type="button" className="pill-btn pri" onClick={() => { const t = Date.now(); act.updateWorkout(w.id, { endedAt: t, cardio: { what: w.cardio?.what || "Cardio", startedAt: w.startedAt, done: true, at: t } }); }}>Stop</button></span>
      <BreakOrDone w={w} e={ending} />
    </div>
  );
  const last = entries.reduce((m, e) => (e.kind === "set" && e.workoutId === w.id ? Math.max(m, e.at) : m), 0);
  const ends = last ? last + 60 * MIN : w.startedAt + 30 * MIN;
  return (
    <div className="noticed-line running">
      <span><small>Workout running</small>{w.template} · {last ? `last set ${clock(last)}` : `started ${clock(w.startedAt)}, no sets yet`}<small className="sub">{now < ends ? `ends by itself at ${clock(ends)} if you forget` : "ending now"}</small></span>
      <span className="acts"><button type="button" className="pill-btn" onClick={() => go("workout")}>Open</button><button type="button" className="pill-btn pri" onClick={() => (last ? act.endWorkout(w.id, Date.now() - last > 10 * MIN ? last + 2 * MIN : Date.now()) : act.tidyWorkouts(Date.now(), true))}>Finish</button></span>
      <BreakOrDone w={w} e={ending} />
    </div>
  );
}

/** Weigh in right from Today: yesterday's weight is pre-filled, so it's usually one small edit. */
function WeighIn({ lastKg }: { lastKg: number | null }) {
  const [kg, setKg] = useState(lastKg != null ? String(lastKg) : "");
  const [fat, setFat] = useState("");
  const n = Number(kg.replace(",", "."));
  const fatPct = parseFat(fat);
  const ok = n > 20 && n < 400 && (fat.trim() === "" || fatPct != null);
  // PLAN 145: far from the last weigh-in → asked once ("8.46 kg — did you mean 84.6?")
  const [guard, setGuard] = useState<Guard | null>(null);
  const save = (v: number, keep = false) => {
    const g = keep ? null : checkWeight(v, lastKg);
    if (g) { setGuard(g); return; }
    setGuard(null);
    const e = act.addEntry({ kind: "weight", at: Date.now(), kg: Math.round(v * 100) / 100, ...(fatPct != null ? { fatPct } : {}) }); offerUndo([e.id], `Logged ${Math.round(v * 100) / 100} kg`);
  };
  return (<>
    <div className="weighin">
      <input inputMode="decimal" aria-label="Weight in kg" value={kg} placeholder="kg" onChange={(e) => { setKg(e.target.value); setGuard(null); }} />
      <input inputMode="decimal" aria-label="Body fat % (optional)" value={fat} placeholder="fat %" className="fatin" onChange={(e) => setFat(e.target.value)} />
      <button type="button" className="pill-btn pri" disabled={!ok || !!guard} onClick={() => save(n)}>Log kg</button>
    </div>
    {guard && <GuardBox g={guard} keep={`${n} kg`} onFix={() => { setKg(String(guard.fix!.kg)); save(guard.fix!.kg!, true); }} onKeep={() => save(n, true)} onChange={() => setGuard(null)} />}
  </>);
}


