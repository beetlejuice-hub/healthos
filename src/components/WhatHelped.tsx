/**
 * What helped before (PLAN 230 phase 1; owner, 1 Dec: "when … it sees that I'm on my phone a lot it can nudge me like take
 * a shower, go for a walk etc to reset"). On a check-in that's low — mood, energy or focus 4 or under, stress or anxiety
 * 7 or over — his own notes that help with that state (lib/notes), in his words: the nudge is one he wrote himself.
 * Nothing fits, nothing drawn.
 */

import { useMemo } from "react";
import { feltStates, helpsFor, notesOf, STATE_NAME } from "../lib/notes";
import { useStore } from "../lib/store";
import { dayLabel } from "../lib/time";
import type { Entry } from "../lib/types";

export function WhatHelped({ feel }: { feel: Extract<Entry, { kind: "feel" }> }) {
  const entries = useStore((s) => s.entries);
  const notes = useMemo(() => notesOf(entries), [entries]);
  const states = feltStates(feel), helps = helpsFor(states, notes);
  if (!helps.length) return null;
  return (
    <div className="what-helped" role="status">
      <b>What helped before <span>{states.map((s) => STATE_NAME[s]).join(", ")} — your notes</span></b>
      <ul>{helps.map((h) => <li key={h.id} data-id={h.id}>“{h.text}” <small>{dayLabel(h.at)}</small></li>)}</ul>
    </div>
  );
}
