/**
 * The bridge (PLAN 236; owner, 1 Dec: "4 IDK HOW IT DOES THAT U CAN JUST CHECK ALSO THE FLIPBOT DOES THE SAME THING, U SET
 * THEM UP"). His Mac runs Claude Code headless (`claude -p`, on his Claude plan, like flipperbot's ai.py) and asks the
 * Worker for work; while it's there, the app's food logging and chat go to it instead of the API — the app itself
 * doesn't change, the Worker hands the job over and gives back the answer in the API's shape. Mac off, asleep, or out of
 * plan: the API answers as before.
 *
 * This file: the job the Mac gets (one system prompt and one message — the context goes in the message; a photo goes as a
 * file the Mac saves and Claude reads), and the Mac's text turned into the API's answer, checked the same way. A chat's
 * proposals (log this food, add that supplement) come back as the chat tools' calls, so the app shows the same cards;
 * the round after them is answered here without another job. Pure.
 */

import { checkChat, checkDescribe, jsonFrom, SCHEMAS, SYSTEM, type AiRequest, type ChatAnswer, type DescribedItem, type Task } from "./tasks";

/** deep: a read or research — the Mac's bigger model and a longer wait. */
export type BridgeJob = { task: Task; system: string; prompt: string; image?: { mediaType: string; data: string }; web: boolean; deep?: boolean; waitS?: number; /** a quick one on a faster model (food in words) */ model?: "haiku" };

/** hotMs (owner, 2 Dec: "make ai answers insntant"): how long after the app says it's about to ask the Mac holds its ask open. */
export const BRIDGE = { aliveMs: 75_000, waitMs: 110_000, deepWaitMs: 280_000, pollMs: 25_000, hotMs: 180_000 } as const;
/** The reads and research the Mac takes too (PLAN 237; owner, 2 Dec: "2 do" — "let the bridge handle the reads too"). */
export const BRIDGE_READS = ["digest", "night", "review", "dive", "verdict", "research", "questions", "supplement"] as const;

/** What a read asks, in words — the same text the API gets (worker/ai.ts messagesFor uses this). */
export function readText(b: AiRequest, today: string): string {
  switch (b.task) {
    case "supplement": return `I just added: ${b.name}${b.dose ? ` (${b.dose})` : ""}.\n\nAbout me and my stack:\n${b.context}`;
    case "questions": return `Today is ${today}.\n\nMy data:\n${b.context}\n\nAlready asked: ${b.asked.join(" | ") || "nothing yet"}`;
    case "digest": return `Today is ${today}. Write my morning read.\n\nMy data:\n${b.context}\n\nAlready shown: ${b.shown.join(" | ") || "nothing yet"}`;
    case "night": return `Read back my day, ${b.day}.\n\nMy data:\n${b.context}`;
    case "review": return `Write my ${b.kind} read: ${b.from} to ${b.to}.\n\nMy data:\n${b.context}`;
    case "verdict": return `My experiment ended. Give me its verdict.\n\n${b.context}`;
    case "research": return `Today is ${today}. Research this for me.\n\n${b.context}`;
    case "dive": return `Today is ${today}. Do this week's deep dive.\n\nMy data:\n${b.context}`;
    default: return "";
  }
}
const NO_LOOKUPS = "\n\nHere you have no look-up tools (compare, series, nights, day, find, sessions): work from the data in the message — it has the last 14 days, today and what the app found — and say plainly when it can't tell. Search the web as the task says. Leave \"looked_into\" empty.";
export const BRIDGE_ID = "br_";

const FOOD_SHAPE = `{"items":[{"kind":"food","name":"","amount":"1 bowl","per100":{"kcal":0,"p":0,"c":0,"f":0},"unit":{"name":"bowl","g":350},"count":1,"confidence":"high|medium|low","note":"where the numbers come from, in a few words","nutri":{"sugar":0,"satFat":0,"salt":0,"fiber":0,"fvl":0,"redMeat":false,"cheese":false},"micro":{"sodium":0,"potassium":0,"magnesium":0,"calcium":0,"iron":0,"zinc":0,"vitC":0,"vitD":0,"b12":0,"folate":0,"omega3":0}},{"kind":"drink","name":"","amount":"1 cup","ml":250,"caffeineMg":0,"alcoholG":0,"kcal":0,"confidence":"medium","note":""}],"dropped":[]}`;
const CHAT_SHAPE = `{"reply":"your answer in Markdown","proposals":[{"change":"log_food","why":"one short line","name":"","grams":0,"kcal":0,"protein":0,"carbs":0,"fat":0,"time":"HH:MM","day":"today"}],"remember":["a lasting fact, only when they said one"]}`;

