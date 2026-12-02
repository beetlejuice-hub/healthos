/**
 * The data model. Everything you log is an **entry** with a time (`at`, epoch ms) and a kind.
 * One list, one shape per kind — so the master graph, the day view and every insight read the
 * same thing, and a new kind is one union member, not a new table's worth of plumbing.
 */

export type Macros = { kcal: number; p: number; c: number; f: number };

/** Something you can eat, per 100 g. From Open Food Facts or added by you (and then reused). */
export type Food = {
  id: string;
  name: string;
  brand?: string;
  per100: Macros;
  /** Grams in one usual serving, when known — "1 bar", "1 slice". */
  servingG?: number;
  /** Everyday amounts to count in ("egg" = 50 g, "slice" = 35 g); the first is the default. */
  units?: Unit[];
  /** "typical" = the median of several near-identical products (see foodgroup.ts). */
  source: "off" | "usda" | "basic" | "custom" | "typical" | "ai";
  /** What you typed when the AI made it ("bolognese spaghetti w mayo") — matched next time, free. */
  aka?: string;
  /** A plate or recipe you made: what's in the whole batch (owner, 20 Oct: the AI "only sees the title of meal"). */
  parts?: { name: string; g: number }[];
  /** For an AI estimate: what it assumed ("a 300 ml cup, double shot"). */
  note?: string;
  /** Per 100 g, for its Nutri-Score (PLAN 139): sugar, saturated fat, salt, fibre in g; `fvl` fruit/veg/legumes %. */
  nutri?: { sugar: number; satFat: number; salt: number; fiber: number; fvl?: number; redMeat?: boolean; cheese?: boolean };
  /** Per 100 g (PLAN 234): minerals and vitamins — sodium, potassium, magnesium, calcium, iron, zinc, vitamin C in mg;
   *  vitamin D, B12, folate in µg; omega-3 in g. Only the ones known (a label, the AI's estimate); see lib/micros. */
  micro?: Partial<Record<import("./micros").MicroKey, number>>;
  /** Its Nutri-Score as Open Food Facts gives it (packaged products). */
  grade?: "a" | "b" | "c" | "d" | "e";
  /** Why it has no Nutri-Score here: drinks and fats/oils/nuts have their own tables in the formula. */
  noGrade?: "drink" | "fats";
  barcode?: string;
  /** Small product photo (Open Food Facts), https only. */
  img?: string;
  /** For a typical food: how many products it's the median of. */
  basis?: number;
  /** You changed the values; your version is what's saved and offered again. */
  edited?: boolean;
  /** Drinks from the database: caffeine in mg per 100 ml and alcohol in % vol, when the label has them. */
  caffeine100?: number;
  alcohol100?: number;
};

export type Unit = { name: string; g: number };

/** A drink's active contents, per serving. Coffee, energy drinks, beer, wine. */
export type Drink = {
  id: string;
  name: string;
  ml: number;
  caffeineMg: number;
  /** Grams of pure alcohol. 0 for anything non-alcoholic. */
  alcoholG: number;
  kcal: number;
  /** Protein, carbs, fat in grams per serving, when known (drinks from the food database). */
  p?: number; c?: number; f?: number;
  /** AI estimate: what you typed, and what it assumed. Built-ins: other names to search by. */
  aka?: string;
  note?: string;
};

/**
 * When in the day a supplement belongs. Owner: "morning, midday and evening categorized, each
 * arrives at a set time — not sure it's worth tracking exact time for supps."
 */
export type Slot = "morning" | "midday" | "evening";
export const SLOTS: { id: Slot; name: string; at: number }[] = [
  { id: "morning", name: "Morning", at: 8 * 60 },
  { id: "midday", name: "Midday", at: 13 * 60 },
  { id: "evening", name: "Evening", at: 21 * 60 + 30 },
];
export const slotOf = (at: number): Slot => (at < 11 * 60 ? "morning" : at < 17 * 60 ? "midday" : "evening");
export const slotTime = (slot: Slot) => SLOTS.find((s) => s.id === slot)!.at;

