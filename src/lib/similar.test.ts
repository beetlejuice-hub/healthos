import { describe, expect, it } from "vitest";
import { alreadyThere, similar } from "./similar";

describe("similar", () => {
  it("same title, any case or accents", () => {
    expect(similar("Fodrász", "fodrasz")).toBe(true);
    expect(similar("Make money sheet", "make money sheet!")).toBe(true);
  });
  it("one inside the other", () => {
    expect(similar("money sheet", "Make money sheet")).toBe(true);
  });
  it("a typo or two", () => {
    expect(similar("Csengezes", "Csengetes")).toBe(true);
    expect(similar("Business schemes", "Busines schemes")).toBe(true);
  });
  it("different things aren't", () => {
    expect(similar("GYM", "Gift")).toBe(false);
    expect(similar("Lunch break", "Lunch with mom")).toBe(false);
    expect(similar("YT", "IG")).toBe(false);
  });
});

describe("alreadyThere", () => {
  const active = [{ title: "Make money sheet", day: "2026-10-21" }, { title: "Fodrasz", day: null }];
  it("finds the first similar active one", () => {
    expect(alreadyThere("fodrász", active)?.title).toBe("Fodrasz");
  });
  it("says nothing for two letters, or nothing alike", () => {
    expect(alreadyThere("Fo", active)).toBeNull();
    expect(alreadyThere("Call bank", active)).toBeNull();
  });
});
