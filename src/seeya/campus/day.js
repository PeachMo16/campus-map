// Seeya campus page: turning "my ceremony starts at 14:30" into "be at this
// door by 13:00, leave the station by 12:47". Pure arithmetic over the
// university's stated offsets and the mapped walking network. No clock, no
// network: the page passes the time in.

import { OFFSETS, STEPS } from "./convocation-uoft.js";
import { OPEN_FACTOR, minutes } from "./graph.js";

/** "14:30" → 870. Anything else → null. */
export function parseClock(text) {
  const m = /^\s*(\d{1,2})[:：](\d{2})\s*$/.exec(String(text ?? ""));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** 870 → "14:30". Wraps past midnight rather than printing 25:10. */
export function fmtClock(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * A walk between two places, as a range of minutes.
 * The mapped paths give the longest it should take. Where they wander far from
 * the straight line, the straight line gives the shortest it could take: open
 * ground is often walkable where nobody has drawn a path.
 */
export function walk(graph, campus, fromId, toId, pace = "slow") {
  const from = campus.get(fromId);
  const to = campus.get(toId);
  if (!from?.at || !to?.at) return null;
  if (fromId === toId || Math.hypot(from.at[0] - to.at[0], from.at[1] - to.at[1]) < 3) return { same: true, from: fromId, to: toId };
  const r = graph.route(from.at, to.at);
  const straight = Math.round(Math.hypot(from.at[0] - to.at[0], from.at[1] - to.at[1]));
  if (!r.ok) return { ok: false, from: fromId, to: toId, straight };
  const hi = minutes(r.metres, pace);
  const wandering = r.via === "paths" && r.metres > straight * 1.6;
  const lo = wandering ? minutes(straight * OPEN_FACTOR, pace) : hi;
  return { ok: true, from: fromId, to: toId, metres: r.metres, straight, via: r.via, steps: r.steps, pts: r.pts, lo, hi, wandering, approx: Boolean(from.approx || to.approx) };
}

/**
 * The day for one role.
 * @param {object} o
 * @param {"grad"|"guest"|"view"} o.role
 * @param {number} o.start       ceremony start, minutes after midnight
 * @param {string} o.origin      a place id, or "here"
 * @param {string|null} o.meet   the agreed meeting place id
 */
export function planDay({ role, start, origin = "here", meet = null, pace = "slow", graph, campus }) {
  const steps = STEPS[role];
  if (!steps || typeof start !== "number") return null;
  const end = { earliest: start + OFFSETS.lengthMin, latest: start + OFFSETS.lengthMax };
  const out = [];
  let prev = origin !== "here" && campus.get(origin) ? origin : null;
  for (const step of steps) {
    const place = step.place === "meet" ? meet : step.place;
    const item = { ...step, placeId: place ?? null };
    if (typeof step.by === "number") item.at = start + step.by;
    if (step.span) item.until = end;
    if (typeof step.after === "number") item.deadline = { earliest: end.earliest + step.after, latest: end.latest + step.after };
    if (place && prev && !step.led) item.leg = walk(graph, campus, prev, place, pace);
    if (place) prev = place;
    out.push(item);
  }
  const first = out[0];
  // When to leave the starting point so the first deadline is met, by the longer estimate.
  const leave = first?.leg?.ok && typeof first.at === "number" ? first.at - first.leg.hi : null;
  return { role, start, end, steps: out, leave, origin: first?.leg?.ok ? origin : null };
}
