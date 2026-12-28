import { describe, expect, it } from "vitest";
import { splitPlan, type PlanCtx, type PlanDo } from "./sayplan";
import { hm, type TempoItem } from "./tempoday";
import { atMinute } from "./time";
import type { Supplement } from "./types";

const DAY = "2026-12-17"; // a Thursday
const it_ = (id: string, title: string, start: number | null, dur = 60, state: TempoItem["state"] = "planned", category = "work"): TempoItem =>
  ({ id, title, category, kind: "task", start, dur, state, day: DAY });
const TODAY = [
  it_("mor", "Morning routine", 450, 30, "done"), it_("ed", "Edit client video", 780, 90, "running"), it_("lun", "Lunch", 900, 30, "planned", "rest"),
  it_("gym", "Gym", 1080, 75, "planned", "health"), it_("rd", "Reading", 1260, 30, "planned", "rest"), it_("launch", "Launch page", null, 60),
];
const OTHER = [it_("tax", "Tax papers", null, 45)];
const at = (h: number, m = 0): PlanCtx => ({
  now: atMinute(DAY, h * 60 + m), dayEnd: 1380, today: TODAY, other: OTHER, known: [{ title: "Client call", dur: 45, cat: "work" }],
  say: { now: atMinute(DAY, h * 60 + m), entries: [], supps: [{ id: "mg", name: "Magnesium", dose: "1", slot: "evening", at: 720, active: true } as Supplement] },
});
const day = (d: string) => (d === DAY ? "" : ` ${d.slice(8)}`);
const show = (d: PlanDo): string => {
  switch (d.k) {
    case "move": return `move ${d.item.id}${day(d.day)} ${d.at == null ? "-" : hm(d.at)}${d.dur ? ` ${d.dur}m` : ""}`;
    case "resize": return `resize ${d.item.id} ${d.dur}`;
    case "nudge": return `nudge ${d.item.id} ${d.by}`;
    case "pushAll": return `all ${d.by}`;
    case "done": return `done ${d.item.id}${d.min ? ` ${d.min}m` : ""}`;
    case "skip": return `skip ${d.item.id}`;
    case "start": return `start ${d.item?.id ?? d.title}${d.dur ? ` ${d.dur}m` : ""}`;
    case "add": return `add ${d.title}${day(d.day)} ${d.at == null ? "-" : hm(d.at)} ${d.dur}m`;
    case "remind": return `remind ${d.text}${day(d.day)} ${d.at == null ? "-" : hm(d.at)}`;
    case "finishLocal": return "done here";
    case "ask": return "ask";
    case "tell": return `tell ${d.text}`;
  }
};
const read = (s: string, c = at(13)) => { const r = splitPlan(s, c); return [...r.dos.map(show), ...(r.dos.length && !r.rest ? [] : [`rest: ${r.rest}`])]; };

describe("moving", () => {
  it.each([
    ["move gym to 7", ["move gym 19:00"]],
    ["move the gym to 7pm", ["move gym 19:00"]],
    ["push gym to 19:30", ["move gym 19:30"]],
    ["move gym from 6 to 8", ["move gym 20:00"]],
    ["push gym by an hour", ["nudge gym 60"]],
    ["push gym 30 min", ["nudge gym 30"]],
    ["move gym 30 min earlier", ["nudge gym -30"]],
    ["move gym an hour later", ["nudge gym 60"]],
    ["bring gym forward an hour", ["nudge gym -60"]],
    ["push everything 30 min", ["all 30"]],
    ["push everything back by 1h", ["all 60"]],
    ["move the rest of the day 20 min later", ["all 20"]],
    ["move gym to tomorrow", ["move gym 18 -"]],
    ["move gym to tomorrow at 6pm", ["move gym 18 18:00"]],
    ["put reading on friday", ["move rd 18 -"]],
    ["reschedule gym for tomorrow morning", ["move gym 18 09:00"]],
    ["move tax papers to 4", ["move tax 16:00"]],
    ["make gym 90 min", ["resize gym 90"]],
    ["move gym to 7 and lunch to 2", ["move gym 19:00", "move lun 14:00"]],
    ["move gym", ['tell When should Gym go? Say "move gym to 18:00".']],
    ["move gym to 11:00", ["move gym 23:00"]],
    ["move gym to 12:00 today", ['tell 12:00 has gone by today. Say a later time, or "tomorrow".']],
    ["reschedule dentist to 5", ['tell Nothing called "dentist" is on your plan.']],
  ])("%s", (s, want) => expect(read(s)).toEqual(want));
});

