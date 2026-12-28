import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { act, getState, newId, offerUndo, useStore } from "../lib/store";
import { changeDose } from "../lib/dose";
import { searchBasic } from "../lib/foods-basic";
import { SLOTS, SUPP_STATUS_PATCH, slotsOf, slotTime, suppStatus, type Slot, type SuppStatus } from "../lib/types";
import { searchFood } from "../lib/off";
import { groupFoods, plausible, type ResultRow } from "../lib/foodgroup";
import { StackBadge, useStackCheck } from "../components/StackCheck";
import { SuppResearch, researchSupplement } from "../components/Ai";
import { askAi, shrinkImage, useAiStatus } from "../lib/ai/client";
import { fromDescribed } from "../lib/ai/apply";
import { DRINKS } from "../lib/drinks";
import { forGrams } from "../lib/nutrition";
import { alcoholGrams } from "../lib/alcohol";
import { addDays, atMinute, clock, dayLabel, localDay } from "../lib/time";
import { CYCLES, scheduleToday, scheduleWords } from "../lib/schedule";
import { labelOf } from "../lib/feel";
import { bodyLine } from "../lib/bodywords";
import { readRoute, go, LOG_FOR_KEY } from "../lib/nav";
import { foodDay } from "../lib/foodday";
import { Ring } from "../components/Ring";
import { bodyDays, weightTrend } from "../lib/tdee";
import { LineChart } from "../components/Charts";
import type { Drink, Entry, EntryOf, Food, Macros, Supplement } from "../lib/types";
import { amountText, approx, countText, gramsOf, macrosOfLine, mealFood, plural, step, unitsOf, type Line } from "../lib/units";
import { extractTime, matchDrink, parseItem, parseMeal, readAmount, tokens, type DrinkLine, type Parsed } from "../lib/quickadd";
import { fromDatabase } from "../lib/fillin";
import { caffeinePer100, drinkFromFood, sizesFor } from "../lib/drinkdb";
import { bodyFat, FAT, parseFat } from "../lib/bodyfat";
import { GuardBox } from "../components/GuardBox";
import { checkWeight, type Guard } from "../lib/sanity";
import { tasteOf } from "../lib/rank";
import { convert, cookKind, cookState, WORD, type CookState } from "../lib/cooked";
import { findBarcode, type Lookup } from "../lib/barcode";
import { ScanButton, Scanner } from "../components/Scanner";
import { EntryEdit } from "../components/EntryEdit";
import { FoodActions, HoldRow } from "../components/FoodActions";
import { SMOKE_LABEL, type SmokeBand } from "../lib/smoke";
import { ATE, type Ate } from "../lib/foodgaps";
import { ScoreChip, ScoreWhy } from "../components/FoodScore";
import { foodFor, foodScore, itemScore, type ItemScore } from "../lib/foodscore";
import { NoteField } from "../components/HowNow";
import { SuppQuick } from "../components/SuppQuick";
import { useNow } from "./Today";
import { nightLabel, phoneLabel } from "../lib/lastnight";

const fold = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** A drink matches what you typed by its name or any other name it goes by ("sprite" → soft drink). */
const drinkMatch = (d: Drink, needle: string) => { const n = fold(needle.trim()); return !n || fold(`${d.name} ${d.aka ?? ""}`).includes(n); };

type Tab = "food" | "drink" | "stack" | "body";
const TABS: [Tab, string][] = [["food", "Food"], ["drink", "Drink"], ["stack", "Stack"], ["body", "Body"]];

const nowHHMM = () => clock(Date.now());
const hhmmOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/**
 * When you had it: today at a time by default; an earlier day only if you ask for it (owner, 2 Oct:
 * "should not be default option but there should be a way to"). `day` null = today.
 */
type When = { time: string; setTime: (t: string) => void; day: string | null; setDay: (d: string | null) => void };
/** A day and time handed over once (Today's catch-up: "No dinner logged yesterday → Log it"), else now. */
function handedOver(): { day: string; time: string } | null {
  try { const v = sessionStorage.getItem(LOG_FOR_KEY); if (!v) return null; sessionStorage.removeItem(LOG_FOR_KEY); const o = JSON.parse(v); return typeof o?.day === "string" && typeof o?.time === "string" ? o : null; } catch { return null; }
}
function useWhen(): When {
  const [first] = useState(handedOver);
  const [time, setTime] = useState(() => first?.time ?? nowHHMM());
  const [day, setDay] = useState<string | null>(first?.day ?? null);
  return { time, setTime, day, setDay };
}
/** "HH:MM" on the chosen day (today unless an earlier day was picked) → epoch ms. */
const atOf = (day: string | null, hhmm: string, now = Date.now()) => { const [h, m] = hhmm.split(":").map(Number); return atMinute(day ?? localDay(now), h * 60 + m); };
/** " on Wed 30 Sep" for an earlier day, nothing for today — so every "Logged …" says where it went. */
const onDay = (w: When) => (w.day ? ` on ${dayLabel(atMinute(w.day, 12 * 60))}` : "");

/** Logging for earlier today is one tap ("1 h ago"); another day is one more ("Earlier day…"). */
function WhenChips({ w }: { w: When }) {
  const today = localDay(Date.now()), yesterday = addDays(today, -1);
  if (w.day) {
    const meals: [string, string][] = [["Breakfast", "08:00"], ["Lunch", "12:30"], ["Dinner", "19:00"], ["Late", "22:00"]];
    return (
      <div className="when earlier">
        <div className="when-day"><b>{w.day === yesterday ? "Yesterday" : dayLabel(atMinute(w.day, 12 * 60))}</b>
          <button type="button" className="linkish" onClick={() => { w.setDay(null); w.setTime(nowHHMM()); }}>Back to today</button></div>
        <div className="row2">
          <label className="field">Day<input type="date" max={yesterday} value={w.day} onChange={(e) => e.target.value && w.setDay(e.target.value > yesterday ? yesterday : e.target.value)} /></label>
          <label className="field">Time<input type="time" value={w.time} onChange={(e) => w.setTime(e.target.value)} /></label>
        </div>
        <div className="chips">{meals.map(([n, t]) => <button key={n} type="button" className={`pill-btn${w.time === t ? " pri" : ""}`} onClick={() => w.setTime(t)}>{n}</button>)}</div>
      </div>
    );
  }
  const ago = (min: number) => clock(Date.now() - min * 60_000);
  const opts: [string, string][] = [["Now", ago(0)], ["30 min ago", ago(30)], ["1 h ago", ago(60)], ["2 h ago", ago(120)], ["3 h ago", ago(180)]];
  return (
    <div className="when">
      <label className="field">When<input type="time" value={w.time} onChange={(e) => w.setTime(e.target.value)} /></label>
      <div className="chips">{opts.map(([n, t]) => <button key={n} type="button" className={`pill-btn${w.time === t ? " pri" : ""}`} onClick={() => w.setTime(t)}>{n}</button>)}
        <button type="button" className="linkish" onClick={() => { w.setDay(yesterday); w.setTime("12:30"); }}>Earlier day…</button></div>
    </div>
  );
}

