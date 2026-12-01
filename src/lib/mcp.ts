/**
 * HealthOS in Claude (PLAN 233; owner, 1 Dec: "connect the app to this claude app so if i ask smth it comes through here
 * not api"). A tiny MCP server (Model Context Protocol, the Streamable HTTP transport, JSON answers) that Claude's
 * "custom connector" talks to: tools that read what the app last left on the server — the same picture the in-app AI
 * gets (the context), and his notes. The questions run on his Claude subscription; nothing here calls a model. Pure: a
 * JSON-RPC message and the snapshot in, the answer out.
 */

export type McpSnap = { at: number; context: string; notes: { at: number; text: string }[] };

export const MCP_TOOLS = [
  { name: "healthos_today", description: "Everything HealthOS knows about the user right now: about them and their goals, the last 14 days day by day (food, drinks, caffeine, sleep, check-ins with notes, workouts, what they were doing), today so far, supplements, the band (heart rate, HRV, sleep), and what the app's own statistics found (links, trends, steps, experiments). Use it before answering anything about their health, habits, sleep, mood, training or day. Numbers are the app's — quote them, don't recompute.", inputSchema: { type: "object", properties: { section: { type: "string", description: "Optional: only the part whose heading contains this, e.g. 'Last 14 days', 'Today so far', 'found'." } }, additionalProperties: false } },
  { name: "healthos_notes", description: "The user's own notes (things they noticed about themselves, what helps them, ideas), newest first. Optional query: words to look for.", inputSchema: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false } },
] as const;

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const err = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** The answer to one message; null for a notification (no answer). */
export function mcpAnswer(m: Rpc, snap: McpSnap | null, now: number): unknown | null {
  if (m.id === undefined && m.method?.startsWith("notifications/")) return null;
  switch (m.method) {
    case "initialize":
      return ok(m.id, { protocolVersion: typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "healthos", version: "1.0" },
        instructions: "HealthOS is the user's personal health app. Call healthos_today before answering questions about their health, habits or day; findings 'go with', they don't 'cause'. You are not their doctor." });
    case "ping": return ok(m.id, {});
    case "tools/list": return ok(m.id, { tools: MCP_TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? ""), args = (m.params?.arguments ?? {}) as Record<string, unknown>;
      if (!snap) return ok(m.id, { content: [{ type: "text", text: "HealthOS hasn't sent anything yet — open the app once on the phone." }], isError: true });
      const age = Math.round((now - snap.at) / 60_000), stamp = `(from the app ${age < 2 ? "just now" : age < 120 ? `${age} min ago` : `${Math.round(age / 60)} h ago`})`;
      if (name === "healthos_today") {
        const sec = typeof args.section === "string" ? args.section.trim().toLowerCase() : "";
        let text = snap.context;
        if (sec) { const parts = snap.context.split(/\n(?=## )/); const hit = parts.filter((p) => p.split("\n")[0].toLowerCase().includes(sec)); text = hit.length ? hit.join("\n") : `No section with "${sec}". Sections: ${parts.map((p) => p.split("\n")[0]).join(" | ")}`; }
        return ok(m.id, { content: [{ type: "text", text: `${stamp}\n${text}` }] });
      }
      if (name === "healthos_notes") {
        const q = typeof args.query === "string" ? args.query.toLowerCase().split(/\W+/).filter((w) => w.length > 2) : [];
        const ns = snap.notes.filter((n) => !q.length || q.some((w) => n.text.toLowerCase().includes(w))).slice(0, 60);
        return ok(m.id, { content: [{ type: "text", text: `${stamp}\n${ns.length ? ns.map((n) => `- ${new Date(n.at).toISOString().slice(0, 10)}: ${n.text}`).join("\n") : "No notes match."}` }] });
      }
      return err(m.id, -32602, `no tool "${name}"`);
    }
    default: return m.id === undefined ? null : err(m.id, -32601, `method not found: ${m.method}`);
  }
}
