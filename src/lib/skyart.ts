/**
 * The painted sky (PLAN 270; first drawn in the Horizon prototype): six ridges under one of five skies, drawn in code on
 * a canvas, the same hills every time. Returns a picture address, or null where a canvas can't be read back.
 */
import type { Sky } from "./sun";

/** Four stops of sky, then six ridges from far to near. */
const SHADES: Record<Sky, string[]> = {
  dawn: ["#353e60", "#957991", "#f9b4a1", "#ffd8bd", "#be898c", "#846878", "#584d65", "#38384e", "#202535", "#14171e"],
  midday: ["#0d3364", "#2c80bc", "#9fd8ee", "#f0deca", "#80a6b8", "#608699", "#43647b", "#2d475d", "#1b2e40", "#141c26"],
  golden: ["#503b4a", "#965537", "#efa754", "#ffde8a", "#c27d40", "#95502b", "#653c2d", "#482c28", "#251f24", "#151719"],
  dusk: ["#292844", "#754868", "#ea7866", "#ffb478", "#b16161", "#824764", "#623753", "#3d2c49", "#252035", "#151522"],
  night: ["#101228", "#202951", "#465283", "#937892", "#54587f", "#434671", "#333b5f", "#232b48", "#1a2038", "#121726"],
};
const FOG: Record<Sky, string> = { dawn: "#ffd48942", midday: "#b8e3f842", golden: "#ffd48942", dusk: "#ffd48942", night: "#a9b5ff22" };
const H = 330;

/** @param at where the sun is across the picture, 0–1. */
export async function drawSky(type: Sky, at: number, wide: boolean): Promise<string | null> {
  const c = document.createElement("canvas"), W = wide ? 1250 : 510, S = wide ? 1.6 : 2.4;
  c.width = W * S; c.height = H * S;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.scale(S, S);
  const P = SHADES[type], night = type === "night";
  let seed = 903092;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const table = Array.from({ length: 4096 }, random);
  const noise = (x: number) => { const k = Math.floor(x), s = x - k, a = table[k & 4095]; return a + (table[(k + 1) & 4095] - a) * s * s * (3 - 2 * s); };
  const texture = (x: number) => { let r = 0, v = 1; for (let i = 0; i < 8; i++) { r += (noise(x) - 0.5) * v; v *= 0.56; x = x * 2.087 + 71.7; } return r; };
  const fill = (f: CanvasGradient, stops: [number, string][]) => { for (const [x, col] of stops) f.addColorStop(x, col); g.fillStyle = f; g.fillRect(0, 0, W, H); };

  fill(g.createLinearGradient(0, 0, 0, 212), [[0, P[0]], [0.33, P[1]], [0.72, P[2]], [1, P[3]]]);
  fill(g.createRadialGradient(W * at, 202, 0, W * at, 202, W * 0.43), [[0, night ? "#6a84ca50" : type === "midday" ? "#d9f9ff8f" : "#ffb85ba3"], [1, "#ffffff00"]]);
  if (night) for (let i = 0; i < 280; i++) {
    g.fillStyle = `rgba(234,242,255,${random() * 0.93})`;
    g.beginPath(); g.arc(random() * W, random() * 169, random() ** 3 + 0.18, 0, 7); g.fill();
  } else for (let q = 0; q < 55; q++) {
    const x = random() * W, y = 35 + random() * 120, w = 30 + random() * W * 0.2;
    for (let i = 0; i < 30; i++) {
      g.fillStyle = `rgba(255,244,227,${0.006 + random() * 0.012})`;
      g.beginPath(); g.ellipse(x + (random() - 0.5) * w, y + random() * 10, w * (0.1 + random() * 0.45), random() * 4 + 0.4, -0.045, 0, 7); g.fill();
    }
  }
  const tree = (x: number, y: number, h: number) => {
    g.beginPath(); g.moveTo(x, y - h);
    for (let i = 1; i <= 9; i++) { g.lineTo(x + h * i * 0.014, y - h + (i * h) / 9); g.lineTo(x + h * i * 0.005, y - h + ((i - 0.7) * h) / 9); }
    g.lineTo(x, y + 3);
    for (let i = 9; i >= 1; i--) { g.lineTo(x - h * i * 0.014, y - h + (i * h) / 9); g.lineTo(x - h * i * 0.004, y - h + ((i - 1) * h) / 9); }
    g.fill();
  };
  for (let k = 0; k < 6; k++) {
    const ridge: number[] = [], valley = 0.68 + 0.05 * Math.sin(2 * k), base = 125 + k * 18;
    for (let x = 0; x <= W; x += 0.5) ridge.push(base + Math.cos((x / W - valley) * 6.7) * (13 + k * 2) + texture(x / (wide ? 156 : 95) + k * 42) * (k < 3 ? 54 : 31) + texture(x / 18 + k * 6) * 8);
    g.fillStyle = P[4 + k];
    g.beginPath(); g.moveTo(0, H); ridge.forEach((y, i) => g.lineTo(i / 2, y)); g.lineTo(W, H); g.fill();
    if (k >= 3) ridge.forEach((y, i) => { if (random() < 0.37) tree(i / 2, y + 2, 2 + random() ** 2 * (k - 2) ** 2 * 2.8 * (0.2 + noise(i / 54))); });
    if (k < 4) fill(g.createLinearGradient(0, base - 20, 0, base + 40), [[0, "#ffffff00"], [1, FOG[type]]]);
  }
  // Darker on the left, where the score stands, and down to the page's own colour at the foot.
  const dark = (stops: [number, number][]): [number, string][] => stops.map(([x, a]) => [x, `rgba(13,15,18,${a})`]);
  fill(g.createLinearGradient(0, 0, W, 0), dark([[0, 0.9], [0.12, 0.76], [0.33, 0.45], [0.64, 0.05], [1, 0.19]]));
  fill(g.createLinearGradient(0, 0, 0, H), dark([[0, 0.51], [0.28, 0.05], [0.45, 0.04], [0.61, 0.39], [0.81, 0.9], [0.98, 1]]));
  // A little grain, so the gradients don't band.
  const pix = g.getImageData(0, 0, c.width, c.height), d = pix.data;
  for (let i = 0; i < d.length; i += 4) { const n = (random() - 0.5) * Math.min(14, d[i] * 0.14); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(pix, 0, 0);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.9));
  return blob && URL.createObjectURL(blob);
}
