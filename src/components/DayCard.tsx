/**
 * Workout → one day of your split (owner, 6 Oct: "make ui look better"). The day that's up next is the
 * big card: what it hits, how long it takes, every exercise with its sets × reps, today's suggestion for
 * the first lift, and one wide Start. The other days are compact: name, the same summary, Start.
 */

import { repsLabel } from "../lib/progress";
import { dayStats } from "../lib/training";
import { dayLabel } from "../lib/time";
import type { Template } from "../lib/types";
import type { Target } from "../lib/workouthome";

type Props = {
  t: Template; dayNo: number; next: boolean; lastAt: number | null;
  sug: { exercise: string; kg: number; reps: number } | null;
  onEdit: () => void; onStart: () => void;
  /** the renovated home (canvas A): every lift's target for today, and a line from this morning's readiness */
  targets?: Target[]; ready?: string | null;
};

/** The weight plate on today's session: the sun of this page, half over the horizon. */
const Plate = () => (
  <svg className="dplate" viewBox="0 0 200 200" aria-hidden="true">
    <defs><radialGradient id="dplate" cx=".36" cy=".3" r=".85"><stop stopColor="#4a4f5a" /><stop offset=".55" stopColor="#272b33" /><stop offset="1" stopColor="#15181d" /></radialGradient></defs>
    <circle cx="100" cy="100" r="96" fill="url(#dplate)" /><circle cx="100" cy="100" r="94" fill="none" stroke="#ffffff1f" strokeWidth="2" />
    <circle cx="100" cy="100" r="74" fill="none" stroke="var(--cat-gym)" strokeOpacity=".85" strokeWidth="5" /><circle cx="100" cy="100" r="66" fill="none" stroke="#00000055" strokeWidth="5" />
    <circle cx="100" cy="100" r="25" fill="#0e1014" stroke="#ffffff2e" strokeWidth="3" /><circle cx="100" cy="100" r="12" fill="#050608" />
    <text x="100" y="54" textAnchor="middle">20</text><text x="100" y="161" textAnchor="middle">KG</text>
  </svg>
);

export function DayCard({ t, dayNo, next, lastAt, sug, onEdit, onStart, targets, ready }: Props) {
  const s = dayStats(t);
  const list = next && t.exercises.length > 0 && (
        <ol className="dlist">
          {t.exercises.map((e, k) => { const g = targets?.[k]; return g?.kg != null
            ? <li key={k} className="dtarget" title={g.reason ?? undefined}><span>{e.name}<small>{g.plan}{g.last && ` · last ${g.last}`}</small></span><b>{g.each != null ? <>{+g.each.toFixed(2)} kg × {g.reps}<small>each hand</small></> : <>{g.kg} kg × {g.reps}</>}{g.change && <em>{g.change}</em>}</b></li>
            : <li key={k}><span>{e.name}</span><b>{e.sets} × {e.reps === 1 ? "hold" : repsLabel(e)}</b></li>; })}
        </ol>
  );
  return (
    <section className={`dcard${next ? " next" : ""}`} aria-label={t.name}>
      <header>
        <span className="dno">Day {dayNo}{next && <b> · Up next</b>}</span>
        <button type="button" className="dedit" aria-label={`Edit ${t.name}`} onClick={onEdit}>✎</button>
      </header>
      <h2>{t.name}</h2>
      <p className="dmeta">
        <span>{s.exercises} exercises</span><span>{s.sets} sets</span><span>~{s.liftMin} min</span>
      </p>
      {t.cardio && <p className="dcardio">{t.cardio}</p>}
      {s.muscles.length > 0 && <div className="dtags">{s.muscles.map((m) => <span key={m}>{m}</span>)}</div>}
      {!next && t.exercises.length > 0 && <p className="dex">{t.exercises.map((e) => e.name).join(" · ")}</p>}
      <footer>
        <span className="dlast">
          {lastAt ? `Last: ${dayLabel(lastAt)}` : "Not done yet"}
          {next && sug && !targets?.some((g) => g.kg != null) && <><br /><b>{sug.exercise} today: {sug.kg} kg × {sug.reps}</b></>}
        </span>
        <button type="button" className={next ? "go" : "go alt"} onClick={onStart}>Start</button>
      </footer>
      {next && ready && <p className="dready">{ready}</p>}
      {next && <Plate />}
      {list}
    </section>
  );
}
