import { useState } from "react";
import { short } from "../lib/blocks";
import { catOf, openDoing } from "../lib/dayline";
import {
  eveningRows,
  fitChoices,
  openingStep,
  openings,
  rescue,
  sameTitle,
  suggestions,
  typical,
  type Booking,
  type Choice,
  type Slot,
  type Suggestion,
} from "../lib/follow";
import { act, getState, offerUndo } from "../lib/store";
import { bookPreview, frameOf } from "../lib/tempo-client";
import { hm, type TempoItem } from "../lib/tempoday";
import { go } from "../lib/nav";
import { hit, remember } from "../lib/loop";
import { Sheet } from "./DaySheets";
import { pastItems, type DayView } from "./useDayMark";
import "./Follow.css";

const range = (s: Slot) => hm(s.start) + "–" + hm(s.start + s.dur);
const bounds = (d: DayView) => {
  const b = frameOf(d.tomorrow.day);
  return { dayStartMin: b.dayStartMin, planEndMin: Math.min(d.bed, b.planEndMin, 1440) };
};
const noop = () => {};
type Save = {
  rows: Booking[];
  split?: boolean;
  star?: string;
  label: string;
  action: "short" | "moved" | "evening" | "suggested";
  suggestion?: Suggestion;
};
function useSave(d: DayView, close: () => void) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const save = async ({ rows, split, star, label, action, suggestion }: Save) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = d.tomorrow.day,
        prior = getState().settings.dayMarks?.[next]?.main;
      const result = await bookPreview(d.day, rows, split);
      const old = result.started && openDoing(getState().entries);
      if (old) act.updateEntry(old.id, { end: result.at });
      const log = result.started && act.addEntry({ kind: "doing", what: rows[0].title, cat: rows[0].cat, tempoId: result.started, at: result.at });
      const idx = rows.findIndex((r) => r.title === star),
        existing = d.tomorrow.items.find((i) => i.title === star);
      const main =
        star && idx >= 0
          ? { id: result.ids[idx], title: rows[idx].title, due: rows[idx].start + rows[idx].dur }
          : existing
            ? {
                id: existing.id,
                title: existing.title,
                due: existing.id === prior?.id ? prior.due : existing.start != null ? existing.start + existing.dur : undefined,
              }
            : null;
      if (main) act.markDay(next, { main });
      hit(action);
      if (suggestion) remember(suggestion, next, true);
      offerUndo([], label, undefined, () => {
        void result
          .undo()
          .then(() => {
            if (log) act.removeEntry(log.id);
            if (old) act.updateEntry(old.id, { end: undefined });
            if (main) act.markDay(next, { main: prior });
            if (suggestion) remember(suggestion, next, false);
            hit("undone");
          })
          .catch(() => offerUndo([], "Couldn't undo everything. Check Plan."));
      });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the plan. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    save,
    error: error && (
      <span className="tt-err" role="alert">
        {error}
      </span>
    ),
  };
}

export function Rescue({ d, it, close }: { d: DayView; it: TempoItem; close: () => void }) {
  const { busy, save, error } = useSave(d, close);
  const { rest, whole } = rescue(it, d.items, d.tomorrow.items, d.day, d.nowMin, d.bed, bounds(d));
  const when = (s: Slot) => (s.day === d.day ? "Today" : "Tomorrow") + " · " + range(s);
  const apply = (slot: Slot, split: boolean) =>
    save({
      rows: [{ ...slot, title: it.title, cat: it.category, item: it }],
      split,
      action: split ? "short" : "moved",
      label: (split ? "Started 10 min · " : "Moved · ") + it.title + " · " + when(slot),
    });
  const first = openingStep(it);
  return (
    <Sheet title="Save my day" label="Save my day" sub={it.title + " · " + short(it.dur)} onClose={busy ? noop : close}>
      <div className="follow">
        {rest && (
          <section>
            <small>First 10 minutes · {hm(d.nowMin)}</small>
            <h2>{first}</h2>
            <p>
              {short(rest.dur)} left on the plan. {when(rest)}.
            </p>
            <button className="dl-go" disabled={busy} onClick={() => void apply(rest, true)}>
              Start 10 minutes
            </button>
          </section>
        )}
        {whole && (
          <section>
            <small>Move the whole task</small>
            <h2>{when(whole)}</h2>
            <button className="chip" disabled={busy} onClick={() => void apply(whole, false)}>
              Move to tomorrow
            </button>
          </section>
        )}
        {!whole && !rest && <p>No safe opening. Check for a duplicate or a deadline, or make room in Plan.</p>}
        <p>Planning stops at {hm(bounds(d).planEndMin)}. Other blocks stay put.</p>
        <button className="chip" disabled={busy} onClick={() => go("plan")}>
          Open Plan
        </button>
        {error}
      </div>
    </Sheet>
  );
}

