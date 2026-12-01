import { describe, expect, it } from "vitest";
import { angleAt, archPath, archPoint, ARCH, skyOf } from "./arch";

describe("the arch", () => {
  it("06:00 on the left horizon, 13:00 on top, midnight on the right; clamped outside", () => {
    expect(angleAt(360)).toBe(Math.PI); expect(angleAt(780)).toBeCloseTo(Math.PI / 2); expect(angleAt(1440)).toBe(0);
    expect(angleAt(200)).toBe(Math.PI); expect(angleAt(1500)).toBe(0);
    const [x, y] = archPoint(780, 100); expect(x).toBeCloseTo(ARCH.cx); expect(y).toBeCloseTo(ARCH.cy - 100);
  });
  it("always moving one way through the day", () => {
    for (let m = 360; m < 1440; m += 15) expect(angleAt(m + 15)).toBeLessThan(angleAt(m));
  });
  it("paths only inside the arch's hours", () => {
    expect(archPath(100, 300, 100)).toBe(""); expect(archPath(540, 660, 100)).toMatch(/^M.* A100 100 0 0 1 /);
  });
  it("the sky", () => { expect([300, 420, 720, 1140, 1320].map(skyOf)).toEqual(["night", "dawn", "day", "dusk", "night"]); });
});
