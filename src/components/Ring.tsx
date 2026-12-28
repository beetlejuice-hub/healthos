/** One ring for every "how far" in the app (PLAN 270): filled so far, and a tick where the plan or the pace has it by now. */
export function Ring({ fill, tick, children }: { fill: number; tick?: number | null; children?: React.ReactNode }) {
  const f = Math.max(0, Math.min(1, fill));
  return (
    <span className="rg" aria-hidden="true">
      <svg viewBox="0 0 44 44"><circle className="rg-t" cx="22" cy="22" r="19" />
        {f > 0 && <circle className="rg-f" cx="22" cy="22" r="19" pathLength="100" strokeDasharray={`${f * 100} 100`} transform="rotate(-90 22 22)" />}
        {tick != null && tick > 0.02 && tick < 0.98 && <path className="rg-k" d="M22 0.8v5" transform={`rotate(${tick * 360} 22 22)`} />}</svg>
      {children}
    </span>
  );
}
