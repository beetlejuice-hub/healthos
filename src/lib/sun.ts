/**
 * Where the sun is (PLAN 270). The app's sky follows the real one: this says how high the sun stands at a time and
 * place, when it rises and sets, and which of five skies that is. Low-precision solar position (NOAA's short form),
 * good to a few minutes, which is all a painted sky needs. Pure: no clock, no location read here.
 */
export type Sky = "dawn" | "midday" | "golden" | "dusk" | "night";
export type Place = readonly [lat: number, lon: number];

const RAD = Math.PI / 180, DAY = 864e5;

/** Degrees above the horizon (below: negative). */
export function sunAltitude(at: Date, [lat, lon]: Place): number {
  const d = at.getTime() / DAY + 2440587.5 - 2451545;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const hour = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(hour)) / RAD;
}

/** The sky at a moment. Rising or sinking is read from the sun itself, so it needs no sunrise table. */
export function skyAt(at: Date, place: Place): Sky {
  const alt = sunAltitude(at, place), rising = sunAltitude(new Date(at.getTime() + 6e4), place) > alt;
  if (alt < -7) return "night";
  if (rising) return alt < 4 ? "dawn" : alt < 7 ? "golden" : "midday";
  return alt < 0.6 ? "dusk" : alt < 7 ? "golden" : "midday";
}

/** Sunrise and sunset between two moments, to the minute; null where it doesn't happen (polar summer and winter). */
export function sunTimes(from: Date, to: Date, place: Place): { rise: Date | null; set: Date | null } {
  let rise: Date | null = null, set: Date | null = null, was = sunAltitude(from, place) > -0.833;
  for (let t = from.getTime() + 6e4; t <= to.getTime(); t += 6e4) {
    const up = sunAltitude(new Date(t), place) > -0.833;
    if (up && !was) rise ??= new Date(t);
    if (!up && was) set ??= new Date(t);
    was = up;
  }
  return { rise, set };
}

const CITY: Record<string, Place> = {
  "Europe/Bucharest": [44.43, 26.1], "Europe/Budapest": [47.5, 19.04], "Europe/London": [51.51, -0.13], "Europe/Paris": [48.86, 2.35],
  "Europe/Berlin": [52.52, 13.4], "Europe/Madrid": [40.42, -3.7], "Europe/Rome": [41.9, 12.5], "Europe/Vienna": [48.21, 16.37],
  "Europe/Athens": [37.98, 23.73], "Europe/Lisbon": [38.72, -9.14], "Europe/Amsterdam": [52.37, 4.9], "Europe/Stockholm": [59.33, 18.07],
  "Europe/Istanbul": [41.01, 28.98], "America/New_York": [40.71, -74], "America/Chicago": [41.88, -87.63], "America/Denver": [39.74, -104.99],
  "America/Los_Angeles": [34.05, -118.24], "Asia/Dubai": [25.2, 55.27], "Asia/Bangkok": [13.76, 100.5], "Asia/Tokyo": [35.68, 139.76],
  "Australia/Sydney": [-33.87, 151.21],
};
/** Roughly where the phone is, from its time zone alone: no location is asked for, and none leaves the phone. */
export const placeOf = (zone: string, offsetMin: number): Place => CITY[zone] ?? [40, -offsetMin / 4];
