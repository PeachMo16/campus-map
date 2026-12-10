// Routes people walk and share: "I have just come in by UC's main door, how do I get to 314", "which door can a
// car pick me up at after an exam", "the way to the bookstore". One format for all of them, seeya-route/1, used
// for a route someone recorded, a route sent as a link, a route uploaded for everyone, and the presets
// (routes-preset.js). Pure: no DOM, no network, no geolocation calls. The page hands in what the phone said.
//
// A route, as stored, sent and checked (cleanRoute gives exactly this shape back):
//   {
//     format: "seeya-route/1",
//     campus: "utsg" | "utsc" | "utm",
//     purpose: one of PURPOSES,
//     title: "UC main door to 314",          // short, required
//     note: "this door has a light and cars can stop",   // optional, a couple of sentences
//     by: "",                                // optional display name; never anything else about the sender
//     from: "uoft-b-uc", to: "uoft-b-uc",    // the named places it starts and ends at, as the person confirmed them
//     parts: [
//       { kind: "out", sec: 240 | null, pts: [[x, y], ...] },          // outdoors: page metres, whole metres
//       { kind: "in", sec: 95 | null, building: "w8032167", marks: [   // indoors: what the walker tapped, in order
//           { entrance: "south-main" },
//           { connector: "lift-north-east", level: "2" },              // a stair or lift, and the level arrived at
//           { room: "w8032167-2-314", level: "2" } ] },
//     ],
//   }
// Page metres are the frame every campus file uses: x east, y south of 43.6608, -79.3940 (indoor.js, latLngToPage).
// `sec` is how long that part took as walked (a recorder measures it); a preset leaves it null. Nothing else is
// typed in: metres, minutes, floors, stairs, step-free, and the start and end labels come from deriveRoute.
//
// Indoors there is no positioning. The walker taps what they pass and deriveRoute joins each two marks with
// indoor.routeInside, so a route inside is always a way the indoor plan has; two marks the plan cannot join are
// refused with a reason.

import { CAMPUSES } from "./campuses.js";
import { isCampusPlaceId } from "./places.js";
import { latLngToPage, roomLabel, stepText } from "./indoor.js";
import { describeRoute, progress } from "./directions.js";
import { minutes as walkMinutes } from "./graph.js";

export const ROUTE_FORMAT = "seeya-route/1";
// a ride home, food, shopping and gifts, an event or ceremony, a classroom, a place to study, other
export const PURPOSES = ["ride", "food", "shop", "event", "class", "study", "other"];
export const ROUTE_LIMITS = {
  title: 60, note: 240, by: 30,
  parts: 12, ptsPerPart: 200, pts: 400, marks: 40, partSeconds: 7200, routeSeconds: 14400,
  code: 4096, // characters in an encoded route; a typical one is a few hundred
  privacyMetres: 40, // raw points this close to where a recording began or ended are never kept
  endMax: 150, // a confirmed start or end must be this close to where the walk really began or ended
  minMetres: 20, // shorter than this is not a route worth keeping
  accuracy: 25, // a location fix less sure than this (metres) is dropped
  jumpSpeed: 4, // metres a second: a fix that would need more is a jump, not a walk
  thin: 2.5, // metres: Douglas-Peucker tolerance for a recorded line
  offLine: 30, // metres from the line before a follower says "you are off the route"
};
const CAMPUS_IDS = ["utsg", "utsc", "utm"];
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
const LEVEL = /^-?\d{1,2}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁦-⁩]/g;
// the same cleaning as server.js's cleanText (not imported from there: server.js imports this file)
const clean = (text, max) => String(text ?? "").normalize("NFC").replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, max);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : s), 0);
const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });

/** A campus's box (campuses.js, south-west-north-east in degrees) in page metres: [x0, y0, x1, y1]. */
export function campusBox(id) {
  const c = CAMPUSES[id];
  if (!c) return null;
  const [s, w, n, e] = c.box;
  const [x0, y0] = latLngToPage(n, w);
  const [x1, y1] = latLngToPage(s, e);
  return [x0, y0, x1, y1];
}
const BOXES = Object.fromEntries(CAMPUS_IDS.map((id) => [id, campusBox(id)]));
const inBox = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
const placeOk = (campus, id) => isCampusPlaceId(id) && id.startsWith(`${CAMPUSES[campus].prefix}-`);

// ---- shape -------------------------------------------------------------------------------------------

function textField(v, max, field, { required = false } = {}) {
  if (v !== undefined && v !== null && typeof v !== "string") return { err: `bad_${field}` };
  const s = clean(v, max + 1);
  if (s.length > max) return { err: `long_${field}` };
  if (required && (s.length < 2 || !/[\p{L}\p{N}]/u.test(s))) return { err: `bad_${field}` };
  if (!required && s && !/[\p{L}\p{N}]/u.test(s)) return { err: `bad_${field}` };
  return { s };
}
const secOf = (v) => (v === undefined || v === null ? { s: null } : Number.isInteger(v) && v >= 0 && v <= ROUTE_LIMITS.partSeconds ? { s: v } : { err: "bad_seconds" });
const levelOf = (v) => {
  const s = typeof v === "number" && Number.isInteger(v) ? String(v) : typeof v === "string" ? v : "";
  return LEVEL.test(s) && Number(s) >= -9 && Number(s) <= 30 ? String(Number(s)) : null;
};

function cleanMark(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const has = ["entrance", "room", "connector"].filter((k) => m[k] !== undefined);
  if (has.length !== 1) return null;
  const k = has[0];
  if (typeof m[k] !== "string" || !ID.test(m[k])) return null;
  if (k === "entrance") return { entrance: m[k] };
  const level = levelOf(m.level);
  return level === null ? null : { [k]: m[k], level };
}

