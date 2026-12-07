// Seeya campus map: turning a line on the map into words a person can follow.
//
// A route from graph.js is a list of points. Here it becomes a few legs, each
// with a way to face, a length, and the named things it passes ("Sidney Smith
// Hall on your left"). People steer by what they can see, so a landmark is
// worth more than "head north-west".
//
// Everything here is read off the open map. Nobody has walked these legs.

import { bearing } from "./utsg.js";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Drop the wiggles: points closer than `tol` metres to the line between their neighbours. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  let far = 0;
  let idx = 0;
  const [a, b] = [pts[0], pts.at(-1)];
  const n = dist(a, b);
  for (let i = 1; i < pts.length - 1; i += 1) {
    const p = pts[i];
    const d = n === 0 ? dist(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / n;
    if (d > far) { far = d; idx = i; }
  }
  if (far <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

const heading = (a, b) => (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI; // 0 = north, clockwise
const turnOf = (h1, h2) => ((h2 - h1 + 540) % 360) - 180; // negative = left

function toSegment(p, a, b) {
  const len = dist(a, b);
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
  const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  // which side of the walking direction the point is on (y grows southward, so the sign is flipped)
  const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  return { d: dist(p, q), along: len * t, side: cross > 0 ? "right" : "left" };
}

/**
 * @param {number[][]} pts        the route line, in the base's metres
 * @param {object} lib            buildUTSG(...): its landmarks are what a leg can pass
 * @param {object} [o]
 * @param {string} [o.from]       place id the walk starts at (never named as something passed)
 * @param {string} [o.to]         place id it ends at
 * @returns {Array<{turn: string, dir: string, metres: number, passes: Array<{id: string, name: string, side: string}>}>}
 *   turn is "start", "left", "right", "slight_left", "slight_right" or "arrive"
 */
export function describeRoute(pts, lib, { from = null, to = null } = {}) {
  if (!pts || pts.length < 2) return [];
  const line = simplify(pts, 5);
  // cut the line into legs wherever it turns enough to notice
  const legs = [];
  let start = 0;
  for (let i = 1; i < line.length - 1; i += 1) {
    const turn = turnOf(heading(line[i - 1], line[i]), heading(line[i], line[i + 1]));
    if (Math.abs(turn) >= 35) {
      legs.push({ pts: line.slice(start, i + 1), turnAfter: turn });
      start = i;
    }
  }
  legs.push({ pts: line.slice(start), turnAfter: 0 });

  // very short legs are a corner being cut, not an instruction
  const merged = [];
  for (const leg of legs) {
    const metres = leg.pts.slice(1).reduce((s, p, i) => s + dist(leg.pts[i], p), 0);
    if (merged.length && metres < 12) {
      const prev = merged.at(-1);
      prev.pts = [...prev.pts, ...leg.pts.slice(1)];
      prev.metres += metres;
      prev.turnAfter = leg.turnAfter;
    } else merged.push({ ...leg, metres });
  }

  const skip = new Set([from, to].filter(Boolean));
  const used = new Set();
  const out = [];
  let turnIn = null;
  for (const leg of merged) {
    const passes = [];
    for (const lm of lib.landmarks) {
      if (skip.has(lm.id) || used.has(lm.id)) continue;
      const p = lm.kind === "building" ? lm.pin : lm.at;
      let best = null;
      let walked = 0;
      for (let i = 1; i < leg.pts.length; i += 1) {
        const s = toSegment(p, leg.pts[i - 1], leg.pts[i]);
        if (!best || s.d < best.d) best = { d: s.d, along: walked + s.along, side: s.side };
        walked += dist(leg.pts[i - 1], leg.pts[i]);
      }
      // a building's pin is its middle, so allow for half a building's width
      const reach = lm.kind === "building" ? 55 : 28;
      if (best && best.d <= reach && best.along > 6 && best.along < leg.metres - 4) passes.push({ id: lm.id, name: lm.title, side: best.side, along: best.along, d: best.d });
    }
    passes.sort((a, b) => a.d - b.d);
    const keep = passes.slice(0, 2).sort((a, b) => a.along - b.along);
    keep.forEach((p) => used.add(p.id));
    const turn = turnIn === null ? "start" : Math.abs(turnIn) < 60 ? (turnIn < 0 ? "slight_left" : "slight_right") : turnIn < 0 ? "left" : "right";
    out.push({ turn, dir: bearing(leg.pts[0], leg.pts.at(-1)), metres: Math.round(leg.metres), passes: keep.map(({ id, name, side }) => ({ id, name, side })) });
    turnIn = leg.turnAfter;
  }
  out.push({ turn: "arrive", dir: null, metres: 0, passes: [] });
  return out;
}

/** How far along a route line a position is, and how far off it. For "you have walked this much" and "you have strayed". */
export function progress(pts, p) {
  let best = null;
  let walked = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const s = toSegment(p, pts[i - 1], pts[i]);
    if (!best || s.d < best.off) best = { off: s.d, done: walked + s.along };
    walked += dist(pts[i - 1], pts[i]);
  }
  return best ? { off: Math.round(best.off), done: Math.round(best.done), total: Math.round(walked), left: Math.round(walked - best.done) } : null;
}