/** The slots a supplement is taken in, in day order. */
export const slotsOf = (s: Pick<Supplement, "slot" | "slots">): Slot[] => {
  const set = s.slots?.length ? s.slots : [s.slot];
  return SLOTS.map((x) => x.id).filter((id) => set.includes(id));
};
/** The slot a tick belongs to. Ticks from before multi-slot have none: they were for the first slot. */
export const answerSlot = (e: { slot?: Slot }, s: Pick<Supplement, "slot" | "slots"> | undefined): Slot => e.slot ?? (s ? slotsOf(s)[0] : "morning");

/** A supplement in your stack. `at` is always its slot's time (kept so older data still reads). */
export type Supplement = {
  id: string;
  name: string;
  dose: string;
  slot: Slot;
  /**
   * Every slot it's taken in, when more than one: L-theanine with the morning coffee and again with
   * the midday one. Each slot is ticked on its own. `slot` stays the first of these.
   */
  slots?: Slot[];
  /** Minutes from midnight — the slot's time. */
  at: number;
  active: boolean;
  /** Dose changes over time (lib/dose), so past days keep the dose they were taken at. */
  doseLog?: { at: number; dose: string }[];
  /** "low": still taking, buy more soon. "out": ran out (paused until restocked). "stopped": not taking any more. */
  status?: "low" | "out" | "stopped";
  /** Until when Today stays quiet about it being low or out (owner, 28 Oct: "i see that i am out of vit d and saffron
   *  everyday, i know it, there should be a button to say okay, and it silences that thing for like a week"). */
  quietUntil?: number;
  /** How often (lib/schedule; PLAN 190): none = every day; "needed" = logged when taken, never asked; a cycle = on its on days. */
  schedule?: import("./schedule").Schedule;
};

/** Where a supplement stands, as the stack editor shows it, and the patch that puts it there. */
export type SuppStatus = "taking" | "low" | "out" | "stopped";
export const suppStatus = (s: Pick<Supplement, "active" | "status">): SuppStatus => (s.active ? (s.status === "low" ? "low" : "taking") : s.status === "stopped" ? "stopped" : "out");
export const SUPP_STATUS_PATCH: Record<SuppStatus, Pick<Supplement, "active" | "status">> = {
  taking: { active: true, status: undefined }, low: { active: true, status: "low" }, out: { active: false, status: "out" }, stopped: { active: false, status: "stopped" },
};

export type Entry =
  | { id: string; kind: "food"; at: number; foodId?: string; name: string; grams: number; macros: Macros; /** As you counted it: 2 × "egg". */ count?: number; unit?: string }
  | { id: string; kind: "drink"; at: number; drinkId?: string; name: string; ml: number; caffeineMg: number; alcoholG: number; kcal: number; p?: number; c?: number; f?: number }
  | { id: string; kind: "supp"; at: number; suppId: string; status: "taken" | "skipped"; /** Which of its slots this answers (older answers: its first). */ slot?: Slot;
    /** Its time is the plan's, not when it was taken (answered the next day, PLAN 226): left out of the hours-after look. */ guessed?: true;
      /** What you actually took when it isn't the plan's dose ("400 mg": one more capsule; owner, 9 Oct). */ amount?: string;
      /** Another intake in a slot already answered, logged with one tap like food (lib/supplog, PLAN 87): counted on top. */ again?: true }
  | { id: string; kind: "set"; at: number; workoutId: string; exercise: string; kg: number; reps: number; /** A lighter warm-up set before the working sets: shown, never counted (PLAN 80). */ warmup?: boolean }
  | { id: string; kind: "weight"; at: number; kg: number; /** From a smart scale, optional: its body-fat estimate. */ fatPct?: number }
  | { id: string; kind: "feel"; at: number; energy?: number; mood?: number; focus?: number; anxiety?: number; stress?: number; note?: string; /** What you were up to since the last check-in: "gym", "outside", your own words. */ doing?: string[];
    /** How your body felt (owner, 28 Oct, picked C): a body word (lib/bodywords) or your own → 1 a bit, 2 a lot. */ body?: Record<string, 1 | 2> }
  /** Last night's sleep, rated in the morning check-in: 1–10, and whether falling asleep took long. One per night.
   *  `tags`: what last night held, in a tap — "gf", "worklate", "out", your own words (lib/lastnight).
   *  `phoneMin`: about how long on the phone before sleep, 0–60 (60 = "1 h+"; PLAN 88). */
  | { id: string; kind: "sleep"; at: number; rating?: number; slow?: boolean; tags?: string[]; phoneMin?: number }
  /** An answer to one of the AI's questions; repeated ones (same key) become a daily signal. */
  | { id: string; kind: "answer"; at: number; key: string; question: string; answer: string }
  /** Something you noticed about yourself, in your words (PLAN 135): "went downstairs, forgot why". The AI looks for what goes with them. */
  | { id: string; kind: "notice"; at: number; text: string }
  /** What you're doing, from now (PLAN 231: the Day line, "Now doing"): one tap starts it, the next one or Done ends it.
   *  `cat` a Tempo category (work, health, admin, social, rest…); `tempoId` the Tempo block it is, when it is one. */
  | { id: string; kind: "doing"; at: number; what: string; cat?: string; end?: number; tempoId?: string }
  /** The journal (PLAN 239): one page a day, in your own words, jotted through the day; the AI reads it. `day` YYYY-MM-DD. */
  | { id: string; kind: "journal"; at: number; day: string; text: string; edited?: number };

