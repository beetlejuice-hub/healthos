import { clock } from "../lib/time";
import { hit } from "../lib/loop";
/**
 * Say it (PLAN 262; owner, 17 Dec: "make it resistance free like I can just either talk to it … or I can just type in like
 * a sentence"). One box at the top of Today: type, use the keyboard's dictation, or hold the mic. Whatever is said is read
 * (lib/say) and logged at once — food, drinks, how you feel, last night, weight, the stack, what you skipped, notes — and
 * the box shows what it understood, one line each. Undo takes the lot back. Food the parser doesn't know is looked up in
 * the background (the food database, then the AI) and lands logged too, marked as an estimate. Nothing to confirm: the
 * list is the receipt, with its own Undo, and goes by itself. What's about the plan ("move gym to 7", "done with the edit",
 * "remind me at 5", "what now") is done on the plan (PLAN 265; lib/sayplan reads, lib/dosay does).
 */

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import { act, clearUndo, getState, newId, undoThis } from "../lib/store";
import { opsOf, partText, piecesSaid, readSaying, wantsAi, foodEntry, drinkEntry, lineText, type SayPart } from "../lib/say";
import { fromDatabase } from "../lib/fillin";
import { readAmount, tokens } from "../lib/quickadd";
import { mealFood, type Line } from "../lib/units";
import { searchFood } from "../lib/off";
import { askAi, useAiStatus } from "../lib/ai/client";
import { aiDescribe } from "../screens/Log";
import { pushSayCtx, takeSaid } from "../lib/health-client";
import type { Found } from "../lib/said";
import { tempoAddDone, tempoConnected, tempoDelete, tempoReady } from "../lib/tempo-client";
import { aboutPlan, splitPlan, type PlanDo } from "../lib/sayplan";
import { doPlan, type DidRow } from "../lib/dosay";
import { startBlock } from "../lib/dayactions";
import { planContext, useTaskLine } from "./useTaskLine";
import { TaskLine } from "./TaskLine";
import { onSyncSettled, syncSettled } from "../lib/session";
import type { Entry } from "../lib/types";
import "./SayBox.css";

type Kind = SayPart["kind"] | "plan";
const NAME: Record<Kind, string> = { plan: "Plan", smoke: "Smoking", food: "Food", feel: "Feeling", sleep: "Sleep", weight: "Weight", supp: "Stack", did: "Done", skip: "Skipped", note: "Note" };
const COLOR: Record<Kind, string> = { plan: "var(--c-ink)", smoke: "var(--warn)", food: "var(--kcal)", feel: "var(--mood)", sleep: "var(--wt)", weight: "var(--ok)", supp: "var(--supp)", did: "var(--ok)", skip: "var(--warn)", note: "var(--c-dim)" };
type Row = { kind: Kind; text: string; busy?: boolean; est?: boolean; start?: DidRow["start"] };
/** How long the list stays once everything on it is done. */
const STAY_MS = 30_000;

/** Saves one food piece nobody here knew: the food database's median, else the AI (saved as your food, free next time), else a note. */
async function lookUp(piece: string, at: number, ai: boolean): Promise<{ ids: string[]; row: Row; lines?: Line[] }> {
  try {
    const est = fromDatabase(piece, (await searchFood(readAmount(tokens(piece)).words.join(" "))).foods);
    if (est) { act.rememberFood(est.line.food); return { ids: [act.addEntry(foodEntry(est.line, at) as never).id], row: { kind: "food", text: `${lineText(est.line)} ≈`, est: true }, lines: [est.line] }; }
  } catch { /* offline: the AI or a note */ }
  if (ai) {
    const g = await aiDescribe(piece, undefined, true);
    if (g.items.length) {
      const ids = g.items.map((it) => ("drink" in it ? act.addEntry(drinkEntry(it, at) as never) : act.addEntry(foodEntry(it, at) as never)).id);
      return { ids, row: { kind: "food", text: `${g.items.map((it) => ("drink" in it ? it.drink.name : lineText(it))).join(", ")} ≈`, est: true }, lines: g.items.filter((it): it is Line => !("drink" in it)) };
    }
  }
  return { ids: [act.addEntry({ kind: "notice", at, text: `Ate: ${piece}` } as never).id], row: { kind: "note", text: `Ate: ${piece} — couldn't tell what, kept as a note` } };
}

