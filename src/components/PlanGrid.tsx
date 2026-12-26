/**
 * The Plan page's hours (PLAN 265, part 3): one day on the phone, a day or a week on the laptop, the same blocks and the
 * same hands on them. Tap a block to pick it, tap free time to add there, hold (or drag with a mouse) to move it — to
 * another day too, in the week — and pull the picked one's edge to make it longer. While it's held the day is drawn as it
 * would be if he let go: what it lands on is already out of the way. Only this scrolls; the page doesn't.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RME, type PointerEvent as RPE, type Ref } from "react";
import { layOut, minAt } from "../lib/blocks";
import { isScroll } from "../lib/dayfacts";
import { colorOf } from "../lib/dial";
import { apply, dropAt, isMissed, placeOn, type Day } from "../lib/planmoves";
import { isUnplanned } from "../lib/tasklog";
import { hm, type TempoItem } from "../lib/tempoday";

export const colOf = (i: { category?: string; title: string }) => colorOf({ cat: i.category ?? "", title: i.title, state: "plan" });
export const DRAFT = "draft:"; // a block that's only offered: a usual day, before he takes it
const HOLD = 280, SLOP = 8, EDGE = 56, MIN_LEN = 10;

export type GridDay = { day: string; items: TempoItem[]; frame: Day; /** Offered, not on the plan yet. */ drafts?: TempoItem[]; /** Offered ones he left out. */ out?: Set<string>; star?: string | null; past?: boolean };
export type GridHand = { /** The day and minute under a point on the screen. */ hit: (x: number, y: number) => { day: string; min: number } | null; toMin: (min: number, smooth?: boolean) => void; atTop: () => number; /** Scrolls only as far as it takes to see these minutes. */ show: (a: number, z: number) => void };
type Held = { id: string; day: string; to: string; at: number; dur?: number };

