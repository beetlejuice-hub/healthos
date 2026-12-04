/**
 * The scout on screen: "Worth a look" on Insights, one line on Today for a pattern you haven't
 * seen yet, and a dot on the Insights tab. Logic: lib/scout.ts.
 */

import { useEffect, useMemo, useState } from "react";
import { act, useStore } from "../lib/store";
import { dailyFacts } from "../lib/insights";
import { withBand, withHealth } from "../lib/daysband";
import { useHealth } from "../lib/health-client";
import { useBand } from "../lib/band-client";
import { scout, since, verdict, type Pattern, type ScoutMemo } from "../lib/scout";
import { addDays, localDay } from "../lib/time";
import type { GraphFocus } from "./MasterGraph";
import { AiCheckLabel, AiCheckTag, HiddenByYou } from "./AiCheck";
import { LeadChart } from "./LeadChart";
import { AskAbout } from "./AskAbout";
import { aboutLead, leadGrade, leadRef, leadTest } from "../lib/ai/lead";
import { startExperiment } from "../lib/ai/experiment";
import { GuessFor } from "./ExperimentStrip";
import { leadClaim } from "../lib/record";
import { RecordLine, useKeepClaims, useRecord } from "./Record";
import { FindingRow } from "./FindingRow";

export type Scouted = { p: Pattern; memo?: ScoutMemo; since: { held: number; of: number } | null; verdict: ReturnType<typeof verdict> };

/** Patterns worth a look right now (dismissed and faded ones left out), with what new days said. */
export function useScout(): Scouted[] {
  const entries = useStore((s) => s.entries);
  const workouts = useStore((s) => s.workouts);
  const supplements = useStore((s) => s.supplements);
  const settings = useStore((s) => s.settings);
  const memo = useStore((s) => s.scout);
  const today = localDay(Date.now());
  // Today isn't over, so it's left out; 90 days back, like the effect engine.
  // with the band's sleep and steps (lib/daysband; owner, 27 Oct: connections with "feeling weak")
  // …and Apple Health's walking speed (PLAN 184 phase 2)
  const band = useBand().data, health = useHealth().samples;
  const facts = useMemo(() => withHealth(withBand(dailyFacts(entries, workouts, settings, addDays(today, -90), addDays(today, -1)), band, today), health), [entries, workouts, settings, today, band, health]);
  // what didn't hold on the days since it was said goes (lib/record; PLAN 188 phase 3) — before, "held on fewer than half
  // of 5+ new days" dropped it, which in the audit dropped a third of the real ones
  const rec = useRecord();
  return useMemo(() => scout(facts, supplements, (id) => !!memo[id]?.dismissed)
    .map((p) => { const m = memo[p.id]; const s = m ? since(p, m, facts) : null; return { p, memo: m, since: s, verdict: verdict(s) }; })
    .filter((x) => rec.get(`lead:${x.p.id}`)?.r.state !== "didn't hold"), [facts, supplements, memo, rec]);
}

const lanesOf = (p: Pattern) => [...new Set([p.a.lane, p.b.lane].filter((x): x is string => !!x))];

/**
 * Insights → Leads (PLAN 176 phase 2; owner, 27 Oct: "more likely for graphs and connections between things" — "1 do"):
 * every link the app found and tested, strongest first, each with how sure it is, both things drawn over 4 weeks with
 * the days it was on lit, "Ask why" (the AI on that one link: mechanism, studies, is it real) and "Test it" (14 days of
 * the change the link points to, measured by the app). No AI call until you ask.
 */