/**
 * A food piece the server already worked out when it was said to Siri (lib/said): saved as found there, so the calories
 * Siri said are the ones logged and nothing's asked twice. null when what came isn't a food it can save.
 */
function saveFound(f: Found, at: number): { ids: string[]; row: Row; lines: Line[] } | null {
  const lines = (Array.isArray(f.lines) ? f.lines : []).filter((l) => l?.food?.id && l.food.per100 && Number.isFinite(l.food.per100.kcal) && Number.isFinite(l.count));
  const drinks = (Array.isArray(f.drinks) ? f.drinks : []).filter((d) => d?.drink?.id && Number.isFinite(d.drink.kcal) && Number.isFinite(d.count));
  if (!lines.length && !drinks.length) return null;
  const ids = [
    ...lines.map((l) => { act.rememberFood(l.food); return act.addEntry(foodEntry(l, at) as never).id; }),
    ...drinks.map((d) => { if (f.via === "ai") act.saveDrink(d.drink); return act.addEntry(drinkEntry(d, at) as never).id; }),
  ];
  // named as Siri said it: the words for one AI estimate, else what the database found
  const what = f.via === "ai" && lines.length + drinks.length === 1 ? f.piece : [...lines.map(lineText), ...drinks.map((d) => d.drink.name)].join(", ");
  return { ids, row: { kind: "food", text: `${what} ≈`, est: true }, lines };
}

/** How long a sentence waits for the AI's split before it's kept as a note. */
const SPLIT_MS = 20_000;
/** A sentence the reader took as one note, split by the AI into pieces it knows — or itself, when that fails or finds nothing. */
async function split(x: { text: string; at: number }): Promise<{ text: string; at: number }[]> {
  const r = await Promise.race([askAi({ task: "say", text: x.text }), new Promise<null>((ok) => setTimeout(() => ok(null), SPLIT_MS))]).catch(() => null);
  const said = r?.ok && Array.isArray(r.answer?.pieces) ? piecesSaid(r.answer.pieces) : null;
  return said ? said.map((text) => ({ text, at: x.at })) : [x];
}

/**
 * Several foods said at once, saved as one food under a name (owner, 17 Dec: "if i add more food at once i have the option
 * to make a meal and name it"): counted in plates, with what's in it, like Log's "save as one food". A name you already
 * gave a meal of yours replaces that one. Next time "had protein breakfast" logs the plate.
 */
function saveMeal(name: string, lines: Line[]): void {
  const same = getState().foods.find((f) => f.source === "custom" && f.parts && f.name.toLowerCase() === name.toLowerCase());
  act.rememberFood(mealFood(same?.id ?? `custom:meal-${newId()}`, name, lines, 1, "plate"));
}

