import { useMemo } from "react";
import { splitPlan } from "../lib/sayplan";
import { getState, useStore } from "../lib/store";
import { knownTasks, likeOf } from "../lib/taskadd";
import { tempoNow, tempoOther } from "../lib/tempo-client";
import { useDay } from "./useDayMark";

export function planContext(now = Date.now(), known = knownTasks([...tempoNow(), ...tempoOther()], getState().entries)) {
  const s = getState();
  return { now, today: tempoNow(), other: tempoOther(), known, say: { now, foods: s.foods, drinks: s.drinks, entries: s.entries, supps: s.supplements } };
}

/** Preview only a single command. Mixed food and plan sentences keep their ordinary Log button. */
export function useTaskLine(text: string, planning = false) {
  const day = useDay(), entries = useStore((s) => s.entries);
  const items = tempoNow();
  const known = useMemo(() => knownTasks([...items, ...tempoOther()], entries), [items, entries]);
  const now = day?.now ?? 0;
  const raw = text.trim();
  const active = !(planning && /^read(?:ing)?\s/i.test(raw)) && /^(?:(?:please|pls|i|just|can you|i'm|im)\s+)*(?:start(?:ed|ing)?|begin|log|did|read(?:ing)?)\s+/i.test(raw);
  const { dos, rest } = active ? splitPlan(raw, planContext(now, known)) : { dos: [], rest: raw };
  const action = !rest && dos.length === 1 && ["start", "add", "move", "tell"].includes(dos[0].k) ? dos[0] : null;
  const task = action?.k === "start" ? action : null;
  const label = task ? task.to ? "Log" : task.item?.state === "running" ? task.from ? "Update" : "Running"
    : task.item?.state === "done" ? "Resume" : "Start" : action?.k === "move" ? "Move" : action?.k === "add" ? "Add" : null;
  const query = raw.replace(/^(?:start(?:ing|ed)?|begin)\s*/i, "");
  const picks = !raw || !query ? items.filter((i) => i.state === "planned" && i.kind === "task").slice(0, 3)
    : !action && raw.length < 50 ? likeOf(known, query, 3) : [];
  return { action, task, label, picks };
}