export function WorthALook({ items: all, hide, rec, onShow, isOpen = () => true, toggle = () => {} }: { items: Scouted[]; hide?: Set<string>; rec: ReturnType<typeof useRecord>; onShow: (f: GraphFocus) => void; isOpen?: (id: string) => boolean; toggle?: (id: string) => void }) {
  // `hide`: leads a Noticed card already says (PLAN 195, one list) — not shown again, but seen like the rest
  const items = useMemo(() => (hide?.size ? all.filter((x) => !hide.has(x.p.id)) : all), [all, hide]);
  const memo = useStore((s) => s.scout);
  const sorted = useMemo(() => [...items].sort((x, y) => Number(leadGrade(y.p) === "strong") - Number(leadGrade(x.p) === "strong")), [items]);
  const today = localDay(Date.now());
  // each one shown is kept in the app's record, from the day it was first shown (PLAN 188 phase 3)
  useKeepClaims(useMemo(() => items.map((x) => leadClaim(x.p, x.memo?.first ?? "")), [items]));
  // Seeing a pattern here starts its forward check (and clears it from Today) — one shown on its Noticed card too.
  useEffect(() => {
    const fresh = all.filter((x) => !x.memo?.seen);
    if (!fresh.length) return;
    act.setScout({ ...memo, ...Object.fromEntries(fresh.map((x) => [x.p.id, { first: x.memo?.first ?? today, sign: x.p.sign, seen: true }])) });
  }, [all, memo, today]);
  // hidden after the overall check: still listed here, so the section stays while any are (PLAN 137)
  const checks = useStore((s) => s.ai.checks), anyHidden = (checks ?? []).some((c) => c.hidden && c.id.startsWith("s:"));
  if (!items.length && !anyHidden) return null;
  return (
    <section className="scout" id="scout" aria-label="Leads">
      <h3 className="fl-group">Early — worth a look <span>· {items.length} · moving together in your days, tested, re-checked on every new day</span></h3>
      <div className="scards">
        {sorted.map(({ p, memo: m }) => {
          const strong = leadGrade(p) === "strong", st = rec.get(`lead:${p.id}`)?.r.state;
          return (
          <FindingRow className="scard" key={p.id} id={`s-${p.id}`} k={strong ? "strong · tested" : st === "held" ? "held up on new days" : st && st !== "checking" ? "being checked · could be chance" : "early · could be chance"}
            title={p.text} state={st ?? null} flag={<AiCheckTag id={`s:${p.id}`} />} open={isOpen(`s:${p.id}`)} onToggle={() => toggle(`s:${p.id}`)}>
            <p className="held"><HeldMeter held={p.held} of={p.of} />Held on <b>{p.held} of {p.of}</b> {p.a.yes ? `${p.a.yes.replace(/^a /, "")}${p.a.yes.startsWith("a ") ? "s" : " days"}` : `of your highest-${p.a.name} days`}{p.lag ? ", looking at the next day" : ""}</p>
            <RecordLine id={`lead:${p.id}`} rec={rec} />
            <LeadExtras x={{ p, memo: m }} onShow={onShow} />
            {/* PLAN 137: hiding it after the check is "Not interesting" too */}
            <AiCheckLabel id={`s:${p.id}`} onHide={() => act.setScout({ ...memo, [p.id]: { first: m?.first ?? today, sign: p.sign, seen: true, dismissed: true } })} />
          </FindingRow>
          );
        })}
      </div>
      <HiddenByYou prefix="s:" onBack={(id) => { const k = id.slice(2); if (memo[k]) act.setScout({ ...memo, [k]: { ...memo[k], dismissed: false } }); }} />
      <p className="note-i">"Early" ones are flagged on purpose before they're sure: in tests with made-up people and nothing real to find, about one at a time is chance — so each keeps being checked on days it hasn't seen: real ones hold up, flukes fade away. "Strong" ones cleared a bar chance reaches about 1 time in 30; the strongest leads a morning read. "Goes with", never "causes" — "Test it" is how you find out.</p>
    </section>
  );
}

/**
 * A lead's 4 weeks drawn, its numbers, and what to do with it — Ask why, Test it, Show on graph, Not interesting — on its
 * own card, or on the Noticed card that says the same thing (PLAN 195, one list: merged, nothing lost).
 */
