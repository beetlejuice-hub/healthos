/**
 * The Plan page's one panel (PLAN 265, part 3): it says one thing at a time. Nothing picked: what's now or next, and Start.
 * A block picked: its handful of buttons. A day ahead: what's planned, or the usual day to take or leave. The waiting
 * list, when he asks for it. The page above it stays where it is. Under the hours on the phone, on the left on the laptop.
 */
import type { CSSProperties, PointerEvent as RPE, ReactNode } from "react";
import { short, type Tray } from "../lib/blocks";
import { backNow, breakNow, finishNow, startBlock } from "../lib/dayactions";
import type { OneThing } from "../lib/startnext";
import { onBreak, timerOf } from "../lib/tasklog";
import { tempoSteps } from "../lib/tempo-client";
import { errText } from "../lib/errtext";
import { hm, type TempoInterval, type TempoItem } from "../lib/tempoday";
import { colOf } from "./PlanGrid";
import type { Draft } from "./useDraft";

const MIN = 60_000;
type Run = (f: () => Promise<string | null>) => void;
export type Btn = { label: string; say?: string; on?: () => void; pri?: boolean; off?: boolean };
const Btns = ({ list, busy }: { list: (Btn | null | false | undefined)[]; busy?: boolean }) => <div className="pp-btns">{list.map((b) => b && <button key={b.label} type="button" className="pp-btn" data-pri={b.pri || undefined} aria-label={b.say} disabled={busy || b.off} onClick={b.on}>{b.label}</button>)}</div>;

/** The next step not ticked yet, ticked right here; the rest are in the block. */
function Step({ it, run, onOpen }: { it: TempoItem; run: Run; onOpen: () => void }) {
  const steps = it.steps ?? [], k = steps.findIndex((s) => !s.done), note = it.notes?.trim();
  return <>
    {k >= 0 && <button type="button" className="pp-step" role="checkbox" aria-checked={false} aria-label={`Step ${k + 1} of ${steps.length}: ${steps[k].t}`}
      onClick={() => run(async () => { try { await tempoSteps(it, steps.map((s, j) => (j === k ? { ...s, done: true } : s))); return null; } catch (e) { return `Didn't save (${errText(e)}).`; } })}><i aria-hidden="true" /><span>{steps[k].t}</span><small>{k + 1} of {steps.length}</small></button>}
    {note && <button type="button" className="pp-note" onClick={onOpen}>{note}</button>}
  </>;
}

/** What's on, due or next: one thing, and Start. */
export function NowPanel({ card, now, nowMin, intervals, busy, run, onFocus, onOpen, plus }: { card: OneThing; now: number; nowMin: number; intervals: TempoInterval[]; busy: boolean; run: Run; onFocus: (id: string) => void; onOpen: (id: string) => void; plus: ReactNode }) {
  if (card.k === "free") return <section className="bp-now" data-k="free" aria-label="Now"><div className="pp-top"><div className="pp-it"><span className="bp-lab">Now</span><p className="pp-free">Nothing else with a time today.</p></div>{plus}</div></section>;
  const it = card.item, title = <button type="button" className="bp-now-title" onClick={() => onOpen(it.id)}>{it.title}</button>;
  if (card.k === "running") {
    const timer = timerOf(it, intervals, now, !!it.openEnded), paused = onBreak(it, intervals), left = timer?.left ?? null;
    const time = left == null ? `${short(Math.round((now - Date.parse(it.actualStart ?? "")) / MIN) || 0)} in` : left >= 0 ? `${short(left)} left` : `${short(-left)} over`;
    return (
      <section className="bp-now" data-k="running" style={{ "--c": colOf(it) } as CSSProperties} aria-label="Now">
        <div className="pp-top"><div className="pp-it"><span className="bp-lab">{paused ? "On a break" : "Now"}, <b>{time}</b></span>{title}</div>{plus}</div>
        {timer && <div className="bp-bar" aria-hidden="true"><i style={{ width: `${Math.round(timer.pct * 100)}%` }} /></div>}
        <Step it={it} run={run} onOpen={() => onOpen(it.id)} />
        <Btns busy={busy} list={[{ label: "Done", pri: true, on: () => run(() => finishNow(it)) }, paused ? { label: "Back to it", on: () => run(() => backNow(it)) } : { label: "Break", on: () => run(() => breakNow(it, 10)) }, { label: "Focus", on: () => onFocus(it.id) }]} />
      </section>
    );
  }
  const late = card.k === "due" && card.late > 2, n = it.steps?.length ?? 0;
  const say = late ? `Was at ${hm(it.start!)}, ${short(it.dur)}` : card.k === "due" ? `Now, ${short(it.dur)}` : card.k === "open" ? (it.start != null ? `Main thing, was at ${hm(it.start)}, ${short(it.dur)}` : `Good time for it, ${short(it.dur)}`) : `Next, at ${hm(it.start!)}, ${short(it.dur)}`;
  return (
    <section className="bp-now" data-k={card.k} aria-label={card.k === "next" ? "Next" : "Now"}>
      <div className="pp-top"><div className="pp-it"><span className="bp-lab" data-late={late || undefined}>{say}{n ? `, ${n} step${n > 1 ? "s" : ""}` : ""}</span>{title}</div>
        <button type="button" className="pp-start" disabled={busy} aria-label={`Start ${it.title}`} onClick={() => run(() => startBlock(it))}>Start</button>{plus}</div>
      {card.k === "due" && nowMin > it.start! + it.dur && <small className="bp-hint">Its time went by. Starting now still counts.</small>}
    </section>
  );
}