/**
 * Check a route's shape and clean its text. Nothing about the campus's data is needed (the server uses this).
 * @returns {{ok: true, route: object} | {ok: false, reason: string, part?: number, mark?: number}}
 */
export function cleanRoute(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("bad_format");
  if (raw.format !== undefined && raw.format !== ROUTE_FORMAT) return fail("bad_format");
  const campus = raw.campus;
  if (!CAMPUS_IDS.includes(campus)) return fail("bad_campus");
  if (!PURPOSES.includes(raw.purpose)) return fail("bad_purpose");
  const title = textField(raw.title, ROUTE_LIMITS.title, "title", { required: true });
  if (title.err) return fail(title.err);
  const note = textField(raw.note, ROUTE_LIMITS.note, "note");
  if (note.err) return fail(note.err);
  const by = textField(raw.by, ROUTE_LIMITS.by, "by");
  if (by.err) return fail(by.err);
  if (!placeOk(campus, raw.from)) return fail("bad_from");
  if (!placeOk(campus, raw.to)) return fail("bad_to");
  if (!Array.isArray(raw.parts) || !raw.parts.length) return fail("no_parts");
  if (raw.parts.length > ROUTE_LIMITS.parts) return fail("too_many_parts");
  const box = BOXES[campus];
  const parts = [];
  let total = 0;
  let seconds = 0;
  for (const [i, p] of raw.parts.entries()) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return fail("bad_part", { part: i });
    const sec = secOf(p.sec);
    if (sec.err) return fail(sec.err, { part: i });
    seconds += sec.s ?? 0;
    if (p.kind === "out") {
      if (!Array.isArray(p.pts) || p.pts.length < 2 || p.pts.length > ROUTE_LIMITS.ptsPerPart) return fail(Array.isArray(p.pts) && p.pts.length > ROUTE_LIMITS.ptsPerPart ? "too_many_points" : "bad_points", { part: i });
      const pts = [];
      for (const q of p.pts) {
        if (!Array.isArray(q) || q.length !== 2 || !Number.isFinite(q[0]) || !Number.isFinite(q[1])) return fail("bad_points", { part: i });
        const r = [Math.round(q[0]), Math.round(q[1])];
        if (!inBox(r, box)) return fail("outside_campus", { part: i });
        if (pts.length && pts.at(-1)[0] === r[0] && pts.at(-1)[1] === r[1]) continue;
        pts.push(r);
      }
      if (pts.length < 2) return fail("bad_points", { part: i });
      total += pts.length;
      parts.push({ kind: "out", sec: sec.s, pts });
    } else if (p.kind === "in") {
      if (typeof p.building !== "string" || !ID.test(p.building)) return fail("bad_building", { part: i });
      if (!Array.isArray(p.marks) || !p.marks.length || p.marks.length > ROUTE_LIMITS.marks) return fail("bad_marks", { part: i });
      const marks = [];
      for (const [j, m] of p.marks.entries()) {
        const c = cleanMark(m);
        if (!c) return fail("bad_mark", { part: i, mark: j });
        marks.push(c);
      }
      parts.push({ kind: "in", sec: sec.s, building: p.building, marks });
    } else return fail("bad_part", { part: i });
  }
  if (total > ROUTE_LIMITS.pts) return fail("too_many_points");
  if (seconds > ROUTE_LIMITS.routeSeconds) return fail("bad_seconds");
  return { ok: true, route: { format: ROUTE_FORMAT, campus, purpose: raw.purpose, title: title.s, note: note.s, by: by.s, from: raw.from, to: raw.to, parts } };
}

// ---- a route as a link ---------------------------------------------------------------------------------
// Bytes: version 1, campus, purpose, five strings (title, note, by, from, to), the parts. A point is whole metres,
// the first one as it is and each next one as the step from the one before, zigzag varints. Then base64url, so
// the string goes in a URL's #fragment as it is and never reaches a server unless the person uploads it.

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64_AT = new Map([...B64].map((c, i) => [c, i]));
function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) s += B64[n & 63];
  }
  return s;
}
function fromB64(s) {
  if (s.length % 4 === 1) return null;
  const out = [];
  for (let i = 0; i < s.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < s.length ? B64_AT.get(s[i + k]) : 0));
    if (c.some((x) => x === undefined)) return null;
    const n = (c[0] << 18) | (c[1] << 12) | (c[2] << 6) | c[3];
    out.push((n >> 16) & 255);
    if (i + 2 < s.length) out.push((n >> 8) & 255);
    if (i + 3 < s.length) out.push(n & 255);
  }
  return Uint8Array.from(out);
}
const ENC = new TextEncoder();
const MARK_KINDS = ["entrance", "room", "connector"];

/** A route as a short string for a link. @returns {{ok: true, code: string} | {ok: false, reason: string}} */
export function encodeRoute(route) {
  const c = cleanRoute(route);
  if (!c.ok) return c;
  const r = c.route;
  const b = [];
  const uv = (n) => { while (n > 127) { b.push((n % 128) | 128); n = Math.floor(n / 128); } b.push(n); };
  const sv = (n) => uv(n < 0 ? -2 * n - 1 : 2 * n);
  const str = (s) => { const e = ENC.encode(s); uv(e.length); for (const x of e) b.push(x); };
  b.push(1, CAMPUS_IDS.indexOf(r.campus), PURPOSES.indexOf(r.purpose));
  for (const s of [r.title, r.note, r.by, r.from, r.to]) str(s);
  uv(r.parts.length);
  for (const p of r.parts) {
    b.push(p.kind === "out" ? 0 : 1);
    uv(p.sec === null ? 0 : p.sec + 1);
    if (p.kind === "out") {
      uv(p.pts.length);
      let last = [0, 0];
      for (const q of p.pts) { sv(q[0] - last[0]); sv(q[1] - last[1]); last = q; }
    } else {
      str(p.building);
      uv(p.marks.length);
      for (const m of p.marks) {
        const k = MARK_KINDS.find((x) => m[x] !== undefined);
        b.push(MARK_KINDS.indexOf(k));
        str(m[k]);
        if (k !== "entrance") sv(Number(m.level));
      }
    }
  }
  const code = toB64(b);
  if (code.length > ROUTE_LIMITS.code) return fail("too_long");
  return { ok: true, code };
}