export function LeadExtras({ x: { p, memo: m }, onShow }: { x: Pick<Scouted, "p" | "memo">; onShow: (f: GraphFocus) => void }) {
  const memo = useStore((s) => s.scout), experiments = useStore((s) => s.ai.experiments);
  const [asking, setAsking] = useState(false);
  const strong = leadGrade(p) === "strong", test = leadTest(p), today = localDay(Date.now()), running = experiments.some((e) => !e.ended && e.name === test?.name);
  return (
    <>
      <LeadChart lead={leadRef(p)} days={28} />
      <LeadNumbers p={p} strong={strong} />
      <div className="sacts">
        <button type="button" className="ibtn" aria-expanded={asking} onClick={() => setAsking(!asking)}>Ask why</button>
        {test && (running
          ? <><span className="ibtn running">Testing — see Experiments</span><GuessFor name={test.name} /></>
          : <button type="button" className="ibtn" onClick={() => startExperiment(test)} title={test.how}>Test it: {test.name.split(" — ")[0].toLowerCase()}, 14 days</button>)}
        <button type="button" className="ibtn" onClick={() => onShow({ key: `${p.id}:${Date.now()}`, lanes: lanesOf(p), days: p.days })}>Show on graph</button>
        <button type="button" className="ibtn" onClick={() => act.setScout({ ...memo, [p.id]: { first: m?.first ?? today, sign: p.sign, seen: true, dismissed: true } })}>Not interesting</button>
      </div>
      {asking && <AskAbout about={aboutLead(p)} label={`Re “${p.text}”`} placeholder="Ask or tell the AI about this…" starters={["Why might this be?", "Makes no sense to me", "I knew that", "Is this real or chance?"]} />}
    </>
  );
}

/** "Held on 11 of 16", drawn: one square a day, the ones it held on lit (owner, 4 Dec: "visualized rather than just putting it there"). */
function HeldMeter({ held, of }: { held: number; of: number }) {
  if (!of || of > 60) return null;
  return <span className="held-m" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < held ? "on" : undefined} />)}</span>;
}

const linkWord = (r: number) => (r < 0.2 ? "faint" : r < 0.35 ? "weak" : r < 0.5 ? "clear" : "strong");
const oneIn = (p: number) => { const n = 1 / Math.max(p, 1e-9); return n >= 1000 ? "1 in 1,000+" : `1 in ${Math.max(1, Math.round(n))}`; };

/**
 * A lead's numbers as three gauges in words: how tight the link is, how often chance would make it, how many days it
 * rests on. The raw numbers stay underneath, small, for the curious (owner, 4 Dec: "make the data understandable").
 */
function LeadNumbers({ p, strong }: { p: Pattern; strong: boolean }) {
  const r = Math.abs(p.r), pv = p.q ?? p.p;
  const gauges = [
    { k: "Link", v: `${linkWord(r)}, ${p.r >= 0 ? "same way" : "opposite"}`, f: Math.min(1, r / 0.7) },
    { k: "Fluke odds", v: oneIn(pv), f: Math.min(1, Math.log10(1 / Math.max(pv, 1e-9)) / 3) },
    { k: "Days", v: `${p.n}`, f: Math.min(1, p.n / 90) },
  ];
  return (
    <div className="ev lead-num">
      <div className="ln-g">{gauges.map((g) => <div key={g.k} className="ln-i"><span>{g.k}</span><b>{g.v}</b><i style={{ "--f": g.f } as React.CSSProperties} /></div>)}</div>
      <small>correlation {p.r >= 0 ? "+" : "−"}{r.toFixed(2)} · p {pv < 0.0001 ? "< 0.0001" : pv.toFixed(4)} · weekends compared separately{strong ? " · cleared the 1-in-30 bar" : ""}</small>
    </div>
  );
}

/** For the Insights tab dot. */
export const useScoutUnseen = () => useScout().filter((x) => !x.memo).length;