/** The browser's own speech-to-text, where there is one (Chrome, Safari). The iPhone keyboard's mic works everywhere. */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };
const Speech = (globalThis as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition
  ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;

export function SayBox({ earlier }: { earlier: React.Ref<(title: string, at: number) => void> }) {
  const draftAt=useRef(0);
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(earlier, () => (title, at) => {
    setText(`started ${title} at ${clock(at)}`);
    field.current?.focus();
  }, []);
  const [focused, setFocused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { action, task, label, picks } = useTaskLine(text);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [listening, setListening] = useState(false);
  const rec = useRef<Rec | null>(null);
  const heard = useRef("");
  const { on: aiOn } = useAiStatus();

  const [head, setHead] = useState<string | null>(null);
  /** Takes back what the list shows; null: nothing on it can be. */
  const [undo, setUndo] = useState<{ run: () => void } | null>(null);
  const close = () => { setRows(null); setHead(null); setUndo(null); setMeal({ lines: [], name: null }); };
  /** The foods just logged (2+ offer "Save as a meal"), the name being typed, and the name it was saved under. */
  const [meal, setMeal] = useState<{ lines: Line[]; name: string | null; saved?: string }>({ lines: [], name: null });
  /** Reads and logs what was said — typed, from the mic, or a few things said to Siri, each at its own time — as one Undo. */
  const say = async (heardNow: { text: string; at?: number; texts?: string[]; found?: Found[] }[], from?: string) => {
    const now = Date.now();
    // what Siri's server already split is taken as it split it (not asked again), with the foods it found
    let said: { text: string; at: number; found?: Found[]; split?: boolean }[] = heardNow.filter((x) => x.text.trim()).flatMap((x) => {
      const texts = Array.isArray(x.texts) ? x.texts.filter((t) => typeof t === "string" && t.trim()) : [];
      const found = Array.isArray(x.found) ? x.found : undefined;
      return texts.length ? texts.map((t) => ({ text: t.trim(), at: x.at ?? now, found, split: true })) : [{ text: x.text.trim(), at: x.at ?? now, found }];
    });
    if (!said.length) return;
    clearUndo(); // the list has its own
    // What's about the plan goes to the plan; the rest of the sentence is logged as ever
    const plans: { dos: PlanDo[]; at: number }[] = [];
    const st0 = getState(), ctx = (at: number) => ({ now: at, foods: st0.foods, drinks: st0.drinks, supps: st0.supplements, entries: st0.entries });
    const linked = tempoConnected() || (said.some((x) => aboutPlan(x.text, ctx(x.at)).length) && await tempoReady());
    said = said.flatMap((x) => {
      const { dos, rest } = splitPlan(x.text, planContext(x.at));
      // Basic tracking still works before the plan is connected. Keep other logs on the usual path.
      if (!dos.length || (!linked && !dos.every((d) => d.k === "start" || d.k === "finishLocal" || d.k === "tell" && /^(?:start|i started|log )/i.test(x.text)))) return [x];
      plans.push({ dos, at: x.at });
      return rest ? [{ ...x, text: rest }] : [];
    });
    // What it can only keep as a note goes to the AI first (on, and a few words at least), to be split into pieces it knows
    if (aiOn) {
      const st = getState();
      const ask = said.map((x) => !x.split && wantsAi(readSaying(x.text, { now: x.at, foods: st.foods, drinks: st.drinks, supps: st.supplements, entries: st.entries })));
      if (ask.some(Boolean)) {
        setHead(from ? `Said to ${from}` : null);
        setRows(said.filter((_, i) => ask[i]).map((x) => ({ kind: "note", text: x.text, busy: true })));
        said = (await Promise.all(said.map((x, i) => (ask[i] ? split(x) : [x])))).flat();
      }
    }
    const s = getState();
    const ids: string[] = [], put: Entry[] = [], out: Row[] = [];
    const pending: { piece: string; at: number }[] = [];
    const eaten: Line[] = [];
    const onPlan: { id: string; what: string; cat: string; from: number; to: number }[] = [];
    for (const x of said) {
      const saying = readSaying(x.text, { now: x.at, foods: s.foods, drinks: s.drinks, supps: s.supplements, entries: getState().entries });
      for (const p of saying.parts) {
        for (const op of opsOf(p, saying.at, getState().entries)) {
          if ("add" in op) ids.push(act.addEntry(op.add as never).id);
          else { const old = getState().entries.find((e) => e.id === op.update); if (old && !put.some((e) => e.id === old.id)) put.push(old); act.updateEntry(op.update, op.patch); }
        }
        if (p.kind === "did") onPlan.push({ id: ids[ids.length - 1], what: p.what, cat: p.cat, from: p.from, to: p.from + p.min * 60_000 });
        if (p.kind === "food") {
          for (const l of p.lines) { act.rememberFood(l.food); eaten.push(l); }
          if (p.lines.length || p.drinks.length) out.push({ kind: "food", text: partText({ ...p, missing: [] }) });
          for (const m of p.missing) {
            const f = x.found?.find((g) => g?.piece === m), got = f ? saveFound(f, saying.at) : null;
            if (got) { ids.push(...got.ids); out.push(got.row); eaten.push(...got.lines); continue; }
            pending.push({ piece: m, at: saying.at }); out.push({ kind: "food", text: m, busy: true });
          }
        } else out.push({ kind: p.kind, text: partText(p) });
      }
    }
    // Undo takes the lot back and clears what the box showed; a lookup still running then drops what it finds.
    let undone = false;
    // what was done goes on the plan too, as done; Undo takes it off again, also one still on its way there
    const placed: string[] = [];
    let planBack: (() => Promise<unknown>) | null = null;
    const undoAll = (all: string[]) => ({ run: () => {
      undone = true; close(); undoThis({ ids: all, put });
      for (const id of placed) void tempoDelete(id).catch(() => undefined);
      void planBack?.().catch(() => undefined);
    } });
    const more: string[] = [];
    setUndo(ids.length || put.length ? undoAll(ids) : null);
    let shown = out;
    const plan = plans.length ? (async () => {
      const did: DidRow[] = [], backs: (() => Promise<unknown>)[] = [];
      for (const p of plans) { const r = await doPlan(p.dos, p.at); did.push(...r.rows); if (r.back) backs.unshift(r.back); }
      planBack = backs.length ? async () => { for (const b of backs) await b(); } : null;
      if (undone) { await planBack?.(); return; }
      shown = [...did.map((d): Row => ({ kind: "plan", text: d.text, start: d.start })), ...shown.filter((x) => x.kind !== "plan")];
      setRows((r) => (r ? shown : r));
      if (planBack) setUndo(undoAll([...ids, ...more]));
    })() : null;
    if (plan) shown = [{ kind: "plan", text: "", busy: true }, ...shown];
    setRows(shown); setHead(from ? `Said to ${from}` : null); setMeal({ lines: eaten, name: null });
    if (tempoConnected()) for (const d of onPlan) {
      void tempoAddDone(d.what, d.cat, d.from, d.to).then((id) => { if (undone) return tempoDelete(id); placed.push(id); act.updateEntry(d.id, { tempoId: id }); }).catch(() => undefined);
    }
    if (!pending.length) { await plan; return; }
    const got = await Promise.all(pending.map((x) => lookUp(x.piece, x.at, !!aiOn)));
    if (undone) { for (const id of got.flatMap((g) => g.ids)) act.removeEntry(id); return; }
    let i = 0;
    more.push(...got.flatMap((g) => g.ids));
    shown = shown.map((row) => (row.busy && row.kind !== "plan" ? got[i++].row : row));
    setUndo(undoAll([...ids, ...more]));
    setRows((r) => (r ? shown : r));   // closed meanwhile: stays hidden
    const found = got.flatMap((g) => g.lines ?? []);
    if (found.length) setMeal((m) => (m.saved ? m : { ...m, lines: [...eaten, ...found] }));
    await plan;
  };
  // the receipt goes by itself once it's all done; a meal being named keeps it there
  const settled = !!rows?.length && !rows.some((x) => x.busy) && (meal.name == null || !!meal.saved);
  useEffect(() => {
    if (!settled) return;
    const t = setTimeout(() => { setRows(null); setHead(null); setUndo(null); setMeal({ lines: [], name: null }); }, STAY_MS);
    return () => clearTimeout(t);
  }, [settled, rows]);
  const sayTyped = (raw: string) => {
    if (!raw.trim() || submitting) return;
    if (!draftAt.current) hit("draft");
    else if (Date.now() - draftAt.current > 30000) hit("slow");
    hit("sent");
    draftAt.current = 0;
    setText(""); setSubmitting(true); field.current?.blur();
    void say([{ text: raw }]).finally(() => setSubmitting(false));
  };

  // What was said to Siri while the app was closed: taken when Today opens and when the app comes back, once this phone
  // has synced (so "slept badly" updates last night's entry instead of making a second one).
  const sayRef = useRef(say);
  useEffect(() => { sayRef.current = say; });
  useEffect(() => {
    let busy = false;
    const take = () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      const go = () => { void pushSayCtx(); void takeSaid().then((xs) => { if (xs.length) void sayRef.current(xs.map((x) => ({ text: x.text, at: x.at, texts: x.texts, found: x.found })), "Siri"); }).finally(() => { busy = false; }); };
      if (syncSettled()) go(); else { const off = onSyncSettled(() => { off(); go(); }); }
    };
    // leaving the app: the foods you just added go up, so Siri knows them next time
    const leave = () => { if (document.visibilityState === "hidden") void pushSayCtx(true); };
    take();
    document.addEventListener("visibilitychange", take);
    document.addEventListener("visibilitychange", leave);
    return () => { document.removeEventListener("visibilitychange", take); document.removeEventListener("visibilitychange", leave); };
  }, []);

  const listen = () => {
    if (!Speech) return;
    if (listening) { rec.current?.stop(); return; }
    const r = new Speech();
    r.lang = navigator.language?.startsWith("hu") ? "hu-HU" : "en-US";
    r.interimResults = true; r.continuous = false;
    heard.current = "";
    r.onresult = (e) => { heard.current = Array.from(e.results).map((x) => x[0].transcript).join(" "); setText(heard.current); };
    r.onend = () => { setListening(false); rec.current = null; if (heard.current.trim()) sayTyped(heard.current); };
    r.onerror = () => { setListening(false); };
    rec.current = r; setListening(true);
    try { r.start(); } catch { setListening(false); }
  };
  useEffect(() => () => rec.current?.stop(), []);

  return (
    <div className="say" onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
      <form className="say-box" data-listening={listening || undefined} onSubmit={(e) => { e.preventDefault(); sayTyped(text); }} aria-label="Say it">
        <input className="say-in" ref={field} onKeyDown={(e) => { if (e.key === "Escape") { setText(""); e.currentTarget.blur(); } }} value={text} onChange={(e) => {if(!draftAt.current && e.target.value.trim()){draftAt.current=Date.now();hit("draft");} setText(e.target.value);}} maxLength={400} enterKeyHint="send"
          placeholder={listening ? "Listening…" : "Start reading, 2 eggs, tired…"} aria-label="Say what you ate, how you feel, anything" />
        {text.trim() ? <button type="submit" className="say-go" disabled={submitting} aria-label={label ?? "Log it"}>{label ?? "Log"}</button>
          : Speech ? <button type="button" className="say-mic" aria-pressed={listening} aria-label={listening ? "Stop listening" : "Talk"} onClick={listen}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button> : null}
      </form>
      {action?.k === "tell" && <div className="task-hint" role="status">{action.text}</div>}
      {task ? <TaskLine task={task} change={setText} />
        : focused && !listening && !submitting && !rows && picks.length > 0 && <div className="task-picks" role="group" aria-label="Start a task">
          {picks.map((p, index) => <button type="button" key={index} onMouseDown={(e) => e.preventDefault()} onClick={() => sayTyped(`start ${p.title}`)} aria-label={`Start ${p.title}`}>{p.title}</button>)}
        </div>}
      {!task && rows && rows.length > 0 && <ul className="say-got" aria-label="What it logged" aria-live="polite">
        {head && <li className="say-head">{head}</li>}
        {rows.map((r, i) => <li key={i} style={{ "--c": COLOR[r.kind] } as React.CSSProperties} data-busy={r.busy || undefined}>
          <b>{NAME[r.kind]}</b><span>{r.busy && r.kind === "plan" ? "Changing the plan…" : r.busy ? `${r.kind === "note" ? "Reading" : "Looking up"} “${r.text}”…` : r.text}</span>
          {r.start && <button type="button" className="say-start" onClick={() => { const it = r.start!; close(); void startBlock(it).then((e) => { if (e) setRows([{ kind: "plan", text: e }]); }); }}>Start</button>}
        </li>)}
        {meal.saved ? <li className="say-meal" role="status">Saved “{meal.saved}”. Next time just say “had {meal.saved.toLowerCase()}”.</li>
          : meal.name != null ? <li className="say-meal"><form onSubmit={(e) => { e.preventDefault(); const n = (meal.name ?? "").trim(); if (!n) return; saveMeal(n, meal.lines); setMeal({ ...meal, saved: n }); }}>
            <input value={meal.name} onChange={(e) => setMeal({ ...meal, name: e.target.value })} maxLength={60} autoFocus enterKeyHint="done" placeholder="Name it · protein breakfast" aria-label="Meal name" />
            <button type="submit" className="say-go" disabled={!meal.name.trim()}>Save</button>
          </form></li> : null}
        <li className="say-end">
          {meal.lines.length >= 2 && meal.name == null && !meal.saved && !rows.some((r) => r.busy) &&
            <button type="button" className="linkish" onClick={() => setMeal({ ...meal, name: "" })}>Save these {meal.lines.length} as a meal</button>}
          {undo && <button type="button" className="linkish say-undo" onClick={undo.run}>Undo</button>}
          <button type="button" className="say-x" aria-label="Close" onClick={close}>×</button>
        </li>
      </ul>}
    </div>
  );
}