export function Log() {
  const [tab, setTab] = useState<Tab>(() => { const s = readRoute()[1] as Tab | undefined; return s && TABS.some(([t]) => t === s) ? s : "food"; });
  // Every log offers itself back as "Undo" (the toast in App), so there's nothing else to show here.
  const setToast = (_: string) => { void _; };
  const pick = (t: Tab) => { setTab(t); go("log", t); };
  // Follow links to another tab while already on Log (#log/drink → #log/stack).
  useEffect(() => {
    const on = () => { const sub = readRoute()[1] as Tab | undefined; if (sub && TABS.some(([t]) => t === sub)) setTab(sub); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  return (
    <div className="calm logs">
      <div className="lg-a">
      <div className="seg" role="group" aria-label="What to log">
        {TABS.map(([t, n]) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => pick(t)}>{n}</button>)}
      </div>
      {tab === "food" && <FoodTab done={setToast} />}
      {tab === "drink" && <DrinkTab done={setToast} />}
      {tab === "stack" && <StackTab />}
      {tab === "body" && <BodyTab done={setToast} />}
      </div>
      <TodayLog />
    </div>
  );
}

/* ------------------------------------------------------------------ the AI, for what the parser and the database don't know */

/**
 * Ask the AI what a description or photo is; every item comes back saved as your own food or drink
 * (marked "AI estimate"), so typing the same words next time is free. One item → it also
 * remembers exactly what you typed.
 */
export async function aiDescribe(text: string | undefined, image?: File, lookup = false): Promise<{ items: Item[]; drinks: Drink[]; message?: string }> {
  const img = image ? await shrinkImage(image) : undefined;
  const r = await askAi({ task: "describe", ...(text ? { text } : {}), ...(img ? { image: img } : {}), ...(lookup ? { lookup } : {}) });
  if (!r.ok) return { items: [], drinks: [], message: r.message };
  const items: Item[] = [], drinks: Drink[] = [];
  for (const it of r.answer.items) {
    const made = fromDescribed(it, `${it.kind === "drink" ? "drink" : "custom"}:ai-${newId()}`, r.answer.items.length === 1 ? text : undefined);
    if ("food" in made) { act.rememberFood(made.food); items.push({ ...made.line, est: `AI estimate${it.note ? ` · ${it.note}` : ""}` }); }
    else { act.saveDrink(made.drink); drinks.push(made.drink); items.push(made.line); }
  }
  const dropped = r.answer.dropped.length ? `Left out ${r.answer.dropped.join(", ")} — the numbers didn't add up.` : undefined;
  return { items, drinks, message: dropped };
}

/** The camera / photo button: iPhone offers "Take photo" or the library. */
function PhotoButton({ onPick, label = "📷 Photo", disabled }: { onPick: (f: File) => void; label?: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement | null>(null);
  return <>
    <button type="button" className="pill-btn" disabled={disabled} onClick={() => ref.current?.click()}>{label}</button>
    <input ref={ref} type="file" accept="image/*" hidden aria-label="Photo of food or drink" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
  </>;
}

/* ------------------------------------------------------------------ food */

/** The basket survives a reload or a tab switch until it's logged (this device only). */
const BASKET_KEY = "healthos.basket";
/**
 * `est`: how a line was estimated, shown under it ("median of 12 products", "AI estimate"). `asked`: what you typed, on a
 * line the food database guessed — so "Ask the AI instead" can ask about the same words. `typed`: what you typed, on a
 * line matched here — so "Not this" can look again without `skip` (owner, 20 Oct: "a button that says not this, then the
 * app retries the search but removing that option"). `noUnit`: the unit you typed that the food doesn't have.
 */
type Item = (Line & { alts?: Food[]; est?: string; asked?: string; typed?: string; skip?: string[]; noUnit?: string }) | DrinkLine;
/** A typed piece of the meal as a basket line. */
const lineOf = (p: Parsed, skip?: string[]): Item | null => (p.drink ? p.drink : p.line ? { ...p.line, alts: p.unsure ? p.alternatives : undefined, typed: p.text, ...(skip ? { skip } : {}), ...(p.noUnit ? { noUnit: p.noUnit } : {}) } : null);
const isDrink = (x: Item): x is DrinkLine => "drink" in x;
const loadBasket = (): Item[] => { try { return JSON.parse(localStorage.getItem(BASKET_KEY) ?? "[]") as Item[]; } catch { return []; } };
/** Kept on this device (without the "did you mean" lists), and handed back. */
const keepBasket = (b: Item[]): Item[] => { try { localStorage.setItem(BASKET_KEY, JSON.stringify(b.map((x) => (isDrink(x) ? x : (({ alts, ...l }) => { void alts; return l; })(x))))); } catch { /* private mode */ } return b; };

/**
 * Food, the simple way (owner: "type scrambled eggs, choose it, add 2 eggs, add toast, an apple,
 * and that's it"): everything you pick or type lands in a meal basket, counted in eggs, slices,
 * apples; one tap logs the lot. Grams and exact values are one tap deeper for when they matter.
 */
function FoodTab({ done }: { done: (m: string) => void }) {
  const saved = useStore((s) => s.foods);
  const entries = useStore((s) => s.entries);
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [missed, setMissed] = useState<string[]>([]);
  const [results, setResults] = useState<Food[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drinksMine = useStore((s) => s.drinks);
  const [basket, setBasketRaw] = useState<Item[]>(loadBasket);
  const setBasket = (b: Item[]) => setBasketRaw(keepBasket(b));
  const [detail, setDetail] = useState<number | null>(null);
  const [custom, setCustom] = useState(false);
  /** A barcode no database knew: the label form saves it with this code, so the next scan finds it. */
  const [labelCode, setLabelCode] = useState<string | null>(null);
  const when = useWhen();
  const [crafting, setCrafting] = useState(false);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); setError(null); return; }
    const t = setTimeout(async () => {
      ctl.current?.abort(); ctl.current = new AbortController();
      setBusy(true); setError(null);
      try { setResults((await searchFood(q, ctl.current.signal)).foods); }
      catch (e) { if ((e as Error).name !== "AbortError") setError("Couldn't reach the food database. Your saved foods still work, or add it yourself."); }
      finally { setBusy(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const mine = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (needle ? saved.filter((f) => `${f.name} ${f.brand ?? ""}`.toLowerCase().includes(needle)) : saved).slice(0, needle ? 8 : 12);
  }, [q, saved]);
  const basic = useMemo(() => searchBasic(q).filter((f) => !mine.some((m) => m.id === f.id)), [q, mine]);
  // Drinks are searchable here too: by name, or by what people call them ("kávé", "beer").
  const drinkHits = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    const all = [...drinksMine, ...DRINKS];
    const byWord = matchDrink(needle.normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/), drinksMine);
    return all.filter((d) => drinkMatch(d, needle) || d === byWord).slice(0, 6);
  }, [q, drinksMine]);
  // Products you've logged and brands you buy rise in the database list.
  const taste = useMemo(() => tasteOf(entries, saved), [entries, saved]);
  const rows = useMemo(() => groupFoods(results, q, taste), [results, q, taste]);
  const [allFor, setAllFor] = useState<string | null>(null);
  const showAll = allFor === q;
  const setShowAll = () => setAllFor(q);

  /** How you usually have a food: the amount you logged it with last time, else its first unit. */
  const usual = (f: Food): Line => {
    const last = [...entries].reverse().find((e): e is EntryOf<"food"> => e.kind === "food" && e.foodId === f.id);
    const units = unitsOf(f);
    if (last?.unit && units.some((u) => u.name === last.unit)) return { food: f, count: last.count ?? 1, unit: last.unit };
    if (units.length) return { food: f, count: 1, unit: units[0].name };
    return { food: f, count: 1, unit: null, grams: last?.grams ?? 100 };
  };
  const add = (f: Food) => { setBasket([...basket, usual(f)]); setQ(""); };
  // A scanned can goes in as a drink at its label size (caffeine counts); anything else as a food.
  const scan = useScan(({ food, drink, ml }) => {
    if (drink) { const d = drinkFromFood(food, ml ?? sizesFor(food)[0]); act.saveDrink(d); setBasket([...basket, { drink: d, count: 1 }]); setQ(""); }
    else { act.rememberFood(food); add(food); }
  }, (code) => { setLabelCode(code); setCustom(true); });
  const [looking, setLooking] = useState(false);
  const [asking, setAsking] = useState<string[]>([]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const { on: aiOn } = useAiStatus();
  const addTyped = async () => {
    // "coffee at 11" → the whole meal is logged for 11:00.
    const { text, minute } = extractTime(typed);
    if (minute != null) when.setTime(hhmmOf(minute));
    const parsed = parseMeal(text, saved, drinksMine);
    const found = parsed.flatMap((p): Item[] => { const l = lineOf(p); return l ? [l] : []; });
    const missing = parsed.filter((p) => !p.line && !p.drink).map((p) => p.text);
    setBasket([...basket, ...found]);
    setTyped("");
    setMissed(missing);
    if (!missing.length) return;
    // Not one of yours or the everyday foods: the food database's median, marked as an estimate.
    setLooking(true);
    const fromDb = await Promise.all(missing.map(async (m) => {
      try { return fromDatabase(m, (await searchFood(readAmount(tokens(m)).words.join(" "))).foods); } catch { return null; }
    }));
    setLooking(false);
    const extra: Item[] = fromDb.flatMap((e, i) => (e ? [{ ...e.line, est: `${e.basis > 1 ? `median of ${e.basis} products` : "1 product"} · ${e.how}`, asked: missing[i] }] : []));
    setBasketRaw((b) => keepBasket([...b, ...extra]));
    const still = missing.filter((_, i) => !fromDb[i]);
    setMissed(still);
    if (!still.length || !aiOn) return;
    // Neither yours, the everyday foods, nor the database: the AI, once — saved, so it's free next time.
    setAsking(still);
    const got = await Promise.all(still.map((m) => aiDescribe(m, undefined, true)));
    setAsking([]);
    setBasketRaw((b) => keepBasket([...b, ...got.flatMap((g) => g.items)]));
    setMissed(still.filter((_, i) => !got[i].items.length));
    setAiNote(got.map((g) => g.message).filter(Boolean).join(" ") || null);
  };
  const photo = async (f: File) => {
    setAsking(["your photo"]); setAiNote(null);
    const g = await aiDescribe(typed.trim() || undefined, f);
    setAsking([]);
    setBasket([...basket, ...g.items]);
    setTyped("");
    setAiNote(g.message ?? (g.items.length ? null : "The AI couldn't make out food in that photo."));
  };
  /**
   * Ask the AI about a name (owner, 15 Oct: "when i type a dish, and it does not have in the database, app should give me
   * the option to choose ai lookup … gets the macros and a plate/serving size"): it may search the web; what comes back
   * is saved as your own food, so next time it's in Your foods. `instead`: the database's guess it replaces.
   */
  const lookUp = async (text: string, instead?: Item) => {
    setAsking([text]); setAiNote(null);
    const g = await aiDescribe(text, undefined, true);
    setAsking([]);
    if (g.items.length) setBasketRaw((b) => keepBasket(instead && b.includes(instead) ? b.flatMap((x) => (x === instead ? g.items : [x])) : [...b, ...g.items]));
    setAiNote(g.message ?? (g.items.length ? null : `The AI couldn't place “${text}”.`));
  };
  const upd = (i: number, l: Item) => setBasket(basket.map((x, j) => (j === i ? l : x)));
  /** "Not this": the same words again without that food; when nothing else here knows them, the AI (saved for next time). */
  const notThis = (l: Item) => {
    if (isDrink(l) || !l.typed) return;
    const skip = [...(l.skip ?? []), l.food.id], again = lineOf(parseItem(l.typed, saved, drinksMine, false, skip), skip);
    if (again && !isDrink(again)) return setBasket(basket.map((x) => (x === l ? again : x)));
    if (aiOn) return void lookUp(l.typed, l);
    setBasket(basket.filter((x) => x !== l)); setMissed([l.typed]);
  };
  const opened = detail != null ? basket[detail] : undefined;

  if (detail != null && opened && !isDrink(opened)) return <Portion line={opened} onCancel={() => setDetail(null)} onDone={(l) => { upd(detail, l); setDetail(null); }} />;
  if (custom) return <CustomFood barcode={labelCode ?? undefined} onCancel={() => { setCustom(false); setLabelCode(null); }} onDone={(f) => { setCustom(false); setLabelCode(null); act.rememberFood(f); add(f); }} />;

  return <LogAt.Provider value={atOf(when.day, when.time)}>
    <div className="card">
      {/* Opened for another day (Today's catch-up: "No dinner logged yesterday → Log it"): say so before anything's typed. */}
      {when.day && <p className="note log-for">Logging for <b>{when.day === addDays(localDay(Date.now()), -1) ? "yesterday" : dayLabel(atMinute(when.day, 12 * 60))}, {when.time}</b> ·{" "}
        <button type="button" className="linkish" onClick={() => { when.setDay(null); when.setTime(nowHHMM()); }}>Back to today</button></p>}
      <label className="field">What did you eat?
        <div className="row-add">
          <input value={typed} placeholder="2 scrambled eggs, toast, an apple, coffee" onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && typed.trim()) addTyped(); }} aria-label="Type what you ate" />
          <button type="button" className="pill-btn" disabled={!typed.trim()} onClick={addTyped}>Add</button>
          {aiOn && <PhotoButton onPick={(f) => void photo(f)} disabled={asking.length > 0} />}
        </div>
      </label>
      {asking.length > 0 && <p className="note">Asking the AI about {asking.map((m) => `“${m}”`).join(", ")}… it's saved after, so next time it's instant.</p>}
      {aiNote && <p className="err">{aiNote}</p>}
      {looking && <p className="note">Looking up {missed.map((m) => `“${m}”`).join(", ")} in the food database…</p>}
      {!looking && !asking.length && missed.length > 0 && <p className="err">Couldn't find {missed.map((m) => `“${m}”`).join(", ")} — search it below or add it yourself.</p>}
      {crafting && <p className="note">Making your own food: type what's in it, roughly — “200 g chicken, 1 bowl rice, 1 tbsp oil, salad” — then <b>Save as a meal</b> and say how many portions it makes.</p>}
      {basket.length > 0 && <Basket lines={basket} when={when} crafting={crafting} onChange={setBasket} onDetail={setDetail} onAsk={aiOn && !asking.length ? (l) => { if (!isDrink(l) && (l.asked ?? l.typed)) void lookUp((l.asked ?? l.typed)!, l); } : undefined} onNotThis={asking.length ? undefined : notThis} onLogged={(m) => { setBasket([]); setMissed([]); setCrafting(false); done(m); }} />}
    </div>
    <div className="card">
      <div className="searchrow">
        <input className="search" type="search" inputMode="search" placeholder="Or search: zabpehely, chicken breast…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search food" />
        <ScanButton onClick={scan.start} />
      </div>
      {scan.ui}
      {aiOn && q.trim().length >= 2 && (
        <button type="button" className="ask-ai" disabled={asking.length > 0} onClick={() => { const t = q.trim(); setQ(""); void lookUp(t); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <span>✨ Ask the AI: <b>“{q.trim()}”</b></span>
          <small>{asking.length ? "asking…" : "Not in the list, or not right? It looks it up — macros and a usual portion, saved for next time"}</small>
        </button>
      )}
      {mine.length > 0 && <>
        <h3>{q ? "Your foods" : "Recent"} <span>tap to add</span></h3>
        <div className="list">{mine.map((f) => <FoodRow key={f.id} f={f} amount={amountOf(usual(f))} onPick={() => add(f)} />)}</div>
      </>}
      {basic.length > 0 && <>
        <h3>Everyday foods <span>typical values</span></h3>
        <div className="list">{basic.map((f) => <FoodRow key={f.id} f={f} amount={amountOf(usual(f))} onPick={() => add(f)} />)}</div>
      </>}
      {q.trim().length >= 2 && <>
        <h3>Food database <span>{busy ? "searching…" : `${results.length} products`}</span></h3>
        {error && <p className="err">{error}</p>}
        <div className="list">
          {(showAll ? rows : rows.slice(0, 8)).map((r) => r.kind === "one"
            ? <FoodRow key={r.food.id} f={r.food} suspect={r.suspect} thumb onPick={() => add(r.food)} />
            : <GroupRow key={r.key} r={r} onPick={add} />)}
        </div>
        {!showAll && rows.length > 8 && <button type="button" className="pill-btn" onClick={setShowAll}>Show all {rows.length}</button>}
      </>}
      {drinkHits.length > 0 && <>
        <h3>Drinks <span>caffeine and alcohol count</span></h3>
        <div className="list">{drinkHits.map((d) => <div key={d.id} className="li tap" role="button" tabIndex={0} onClick={() => { setBasket([...basket, { drink: d, count: 1 }]); setQ(""); }} onKeyDown={(e) => e.key === "Enter" && setBasket([...basket, { drink: d, count: 1 }])}>
          <span>{d.name}<small>{[d.caffeineMg ? `${d.caffeineMg} mg caffeine` : "", d.alcoholG ? `${d.alcoholG} g alcohol` : "", d.kcal > 5 ? `${d.kcal} kcal` : ""].filter(Boolean).join(" · ") || "drink"}</small></span><span className="r">+</span></div>)}</div>
      </>}
      <div className="row2">
        <button type="button" className="pill-btn" onClick={() => { setCrafting(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>+ Your own food</button>
        <button type="button" className="pill-btn" onClick={() => setCustom(true)}>+ From a label</button>
      </div>
      <p className="note">Count it, don't weigh it: “3 eggs”, “1 can of tuna”, “2 toast with butter” — or use your hand: a palm of chicken, a fist of rice, a cupped hand of nuts, a thumb of butter. Close enough; the weekly numbers even out. Anything you log comes back first, with the amount you had.</p>
    </div>
  </LogAt.Provider>;
}

const amountOf = (l: Line) => (l.unit ? amountText(l.count, l.unit) : `${Math.round(l.grams ?? 100)} g`);

/** The meal being built: − / + per line, ≈ totals, one tap to log, or save it as a meal. */
function Basket({ lines, when, crafting, onChange, onDetail, onAsk, onNotThis, onLogged }: { lines: Item[]; when: When; crafting: boolean; onChange: (l: Item[]) => void; onDetail: (i: number) => void; onAsk?: (l: Item) => void; onNotThis?: (l: Item) => void; onLogged: (m: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [mealName, setMealName] = useState(""), [pieces, setPieces] = useState("1"), [inPlates, setInPlates] = useState(true);
  const tot = lines.reduce((a, l) => { if (isDrink(l)) return { kcal: a.kcal + l.drink.kcal * l.count, p: a.p }; const m = macrosOfLine(l); return { kcal: a.kcal + m.kcal, p: a.p + m.p }; }, { kcal: 0, p: 0 });
  const foods = lines.filter((l): l is Line & { alts?: Food[] } => !isDrink(l));
  const set = (i: number, l: Item) => onChange(lines.map((x, j) => (j === i ? l : x)));
  const log = () => {
    const at = atOf(when.day, when.time);
    const ids = lines.map((l) => {
      if (isDrink(l)) {
        const k = l.count, d = l.drink;
        const g = (v?: number) => (v ? Math.round(v * k * 10) / 10 : undefined);
        return act.addEntry({ kind: "drink", at, drinkId: d.id, name: k === 1 ? d.name : `${countText(k)} × ${d.name}`, ml: d.ml * k, caffeineMg: Math.round(d.caffeineMg * k), alcoholG: Math.round(d.alcoholG * k * 10) / 10, kcal: Math.round(d.kcal * k), p: g(d.p), c: g(d.c), f: g(d.f) }).id;
      }
      act.rememberFood(l.food);
      return act.addEntry({ kind: "food", at, foodId: l.food.id, name: l.food.name, grams: gramsOf(l), macros: macrosOfLine(l), ...(l.unit ? { count: l.count, unit: l.unit } : {}) }).id;
    });
    const one = lines[0];
    const label = lines.length === 1 ? (isDrink(one) ? `${countText(one.count)} × ${one.drink.name}` : `${amountOf(one)} ${one.food.name}`) : `${lines.length} ${lines.some(isDrink) ? "items" : "foods"}, ≈${approx(tot.kcal)} kcal`;
    offerUndo(ids, `Logged ${label}${onDay(when)}`);
    onLogged(`Logged ${label}${onDay(when)}`);
  };
  const saveMeal = () => {
    const n = Math.max(1, numIn(pieces) || 1);
    const f = mealFood(`custom:${newId()}`, mealName.trim(), foods, n, inPlates ? "plate" : "piece");
    act.rememberFood(f);
    // A plate: the one you're eating now (a pot that makes 4 is still one plate on yours). Pieces: the lot, as before.
    onChange([inPlates ? { food: f, count: 1, unit: "plate" } : { food: f, count: n, unit: "piece" }, ...lines.filter(isDrink)]);
    setSaving(false); setMealName("");
  };
  return (
    <div className="basket">
      <h3>This meal <span>≈ {approx(tot.kcal)} kcal · P {Math.round(tot.p)}</span></h3>
      {lines.map((l, i) => {
        if (isDrink(l)) return (
          <div className="bline" key={i}>
            <span className="bname">{l.drink.name}<small>{[l.drink.caffeineMg ? `${Math.round(l.drink.caffeineMg * l.count)} mg caffeine` : "", l.drink.alcoholG ? `${Math.round(l.drink.alcoholG * l.count)} g alcohol` : "", l.drink.kcal > 5 ? `≈ ${approx(l.drink.kcal * l.count)} kcal` : ""].filter(Boolean).join(" · ") || "drink"}</small></span>
            <div className="stepper">
              <button type="button" aria-label={`Less ${l.drink.name}`} onClick={() => set(i, { ...l, count: step(l.count, -1) })}>−</button>
              <span className="amt">{countText(l.count)} ×</span>
              <button type="button" aria-label={`More ${l.drink.name}`} onClick={() => set(i, { ...l, count: step(l.count, 1) })}>+</button>
            </div>
            <button type="button" className="x" aria-label={`Remove ${l.drink.name}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>×</button>
          </div>
        );
        const units = unitsOf(l.food);
        return (
          <div className="bline" key={i}>
            <button type="button" className="bname" onClick={() => onDetail(i)}>{l.food.name}<small>≈ {approx(macrosOfLine(l).kcal)} kcal{l.est ? ` · ${l.est}` : l.unit ? "" : " · exact"}</small></button>
            <div className="stepper">
              {l.unit ? <>
                <button type="button" aria-label={`Less ${l.food.name}`} onClick={() => set(i, { ...l, count: step(l.count, -1) })}>−</button>
                {/* One unit only: the amount opens grams, so it can always be changed ("…measured in bite, and cant change"). */}
                <button type="button" className="amt" title={units.length > 1 ? "Change unit" : "Change amount"}
                  onClick={() => { if (units.length < 2) return onDetail(i); const k = units.findIndex((u) => u.name === l.unit); set(i, { ...l, unit: units[(k + 1) % units.length].name }); }}>{amountText(l.count, l.unit)}</button>
                <button type="button" aria-label={`More ${l.food.name}`} onClick={() => set(i, { ...l, count: step(l.count, 1) })}>+</button>
              </> : <button type="button" className="amt" onClick={() => onDetail(i)}>{Math.round(l.grams ?? 100)} g</button>}
            </div>
            <button type="button" className="x" aria-label={`Remove ${l.food.name}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}>×</button>
            {(() => {
              // Pasta, rice, meat: weighed dry/raw or cooked? Labels are for dry; plates are weighed cooked.
              const k = cookKind(l.food);
              if (!k) return null;
              const st = cookState(l.food, k);
              const pick = (to: CookState) => { if (to !== st) set(i, { food: convert(l.food, k, to), count: 1, unit: null, grams: gramsOf(l) }); };
              return <div className="cookstate" role="group" aria-label={`${l.food.name} weighed`}>
                <small>Weighed</small>
                {(["uncooked", "cooked"] as const).map((x) => <button key={x} type="button" className="pill-btn" aria-pressed={st === x} onClick={() => pick(x)}>{WORD[k][x]}</button>)}
              </div>;
            })()}
            {l.noUnit && <div className="alts"><small>{l.food.name} is counted in {plural(l.unit ?? "gram", 2)}, not {plural(l.noUnit, 2)}</small>
              {onAsk && <button type="button" className="pill-btn" onClick={() => onAsk(l)}>✨ Ask the AI</button>}
              {l.typed && onNotThis && <button type="button" className="pill-btn" onClick={() => onNotThis(l)}>Not this</button>}</div>}
            {l.alts && l.alts.length > 0 ? <div className="alts"><small>Did you mean</small>{l.alts.map((f) => <button type="button" key={f.id} className="pill-btn" onClick={() => { const u = unitsOf(f); const keep = { typed: l.typed, skip: l.skip }; set(i, u.length ? { food: f, count: l.count, unit: u[0].name, ...keep } : { food: f, count: 1, unit: null, grams: 100, ...keep }); }}>{f.name}</button>)}
              <button type="button" className="pill-btn" onClick={() => set(i, { ...l, alts: undefined, typed: undefined, noUnit: undefined })}>✓ it's right</button>
              {l.typed && onNotThis && !l.noUnit && <button type="button" className="pill-btn" onClick={() => onNotThis(l)}>Not this</button>}</div>
              : l.typed && onNotThis && !l.noUnit && <div className="alts notthis"><button type="button" className="pill-btn" onClick={() => onNotThis(l)}>Not this</button></div>}
            {l.asked && onAsk && <div className="alts"><small>A guess from the food database</small>
              <button type="button" className="pill-btn" onClick={() => onAsk(l)}>✨ Ask the AI instead</button></div>}
          </div>
        );
      })}
      {saving ? <div className="save-meal">
        <label className="field">Meal name<input value={mealName} placeholder="Arnold's special" onChange={(e) => setMealName(e.target.value)} /></label>
        <div className="seg" role="group" aria-label="Counted in">
          <button type="button" aria-pressed={inPlates} onClick={() => setInPlates(true)}>Plates</button>
          <button type="button" aria-pressed={!inPlates} onClick={() => setInPlates(false)}>Pieces</button>
        </div>
        <label className="field">{inPlates ? "This makes how many plates?" : "Makes how many pieces?"}<input inputMode="numeric" value={pieces} onChange={(e) => setPieces(e.target.value)} /></label>
        <div className="row2"><button type="button" className="pill-btn" onClick={() => setSaving(false)}>Cancel</button><button type="button" className="pill-btn pri" disabled={!mealName.trim()} onClick={saveMeal}>Save meal</button></div>
        <p className="note">{inPlates
          ? <>Goes in as 1 plate: − makes it ½, tap “plate” for a small or large one. Next time type “½ plate {mealName.trim() || "Arnold's special"}”, “small plate …” or “2 plates …”, or pick it from Recent.</>
          : <>Next time type “2 {mealName.trim() || "Arnold's special"}” or pick it from Recent.</>}</p>
      </div> : <div className="row-log">
        <WhenChips w={when} />
        <button type="button" className="pill-btn pri" onClick={log}>Log {lines.length === 1 ? "it" : `${lines.length} ${lines.some(isDrink) ? "items" : "foods"}`}{when.day ? (when.day === addDays(localDay(Date.now()), -1) ? " for yesterday" : onDay(when)) : ""}</button>
      </div>}
      {!saving && (foods.length > 1 || (crafting && foods.length > 0)) && <button type="button" className="pill-btn save-plate" onClick={() => setSaving(true)}>Save as one plate…</button>}
    </div>
  );
}

/** Where a food's numbers come from: "Colavita", "typical of 12", "USDA reference", "your values". */
const origin = (f: Food) => [
  f.source === "typical" ? `typical of ${f.basis}` : f.source === "usda" ? "USDA reference" : f.brand,
  f.edited ? "your values" : "",
].filter(Boolean).join(" · ");
const sub = (f: Food) => [origin(f), `${Math.round(f.per100.kcal)} kcal · P ${Math.round(f.per100.p)} / 100 g`].filter(Boolean).join(" · ");

function Thumb({ src, label }: { src?: string; label?: string }) {
  const [broken, setBroken] = useState(false);
  return <span className="thumb" aria-hidden="true">{src && !broken ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : label}</span>;
}

/** When the food tab is logging for (the time and day picked): a food's score is timed by it. */
const LogAt = createContext<number | null>(null);
/** The score a food would get logged now (or at the time picked), for the search rows (owner, 27 Oct: "3c"). */
function useScoreAt(f: Food): ItemScore | null {
  const at = useContext(LogAt) ?? Date.now(), bed = useStore((s) => s.settings.bedMinute) ?? 23 * 60;
  return useMemo(() => foodScore(f, at, bed), [f, at, bed]);
}

function FoodRow({ f, onPick, thumb, suspect, amount }: { f: Food; onPick: () => void; thumb?: boolean; suspect?: boolean; amount?: string }) {
  const s = useScoreAt(f), [why, setWhy] = useState(false);
  return (
    <div className={`li tap fr-li${thumb ? " food" : ""}`} role="button" tabIndex={0} onClick={onPick} onKeyDown={(e) => e.key === "Enter" && onPick()}>
      {thumb && <Thumb src={f.img} label={f.source === "usda" ? "USDA" : ""} />}
      <span>{f.name}<small>{sub(f)}</small>{suspect && <small className="warn">label doesn't add up — check before logging</small>}</span>
      <span className="r fr-right"><ScoreChip s={s} name={f.name} open={why} onToggle={() => setWhy(!why)} />{amount ? `+ ${amount}` : "+"}</span>
      {why && s && <ScoreWhy s={s} />}
    </div>
  );
}

/** One food, many brands: tap the row for the typical values, or open the brands. */
function GroupRow({ r, onPick }: { r: Extract<ResultRow, { kind: "group" }>; onPick: (f: Food) => void }) {
  const [open, setOpen] = useState(false), s = useScoreAt(r.typical), [why, setWhy] = useState(false);
  const [lo, hi] = r.kcalRange;
  return <>
    <div className="li tap food fr-li" role="button" tabIndex={0} onClick={() => onPick(r.typical)} onKeyDown={(e) => e.key === "Enter" && onPick(r.typical)}>
      <Thumb label={`×${r.items.length}`} />
      <span>{r.typical.name}<small>typical · {r.typical.per100.kcal} kcal · P {Math.round(r.typical.per100.p)} / 100 g{hi > lo ? ` · brands ${lo}–${hi}` : ""}</small>
        {r.varies && <small className="warn">brands differ a lot (dry vs cooked?) — pick yours</small>}</span>
      <span className="fr-right"><ScoreChip s={s} name={r.typical.name} open={why} onToggle={() => setWhy(!why)} />
        <button type="button" className="more" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{r.items.length} products {open ? "▴" : "▾"}</button></span>
      {why && s && <ScoreWhy s={s} title="Typical" />}
    </div>
    {open && <div className="sublist">{[...r.items].sort((a, b) => Number(plausible(b.per100)) - Number(plausible(a.per100))).map((f) =>
      <FoodRow key={f.id} f={f} thumb suspect={!plausible(f.per100)} onPick={() => onPick(f)} />)}</div>}
  </>;
}

const MACRO_FIELDS: [keyof Macros, string][] = [["kcal", "kcal"], ["p", "Protein"], ["c", "Carbs"], ["f", "Fat"]];
const numIn = (v: string) => Number(v.replace(",", "."));

/** One basket line in detail: exact grams instead of a count, and the food's values, editable. */
function Portion({ line, onCancel, onDone }: { line: Line; onCancel: () => void; onDone: (l: Line) => void }) {
  const food = line.food;
  const [grams, setGrams] = useState(String(Math.round(gramsOf(line))));
  // Values per 100 g, editable: a database label can be wrong, or your version differs.
  const [editing, setEditing] = useState(false);
  const [vals, setVals] = useState(() => Object.fromEntries(MACRO_FIELDS.map(([k]) => [k, String(Math.round(food.per100[k] * 10) / 10)])) as Record<keyof Macros, string>);
  const per100: Macros = editing ? { kcal: numIn(vals.kcal) || 0, p: numIn(vals.p) || 0, c: numIn(vals.c) || 0, f: numIn(vals.f) || 0 } : food.per100;
  const changed = editing && MACRO_FIELDS.some(([k]) => Math.abs(per100[k] - food.per100[k]) > 0.05);
  // "12,5" from a Romanian keyboard is 12.5, not nothing (PLAN 151, the review — like #141's "40,5")
  const g = numIn(grams) || 0, m = forGrams(per100, g);
  const gramsChanged = Math.abs(g - gramsOf(line)) > 0.5;
  const save = () => {
    if (g <= 0) return;
    const used: Food = changed ? { ...food, per100, edited: true } : food;
    if (changed) act.rememberFood(used);
    onDone(gramsChanged ? { food: used, count: 1, unit: null, grams: g } : { ...line, food: used });
  };
  return (
    <div className="card">
      <div className="portion-head">
        {food.img && <Thumb src={food.img} />}
        <h3>{food.name} <span>{origin(food)}</span></h3>
      </div>
      <label className="field">Grams (exact)<input inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></label>
      {unitsOf(food).length > 0 && <div className="chips">{unitsOf(food).map((u) => <button key={u.name} type="button" className="pill-btn" onClick={() => setGrams(String(u.g))}>1 {u.name} = {u.g} g</button>)}</div>}
      {editing ? <>
        <h3>Values <span>per 100 g, as on the label</span></h3>
        <div className="row4">
          {MACRO_FIELDS.map(([k, label]) => <label key={k} className="field">{label}<input inputMode="decimal" value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></label>)}
        </div>
        <p className="note">{changed ? "Your values are saved with this food and used next time." : "Change any number; the totals below follow."}</p>
      </> : null}
      <div className="row4 num" style={{ fontSize: 13 }}>
        <span><b>{Math.round(m.kcal)}</b> kcal</span><span>P <b>{Math.round(m.p)}</b></span><span>C <b>{Math.round(m.c)}</b></span><span>F <b>{Math.round(m.f)}</b></span>
      </div>
      <div className="row2">
        <button type="button" className="pill-btn" onClick={onCancel}>Back</button>
        <button type="button" className="pill-btn pri" disabled={g <= 0 || per100.kcal < 0} onClick={save}>Done</button>
      </div>
      {!editing && <button type="button" className="linkish" onClick={() => setEditing(true)}>Edit values</button>}
    </div>
  );
}

/** Your own food: per 100 g, or just "about 900 kcal" for a restaurant meal. */
function CustomFood({ onCancel, onDone, barcode }: { onCancel: () => void; onDone: (f: Food) => void; barcode?: string }) {
  const [name, setName] = useState(""), [kcal, setKcal] = useState(""), [p, setP] = useState(""), [c, setC] = useState(""), [f, setF] = useState(""), [serving, setServing] = useState("100");
  const n = (v: string) => Number(v.replace(",", ".")) || 0;
  const s = n(serving) || 100;
  const ok = name.trim() && n(kcal) > 0;
  const { on: aiOn } = useAiStatus();
  const [reading, setReading] = useState<string | null>(null);
  // A photo of the nutrition table, read by the AI into the fields (per 100 g) for you to check.
  const readLabel = async (file: File) => {
    setReading("Reading the label…");
    const img = await shrinkImage(file);
    const r = await askAi({ task: "describe", text: "This is a packaged food's nutrition label. Use the label's own per-100 g values exactly; name it from the pack.", image: img });
    const it = r.ok ? r.answer.items.find((x) => x.kind === "food" && x.per100) : undefined;
    if (!it?.per100) { setReading(r.ok ? "Couldn't read numbers off that photo — try closer, or type them." : r.message); return; }
    const r1 = (v: number) => String(Math.round(v * 10) / 10);
    setName((x) => x || it.name); setServing("100"); setKcal(r1(it.per100.kcal)); setP(r1(it.per100.p)); setC(r1(it.per100.c)); setF(r1(it.per100.f));
    setReading("Filled in from the photo — check the numbers against the label.");
  };
  return (
    <div className="card">
      <h3>{barcode ? "Add it once" : "Add your own food"} <span>{barcode ? "from the label · per 100 g" : "values for one portion"}</span></h3>
      {barcode && <p className="note">Saved with barcode {barcode}: next time you scan it, it's found instantly, on every device.</p>}
      {barcode && aiOn && <div className="row2"><PhotoButton label="📷 Photo the label" onPick={(file) => void readLabel(file)} disabled={reading === "Reading the label…"} /></div>}
      {reading && <p className="note" role="status">{reading}</p>}
      <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Restaurant burger, grandma's pörkölt…" /></label>
      <label className="field">Portion size (g)<input inputMode="decimal" value={serving} onChange={(e) => setServing(e.target.value)} /></label>
      <div className="row4">
        <label className="field">kcal<input inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} /></label>
        <label className="field">Protein<input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} /></label>
        <label className="field">Carbs<input inputMode="decimal" value={c} onChange={(e) => setC(e.target.value)} /></label>
        <label className="field">Fat<input inputMode="decimal" value={f} onChange={(e) => setF(e.target.value)} /></label>
      </div>
      <p className="note">Only calories are required. It's saved to your foods.</p>
      <div className="row2">
        <button type="button" className="pill-btn" onClick={onCancel}>Back</button>
        <button type="button" className="pill-btn pri" disabled={!ok} onClick={() => onDone({ id: `custom:${newId()}`, name: name.trim(), source: "custom", ...(barcode ? { barcode } : {}), servingG: s, per100: { kcal: (n(kcal) / s) * 100, p: (n(p) / s) * 100, c: (n(c) / s) * 100, f: (n(f) / s) * 100 } })}>Next</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ drink */

function DrinkTab({ done }: { done: (m: string) => void }) {
  const custom = useStore((s) => s.drinks);
  const entries = useStore((s) => s.entries);
  // Your last 4 different drinks, newest first: the one-tap re-log.
  const recent = useMemo(() => {
    const out: Drink[] = [];
    for (let i = entries.length - 1; i >= 0 && out.length < 4; i--) {
      const e = entries[i];
      if (e.kind !== "drink" || out.some((d) => d.id === (e.drinkId ?? e.name))) continue;
      out.push([...custom, ...DRINKS].find((d) => d.id === e.drinkId) ?? { id: e.drinkId ?? e.name, name: e.name, ml: e.ml, caffeineMg: e.caffeineMg, alcoholG: e.alcoholG, kcal: e.kcal, p: e.p, c: e.c, f: e.f });
    }
    return out;
  }, [entries, custom]);
  const when = useWhen();
  const [making, setMaking] = useState(false);
  const [dq, setDq] = useState("");
  // A scanned product, shown open with its sizes (the label size first).
  const [scanned, setScanned] = useState<Food | null>(null);
  const scan = useScan(({ food, ml }) => { setDq(""); setScanned(ml ? { ...food, servingG: ml } : food); });
  const { on: aiOn } = useAiStatus();
  const usual = useStore((s) => s.settings.usualDrink);
  const [aiText, setAiText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [made, setMade] = useState<Drink[]>([]);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  const ask = async (f?: File) => {
    setAiBusy(true); setAiMsg(null);
    const g = await aiDescribe(aiText.trim() || dq.trim() || undefined, f);
    setAiBusy(false);
    setMade(g.drinks);
    setAiMsg(g.message ?? (g.drinks.length ? null : "That didn't come back as a drink — try describing it."));
    if (g.drinks.length) { setAiText(""); setDq(""); }
  };
  const log = (d: Drink) => {
    const e = act.addEntry({ kind: "drink", at: atOf(when.day, when.time), drinkId: d.id, name: d.name, ml: d.ml, caffeineMg: d.caffeineMg, alcoholG: d.alcoholG, kcal: d.kcal, p: d.p, c: d.c, f: d.f });
    offerUndo([e.id], `Logged ${d.name}${onDay(when)}`);
    done(`Logged ${d.name}${onDay(when)}`);
  };
  if (making) return <CustomDrink onCancel={() => setMaking(false)} onDone={(d) => { act.saveDrink(d); setMaking(false); log(d); }} />;
  return (
    <div className="card">
      <WhenChips w={when} />
      <div className="searchrow">
        <input className="search" type="search" placeholder="Search drinks: sprite, espresso, dreher…" value={dq} onChange={(e) => setDq(e.target.value)} aria-label="Find a drink" />
        <ScanButton onClick={scan.start} />
      </div>
      {scan.ui}
      {scanned && <div className="drinkdb">
        <h3>Scanned</h3>
        <div className="list"><DbDrink f={scanned} open onToggle={() => setScanned(null)} onLog={(d) => { act.saveDrink(d); log(d); setScanned(null); }} /></div>
      </div>}
      {(() => {
        // Empty search: only what you drank lately, so the screen isn't a wall of options.
        // Typing: your drinks and the everyday ones that match (a few), then the online database.
        const shown = dq.trim()
          ? [...custom, ...DRINKS].filter((d) => drinkMatch(d, dq) || d === matchDrink(fold(dq.trim()).split(/\s+/), custom)).slice(0, 4)
          : recent;
        if (!shown.length) return null;
        return <>
          <h3>{dq.trim() ? "Yours and everyday" : "Recent"}</h3>
          <div className="drinks">
            {shown.map((d) => (
              <button key={d.id} type="button" onClick={() => log(d)}>
                <b>{d.name}</b>
                <span>{[d.caffeineMg ? `${d.caffeineMg} mg caffeine` : "", d.alcoholG ? `${d.alcoholG} g alcohol` : "", d.kcal > 5 ? `${d.kcal} kcal` : ""].filter(Boolean).join(" · ") || "no caffeine"}</span>
              </button>
            ))}
          </div>
        </>;
      })()}
      <DrinkDatabase q={dq} onLog={(d) => { act.saveDrink(d); log(d); setDq(""); }} />
      {aiOn && <div className="ai-drink">
        <label className="field">Not here? Describe it or snap it
          <div className="row-add">
            <input value={aiText} placeholder="my usual: a long coffee, big cup" onChange={(e) => setAiText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && aiText.trim()) void ask(); }} aria-label="Describe a drink to the AI" />
            <button type="button" className="pill-btn" disabled={aiBusy || !(aiText.trim() || dq.trim())} onClick={() => void ask()}>{aiBusy ? "…" : "Ask AI"}</button>
            <PhotoButton onPick={(f) => void ask(f)} disabled={aiBusy} />
          </div>
        </label>
        {aiMsg && <p className="err">{aiMsg}</p>}
        {made.map((d) => <div key={d.id} className="made">
          <span><b>{d.name}</b><small>{d.caffeineMg} mg caffeine{d.alcoholG ? ` · ${d.alcoholG} g alcohol` : ""}{d.kcal > 5 ? ` · ${d.kcal} kcal` : ""} · AI estimate{d.note ? ` — ${d.note}` : ""}. Saved to your drinks.</small></span>
          <div className="row2">
            <button type="button" className="pill-btn" disabled={usual?.id === d.id} onClick={() => act.setSettings({ usualDrink: d })}>{usual?.id === d.id ? "✓ Your usual" : "Make it my usual"}</button>
            <button type="button" className="pill-btn pri" onClick={() => log(d)}>Log it</button>
          </div>
        </div>)}
      </div>}
      <button type="button" className="pill-btn" onClick={() => setMaking(true)}>+ Your own drink</button>
      <p className="note">One tap logs it at the time above. Values are typical label numbers{aiOn ? "; ones the AI made say so" : ""}.</p>
    </div>
  );
}

/** Scanner state for a tab: open it, look the code up, report what happened in words. */
function useScan(onFound: (s: Extract<Lookup, { status: "found" }>["scanned"]) => void, onMissing?: (code: string) => void) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const onCode = async (code: string) => {
    setBusy(true);
    const r = await findBarcode(code, getState().foods);
    setBusy(false); setOpen(false); setMissing(null);
    if (r.status === "found") { setMsg(null); onFound(r.scanned); }
    else if (r.status === "missing") { setMsg(`Barcode ${code} isn't in any food database yet (Romanian store brands often aren't).`); setMissing(code); }
    else setMsg("Couldn't reach the food database. Check the connection and scan again.");
  };
  const ui = <>
    {open && <Scanner onCode={(c) => void onCode(c)} onClose={() => setOpen(false)} busy={busy} />}
    {msg && <div className="scan-miss"><p className="err scan-note">{msg}</p>
      {missing && onMissing && <button type="button" className="pill-btn pri" onClick={() => { onMissing(missing); setMsg(null); setMissing(null); }}>Add it once from the label</button>}</div>}
  </>;
  return { start: () => { setMsg(null); setOpen(true); }, ui };
}

/**
 * Drinks from the food database (Open Food Facts + USDA), for anything the built-in list doesn't have.
 * Pick a product, pick a size; it's logged and saved to your drinks, so next time it's in the list.
 */
function DrinkDatabase({ q, onLog }: { q: string; onLog: (d: Drink) => void }) {
  const [found, setFound] = useState<{ q: string; foods: Food[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const needle = q.trim();
  useEffect(() => {
    if (needle.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      searchFood(needle, ctl.signal)
        .then((r) => { setFound({ q: needle, foods: r.foods.filter((f) => plausible(f.per100)).slice(0, 8) }); setFailed(null); })
        .catch((e: Error) => { if (e.name !== "AbortError") setFailed(needle); });
    }, 350);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [needle]);
  if (needle.length < 2) return null;
  const list = found?.q === needle ? found.foods : null;
  return (
    <div className="drinkdb">
      <h3>Food database <span>labels from Open Food Facts</span></h3>
      {failed === needle ? <p className="err">The food database didn't answer. Check the connection and type again.</p>
        : !list ? <p className="note">Searching…</p>
        : !list.length ? <p className="note">Nothing called "{needle}" there. Add it as your own drink below.</p>
        : <div className="list">{list.map((f) => <DbDrink key={f.id} f={f} open={open === f.id} onToggle={() => setOpen(open === f.id ? null : f.id)} onLog={onLog} />)}</div>}
    </div>
  );
}

/** One database product as a drink: tap to open, then a size to log it. */
function DbDrink({ f, open: on, onToggle, onLog }: { f: Food; open: boolean; onToggle: () => void; onLog: (d: Drink) => void }) {
  const caf = caffeinePer100(f), sizes = sizesFor(f);
  return <div className={`li dbdrink${on ? " on" : ""}`}>
    <button type="button" className="dbrow" aria-expanded={on} onClick={onToggle}>
      {f.img && <img src={f.img} alt="" loading="lazy" />}
      <span>{f.name}{f.brand && !f.name.toLowerCase().includes(f.brand.toLowerCase()) ? <i> · {f.brand}</i> : null}
        <small>{f.per100.kcal} kcal / 100 ml{f.per100.p >= 0.5 ? ` · P ${Math.round(f.per100.p * 10) / 10} g` : ""}{f.per100.f >= 0.5 ? ` · F ${Math.round(f.per100.f * 10) / 10} g` : ""}{caf.mg ? ` · ${Math.round(caf.mg)} mg caffeine / 100 ml${caf.typical ? " (typical)" : ""}` : ""}{f.alcohol100 ? ` · ${f.alcohol100}% alcohol` : ""}</small></span>
      <span className="r">{on ? "–" : "+"}</span>
    </button>
    {on && <div className="sizes" role="group" aria-label={`Size of ${f.name}`}>
      {sizes.map((ml) => { const d = drinkFromFood(f, ml); return <button key={ml} type="button" className="pill-btn" onClick={() => onLog(d)}>{ml >= 1000 ? `${ml / 1000} l` : `${ml} ml`}<small>{d.kcal} kcal{(d.p ?? 0) >= 1 ? ` · ${Math.round(d.p!)} g protein` : ""}{d.caffeineMg ? ` · ${d.caffeineMg} mg` : ""}</small></button>; })}
    </div>}
  </div>;
}

function CustomDrink({ onCancel, onDone }: { onCancel: () => void; onDone: (d: Drink) => void }) {
  const [name, setName] = useState(""), [ml, setMl] = useState("250"), [caf, setCaf] = useState("0"), [abv, setAbv] = useState("0"), [kcal, setKcal] = useState("0");
  const n = (v: string) => Number(v.replace(",", ".")) || 0;
  return (
    <div className="card">
      <h3>Your own drink</h3>
      <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Office coffee, Hell energy…" /></label>
      <div className="row4">
        <label className="field">ml<input inputMode="decimal" value={ml} onChange={(e) => setMl(e.target.value)} /></label>
        <label className="field">Caffeine mg<input inputMode="decimal" value={caf} onChange={(e) => setCaf(e.target.value)} /></label>
        <label className="field">Alcohol %<input inputMode="decimal" value={abv} onChange={(e) => setAbv(e.target.value)} /></label>
        <label className="field">kcal<input inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} /></label>
      </div>
      <div className="row2">
        <button type="button" className="pill-btn" onClick={onCancel}>Back</button>
        <button type="button" className="pill-btn pri" disabled={!name.trim()} onClick={() => onDone({ id: `drink:${newId()}`, name: name.trim(), ml: n(ml), caffeineMg: n(caf), alcoholG: Math.round(alcoholGrams(n(ml), n(abv)) * 10) / 10, kcal: n(kcal) })}>Save and log</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ stack */

const STATUSES: [SuppStatus, string][] = [["taking", "Taking"], ["low", "Running low"], ["out", "Ran out"], ["stopped", "Stopped"]];
const statusOf = suppStatus, STATUS_PATCH = SUPP_STATUS_PATCH;
const STATUS_NOTE: Record<SuppStatus, string> = {
  taking: "On Today in its slot.",
  low: "Still on Today, plus a reminder to buy more.",
  out: "Off Today until you tap Restocked. Its history stays — and the days without it show what it does.",
  stopped: "Off Today. Its history stays in Insights.",
};

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * The dose, kept as history when it changes (lib/dose): typing "400 mg" over "200 mg" and leaving
 * the field records the change, so Insights can compare days on each dose. Not saved per keystroke.
 */
function DoseField({ s }: { s: Supplement }) {
  const [text, setText] = useState(s.dose);
  const latest = useRef(text);
  latest.current = text;
  // Read the stored supplement, not this render's copy: it may have changed since (name, slots).
  const save = useCallback(() => {
    const cur = getState().supplements.find((x) => x.id === s.id);
    const p = cur && changeDose(cur, latest.current, Date.now());
    if (p) act.setSupplements(getState().supplements.map((x) => (x.id === s.id ? { ...x, ...p } : x)));
  }, [s.id]);
  // Tapping Done closes the editor; iPhone doesn't always blur the field first, so save on close too.
  useEffect(() => save, [save]);
  // As it was when the editor opened: a note appearing on blur would shift "Done" under your finger.
  const [log] = useState(() => (s.doseLog ?? []).filter((x) => x.at > 0));
  return (
    <label className="field">Dose<input value={text} placeholder="400 mg" inputMode="text" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      {log.length > 0 && <small className="note">Changed {log.map((x) => `to ${x.dose} on ${dayLabel(x.at)}`).join(", ")} · Insights compares days on each dose.</small>}
    </label>
  );
}

function StackTab() {
  const now = useNow();
  const list = useStore((s) => s.supplements);
  const profile = useStore((s) => s.profile);
  const upd = (id: string, patch: Partial<Supplement>) => act.setSupplements(list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  // Checked live as you type a name, so a clash shows before you start taking something.
  const report = useStackCheck(true);
  // "No known link" only means something once you've said what to check against.
  const quiet = !profile.conditions.length && !profile.meds.length;
  const [editing, setEditing] = useState<string | null>(null);
  const research = useStore((st) => st.ai.research);
  const { on } = useAiStatus();
  // A new supplement gets looked up by the AI: what it is, the dose, and clashes with your About me.
  const done = (s: Supplement) => {
    if (!s.name.trim()) act.setSupplements(list.filter((x) => x.id !== s.id));
    else if (on && (!research[s.id] || research[s.id].asked.toLowerCase() !== s.name.trim().toLowerCase())) void researchSupplement(s);
    setEditing(null);
  };
  const slotName = (s: Supplement) => slotsOf(s).map((id) => { const x = SLOTS.find((y) => y.id === id)!; return `${x.name} ${hhmm(x.at)}`; }).join(" + ");
  // Tap slots on and off; at least one stays on. Several = taken several times a day, each ticked.
  const toggleSlot = (s: Supplement, id: Slot) => {
    const cur = slotsOf(s), next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (!next.length) return;
    const ordered = SLOTS.map((x) => x.id).filter((x) => next.includes(x));
    upd(s.id, { slot: ordered[0], slots: ordered.length > 1 ? ordered : undefined, at: slotTime(ordered[0]) });
  };
  return (
    <div className="card">
      <h3>Your stack <span>ticked on Today — daily, in cycles, or logged when needed · checked against <a href="#settings">About me</a></span></h3>
      {/* log one now, like food — again tonight if you take it twice (PLAN 87) */}
      <SuppQuick now={now} label="Took one now?" />
      <div className="list">
        {list.map((s) => editing === s.id ? (
          <div key={s.id} className="supp-edit">
            <div className="row2">
              <label className="field">Name<input autoFocus value={s.name} placeholder="Omega-3, zinc…" onChange={(e) => upd(s.id, { name: e.target.value })} /></label>
              <DoseField s={s} />
            </div>
            <StackBadge name={s.name} report={report} hideNone={quiet} />
            {/* how often (lib/schedule; owner, 3 Nov: "not as daily but cycling, taking only when needing it like l theanine") */}
            <div className="field">How often
              <div className="seg soften" role="group" aria-label="How often you take it">
                <button type="button" aria-pressed={!s.schedule} onClick={() => upd(s.id, { schedule: undefined })}>Every day</button>
                <button type="button" aria-pressed={s.schedule?.kind === "cycle"} onClick={() => upd(s.id, { schedule: { kind: "cycle", on: 5, off: 2, from: localDay(now) } })}>In cycles</button>
                <button type="button" aria-pressed={s.schedule?.kind === "needed"} onClick={() => upd(s.id, { schedule: { kind: "needed" } })}>When needed</button>
              </div>
              {s.schedule?.kind === "cycle" && (() => { const c = s.schedule; return <div className="cycle-edit">
                <div className="chips">{CYCLES.map((x) => <button key={x.label} type="button" className="pill-btn" aria-pressed={c.on === x.on && c.off === x.off} onClick={() => upd(s.id, { schedule: { ...c, on: x.on, off: x.off } })}>{x.label}</button>)}</div>
                <div className="row2">
                  <label className="field">Days on<input inputMode="numeric" value={c.on} onChange={(e) => { const v = Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 1))); upd(s.id, { schedule: { ...c, on: v } }); }} /></label>
                  <label className="field">Days off<input inputMode="numeric" value={c.off} onChange={(e) => { const v = Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 1))); upd(s.id, { schedule: { ...c, off: v } }); }} /></label>
                </div>
                <div className="row2"><span className="note">Today: {scheduleToday(s, localDay(now))}</span>
                  <button type="button" className="linkish" onClick={() => upd(s.id, { schedule: { ...c, from: localDay(now) } })}>Start the cycle today</button></div>
              </div>; })()}
              <p className="note">{!s.schedule ? "On Today's list each day, ticked and reminded." : s.schedule.kind === "needed" ? "Not on the daily list and never asked about — log it with + when you take it. Days without it count as days off, so the app can still tell what it does." : "On Today's list on its on days only; nothing is asked on the off days, and they count as days off."}</p>
            </div>
            {s.schedule?.kind !== "needed" && <div className="field">When <span className="note">tap more than one if you take it more than once a day</span>
              <div className="seg sslots" role="group" aria-label="When you take it">
                {SLOTS.map((x) => <button key={x.id} type="button" aria-pressed={slotsOf(s).includes(x.id)} onClick={() => toggleSlot(s, x.id)}>{x.name} · {hhmm(x.at)}</button>)}
              </div>
            </div>}
            <div className="seg sstatus" role="group" aria-label="Status">
              {STATUSES.map(([v, label]) => <button key={v} type="button" aria-pressed={statusOf(s) === v} onClick={() => upd(s.id, STATUS_PATCH[v])}>{label}</button>)}
            </div>
            <p className="note">{STATUS_NOTE[statusOf(s)]}</p>
            <div className="row2">
              <button type="button" className="pill-btn" onClick={() => { if (confirm(`Delete ${s.name || "this"} completely? Use “Stopped” instead to keep its history.`)) { act.setSupplements(list.filter((x) => x.id !== s.id)); setEditing(null); } }}>Delete</button>
              <button type="button" className="pill-btn pri" onClick={() => done(s)}>Done</button>
            </div>
          </div>
        ) : (
          <div key={s.id} className={`li supp-row${s.active ? "" : " paused"}`}>
            <span>{s.name}{s.dose ? <em> {s.dose}</em> : null}<small>{s.active ? `${s.schedule?.kind === "needed" ? "when needed" : `${slotName(s)}${s.schedule ? ` · ${scheduleWords(s)} · ${scheduleToday(s, localDay(now))}` : ""}`}${s.status === "low" ? " · running low" : ""}` : s.status === "out" ? "ran out — back when you restock" : s.status === "stopped" ? "stopped" : "paused"}</small><StackBadge name={s.name} report={report} hideNone={quiet} /><SuppResearch s={s} /></span>
            <button type="button" className="pill-btn" onClick={() => setEditing(s.id)}>Edit</button>
          </div>
        ))}
      </div>
      <button type="button" className="pill-btn" onClick={() => { const id = newId(); act.setSupplements([...list, { id, name: "", dose: "", slot: "morning", at: 8 * 60, active: true }]); setEditing(id); }}>+ Add supplement</button>
    </div>
  );
}

/* ------------------------------------------------------------------ body */

function BodyTab({ done }: { done: (m: string) => void }) {
  const entries = useStore((s) => s.entries);
  const all = entries.filter((e): e is EntryOf<"weight"> => e.kind === "weight");
  const weights = all.slice(-7).reverse();
  const [kg, setKg] = useState(weights[0] ? String(weights[0].kg) : "");
  const [fat, setFat] = useState("");
  const n = Number(kg.replace(",", "."));
  const fatPct = parseFat(fat);
  const fatBad = fat.trim() !== "" && fatPct == null;
  // PLAN 145: far from the last weigh-in → asked once
  const [guard, setGuard] = useState<Guard | null>(null);
  const save = (v: number, keep = false) => {
    const g = keep ? null : checkWeight(v, weights[0]?.kg ?? null);
    if (g) { setGuard(g); return; }
    setGuard(null);
    const kg2 = Math.round(v * 100) / 100, e = act.addEntry({ kind: "weight", at: Date.now(), kg: kg2, ...(fatPct != null ? { fatPct } : {}) }); setFat(""); offerUndo([e.id], `Logged ${kg2} kg`); done(`Logged ${kg2} kg`);
  };
  const bf = bodyFat(entries, Date.now());
  // The last 30 days with the same trend line Noticed uses (typos and one-offs left out).
  const today = localDay(Date.now());
  const days = bodyDays(entries, addDays(today, -29), today);
  const trend = weightTrend(days);
  const pts: [number, number][] = days.flatMap((d, i) => (d.kg == null ? [] : [[i, d.kg] as [number, number]]));
  const ys = pts.map((p) => p[1]);
  return (
    <div className="card">
      <h3>Weight <span>morning, before food, is most comparable</span></h3>
      <div className="row3w">
        <label className="field">kg<input inputMode="decimal" value={kg} onChange={(e) => { setKg(e.target.value); setGuard(null); }} /></label>
        <label className="field">Body fat %<input inputMode="decimal" value={fat} placeholder="optional" onChange={(e) => setFat(e.target.value)} aria-invalid={fatBad} /></label>
        <div style={{ display: "flex", alignItems: "end" }}>
          <button type="button" className="pill-btn pri" disabled={!(n > 20 && n < 400) || fatBad || !!guard} onClick={() => save(n)}>Log weight</button>
        </div>
      </div>
      {fatBad && <p className="err">Body fat should be a percentage between {FAT.lo} and {FAT.hi}, like 20.1.</p>}
      {guard && <GuardBox g={guard} keep={`${n} kg`} onFix={() => { setKg(String(guard.fix!.kg)); save(guard.fix!.kg!, true); }} onKeep={() => save(n, true)} onChange={() => setGuard(null)} />}
      {pts.length >= 2 && <div className="wchart">
        <LineChart label="Weight, last 30 days" h={130} lo={Math.floor(Math.min(...ys) - 0.5)} hi={Math.ceil(Math.max(...ys) + 0.5)} xs={[0, 29]} yfmt={(v) => v.toFixed(1)}
          xlabels={[[0, "30 days ago"], [29, "today"]]}
          series={[{ pts, color: "var(--wt)", dots: true, line: false, dotOpacity: 0.9 }, ...(trend ? [{ pts: trend.fit, color: "var(--c-ink)", width: 1.5 }] : [])]} />
        <p className="note">{trend ? `Trend ${trend.perDay * 7 >= 0 ? "+" : "−"}${Math.abs(trend.perDay * 7).toFixed(2)} kg a week · trend weight ${trend.nowKg.toFixed(1)} kg` : `The trend line appears after 8 weigh-ins over 2 weeks (${pts.length} so far).`}</p>
      </div>}
      <BodyFatCard s={bf} />
      <div className="list">{weights.map((w) => <div className="li" key={w.id}><span>{w.kg} kg{w.fatPct != null ? <em> · {w.fatPct}% fat</em> : null}<small>{dayLabel(w.at)} · {clock(w.at)}</small></span><button type="button" className="x" aria-label="Delete" onClick={() => act.removeEntry(w.id)}>×</button></div>)}</div>
    </div>
  );
}

/** Body fat from the scale, only as 2-week averages: one reading swings too much to mean anything. */
function BodyFatCard({ s }: { s: ReturnType<typeof bodyFat> }) {
  const sgn = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`;
  if (!s.now && !s.have) return null;
  return (
    <div className="fatcard">
      <h3>Body fat <span>scale estimate · 2-week average</span></h3>
      {!s.now ? <p className="note">{s.have} of {FAT.minReadings} readings in the last 2 weeks. One reading swings 1–2 points with water, so only the average is shown.</p> : <>
        <p className="fatnum"><b className="num">{s.now.pct.toFixed(1)}%</b> <span>about {s.now.fatKg.toFixed(1)} kg fat, {s.now.leanKg.toFixed(1)} kg everything else · {s.now.n} readings</span></p>
        {s.change ? <p className="note">{s.change.clear
          ? <>{sgn(s.change.pts)} points vs the 2 weeks before: about <b>{sgn(s.change.fatKg)} kg fat</b> and <b>{sgn(s.change.leanKg)} kg lean</b>.</>
          : <>{sgn(s.change.pts)} points vs the 2 weeks before, which is within the scale's own swing ({sgn(s.change.lo)} to {sgn(s.change.hi)}), so not a real change yet.</>}</p>
          : <p className="note">The change shows once the 2 weeks before also have {FAT.minReadings}+ readings.</p>}
      </>}
    </div>
  );
}

/* ------------------------------------------------------------------ today's log */

const describe = (e: Entry, supps: Supplement[]): [string, string] => {
  switch (e.kind) {
    case "food": return [e.name, `${e.unit && e.count ? `${amountText(e.count, e.unit)} · ≈ ${approx(e.macros.kcal)}` : Math.round(e.macros.kcal)} kcal · P ${Math.round(e.macros.p)}${!e.unit && e.grams ? ` · ${Math.round(e.grams)} g` : ""}`];
    // protein and fat when they're there (PLAN 70; owner, 13 Oct: a barcode protein drink "does not show protein")
    case "drink": return [e.name, [e.caffeineMg ? `${e.caffeineMg} mg caffeine` : "", e.alcoholG ? `${e.alcoholG} g alcohol` : "", e.kcal > 5 ? `${e.kcal} kcal` : "", (e.p ?? 0) >= 1 ? `P ${Math.round(e.p!)}` : "", (e.f ?? 0) >= 1 ? `F ${Math.round(e.f!)}` : ""].filter(Boolean).join(" · ")];
    case "supp": return [supps.find((s) => s.id === e.suppId)?.name ?? "Supplement", `${e.status}${e.status === "taken" && e.amount ? ` · ${e.amount}` : ""}${e.again ? " · again" : ""}`];
    case "set": return [e.exercise, `${e.kg} kg × ${e.reps}`];
    case "weight": return ["Weight", `${e.kg} kg${e.fatPct != null ? ` · ${e.fatPct}% fat` : ""}`];
    // Only the sliders you set, all of them (stress was missing from this line).
    // a note or a tag on its own reads cleanly too ("“head hurts”", not " — “head hurts”")
    case "feel": { const r = [...(["energy", "mood", "focus", "stress", "anxiety"] as const).filter((k) => e[k] != null).map((k) => `${k} ${e[k]}`), ...(e.body ? [bodyLine(e.body, true)] : []), ...(e.doing?.length ? [e.doing.map(labelOf).join(", ")] : [])].join(" · ");
      return ["Feeling", [r, e.note ? `“${e.note}”` : ""].filter(Boolean).join(" — ") || "nothing rated"]; }
    // the night's cigarettes (PLAN 177) and a day not logged (PLAN 174) in words, not keys
    case "answer": return e.key.startsWith("smoke:") ? ["Cigarettes", SMOKE_LABEL[e.answer as SmokeBand] ?? e.answer] : e.key.startsWith("ate:") ? ["A day not logged", ATE[e.answer as Ate]?.said ?? e.answer] : [e.question, e.answer];
    case "notice": return ["Noticed", `“${e.text}”`];
    case "doing": return ["Doing", `${e.what}${e.end ? ` · till ${new Date(e.end).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}`];
    case "journal": return ["Journal", `${e.text.trim().split("\n").filter((l) => l.trim() && !/^— \d{2}:\d{2} —$/.test(l.trim())).at(-1)?.slice(0, 80) ?? ""}`];
    case "sleep": return ["Last night's sleep", `${e.rating != null ? `${e.rating} / 10` : "not rated"}${e.slow ? " · slow to fall asleep" : ""}${e.tags?.length ? ` · ${e.tags.map(nightLabel).join(", ")}` : ""}${e.phoneMin != null ? ` · ${phoneLabel(e.phoneMin)}` : ""}`];
  }
};

/** A logged food's score, opened with it (owner, 27 Oct: "if i click on it it should show the score"). */
function LoggedScore({ e }: { e: EntryOf<"food"> | EntryOf<"drink"> }) {
  const foods = useStore((s) => s.foods), bed = useStore((s) => s.settings.bedMinute) ?? 23 * 60;
  const s = useMemo(() => itemScore(e, foodFor(e, foods), bed), [e, foods, bed]);
  return s ? <ScoreWhy s={s} title="Score" /> : null;
}

function TodayLog() {
  const entries = useStore((s) => s.entries);
  const supps = useStore((s) => s.supplements);
  const today = localDay(Date.now());
  const list = entries.filter((e) => localDay(e.at) === today && e.kind !== "set").reverse();
  const [edit, setEdit] = useState<string | null>(null), [held, setHeld] = useState<string | null>(null);
  const foods = list.some((e) => e.kind === "food" || e.kind === "drink"), goals = useStore((s) => s.goals), sum = foodDay(entries, today).totals;
  return (
    <div className="card">
      <h3>Logged today <span>{list.length}</span></h3>
      {foods && <div className="lg-sum" role="img" aria-label={`${Math.round(sum.kcal)} of ${goals.kcal} kcal, ${Math.round(sum.p)} of ${goals.p} g protein`}>
        <Ring fill={sum.kcal / goals.kcal} /><span><b>{Math.round(sum.kcal).toLocaleString("en-GB")}</b> kcal<small>{sum.kcal <= goals.kcal ? `${Math.round(goals.kcal - sum.kcal).toLocaleString("en-GB")} left` : `${Math.round(sum.kcal - goals.kcal).toLocaleString("en-GB")} over`}</small></span>
        <span><b>{Math.round(sum.p)} g</b> protein<small>of {goals.p} g</small><i><u style={{ width: `${Math.min(100, (sum.p / goals.p) * 100)}%` }} /></i></span>
      </div>}
      {foods && <p className="note fa-hint">Hold or swipe left on a food or drink for its amount, time, again or delete.</p>}
      {held && <FoodActions id={held} onClose={() => setHeld(null)} />}
      {list.length === 0 && <p className="note">Nothing yet.</p>}
      <div className="list">
        {list.map((e) => { const [a, b] = describe(e, supps), canEdit = e.kind === "food" || e.kind === "drink" || e.kind === "feel", food = e.kind === "food" || e.kind === "drink"; const inner = (<>
            {canEdit ? <button type="button" className="li-open" aria-expanded={edit === e.id} aria-label={`Change ${a}`} onClick={() => setEdit(edit === e.id ? null : e.id)}><span>{a}<small>{clock(e.at)} · {b}</small></span></button>
              : <span>{a}<small>{clock(e.at)} · {b}</small></span>}
            {/* deleted at once, as before — now with Undo (3 Nov) */}
            <button type="button" className="x" aria-label={`Delete ${a}`} onClick={() => { act.removeEntry(e.id); offerUndo([], `Deleted ${a}`, [e]); }}>×</button>
            {edit === e.id && (e.kind === "food" || e.kind === "drink") && <LoggedScore e={e} />}
            {edit === e.id && (e.kind === "food" || e.kind === "drink") && <EntryEdit e={e} onDone={() => setEdit(null)} />}
            {/* a note on any check-in, later too (PLAN 89) */}
            {edit === e.id && e.kind === "feel" && <NoteField id={e.id} initial={e.note ?? ""} onSaved={() => setEdit(null)} autoFocus />}
          </>);
          const cls = `li${edit === e.id ? " editing" : ""}`;
          return food ? <HoldRow id={e.id} className={cls} key={e.id} onHold={setHeld}>{inner}</HoldRow> : <div className={cls} key={e.id}>{inner}</div>;
        })}
      </div>
    </div>
  );
}