describe("done, skipped, started", () => {
  it.each([
    ["done", ["done ed"]],
    ["i'm done", ["done ed"]],
    ["finished the edit", ["done ed"]],
    ["finished editing the video", ["done ed"]],
    ["done with gym", ["done gym"]],
    ["gym done", ["done gym"]],
    ["went to the gym", ["done gym"]],
    ["went to the gym for 45 min", ["done gym 45m"]],
    ["did gym and reading", ["done gym", "done rd"]],
    ["skip gym", ["skip gym"]],
    ["skip gym today", ["skip gym"]],
    ["skipping reading tonight", ["skip rd"]],
    ["skip gym and reading", ["skip gym", "skip rd"]],
    ["cancel lunch", ["skip lun"]],
    ["start gym", ["start gym"]],
    ["starting reading now", ["start rd"]],
    ["start gym for 30 min", ["start gym 30m"]],
    ["start gym at 5", ["move gym 17:00"]],
    ["working on taxes", ["start tax"]],
    ["start writing the newsletter", ["start Writing the newsletter"]],
    ["finished the edit, starting gym", ["done ed", "start gym"]],
  ])("%s", (s, want) => expect(read(s)).toEqual(want));
  it("skipped lunch never takes Launch page", () => {
    const c = { ...at(13), today: TODAY.filter((i) => i.id !== "lun") };
    expect(read("skip lunch", c)).toEqual(["rest: skip lunch"]);
  });
});

describe("adding", () => {
  it.each([
    ["add call mom tomorrow at 6", ["add Call mom 18 18:00 30m"]],
    ["add client call at 4", ["add Client call 16:00 45m"]],
    ["add buy milk", ["add Buy milk - 30m"]],
    ["add buy milk and eggs tomorrow", ["add Buy milk and eggs 18 - 30m"]],
    ["schedule edit 14:00-15:30", ["add Edit 14:00 90m"]],
    ["block 2 hours for editing tomorrow at 9", ["add Editing 18 09:00 120m"]],
    ["add laundry to my plan", ["add Laundry - 30m"]],
    ["add wake up 7:30 tomorrow", ["add Wake up 18 07:30 5m"]],
    ["wake up at 7:30 tomorrow", ["add Wake up 18 07:30 5m"]],
    ["call mom tomorrow at 6pm", ["add Call mom 18 18:00 30m"]],
    ["dentist friday 10:00", ["add Dentist 18 10:00 30m"]],
    ["buy presents tomorrow", ["add Buy presents 18 - 30m"]],
    ["gym at 7pm", ["move gym 19:00"]],
    ["gym tomorrow at 7am, 90 min", ["move gym 18 07:00 90m"]],
    ["need to call the bank tomorrow", ["add Call the bank 18 - 30m"]],
    ["i have to film a reel at 5", ["add Film a reel 17:00 30m"]],
    ["meditate before bed", ["add Meditate 22:30 30m"]],
    ["call mom at 6 and film a reel at 8", ["add Call mom 18:00 30m", "add Film a reel 20:00 30m"]],
    ["plan gym for tomorrow at 5pm", ["add Gym 18 17:00 75m"]],
  ])("%s", (s, want) => expect(read(s)).toEqual(want));
  it("7am said in the evening is tomorrow", () => expect(read("run at 7am", at(21))).toEqual(["add Run 18 07:00 30m"]));
});

describe("reminding and asking", () => {
  it.each([
    ["remind me to call mom at 6", ["remind Call mom 18:00"]],
    ["remind me at 6 to call mom", ["remind Call mom 18:00"]],
    ["remind me to call mom and dad at 6", ["remind Call mom and dad 18:00"]],
    ["remind me in 20 min to check the oven", ["remind Check the oven 13:20"]],
    ["remind me tomorrow to buy milk", ["remind Buy milk 18 -"]],
    ["don't let me forget the keys", ["remind The keys -"]],
    ["what now", ["ask"]],
    ["what should i do now?", ["ask"]],
    ["what's next", ["ask"]],
  ])("%s", (s, want) => expect(read(s)).toEqual(want));
});