/** The job for the Mac, or null when this request isn't one it takes (a look-up round). */
export function bridgeJob(b: AiRequest, today: string): BridgeJob | null {
  if (b.task === "describe") {
    const what = b.text ? (b.lookup ? `Look up: ${b.text}\nThe food lists didn't have it: if it's a shop product, search for its label values; if it's a dish, a typical home recipe.` : `What I had: ${b.text}`) : "What's in this photo? Log it.";
    // a photo or a look-up runs on Sonnet and writes every nutrient: ~50 s without the web, past 90 s with it (owner, 3 Dec:
    // "claude mac ai doesnt work" — those timed out and fell through to the API key), so they get three minutes
    const quick = !!b.text && !b.image && !b.lookup;
    return { task: "describe", system: SYSTEM.describe, image: b.image, web: !!b.lookup, waitS: quick ? 100 : 190, ...(quick ? { model: "haiku" } : {}),
      prompt: `${what}${b.image ? "\nThe photo is the file named below — read it first." : ""}\n\nAnswer with ONLY a JSON object, no prose, in this shape (food items carry per100, unit, count, nutri and micro; drink items ml, caffeineMg, alcoholG, kcal):\n${FOOD_SHAPE}` };
  }
  if (b.task === "chat") {
    if (b.turn?.length) return null; // a round after the Mac's answer: bridgedRound answers it
    const talk = b.messages.map((m) => `${m.role === "user" ? "Me" : "You"}: ${m.text}`).join("\n\n");
    return { task: "chat", web: true,
      system: `${SYSTEM.chat.replace(/^Tools \(owner[^\n]*\n/m, "")}\n\nHere you have no look-up tools: answer from the context below (it has the last 14 days and today), and search the web when the question needs outside facts. Changes and logging: put each one in "proposals" (the propose tool's fields: change, why, and that change's fields) — the app shows each as a card with Apply.`,
      prompt: `Today is ${today}.\n\nContext — my data right now:\n${b.context}\n\nOur conversation (answer my last message):\n${talk}\n\nAnswer with ONLY a JSON object, no prose around it, in this shape (proposals and remember may be empty lists):\n${CHAT_SHAPE}` };
  }
  if (b.task === "say") {
    return { task: "say", system: SYSTEM.say, web: false, waitS: 60, model: "haiku",
      prompt: `What I said: ${b.text}\n\nAnswer with ONLY a JSON object, no prose, matching this JSON schema:\n${JSON.stringify(SCHEMAS.say)}` };
  }
  if ((BRIDGE_READS as readonly string[]).includes(b.task)) {
    if ("turn" in b && b.turn?.length) return null; // a look-up round: the API's (the Mac never asks for one)
    const schema = (SCHEMAS as Record<string, unknown>)[b.task];
    return { task: b.task, deep: b.task !== "questions", waitS: b.task === "questions" ? 100 : 270, web: b.task !== "questions" && b.task !== "review",
      system: `${SYSTEM[b.task]}${NO_LOOKUPS}`,
      prompt: `${readText(b, today)}${schema ? `\n\nAnswer with ONLY a JSON object, no prose, matching this JSON schema:\n${JSON.stringify(schema)}` : "\n\nAnswer with ONLY the JSON object the instructions describe, no prose around it."}` };
  }
  return null;
}

/** A chat round after the Mac's proposals were shown: nothing more to say (the reply came with them). */
export function bridgedRound(b: AiRequest): ChatAnswer | null {
  if (b.task !== "chat" || !b.turn?.length) return null;
  const ids = b.turn.flatMap((t) => (t.role === "assistant" && Array.isArray(t.content) ? (t.content as { type?: string; id?: string }[]).filter((c) => c.type === "tool_use").map((c) => String(c.id)) : []));
  return ids.length && ids.every((id) => id.startsWith(BRIDGE_ID)) ? { reply: "", remember: [] } : null;
}

/** The Mac's text as the API's answer, checked the same way. Throws when it isn't the JSON asked for. */
export function bridgeAnswer(job: BridgeJob, text: string, now: number): { items: DescribedItem[]; dropped: string[] } | ChatAnswer {
  const raw = jsonFrom(text) as Record<string, unknown>;
  if (job.task === "describe") return checkDescribe(raw as never);
  if (job.task !== "chat") throw new Error("a read's answer is checked in the Worker (worker/ai.ts finishRead)");
  const reply = typeof raw.reply === "string" ? raw.reply.trim() : "";
  const props = (Array.isArray(raw.proposals) ? raw.proposals : []).filter((p): p is Record<string, unknown> => !!p && typeof p === "object" && typeof (p as { change?: unknown }).change === "string").slice(0, 8);
  const keep = (Array.isArray(raw.remember) ? raw.remember : []).filter((x): x is string => typeof x === "string" && x.length > 3 && x.length < 200).slice(0, 3);
  if (!reply && !props.length) throw new SyntaxError("no reply");
  const calls = [...props.map((p, i) => ({ id: `${BRIDGE_ID}${now.toString(36)}_${i}`, name: "propose", input: p })),
    ...keep.map((t, i) => ({ id: `${BRIDGE_ID}${now.toString(36)}_m${i}`, name: "remember", input: { text: t } }))];
  if (!calls.length) return checkChat({ reply, remember: [] });
  return checkChat({ reply: "", remember: [], calls: calls as never, turn: [{ role: "assistant", content: [...(reply ? [{ type: "text", text: reply }] : []), ...calls.map((c) => ({ type: "tool_use", ...c }))] }] as never });
}