/**
 * Read a route from a link. The string is treated as hostile: every length, number and id is checked, the text
 * is cleaned, and anything wrong gives { ok: false, reason: "bad_link" } (never a throw).
 * @returns {{ok: true, route: object} | {ok: false, reason: string, detail?: string}}
 */
export function decodeRoute(code) {
  try {
    if (typeof code !== "string") return fail("bad_link", { detail: "not_text" });
    const s = code.startsWith("#") ? code.slice(1) : code;
    if (!s || s.length > ROUTE_LIMITS.code || !/^[A-Za-z0-9_-]+$/.test(s)) return fail("bad_link", { detail: "characters" });
    const bytes = fromB64(s);
    if (!bytes) return fail("bad_link", { detail: "characters" });
    let at = 0;
    const DONE = {};
    const u8 = () => { if (at >= bytes.length) throw DONE; return bytes[at++]; };
    const uv = () => {
      let n = 0;
      let mul = 1;
      for (let k = 0; k < 5; k += 1) {
        const x = u8();
        n += (x & 127) * mul;
        if (x < 128) return n;
        mul *= 128;
      }
      throw DONE;
    };
    const sv = () => { const n = uv(); return n % 2 ? -(n + 1) / 2 : n / 2; };
    const dec = new TextDecoder("utf-8", { fatal: true });
    const str = (max) => {
      const n = uv();
      if (n > max || at + n > bytes.length) throw DONE;
      const out = dec.decode(bytes.subarray(at, at + n));
      at += n;
      return out;
    };
    if (u8() !== 1) return fail("bad_link", { detail: "version" });
    const campus = CAMPUS_IDS[u8()];
    const purpose = PURPOSES[u8()];
    if (!campus || !purpose) return fail("bad_link", { detail: "campus_or_purpose" });
    // text is read with room to spare (cleaning can shorten it) and then held to the real limits by cleanRoute
    const title = str(ROUTE_LIMITS.title * 4 + 16);
    const note = str(ROUTE_LIMITS.note * 4 + 16);
    const by = str(ROUTE_LIMITS.by * 4 + 16);
    const from = str(40);
    const to = str(40);
    const n = uv();
    if (n < 1 || n > ROUTE_LIMITS.parts) return fail("bad_link", { detail: "parts" });
    const parts = [];
    let points = 0;
    for (let i = 0; i < n; i += 1) {
      const kind = u8();
      const s1 = uv();
      if (s1 > ROUTE_LIMITS.partSeconds + 1) return fail("bad_link", { detail: "seconds" });
      const sec = s1 === 0 ? null : s1 - 1;
      if (kind === 0) {
        const k = uv();
        points += k;
        if (k < 2 || k > ROUTE_LIMITS.ptsPerPart || points > ROUTE_LIMITS.pts) return fail("bad_link", { detail: "points" });
        const pts = [];
        let last = [0, 0];
        for (let j = 0; j < k; j += 1) { last = [last[0] + sv(), last[1] + sv()]; pts.push(last); }
        parts.push({ kind: "out", sec, pts });
      } else if (kind === 1) {
        const building = str(60);
        const k = uv();
        if (k < 1 || k > ROUTE_LIMITS.marks) return fail("bad_link", { detail: "marks" });
        const marks = [];
        for (let j = 0; j < k; j += 1) {
          const t = MARK_KINDS[u8()];
          if (!t) return fail("bad_link", { detail: "mark" });
          const id = str(60);
          marks.push(t === "entrance" ? { entrance: id } : { [t]: id, level: String(sv()) });
        }
        parts.push({ kind: "in", sec, building, marks });
      } else return fail("bad_link", { detail: "part" });
    }
    if (at !== bytes.length) return fail("bad_link", { detail: "trailing" });
    const c = cleanRoute({ format: ROUTE_FORMAT, campus, purpose, title, note, by, from, to, parts });
    return c.ok ? c : fail("bad_link", { detail: c.reason });
  } catch {
    return fail("bad_link", { detail: "cut_short" });
  }
}

// ---- inside a building: marks and the way between them ------------------------------------------------------

/** A mark looked up in the indoor data: what it is, which level, where, and its label. */
export function resolveMark(indoor, building, mark) {
  const B = indoor?.building(building);
  if (!B) return fail(indoor ? "no_such_building" : "no_indoor_data");
  const m = cleanMark(mark);
  if (!m) return fail("bad_mark");
  const levelLabel = (k) => B.levels.get(k)?.label ?? k;
  if (m.entrance) {
    const e = B.entrances.find((x) => x.id === m.entrance);
    if (!e || !B.levels.has(e.level)) return fail("no_such_entrance");
    return { ok: true, kind: "entrance", id: e.id, level: e.level, levelLabel: levelLabel(e.level), at: e.at, label: e.name ?? e.id, entrance: e, mark: m };
  }
  if (m.room) {
    const r = indoor.rooms(B, m.level).find((x) => x.id === m.room);
    if (!r) return fail("no_such_room");
    return { ok: true, kind: "room", id: r.id, level: m.level, levelLabel: levelLabel(m.level), at: r.at, label: roomLabel(r), room: r, mark: m };
  }
  const c = B.connectors.find((x) => x.id === m.connector);
  if (!c) return fail("no_such_connector");
  if (!c.levels.includes(m.level) || !B.levels.has(m.level)) return fail("connector_not_on_level");
  const shaft = c.room ? indoor.rooms(B, m.level).find((x) => x.id === c.room) : null;
  return { ok: true, kind: "connector", id: c.id, level: m.level, levelLabel: levelLabel(m.level), at: shaft?.at ?? c.at ?? null, label: c.kind === "elevator" ? "the elevator" : "the stairs", connector: c, mark: m };
}