/** A picked block: what he does with one, one tap each. The rest is a tap further. */
export function BlockPanel({ it, when, star, btns, len, onLen, onStar, onMore, onClose, busy }: { it: TempoItem; when: string; star: boolean | null; btns: (Btn | null | false | undefined)[]; /** null: its length isn't his to change here (a fixed one). */ len: number | null; onLen: (n: number) => void; onStar: () => void; onMore: () => void; onClose: () => void; busy: boolean }) {
  return (
    <section className="pp-sel" aria-label={it.title} style={{ "--c": colOf(it) } as CSSProperties}>
      <div className="pp-top"><div className="pp-it"><h2>{it.title}</h2><span className="pp-when">{when}</span></div>
        {star != null && <button type="button" className="pp-round" aria-pressed={star} aria-label={star ? "The day's main thing" : "Make it the day's main thing"} onClick={onStar}>{star ? "★" : "☆"}</button>}
        <button type="button" className="pp-round" aria-label="Close" onClick={onClose}>✕</button></div>
      <Btns busy={busy} list={btns} />
      <div className="pp-len">
        {len != null && <><button type="button" className="pp-round" aria-label="Shorter" disabled={len <= 5} onClick={() => onLen(len <= 15 ? len - 5 : Math.max(15, len - 15))}>−</button><b>{short(len)}</b><button type="button" className="pp-round" aria-label="Longer" onClick={() => onLen(len < 15 ? len + 5 : len + 15)}>+</button></>}
        <button type="button" className="pp-link" onClick={onMore}>Steps, note, repeat ›</button>
      </div>
    </section>
  );
}

/** The usual day, or today's again: offered on the hours above, taken in one tap. */
export function DraftPanel({ draft, label, busy, onUse }: { draft: Draft; label: string; busy: boolean; onUse: () => void }) {
  const n = draft.put.length;
  return (
    <section className="pp-draft" aria-label="Fill this day">
      <h2>{label}{n ? `, ${n} task${n > 1 ? "s" : ""}` : ""}</h2>
      <p>{draft.kind === "same" ? "Filled in from that day's plan." : "Filled in from what you usually do."} Tap one to leave it out, drag to move it.{draft.left.length ? ` No room for ${draft.left.join(", ")}.` : ""}</p>
      <div className="pp-btns"><button type="button" className="pp-btn pp-wide" data-pri="true" disabled={busy || !n} onClick={onUse}>{n ? "Use this plan" : "Nothing picked"}</button><button type="button" className="pp-btn" onClick={() => draft.show(null)}>Start empty</button></div>
    </section>
  );
}

const WHY: Record<Tray["why"], string> = { habit: "habit", "no time": "", missed: "missed", earlier: "from before", today: "from today" };
/** What has no time yet. On the phone: tap one, then tap the day. On the laptop: drag it onto a day. */
export function Waiting({ tray, pick, onPick, hands, held }: { tray: Tray[]; pick: string | null; onPick: (it: TempoItem) => void; hands?: (it: TempoItem) => { onPointerDown: (e: RPE<HTMLButtonElement>) => void; onPointerMove: (e: RPE<HTMLButtonElement>) => void; onPointerUp: () => void; onPointerCancel: () => void }; held?: string | null }) {
  return <div className="bp-chips">{tray.map(({ item: i, why }) => (
    <button key={i.id} type="button" className="bp-chip" data-why={why} data-held={held === i.id || undefined} aria-pressed={pick === i.id} style={{ "--c": colOf(i) } as CSSProperties} onClick={() => onPick(i)} {...hands?.(i)}>
      <b>{i.title}</b><small>{WHY[why] ? `${WHY[why]}, ` : ""}{short(i.dur)}</small>
    </button>))}</div>;
}