export function PlanGrid({ ref, days, from, to, px, openMin, openKey, nowMin, today, sel, picking, carried, week, onTap, onFree, onMove, onLen, onScroll }: {
  ref?: Ref<GridHand>; days: GridDay[]; from: number; to: number; px: number; /** The minute it opens at, again whenever `openKey` changes. */ openMin: number; openKey: string; nowMin: number; today: string;
  sel: string | null; picking: boolean; /** One held from outside (the waiting list), over a day. */ carried?: { item: TempoItem; day: string; at: number } | null; week?: boolean;
  onTap: (id: string, day: string) => void; onFree: (min: number, day: string) => void; onMove: (id: string, day: string, min: number, to: string) => void; onLen: (id: string, day: string, dur: number) => void; /** The minute at the top, and the last one that can be. */ onScroll?: (topMin: number, endMin: number) => void;
}) {
  const [held, setHeld] = useState<Held | null>(null);
  const box = useRef<HTMLDivElement>(null), cols = useRef(new Map<string, HTMLDivElement>()), swallow = useRef(false);
  type Press = { id: string; day: string; to: string; x0: number; y0: number; x: number; y: number; grab: number; dur: number; at: number; on: boolean; mouse: boolean; draft: boolean; /** A habit's own copy: one a day, so it stays on its day. */ stay: boolean; len?: number; t?: ReturnType<typeof setTimeout>; raf?: number };
  const press = useRef<Press | null>(null);

  const hit = (x: number, y: number) => {
    const b = box.current?.getBoundingClientRect(); if (!b || y < b.top || y > b.bottom) return null;
    for (const [day, el] of cols.current) { const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right) return { day, min: Math.min(to - 5, Math.max(from, minAt(y - r.top, from, px))) }; }
    return null;
  };
  const toMin = (min: number, smooth = false) => { const el = box.current; if (el) el.scrollTo({ top: Math.max(0, (min - from) * px), behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" }); };
  useImperativeHandle(ref, () => ({ hit, toMin, atTop: () => from + (box.current?.scrollTop ?? 0) / px, show: (a, z) => {
    const el = box.current; if (!el) return;
    const top = (a - from) * px - 8, end = (z - from) * px + 44; // the panel's rounded edge lies over the last of it
    if (top < el.scrollTop) toMin(a - 10 / px, true); else if (end > el.scrollTop + el.clientHeight) toMin(from + Math.min(top, end - el.clientHeight) / px, true);
  } }));
  useLayoutEffect(() => { toMin(openMin); }, [openKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current; if (!el) return;
    const stop = (e: TouchEvent) => { if (press.current?.on) e.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => { el.removeEventListener("touchmove", stop); const p = press.current; if (p) { clearTimeout(p.t); if (p.raf) cancelAnimationFrame(p.raf); } };
  }, []);

  /** The minute (and the day) under the held block, wherever the hours have scrolled to. */
  const follow = (p: Press) => {
    const own = cols.current.get(p.day)?.getBoundingClientRect(); if (!own) return;
    if (p.len != null) {
      const dur = Math.max(MIN_LEN, Math.min(24 * 60 - p.at, minAt(p.y - own.top, from, px) - p.at));
      if (dur !== p.len) { p.len = dur; setHeld({ id: p.id, day: p.day, to: p.day, at: p.at, dur }); }
      return;
    }
    let over = p.day;
    if (week && !p.draft && !p.stay) for (const [day, el] of cols.current) { const r = el.getBoundingClientRect(); if (p.x >= r.left && p.x <= r.right && day >= today) over = day; }
    const at = Math.min(24 * 60 - Math.max(5, p.dur), Math.max(0, minAt(p.y - p.grab - own.top, from, px)));
    if (at !== p.at || over !== p.to) { p.at = at; p.to = over; setHeld({ id: p.id, day: p.day, to: over, at }); }
  };
  const scroll = () => {
    const p = press.current, el = box.current; if (!p?.on || !el) return;
    const b = el.getBoundingClientRect(), up = b.top + EDGE - p.y, dn = p.y - (b.bottom - EDGE), by = up > 0 ? -up : dn > 0 ? dn : 0;
    if (by) { el.scrollTop += Math.sign(by) * Math.min(12, 2 + Math.abs(by) / 6); follow(p); }
    p.raf = requestAnimationFrame(scroll);
  };
  const lift = (p: Press) => { p.on = true; setHeld({ id: p.id, day: p.day, to: p.to, at: p.at, ...(p.len != null ? { dur: p.len } : {}) }); p.raf = requestAnimationFrame(scroll); };
  const down = (e: RPE<HTMLElement>, i: TempoItem, day: string, edge = false) => {
    swallow.current = false;
    if (picking || i.state !== "planned" || i.locked || (e.pointerType === "mouse" && e.button !== 0)) return;
    const mouse = e.pointerType === "mouse", el = e.currentTarget, pid = e.pointerId;
    const p: Press = { id: i.id, day, to: day, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, grab: e.clientY - el.getBoundingClientRect().top, dur: i.dur, at: i.start!, on: false, mouse, draft: i.id.startsWith(DRAFT), stay: !!i.recurrenceId, ...(edge ? { len: i.dur } : {}) };
    const hold = () => { try { el.setPointerCapture(pid); } catch { /* gone */ } };
    if (edge) { hold(); lift(p); } // the edge is only there to be pulled: no waiting
    else if (!mouse) p.t = setTimeout(() => { hold(); navigator.vibrate?.(8); lift(p); }, HOLD);
    // a mouse is held onto from the press: a quick first move is already over the block next door, and that one would be moved
    else hold();
    press.current = p;
  };
  const move = (e: RPE<HTMLElement>) => {
    const p = press.current; if (!p) return;
    const far = Math.max(Math.abs(e.clientY - p.y0), Math.abs(e.clientX - p.x0)); p.x = e.clientX; p.y = e.clientY;
    if (!p.on) {
      if (p.mouse && far > 4) lift(p);
      else if (!p.mouse && far > SLOP) { clearTimeout(p.t); press.current = null; return; }
      else return;
    }
    follow(p);
  };
  const end = () => { const p = press.current; press.current = null; if (p) { clearTimeout(p.t); if (p.raf) cancelAnimationFrame(p.raf); } setHeld(null); return p; };
  const up = () => {
    const p = end(); if (!p?.on) return;
    swallow.current = true; setTimeout(() => { swallow.current = false; }, 60); // the click that follows a drag isn't a tap
    if (p.len != null) { if (p.len !== p.dur) onLen(p.id, p.day, p.len); return; }
    const i = days.find((d) => d.day === p.day), was = [...(i?.items ?? []), ...(i?.drafts ?? [])].find((x) => x.id === p.id)?.start;
    if (p.at !== was || p.to !== p.day) onMove(p.id, p.day, p.at, p.to);
  };
  const cancel = () => void end();

  const hours: number[] = []; for (let h = from; h <= to; h += 60) hours.push(h);
  const tapFree = (e: RME<HTMLDivElement>, d: GridDay) => {
    if (e.target !== e.currentTarget || swallow.current) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    // a block thinner than a finger is hit when the finger is near it
    const near = picking ? undefined : layOut(d.items, from, px).filter((l) => l.height < 24).map((l) => ({ l, by: Math.max(l.top - y, y - l.top - l.height) })).filter((x) => x.by < 7).sort((a, b) => a.by - b.by)[0];
    if (near) return onTap(near.l.item.id, d.day);
    onFree(Math.min(to - 5, Math.max(from, minAt(y, from, px))), d.day);
  };

  return (
    <div className="pg" ref={box} data-week={week || undefined} data-pick={picking || undefined} data-moving={held || carried ? true : undefined} onScroll={onScroll && (({ currentTarget: b }) => onScroll(from + b.scrollTop / px, from + (b.scrollHeight - b.clientHeight) / px))}>
      <div className="pg-in" style={{ height: (to - from) * px }}>
        {hours.map((h) => <span key={h} className="pg-hour" data-off={week && (h - from) % 120 ? true : undefined} style={{ top: (h - from) * px }} aria-hidden="true">{hm(h)}</span>)}
        {!week && days[0]?.day === today && nowMin >= from && nowMin <= to && <span className="pg-clock" style={{ top: (nowMin - from) * px }} aria-hidden="true">{hm(nowMin)}</span>}
        <div className="pg-cols">
          {days.map((d) => <Col key={d.day} d={d} isToday={d.day === today} from={from} px={px} week={!!week} sel={sel} held={held} other={held && held.to === d.day && held.day !== d.day ? days.find((x) => x.day === held.day)?.items.find((i) => i.id === held.id) ?? null : null}
            carried={carried?.day === d.day ? carried : null} nowMin={d.day === today && nowMin >= from && nowMin <= to ? nowMin : null}
            put={(el) => { if (el) cols.current.set(d.day, el); else cols.current.delete(d.day); }}
            onFree={(e) => tapFree(e, d)} down={down} move={move} up={up} cancel={cancel} pressed={() => press.current != null}
            tap={(id) => { if (swallow.current) { swallow.current = false; return; } onTap(id, d.day); }} />)}
        </div>
      </div>
    </div>
  );
}

function Col({ d, isToday, from, px, week, sel, held, other, carried, nowMin, put, onFree, down, move, up, cancel, pressed, tap }: {
  d: GridDay; isToday: boolean; from: number; px: number; week: boolean; sel: string | null; held: Held | null; /** One from another day, held over this one. */ other: TempoItem | null; carried: { item: TempoItem; at: number } | null; nowMin: number | null;
  put: (el: HTMLDivElement | null) => void; onFree: (e: RME<HTMLDivElement>) => void; down: (e: RPE<HTMLElement>, i: TempoItem, day: string, edge?: boolean) => void; move: (e: RPE<HTMLElement>) => void; up: () => void; cancel: () => void; pressed: () => boolean; tap: (id: string) => void;
}) {
  const drafts = d.drafts, own = held?.day === d.day ? held : null, guest = other ? { item: other, at: held!.at } : carried;
  // the day as it would be: the held one where it would land, the rest out of its way
  const moved = useMemo(() => {
    if (guest) return placeOn(d.items, guest.item, guest.at, d.frame);
    if (!own || own.to !== d.day) return null;
    return own.id.startsWith(DRAFT) ? { put: [{ id: own.id, start: own.at }] } : dropAt(d.items, own.id, own.at, d.frame, own.dur);
  }, [own, guest?.item, guest?.at, d.items, d.frame, d.day]); // eslint-disable-line react-hooks/exhaustive-deps
  const laid = useMemo(() => {
    const kept = [...d.items, ...(drafts ?? []).filter((i) => !d.out?.has(i.id))], gone = (drafts ?? []).filter((i) => d.out?.has(i.id));
    // one he left out that something else covers stands beside it: under it, it couldn't be put back
    const under = (i: TempoItem) => kept.some((k) => k.start != null && k.state !== "skipped" && k.start < i.start! + i.dur && i.start! < k.start + k.dur);
    const all = [...gone.filter(under), ...kept], now = layOut(all, from, px), off = layOut(gone.filter((i) => !under(i)), from, px);
    if (!moved) return [...off, ...now];
    const base = guest && !all.some((i) => i.id === guest.item.id) ? [...all, { ...guest.item, start: null, state: "planned" as const }] : all;
    const then = new Map(layOut(apply(base, moved), from, px).map((l) => [l.item.id, l]));
    const come = guest ? then.get(guest.item.id) : undefined;
    return [...off, ...now.flatMap((l) => then.get(l.item.id) ?? []), ...(come ? [come] : [])]; // in the same order: a held button that changes place in the page lets go
  }, [d.items, drafts, d.out, from, px, moved, guest?.item]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={put} className="pg-col bp-grid" data-day={d.day} data-today={isToday || undefined} data-past={d.past || undefined} onClick={onFree}>
      {nowMin != null && <div className="pg-now" style={{ top: (nowMin - from) * px }} aria-hidden="true" />}
      {laid.map(({ item: i, top, height, lane, lanes }) => {
        const draft = i.id.startsWith(DRAFT), out = draft && !!d.out?.has(i.id), st = isMissed(i, d.frame.nowMin) || (d.past && i.state === "planned") ? "missed" : i.state;
        const guestHere = guest?.item.id === i.id, dragging = own?.id === i.id || guestHere, left = own?.id === i.id && own.to !== d.day;
        const when = i.dur < 30 && !dragging ? hm(i.start!) : `${hm(i.start!)} to ${hm(i.start! + i.dur)}`, star = d.star === i.id;
        const style = { top, height, left: `calc(100% * ${lane / lanes})`, width: `calc(100% / ${lanes} - ${lanes > 1 ? 4 : 0}px)`, "--c": colOf(i) } as CSSProperties;
        const on = sel === i.id && !draft;
        return [
          <button key={i.id} type="button" className="bp-b" data-s={st} data-kind={i.kind} data-draft={draft || undefined} data-out={out || undefined} data-drag={dragging || undefined} data-left={left || undefined} data-short={height < 40 || undefined} data-thin={height < 22 || undefined} data-tiny={height < 11 || undefined} data-side={lanes > 1 || undefined} data-on={on || undefined}
            title={week && height < 40 ? `${i.title}, ${when}` : undefined} style={style} {...(guestHere ? { tabIndex: -1 } : {})} aria-pressed={draft ? !out : undefined}
            aria-label={`${i.title}, ${hm(i.start!)} to ${hm(i.start! + i.dur)}${draft ? (out ? ", left out" : ", offered") : st === "done" ? ", done" : st === "running" ? ", on now" : st === "missed" ? ", missed" : ""}${star ? ", main thing" : ""}`}
            onPointerDown={(e) => { if (!guestHere && !out) down(e, i, d.day); }} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
            onContextMenu={(e) => { if (pressed()) e.preventDefault(); }}
            onClick={(e) => { e.stopPropagation(); tap(i.id); }}>
            <b>{st === "done" && !(isScroll(i) && isUnplanned(i)) ? "✓ " : ""}{star ? <i className="bp-star" aria-hidden="true">★</i> : null}{i.title}</b>
            {(!week || dragging) && <small>{when}</small>}
          </button>,
          on && i.state === "planned" && !i.locked && <span key={`${i.id} edge`} className="pg-edge" style={{ top: top + height, left: style.left, width: style.width }} aria-hidden="true"
            onPointerDown={(e) => { e.preventDefault(); down(e, i, d.day, true); }} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onClick={(e) => e.stopPropagation()}><i /></span>,
        ];
      })}
    </div>
  );
}