const shaftOn = (indoor, B, c, level) => (c.room ? indoor.rooms(B, level).find((x) => x.id === c.room) ?? null : null);

/**
 * The way from one resolved mark to the next, on the indoor plan.
 * @returns {{ok: true, metres, floors, stairs, segments, steps} | {ok: false, reason, detail?, steps?}}
 *   reason: "connector_not_on_level" (the stair or lift does not stop on the floor the walker was on),
 *   "connector_not_drawn" (the plan has the stair or lift only as a point: tap the next room instead), or
 *   "cannot_join" with detail = indoor.routeInside's reason ("no-way-found", "between-floors-not-mapped", ...)
 */
export function joinMarks(indoor, building, a, b) {
  const B = indoor?.building(building);
  if (!B) return fail(indoor ? "no_such_building" : "no_indoor_data");
  const fromLevel = a.level;
  const ride = (r) => {
    // the stair or lift itself, from the floor the walker was on to the floor they tapped
    const up = Number(b.level) > Number(fromLevel);
    const values = { kind: b.connector.kind, connector: b.id, from: B.levels.get(fromLevel)?.label ?? fromLevel, to: b.levelLabel, up };
    return {
      ...r,
      floors: r.floors + Math.abs(Number(b.level) - Number(fromLevel)),
      stairs: r.stairs || (b.connector.kind === "stairs" && b.level !== fromLevel),
      steps: b.level === fromLevel ? r.steps : [...r.steps, { key: "take", values, text: stepText("take", values) }],
    };
  };
  if (b.kind === "connector" && !b.connector.levels.includes(fromLevel)) return fail("connector_not_on_level");
  // the same stair or lift ridden on to another floor, or the same place tapped twice
  if (a.kind === b.kind && a.id === b.id && (a.kind !== "room" || a.level === b.level)) {
    const still = { ok: true, metres: 0, floors: 0, stairs: false, segments: [], steps: [] };
    return b.kind === "connector" ? ride(still) : still;
  }
  const from = a.kind === "entrance" ? a.id : a.kind === "room" ? a.room : shaftOn(indoor, B, a.connector, a.level);
  const to = b.kind === "entrance" ? { entrance: b.id } : b.kind === "room" ? b.room : shaftOn(indoor, B, b.connector, fromLevel);
  if (!from || !to) return fail("connector_not_drawn");
  const r = indoor.routeInside(B, { from, to });
  if (!r.ok) return fail("cannot_join", { detail: r.reason, steps: (r.steps ?? []).map((s) => s.text) });
  let floors = 0;
  for (let i = 1; i < r.segments.length; i += 1) floors += Math.abs(Number(r.segments[i].level) - Number(r.segments[i - 1].level));
  const stairs = r.steps.some((s) => (s.key === "take" && s.values.kind === "stairs") || (s.key === "walk" && s.values.fewSteps));
  const out = { ok: true, metres: r.metres, floors, stairs, segments: r.segments, steps: r.steps };
  return b.kind === "connector" ? ride(out) : out;
}

function deriveIndoor(indoor, part) {
  const B = indoor?.building(part.building);
  if (!B) return fail(indoor ? "no_such_building" : "no_indoor_data");
  const marks = [];
  for (const [j, m] of part.marks.entries()) {
    const r = resolveMark(indoor, B.id, m);
    if (!r.ok) return { ...r, mark: j };
    marks.push(r);
  }
  const legs = [];
  for (let j = 1; j < marks.length; j += 1) {
    const leg = joinMarks(indoor, B.id, marks[j - 1], marks[j]);
    if (!leg.ok) return { ...leg, mark: j };
    legs.push(leg);
  }
  const strip = ({ entrance, room, connector, mark, ...rest }) => rest;
  return {
    ok: true,
    part: {
      kind: "in", building: B.id, name: B.name, sec: part.sec,
      metres: Math.round(legs.reduce((s, l) => s + l.metres, 0)),
      floors: legs.reduce((s, l) => s + l.floors, 0),
      stairs: legs.some((l) => l.stairs),
      marks: marks.map(strip),
      legs: legs.map(({ ok, ...l }) => l),
      sources: [...new Set(B.sources.map((s) => s.credit))],
    },
  };
}

// ---- outdoors -------------------------------------------------------------------------------------------------

function toLine(p, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2));
    best = Math.min(best, dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  }
  return best;
}

/**
 * Does a line walked outdoors use a mapped flight of steps? true when it runs along one (both ends within 4 m),
 * null when it only passes close to one (it may have used it), false when it never comes near one.
 */
export function outdoorStairs(pts, base) {
  const net = base?.net;
  if (!net?.kinds || net.kinds.steps === undefined) return null;
  let maybe = false;
  for (const e of net.edges) {
    if (e[3] !== net.kinds.steps) continue;
    const line = e[4];
    const a = toLine(line[0], pts);
    const b = toLine(line.at(-1), pts);
    if (a <= 4 && b <= 4) return true;
    if (a <= 4 || b <= 4) maybe = true;
  }
  return maybe ? null : false;
}