export type EntryKind = Entry["kind"];
export type EntryOf<K extends EntryKind> = Extract<Entry, { kind: K }>;

export type Workout = {
  id: string;
  template: string;
  startedAt: number;
  endedAt: number | null;
  /** This session's exercises: a copy of the template at start, changed by adds and swaps. */
  plan?: Template["exercises"];
  /** When the current rest ends (epoch ms): saved, so rest keeps counting while the app is closed. */
  restUntil?: number | null;
  /** How it felt, in your words. */
  note?: string;
  /** Cardio after the lifting (copied from the day at start). `done`: you ticked it (true) or skipped it
   * (false); unset = not yet. `startedAt`: started before the sets were all done (PLAN 94; owner, 14 Oct: "Should be
   * able to start cardio even when not done w all exercises..like starting early"). */
  cardio?: { what: string; done?: boolean; at?: number; startedAt?: number };
  /** A cardio session of its own (PLAN 130): one tap starts it, a timer runs, it has no sets. Unset: lifting. */
  kind?: "cardio";
  /** Its timer was left running and it ended itself (lib/cardio CARDIO_MAX_MIN), or your heart rate came down and it
   * finished at that minute (lib/autofinish, PLAN 202). */
  autoEnded?: true;
  /** How it ended, when not by you (PLAN 216): your heart rate came down (lib/autofinish; `line` the working rate,
   * `noticed` when the app saw it — it looks only while open), the 3-hour cardio cap, an hour after the last set, or another
   * workout started. Unset on older ones: lib/sessionend works it out. */
  ended?: { by: "heart" | "timer" | "idle" | "next"; noticed?: number; line?: number; /** You moved the end (PLAN 216): where it was. */ was?: number };
  /** You said the drop in heart rate was a break (PLAN 202): that drop's start, so it isn't asked again. */
  breakAt?: number;
  /** How it went, 1–10 (PLAN 202; owner, 10 Nov: "Do a 1-10 slider for workouts"). */
  rating?: number;
  /** How hard it was, 1–10 (PLAN 227: session RPE; × minutes = its load, lib/strain). */
  rpe?: number;
  /** A cardio session's phases, in order (lib/cardiostats; PLAN 191: "incline walk then normal running"): each ends where
   * the next starts, the last at the session's end; `km` and `incline` as the treadmill said, typed on Save. */
  phases?: CardioPhase[];
};
export type CardioPhase = { what: string; start: number; km?: number; incline?: number };

/** A saved split day: "Upper A" → bench, row, OHP, pulldown, with the reps you aim for. */
export type Template = {
  id: string;
  name: string;
  /** `reps` alone is the target; with `repsMax` it's a range, reps to repsMax (8–12; PLAN 144). */
  exercises: { name: string; sets: number; reps: number; restSec: number; repsMax?: number }[];
  /** Cardio after the lifting, in your words: "20 min stairmaster". */
  cardio?: string;
};

export type Goals = Macros;

export const DEFAULT_GOALS: Goals = { kcal: 2600, p: 160, c: 300, f: 80 };