describe("not about the plan: left exactly as said", () => {
  it.each([
    "had 2 eggs and toast, feeling tired", "slept badly", "82.4 kg", "took magnesium", "walked 30 min", "worked on the edit for 2h", "smoked a cigarette",
    "tired tonight", "nervous about tomorrow", "big day tomorrow", "no coffee today", "mood 7", "i need to sleep more", "starting to feel better",
    "doing great", "feeling done", "went to the gym yesterday", "had lunch at 12", "ate pizza at 7pm yesterday", "add 2 eggs", "tomorrow is my birthday",
    "had a long call with mom at 6", "plan tomorrow", "put on weight", "drop in energy after lunch", "changed my mind", "made pasta for dinner", "i'm finished, so tired",
    "monster energy", "headache", "scrolled 40 min", "2 eggs at 8", "push day was good", "started feeling sick",
  ])("%s", (s) => {
    const c = at(13);
    if (s === "i'm finished, so tired") return expect(read(s, c)).toEqual(["done ed", "rest: so tired"]);
    expect(read(s, c)).toEqual([`rest: ${s}`]);
  });
  it("one sentence can hold both", () => {
    expect(read("done with the edit, had 2 eggs and a coffee")).toEqual(["done ed", "rest: had 2 eggs and a coffee"]);
    expect(read("feeling tired, move gym to tomorrow")).toEqual(["move gym 18 -", "rest: feeling tired"]);
    expect(read("had chicken and rice and push gym to 8")).toEqual(["move gym 20:00", "rest: had chicken and rice"]);
  });
});

describe("one line for tracking", () => {
  const cmd = (text: string, c = at(14, 30)) => splitPlan(text, c).dos[0];
  const time = (h: number, m = 0) => atMinute(DAY, h * 60 + m);
  it("uses the existing block, with the timer independent of the actual start", () => {
    expect(cmd("start reading")).toMatchObject({ k: "start", item: { id: "rd" }, dur: null });
    expect(cmd("I started reading 20 minutes ago")).toMatchObject({ k: "start", item: { id: "rd" }, from: time(14, 10), dur: null });
    expect(cmd("start reading 15m ago for 45m")).toMatchObject({ from: time(14, 15), dur: 45, title: "Reading" });
    expect(cmd("started reading at 1:15")).toMatchObject({ from: time(13, 15) });
    expect(cmd("started reading at 09:30")).toMatchObject({ from: time(9, 30) });
    expect(cmd("start reading at 09:00")).toMatchObject({ k: "start", from: time(9) });
    expect(cmd("start reading at 5")).toMatchObject({ k: "move", at: 17 * 60 });
  });
  it("backfills the matching slot when the same task appears twice", () => {
    const c = { ...at(14), today: [it_("later", "Reading", 900, 20), it_("earlier", "Reading", 540, 20)] };
    expect(cmd("log reading 09:00–09:20", c)).toMatchObject({ item: { id: "earlier" } });
  });
  it("makes a new task, preserves a compound name and leaves tomorrow intact", () => {
    const c = { ...at(14), today: [], other: [{ ...TODAY[4], day: "2026-12-18" }] };
    expect(cmd("start reading", c)).toMatchObject({ k: "start", title: "Reading", item: undefined, cat: "rest" });
    expect(cmd("start research and development", c)).toMatchObject({ title: "Research and development" });
    expect(splitPlan("start reading and had 2 eggs", c).rest).toBe("had 2 eggs");
    expect(cmd("start morning routine")).toMatchObject({ item: { id: "mor", state: "done" } });
  });
  it.each([
    ["log reading 20m", time(14, 10), time(14, 30)],
    ["read 30 min", time(14), time(14, 30)],
    ["log reading 09:00–09:45", time(9), time(9, 45)],
    ["did reading from 11am to 1pm", time(11), time(13)],
    ["log reading at 09:15 for 30 min", time(9, 15), time(9, 45)],
  ])("%s is finished", (s, from, to) => expect(cmd(s)).toMatchObject({ k: "start", item: { id: "rd" }, from, to }));
  it.each(["started reading at 19:45", "started reading 26h ago", "started reading at 25:80", "log reading 13:15-12:15", "log reading 0 min", "log reading 11:15-15:25"])("%s changes nothing", (s) => expect(cmd(s)?.k).toBe("tell"));
});