/** Douglas-Peucker, with the tolerance raised until the line has at most `cap` points. */
export function thinLine(pts, tol = ROUTE_LIMITS.thin, cap = ROUTE_LIMITS.ptsPerPart) {
  const dp = (list, t) => {
    if (list.length < 3) return list;
    const keep = new Uint8Array(list.length);
    keep[0] = 1;
    keep[list.length - 1] = 1;
    const stack = [[0, list.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      let far = -1;
      let at = -1;
      for (let k = i + 1; k < j; k += 1) {
        const d = toLine(list[k], [list[i], list[j]]);
        if (d > far) { far = d; at = k; }
      }
      if (far > t) { keep[at] = 1; stack.push([i, at], [at, j]); }
    }
    return list.filter((_, k) => keep[k]);
  };
  let out = dp(pts, tol);
  let t = tol;
  while (out.length > cap) { t *= 1.5; out = dp(pts, t); }
  return out;
}

// ---- derive -----------------------------------------------------------------------------------------------------

const placeNear = (lib, id, p) => {
  const place = lib.get(id);
  if (!place) return Infinity;
  let d = Math.min(place.at ? dist(place.at, p) : Infinity, place.pin ? dist(place.pin, p) : Infinity);
  for (const ring of place.rings ?? []) d = Math.min(d, toLine(p, [...ring, ring[0]]));
  return d;
};

/**
 * Everything about a route that is worked out, never typed in.
 * @param {object} route  a route (cleaned again here)
 * @param {object} [ctx]
 * @param {object} [ctx.indoor]  createIndoor(...) for the campus: needed when the route has a part inside
 * @param {object} [ctx.lib]     buildUTSG(...) for the campus: labels, landmarks for outdoor legs, and the check that
 *                               the route really starts and ends at the places it names
 * @param {object} [ctx.base]    the campus's OSM base: whether an outdoor line uses mapped steps
 * @param {(id: string) => string|null} [ctx.names]  a label for a place id the lib does not have
 * @returns {{ok: true, route, metres, seconds, minutes, floors, stairs, stepFree, start, end, parts} | {ok: false, reason, part?, mark?, detail?}}
 *   seconds: as walked (every part timed), else null. minutes: the estimate at a slow pace (graph.js).
 *   stairs / stepFree: true, false, or null when not known (a line walked outdoors near a mapped flight of steps).
 *   start / end: { place, label, inside: { building, name, kind, label, level, levelLabel } | null }
 *   parts[i]: outdoors { kind: "out", metres, sec, pts, stairs, legs (directions.js describeRoute, with a lib) }
 *             indoors  { kind: "in", building, name, metres, sec, floors, stairs, marks: [{ kind, id, level, levelLabel, at, label }],
 *                        legs: [{ metres, floors, stairs, segments, steps }] (legs[j] goes from marks[j] to marks[j + 1]), sources }
 */
export function deriveRoute(input, { indoor = null, lib = null, base = null, names = null } = {}) {
  const c = cleanRoute(input);
  if (!c.ok) return c;
  const route = c.route;
  const parts = [];
  for (const [i, part] of route.parts.entries()) {
    if (part.kind === "out") {
      const legs = lib ? describeRoute(part.pts, lib, { from: i === 0 ? route.from : null, to: i === route.parts.length - 1 ? route.to : null }) : null;
      parts.push({ kind: "out", metres: Math.round(lengthOf(part.pts)), sec: part.sec, pts: part.pts, stairs: base ? outdoorStairs(part.pts, base) : null, legs });
    } else {
      const r = deriveIndoor(indoor, part);
      if (!r.ok) return { ...r, part: i };
      parts.push(r.part);
    }
  }
  // the ends must be where the route says they are
  const endOf = (which) => {
    const part = which === "start" ? parts[0] : parts.at(-1);
    const id = which === "start" ? route.from : route.to;
    if (part.kind === "in") {
      const m = which === "start" ? part.marks[0] : part.marks.at(-1);
      if (lib) {
        const host = lib.byOsm?.get(part.building);
        const place = lib.get(id);
        const ok = (host && (host.id === id || place?.host === host.id || place?.within === host.id)) || (place && m.at && placeNear(lib, id, m.at) <= ROUTE_LIMITS.endMax);
        if (!ok) return fail(`${which}_not_here`);
      }
      return { ok: true, inside: { building: part.building, name: part.name, kind: m.kind, id: m.id, label: m.label, level: m.level, levelLabel: m.levelLabel } };
    }
    if (lib) {
      const p = which === "start" ? part.pts[0] : part.pts.at(-1);
      if (!lib.get(id) && !names?.(id)) return fail(`unknown_${which === "start" ? "from" : "to"}`);
      if (lib.get(id) && placeNear(lib, id, p) > ROUTE_LIMITS.endMax) return fail(`${which}_far`);
    }
    return { ok: true, inside: null };
  };
  const s = endOf("start");
  if (!s.ok) return s;
  const e = endOf("end");
  if (!e.ok) return e;
  const label = (id) => lib?.get(id)?.title ?? names?.(id) ?? null;
  const metres = parts.reduce((x, p) => x + p.metres, 0);
  const timed = parts.every((p) => p.sec !== null);
  let seconds = timed ? parts.reduce((x, p) => x + p.sec, 0) : null;
  if (seconds !== null && (seconds === 0 || metres / seconds > 3.2)) seconds = null; // faster than anyone walks: not a walk
  const floors = parts.reduce((x, p) => x + (p.floors ?? 0), 0);
  const known = parts.map((p) => p.stairs);
  const stairs = known.some((x) => x === true) ? true : known.some((x) => x === null) ? null : false;
  return {
    ok: true,
    route,
    metres,
    seconds,
    minutes: walkMinutes(metres),
    floors,
    stairs,
    stepFree: stairs === null ? null : !stairs,
    start: { place: route.from, label: label(route.from), inside: s.inside },
    end: { place: route.to, label: label(route.to), inside: e.inside },
    parts,
  };
}

// ---- ends: the named places and doors a recording may start or end at ---------------------------------------------

/**
 * Named places near a point, for the person to confirm as a route's start or end (a route never starts or ends at a
 * raw location). Doors of buildings with an inside map come as their own choices.
 * @returns {Array<{place: string, door: string|null, label: string, kind: string, at: number[], metres: number}>} nearest first
 */
export function nearbyEnds(at, { lib, indoor = null, n = 6, max = 120 } = {}) {
  if (!lib || !Array.isArray(at)) return [];
  const out = [];
  for (const p of lib.list()) {
    if (!["building", "poi", "mark", "transit", "spot", "service"].includes(p.kind) || !p.at) continue;
    let d = Math.min(dist(at, p.at), p.pin ? dist(at, p.pin) : Infinity);
    for (const ring of p.rings ?? []) d = Math.min(d, toLine(at, [...ring, ring[0]]));
    if (d <= max) out.push({ place: p.id, door: null, label: p.title, kind: p.kind, at: p.at, metres: Math.round(d) });
  }
  if (indoor) {
    for (const B of indoor.buildings()) {
      const host = lib.byOsm?.get(B.id);
      if (!host || host.kind !== "building") continue;
      for (const e of indoor.entrances(B)) {
        const d = dist(at, e.at);
        if (d <= max) out.push({ place: host.id, door: e.id, label: `${host.title}: ${e.name ?? e.id}`, kind: "door", at: e.at, metres: Math.round(d) });
      }
    }
  }
  return out.sort((a, b) => a.metres - b.metres || a.label.localeCompare(b.label)).slice(0, n);
}

// ---- recording ---------------------------------------------------------------------------------------------------

/**
 * Recording a walk, as pure logic: the page passes in each location fix and each tap. A recording lives only here,
 * in the page's memory, until the person stops it and chooses to share.
 *
 *   const rec = createRecorder({ campus: "utsg", indoor });
 *   rec.start({ t, building? })                       → { ok }  (with building: the walk begins inside it)
 *   rec.fix({ lat, lon, accuracy, t })                 → { ok: true, kept: boolean, why?: "accuracy" | "jump" | "outside" | "indoors" | "same" }
 *        (or { x, y, accuracy, t } in page metres)
 *   rec.goInside(building, t)                          → { ok } | { ok: false, reason }
 *   rec.goOutside(t)                                   → { ok } | { ok: false, reason }
 *   rec.mark({ entrance } | { room, level } | { room: "314" } | { connector, level }, t)
 *        → { ok: true, mark: resolved, leg: joinMarks result | null } | { ok: false, reason, detail?, steps? }
 *   rec.undo()                                         → { ok, undone: "mark" | "inside" | "outside" | null }
 *   rec.state()                                        → { recording, mode, building, parts, points, marks, metres, seconds }
 *   rec.line()                                         → the outdoor points kept so far, for drawing
 *   rec.stop({ from, to, title, purpose, note, by, t }, { lib, indoor?, base? })
 *        → { ok: true, route, derived } | { ok: false, reason }
 *        from / to: the place ids the person confirmed (nearbyEnds). Raw points within ROUTE_LIMITS.privacyMetres of
 *        where the walk began and ended are dropped, and the line starts and ends at the confirmed places instead.
 */
export function createRecorder({ campus, indoor = null } = {}) {
  if (!CAMPUSES[campus]) throw new Error("createRecorder needs a campus id");
  const box = BOXES[campus];
  let parts = [];
  let history = [];
  let recording = false;
  let startT = 0;
  const cur = () => parts.at(-1);
  const newOut = (t) => ({ kind: "out", t0: t, t1: t, raw: [] });
  const newIn = (building, t) => ({ kind: "in", t0: t, t1: t, building, marks: [], legs: [] });

  function start({ t = 0, building = null } = {}) {
    parts = [];
    history = [];
    startT = t;
    if (building) {
      if (!indoor?.building(building)) return fail(indoor ? "no_such_building" : "no_indoor_data");
      parts.push(newIn(indoor.building(building).id, t));
    } else parts.push(newOut(t));
    recording = true;
    return { ok: true };
  }
  function fix({ lat, lon, x, y, accuracy = null, t = 0 } = {}) {
    if (!recording) return fail("not_recording");
    const p = Number.isFinite(x) && Number.isFinite(y) ? [x, y] : Number.isFinite(lat) && Number.isFinite(lon) ? latLngToPage(lat, lon) : null;
    if (!p) return fail("bad_fix");
    const part = cur();
    if (part.kind !== "out") return { ok: true, kept: false, why: "indoors" };
    if (Number.isFinite(accuracy) && accuracy > ROUTE_LIMITS.accuracy) return { ok: true, kept: false, why: "accuracy" };
    if (!inBox(p, box)) return { ok: true, kept: false, why: "outside" };
    const last = part.raw.at(-1);
    if (last) {
      const d = dist(last.p, p);
      const dt = t - last.t;
      if (d < 2) { part.t1 = Math.max(part.t1, t); return { ok: true, kept: false, why: "same" }; }
      if ((dt <= 0 || d / dt > ROUTE_LIMITS.jumpSpeed) && d > (Number.isFinite(accuracy) ? accuracy : 0) + 10) return { ok: true, kept: false, why: "jump" };
    }
    part.raw.push({ p, t });
    part.t1 = Math.max(part.t1, t);
    return { ok: true, kept: true };
  }
  function goInside(building, t = 0) {
    if (!recording) return fail("not_recording");
    const B = indoor?.building(building);
    if (!B) return fail(indoor ? "no_such_building" : "no_indoor_data");
    if (cur().kind === "in" && cur().building === B.id) return fail("already_inside");
    cur().t1 = Math.max(cur().t1, t);
    parts.push(newIn(B.id, t));
    history.push({ type: "inside" });
    return { ok: true };
  }
  function goOutside(t = 0) {
    if (!recording) return fail("not_recording");
    if (cur().kind === "out") return fail("already_outside");
    cur().t1 = Math.max(cur().t1, t);
    parts.push(newOut(t));
    history.push({ type: "outside" });
    return { ok: true };
  }
  function mark(m, t = 0) {
    if (!recording) return fail("not_recording");
    const part = cur();
    if (part.kind !== "in") return fail("not_inside");
    if (part.marks.length >= ROUTE_LIMITS.marks) return fail("too_many_marks");
    let want = m;
    // a room number as typed ("314", "UC 314"): looked up on the plan
    if (m && typeof m.room === "string" && m.level === undefined) {
      const hit = indoor.findRoom(part.building, m.room);
      if (!hit) return fail("no_such_room");
      want = { room: hit.room.id, level: hit.level };
    }
    const r = resolveMark(indoor, part.building, want);
    if (!r.ok) return r;
    let leg = null;
    const prev = part.marks.at(-1);
    if (prev) {
      leg = joinMarks(indoor, part.building, prev, r);
      if (!leg.ok) return leg;
    }
    part.marks.push(r);
    part.legs.push(leg);
    part.t1 = Math.max(part.t1, t);
    history.push({ type: "mark" });
    return { ok: true, mark: r, leg };
  }
  function undo() {
    const h = history.pop();
    if (!h) return { ok: true, undone: null };
    if (h.type === "mark") { cur().marks.pop(); cur().legs.pop(); }
    else parts.pop(); // the part begun by going in or out, with whatever it gathered since
    return { ok: true, undone: h.type };
  }
  const metresSoFar = () => parts.reduce((s, p) => s + (p.kind === "out" ? lengthOf(p.raw.map((r) => r.p)) : p.legs.reduce((x, l) => x + (l?.metres ?? 0), 0)), 0);
  function state() {
    const part = cur();
    return {
      recording,
      mode: part?.kind ?? null,
      building: part?.kind === "in" ? part.building : null,
      parts: parts.length,
      points: parts.reduce((s, p) => s + (p.kind === "out" ? p.raw.length : 0), 0),
      marks: part?.kind === "in" ? part.marks.map(({ kind, id, level, levelLabel, label }) => ({ kind, id, level, levelLabel, label })) : [],
      metres: Math.round(metresSoFar()),
      seconds: parts.length ? Math.round(Math.max(...parts.map((p) => p.t1)) - startT) : 0,
    };
  }
  const line = () => (cur()?.kind === "out" ? cur().raw.map((r) => r.p) : []);

  function stop({ from, to, title, purpose, note = "", by = "", t = null } = {}, { lib = null, base = null, indoor: ind = indoor } = {}) {
    if (!recording) return fail("not_recording");
    if (!lib) return fail("no_lib");
    if (t !== null) cur().t1 = Math.max(cur().t1, t);
    // keep only parts that hold something; an indoor part needs at least one mark
    const kept = parts.filter((p) => (p.kind === "out" ? p.raw.length > 0 : p.marks.length > 0));
    if (!kept.length) return fail("too_short");
    const fromPlace = lib.get(from);
    const toPlace = lib.get(to);
    if (!fromPlace || !placeOk(campus, from)) return fail("bad_from");
    if (!toPlace || !placeOk(campus, to)) return fail("bad_to");
    const out = [];
    for (const [i, p] of kept.entries()) {
      const sec = Math.max(0, Math.min(ROUTE_LIMITS.partSeconds, Math.round(p.t1 - p.t0)));
      if (p.kind === "in") {
        out.push({ kind: "in", sec, building: p.building, marks: p.marks.map((m) => m.mark) });
        continue;
      }
      let pts = p.raw.map((r) => r.p);
      const first = i === 0;
      const last = i === kept.length - 1;
      if (first) {
        // never the raw place a walk began: drop what is near it and begin at the place the person confirmed
        const a = pts[0];
        if (placeNear(lib, from, a) > ROUTE_LIMITS.endMax) return fail("start_far");
        pts = pts.filter((q) => dist(q, a) > ROUTE_LIMITS.privacyMetres);
        pts.unshift(fromPlace.at);
      } else {
        const prev = kept[i - 1];
        const door = prev.kind === "in" ? prev.marks.at(-1) : null;
        if (door?.kind === "entrance") pts.unshift(door.at);
      }
      if (last) {
        const z = p.raw.at(-1).p;
        if (placeNear(lib, to, z) > ROUTE_LIMITS.endMax) return fail("end_far");
        pts = pts.filter((q, k) => k === 0 || dist(q, z) > ROUTE_LIMITS.privacyMetres);
        pts.push(toPlace.at);
      } else {
        const next = kept[i + 1];
        const door = next.kind === "in" ? next.marks[0] : null;
        if (door?.kind === "entrance") pts.push(door.at);
      }
      pts = thinLine(pts.map((q) => [Math.round(q[0]), Math.round(q[1])]).filter((q, k, all) => k === 0 || q[0] !== all[k - 1][0] || q[1] !== all[k - 1][1]));
      if (pts.length < 2) continue; // nothing left once the ends are hidden: the next check says it is too short
      out.push({ kind: "out", sec, pts });
    }
    if (!out.length) return fail("too_short");
    const c = cleanRoute({ format: ROUTE_FORMAT, campus, purpose, title, note, by, from, to, parts: out });
    if (!c.ok) return c;
    const derived = deriveRoute(c.route, { indoor: ind, lib, base });
    if (!derived.ok) return derived;
    if (derived.metres < ROUTE_LIMITS.minMetres) return fail("too_short");
    recording = false;
    return { ok: true, route: c.route, derived };
  }
  return { start, fix, goInside, goOutside, mark, undo, state, line, stop };
}

// ---- following -----------------------------------------------------------------------------------------------------

/**
 * Following a route, as pure logic. Outdoors the page passes location fixes; indoors (no positioning) the walker taps
 * "next" at each mark.
 *
 *   const f = createFollower(deriveRoute(route, ctx));
 *   f.fix([x, y], accuracy?) → state     f.next() → state     f.back() → state     f.state() → state
 *
 * state: { part, kind: "out" | "in", leg, legs, mark, marks, done, left, total, off, offLine, arrived, step }
 *   part      index into derived.parts; leg: outdoors, which of the part's legs (directions.js); indoors, which join
 *             between marks (from marks[leg] to marks[leg + 1]); mark: indoors, the mark last reached
 *   done / left / total: metres along the whole route
 *   off       metres from the line at the last outdoor fix (null indoors); offLine: true after two fixes in a row
 *             clearly off it (more than ROUTE_LIMITS.offLine, or 1.5 times the fix's accuracy if that is larger)
 *   step      what to do next: outdoors the current leg ({ turn, dir, metres, passes }) when the route was derived
 *             with a lib; indoors the steps of the current join ([{ key, values, text }]) and the next mark
 */
export function createFollower(derived, { offMetres = ROUTE_LIMITS.offLine, arriveMetres = 15 } = {}) {
  if (!derived?.ok) return null;
  const P = derived.parts;
  const total = derived.metres;
  const before = P.map((_, i) => P.slice(0, i).reduce((s, p) => s + p.metres, 0));
  let part = 0;
  let mark = 0;
  let along = 0;
  let off = null;
  let offRun = 0;
  let arrived = false;
  const legStarts = (p) => {
    const lens = p.kind === "out" ? (p.legs ?? []).filter((l) => l.turn !== "arrive").map((l) => l.metres) : p.legs.map((l) => l.metres);
    const at = [];
    let s = 0;
    for (const m of lens) { at.push(s); s += m; }
    return at;
  };
  function enter(i) {
    part = i;
    mark = 0;
    along = 0;
    off = null;
    offRun = 0;
  }
  function state() {
    const p = P[part];
    let leg = 0;
    let legs = 0;
    let step = null;
    if (p.kind === "out") {
      const starts = legStarts(p);
      legs = starts.length;
      for (let k = 0; k < starts.length; k += 1) if (along >= starts[k]) leg = k;
      step = p.legs ? p.legs.filter((l) => l.turn !== "arrive")[leg] ?? null : null;
    } else {
      legs = p.legs.length;
      leg = Math.min(mark, Math.max(0, legs - 1));
      step = { steps: mark < legs ? p.legs[mark].steps : [], next: p.marks[mark + 1] ?? null };
    }
    const done = arrived ? total : Math.min(total, Math.round(before[part] + along));
    return { part, kind: p.kind, leg, legs, mark: p.kind === "in" ? mark : null, marks: p.kind === "in" ? p.marks.length : null, done, left: Math.max(0, total - done), total, off, offLine: offRun >= 2, arrived, step };
  }
  function advance() {
    if (part + 1 < P.length) enter(part + 1);
    else arrived = true;
  }
  function fix(at, accuracy = null) {
    if (arrived || !Array.isArray(at)) return state();
    let p = P[part];
    if (p.kind === "in") {
      // no positioning inside; a fix near the start of the next outdoor part means the walker has come out
      const nx = P[part + 1];
      if (nx?.kind !== "out") return state();
      const pr = progress(nx.pts, at);
      if (!pr || pr.off > offMetres || pr.done > Math.max(30, nx.metres / 2)) return state();
      enter(part + 1);
      p = P[part];
    }
    const pr = progress(p.pts, at);
    if (!pr) return state();
    off = pr.off;
    const limit = Math.max(offMetres, Number.isFinite(accuracy) ? accuracy * 1.5 : 0);
    offRun = pr.off > limit ? offRun + 1 : 0;
    if (pr.off <= limit) along = Math.min(p.metres, pr.done);
    if (pr.off <= limit && pr.left <= arriveMetres) {
      along = p.metres;
      advance();
    }
    return state();
  }
  function next() {
    if (arrived) return state();
    const p = P[part];
    if (p.kind === "in" && mark + 1 < p.marks.length) {
      mark += 1;
      along = p.legs.slice(0, mark).reduce((s, l) => s + l.metres, 0);
      if (mark + 1 >= p.marks.length && part + 1 >= P.length) arrived = true;
      return state();
    }
    along = p.metres;
    advance();
    return state();
  }
  function back() {
    arrived = false;
    const p = P[part];
    if (p.kind === "in" && mark > 0) {
      mark -= 1;
      along = p.legs.slice(0, mark).reduce((s, l) => s + l.metres, 0);
    } else if (part > 0) {
      enter(part - 1);
      const q = P[part];
      if (q.kind === "in") { mark = q.marks.length - 1; along = q.metres; }
    }
    return state();
  }
  return { fix, next, back, state };
}
