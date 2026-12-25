import { describe, expect, it } from "vitest";
import { errText } from "./errtext";

describe("errText", () => {
  it("reads an Error, Supabase's plain object and a string; never [object Object]", () => {
    expect(errText(new Error("no wifi"))).toBe("no wifi");
    expect(errText({ message: "permission denied", code: "42501" })).toBe("permission denied");
    expect(errText("gone")).toBe("gone");
    for (const x of [{}, null, undefined, { message: "" }]) expect(errText(x)).toBe("no answer");
  });
});