export function Evening({ d, close }: { d: DayView; close: () => void }) {
  const { busy, save, error } = useSave(d, close),
    b = bounds(d),
    t = d.tomorrow,
    past = pastItems() ?? [];
  const [extra, setExtra] = useState<Choice[]>([]),
    [text, setText] = useState("");
  const choices = [...extra, ...eveningRows(d.items, t.items, past, d.day, b)];
  const [skips, setSkips] = useState<string[]>([]),
    [lengths, setLengths] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState(t.main?.item.title ?? "");
  const existing = t.items.filter((i) => i.state === "planned" && i.kind === "task" && !i.alongside);
  const entries = choices.map((r) => {
    const learned = typical(r.title, r.cat, past, d.intervals);
    return { ...r, learned, original: r.dur, dur: (Object.hasOwn(lengths,r.title) ? lengths[r.title] : undefined) ?? (r.item?.parentId ? r.dur : (learned?.dur ?? r.dur)) };
  });
  const selected = entries.filter((r) => !skips.includes(r.title));
  const star = [...existing, ...selected].some((i) => i.title === picked)
    ? picked
    : (selected.find((r) => r.cat === "work") ?? selected[0])?.title;
  const { bookings, left } = fitChoices(
    [...selected].sort((a, b) => Number(b.title === star) - Number(a.title === star)),
    t.items,
    t.day,
    b,
  );
  const done = d.items.filter((i) => i.kind === "task" && i.state === "done");
  const change = (title: string, dur: number) => setLengths({ ...lengths, [title]: Math.min(480, Math.max(5, dur)) });
  const pick = (title: string) => (
    <button
      className="chip"
      aria-label={"Main thing · " + title}
      aria-pressed={star === title}
      onClick={() => {
        setPicked(title);
        setSkips(skips.filter((x) => x !== title));
      }}
    >
      {star === title ? "★" : "☆"}
    </button>
  );
  const duplicate = [...existing, ...choices].some((i) => sameTitle(i.title, text));
  const add = () => {
    const title = text.trim();
    if (!title || duplicate) return;
    setExtra([{ title, cat: catOf(title), dur: 45, from: b.dayStartMin }, ...extra]);
    setText("");
    setPicked(title);
  };
  return (
    <Sheet
      title="Plan tomorrow"
      label="Plan tomorrow"
      sub={done.length + " done today · " + choices.filter((r) => r.item).length + " to carry over"}
      onClose={busy ? noop : close}
    >
      <div className="follow">
        {done.length > 0 && (
          <details>
            <summary>Finished today</summary>
            <p>{done.map((i) => i.title).join(" · ")}</p>
          </details>
        )}
        <p>Star tomorrow’s main thing. Uncheck anything you want to leave where it is.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            aria-label="New task"
            placeholder="Add a task for tomorrow"
            value={text}
            maxLength={120}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="chip" disabled={!text.trim() || duplicate}>
            Add
          </button>
        </form>
        {duplicate && <p role="status">Already in the list below.</p>}
        {existing.map((i) => (
          <div className="fr" key={i.id}>
            <b>
              {i.title}
              <small>{i.start == null ? "No time" : hm(i.start)} · already planned</small>
            </b>
            {pick(i.title)}
          </div>
        ))}
        {entries.map((r) => {
          const on = !skips.includes(r.title),
            s = bookings.find((x) => x.title === r.title);
          return (
            <section key={r.title}>
              <div className="fr">
                <label>
                  <input type="checkbox" checked={on} onChange={() => setSkips(on ? [...skips, r.title] : skips.filter((x) => x !== r.title))} />
                  {r.title}
                </label>
                {pick(r.title)}
              </div>
              <small>
                {r.item ? "Carry over" : extra.some((e) => e.title === r.title) ? "New" : "Usual day"} ·{" "}
                {s ? range(s) : on ? "No room" : "Left out"}
              </small>
              {on && (
                <div className="fr">
                  <button className="chip" aria-label={"Shorten " + r.title} onClick={() => change(r.title, r.dur - 15)}>
                    −15
                  </button>
                  <b>{short(r.dur)}</b>
                  <button className="chip" aria-label={"Extend " + r.title} onClick={() => change(r.title, r.dur + 15)}>
                    +15
                  </button>
                </div>
              )}
              {r.learned && on && (
                <p>
                  Usually {short(r.learned.dur)} across {r.learned.n} tracked sessions.{" "}
                  {(r.dur !== r.original || r.learned.dur !== r.original) && <button className="dl-swap" onClick={() => change(r.title, r.dur === r.original ? r.learned!.dur : r.original)}>
                    Use {short(r.dur === r.original ? r.learned.dur : r.original)}
                  </button>}
                </p>
              )}
            </section>
          );
        })}
        <div className="fr-foot">
          {error}
          {left.length > 0 && <p role="alert">Shorten or uncheck {left.join(", ")} to fit.</p>}
          <button
            className="dl-go"
            disabled={busy || !!left.length || !!text.trim() || (!bookings.length && !star)}
            onClick={() => void save({ rows: bookings, star, action: "evening", label: "Tomorrow saved" + (star ? " · ★ " + star : "") })}
          >
            {busy ? "Saving…" : "Save tomorrow"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function Suggest({ id, d }: { id: Suggestion; d: DayView }) {
  const [index, setIndex] = useState(0),
    [hidden, setHidden] = useState(false);
  const { busy, save, error } = useSave(d, noop);
  const all = openings(id, d.tomorrow.items, d.tomorrow.day, bounds(d)),
    r = all[index % all.length];
  const exists = d.tomorrow.items.find((i) => i.state !== "skipped" && sameTitle(i.title, suggestions[id].title));
  if (d.over) return <button onClick={() => go("plan")}>View today’s plan</button>;
  if (!d.linked || d.status !== "ok") return <button onClick={() => go("settings", "tempo")}>Link plan</button>;
  if (exists)
    return (
      <span className="tt-done">
        {exists.title} on tomorrow’s plan{exists.start != null ? " · " + hm(exists.start) : ""}
      </span>
    );
  if (hidden) return <button onClick={() => setHidden(false)}>Show times</button>;
  if (!r) return <button onClick={() => go("plan")}>No space · Open Plan</button>;
  return (
    <>
      <span className="fr-time">Tomorrow · {range(r)}</span>
      <button
        disabled={busy}
        onClick={() => void save({ rows: [r], label: r.title + " tomorrow · " + range(r), action: "suggested", suggestion: id })}
      >
        {suggestions[id].verb}
      </button>
      {all.length > 1 && (
        <button disabled={busy} onClick={() => setIndex(index + 1)}>
          Another time
        </button>
      )}
      <button
        disabled={busy}
        onClick={() => {
          setHidden(true);
          hit("dismiss");
        }}
      >
        Dismiss
      </button>
      {error}
    </>
  );
}
