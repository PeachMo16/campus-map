// Indoor maps: rooms, floors and the way from a building's door to a room's door.
// Pure: no DOM, no network. Used by the campus page (ui/seeya-campus/indoor-view.js) and the tests.
//
//   const indoor = createIndoor([INDOOR_UTM, INDOOR_UTSG, handWrittenJson, ...]);
//   indoor.has("w762688681")                       → true
//   indoor.rooms("w762688681", "0")                → [{ id, ref, name, kind, pts, at, ... }]
//   indoor.findRoom("w762688681", "dh 1070")        → { building, level, room } | null
//   indoor.routeInside("w762688681", { to: "DH1070" }) → { ok, metres, segments, steps, ... }
//
// Positions are page metres: x east, y south of 43.6608, -79.3940 (scripts/build-seeya-campus-base.py).
//
// Two kinds of data go in:
//  1. What scripts/build-seeya-campus-indoor.py writes from OpenStreetMap (ui/seeya-campus/indoor-<area>.js).
//  2. Hand-written buildings, one JSON file each: fixtures/indoor/<campus>-<building code>.json.
//     The builder copies files for its area into the module's `traced` list; tests and tools may pass
//     a parsed file directly. The format, so anyone can add a building from a floor plan or a wall
//     directory without writing code:
//
//     {
//       "format": "seeya-indoor/1",
//       "campus": "utm",                       // utsg | utsc | utm
//       "building": { "id": "w762688681",      // the OSM id the base map uses, so it joins that building;
//                     "name": "Deerfield Hall", //   any other id makes a building of its own
//                     "code": "DH" },
//       "source": { "name": "Wall directory, photographed by a student",   // shown on the map, required
//                   "date": "2026-12-07", "url": "...", "licence": "...", "attribution": "..." },
//       "frame": "local",                      // "page": coordinates are already page metres
//                                              // "local": any flat frame (metres, pixels of a photo, ...)
//       "yUp": false,                          // local frame only: true when y grows upwards (maths axes);
//                                              //   leave false for image pixels
//       "anchors": [                           // local frame only: two points whose real place is known,
//         { "local": [0, 60],  "page": [1000, -1000] },        //   such as two entrances; each gives
//         { "local": [300, 60], "latlon": [43.6611, -79.3928] } //   "page" metres or "latlon"
//       ],                                     // rotation, scale and shift all follow from these two
//       "outline": [[x, y], ...],              // the building's footprint (optional when joining an OSM building)
//       "levels": {
//         "0": {                               // key: level, 0 = ground, as in OSM
//           "label": "1",                      // the floor number people use (optional)
//           "name": "First floor",             // optional
//           "outline": [[x, y], ...],          // this floor's footprint, when it differs (optional)
//           "rooms": [ { "ref": "EX101", "name": "Seminar room", "kind": "room", "pts": [[x, y], ...],
//                        "door": [x, y],        // kind: room | stairs | elevator | toilet | corridor | area
//                        "also": ["EX101A"],    // other numbers the same room goes by (optional)
//                        "use": "closed",       // "closed": a block the plan does not cover; never named in steps
//                        "through": true,       // a room the plan shows people walking through to reach others
//                                              //   (a vestibule, a common room): routes may cross it and say so
//                        "enclosed": true } ],  // stairs only: a closed stairwell, not a flight one walks over
//                                              //   (a stair block joining no two floors is otherwise a passage
//                                              //   on its own floor: "a few steps", avoided with avoidStairs)
//           "corridors": [ [[x, y], [x, y]] ], // centre lines of corridors (optional)
//           "doors": [ { "at": [x, y] } ]      // doors on room walls (optional; or "door" on a room)
//         }
//       },
//       "entrances": [ { "id": "west", "at": [x, y], "level": "0", "kind": "main", "name": "West door" } ],
//       "connectors": [ { "id": "s1", "kind": "stairs", "levels": ["0", "1"], "room": "EX-S1" } ]
//     }                                        //   or "at": [x, y] for a lift shaft drawn as a point
//
//     A level present in a hand-written file replaces the same level from OSM for that building;
//     every level keeps its own source, and the map says it.
//
// How the way is found. A floor's walkable space is its outline minus its rooms, plus any mapped
// corridor or hall polygons and corridor lines. It is laid on a 0.4 m grid; a cell is walkable when it
// is at least 0.3 m from every wall, so the thin slivers between two rooms traced side by side (that
// is wall) are not taken for passages. Cells inside mapped corridors and halls cost less than unmapped
// space, so routes keep to the corridors when they are mapped and still find a way when they are not.
// Dijkstra over the grid, from the room's door outwards; the grid path is then pulled straight where
// the line of sight stays walkable. A room's door is the mapped door when there is one, otherwise the
// point of its outline nearest to where the route reaches it. Between floors the route goes through a
// mapped stair or lift that joins them; with none mapped it stops at the nearest one and says so.

export const LAT0 = 43.6608;
export const LON0 = -79.394;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 111320;
const KY = 110574;
export const CELL = 0.4; // metres per grid cell
export const CLEAR = 0.3; // metres a walking line keeps from walls
const THROUGH = 25; // metres added for each room a way in has to cross: used only when nothing better exists

const SOLID = new Set(["room", "stairs", "elevator", "toilet"]);
const OPEN = new Set(["corridor", "area"]);
// entrance=* values that are not a way in for the public
const NOT_IN = new Set(["emergency", "exit", "service", "garage", "loading_dock", "no", "private"]);
const OSM_SOURCE = {
  kind: "osm",
  credit: "Mapped by OpenStreetMap volunteers",
  attribution: "© OpenStreetMap contributors",
  licence: "ODbL 1.0",
  url: "https://www.openstreetmap.org/copyright",
};

export const latLngToPage = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
export const pageToLatLng = ([x, y]) => [LAT0 - y / KY, LON0 + x / KX];

// ---- geometry -----------------------------------------------------------------------------

const hyp = (dx, dy) => Math.sqrt(dx * dx + dy * dy);
const dist = (a, b) => hyp(a[0] - b[0], a[1] - b[1]);

export function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[j];
    if (y1 > p[1] !== y2 > p[1] && p[0] < ((x2 - x1) * (p[1] - y1)) / (y2 - y1) + x1) c = !c;
  }
  return c;
}

function closestOnSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const n = dx * dx + dy * dy;
  const t = n === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n));
  return [a[0] + t * dx, a[1] + t * dy];
}

export function closestOnRing(p, poly) {
  let best = null;
  let bd = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const q = closestOnSeg(p, poly[j], poly[i]);
    const d = dist(p, q);
    if (d < bd) { bd = d; best = q; }
  }
  return { at: best, d: bd };
}

function areaOf(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return Math.abs(s) / 2;
}

function boxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}

function centroidOf(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

// A point well inside the polygon for its label: the sample farthest from every edge.
function labelPoint(poly) {
  const [x0, y0, x1, y1] = boxOf(poly);
  let best = centroidOf(poly);
  let bd = inside(best, poly) ? closestOnRing(best, poly).d : -1;
  const n = 14;
  for (let i = 0; i <= n; i += 1) {
    for (let j = 0; j <= n; j += 1) {
      const p = [x0 + ((x1 - x0) * (i + 0.5)) / (n + 1), y0 + ((y1 - y0) * (j + 0.5)) / (n + 1)];
      if (!inside(p, poly)) continue;
      const d = closestOnRing(p, poly).d;
      if (d > bd + 1e-9) { bd = d; best = p; }
    }
  }
  return [Math.round(best[0] * 10) / 10, Math.round(best[1] * 10) / 10];
}

const ring = (pts) => (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1] ? pts.slice(0, -1) : pts);
const lengthOf = (pts) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : 0), 0);

// ---- hand-written files ---------------------------------------------------------------------

// The similarity (turn, scale, shift) that takes the two local anchors onto their real places.
export function anchorTransform(anchors, yUp = false) {
  if (!Array.isArray(anchors) || anchors.length !== 2) throw new Error("a local frame needs exactly two anchors");
  const real = (a) => {
    if (Array.isArray(a.page)) return a.page;
    if (Array.isArray(a.latlon)) return latLngToPage(a.latlon[0], a.latlon[1]);
    throw new Error("an anchor needs page or latlon");
  };
  const loc = (p) => [p[0], yUp ? -p[1] : p[1]];
  const a1 = loc(anchors[0].local);
  const a2 = loc(anchors[1].local);
  const b1 = real(anchors[0]);
  const b2 = real(anchors[1]);
  const ax = a2[0] - a1[0], ay = a2[1] - a1[1];
  const bx = b2[0] - b1[0], by = b2[1] - b1[1];
  const n = ax * ax + ay * ay;
  if (n === 0) throw new Error("the two anchors are at the same local point");
  // complex division (b2 - b1) / (a2 - a1): scale and rotation in one number
  const zr = (bx * ax + by * ay) / n;
  const zi = (by * ax - bx * ay) / n;
  const fn = (p) => {
    const [x, y] = loc(p);
    const dx = x - a1[0], dy = y - a1[1];
    return [Math.round((b1[0] + zr * dx - zi * dy) * 100) / 100, Math.round((b1[1] + zi * dx + zr * dy) * 100) / 100];
  };
  fn.scale = hyp(zr, zi);
  fn.rotation = (Math.atan2(zi, zr) * 180) / Math.PI;
  return fn;
}

// A hand-written file, placed on the page, in the same shape the builder writes.
export function placeTraced(json) {
  if (!json || !json.building || !json.levels) throw new Error("not an indoor file: needs building and levels");
  if (!json.source?.name) throw new Error("an indoor file must say where its data comes from (source.name)");
  const T = json.frame === "local" ? anchorTransform(json.anchors, json.yUp) : (p) => [p[0], p[1]];
  const pts = (list) => (list ?? []).map(T);
  const levels = {};
  for (const [key, lv] of Object.entries(json.levels)) {
    const doors = [];
    const rooms = (lv.rooms ?? []).map((r, i) => {
      const id = r.id ?? `${json.building.id}-${key}-${r.ref ?? i}`;
      if (r.door) doors.push({ id: `${id}-door`, at: T(r.door), kind: "yes", room: id });
      return {
        id, kind: r.kind ?? "room", pts: pts(r.pts),
        ...(r.ref ? { ref: r.ref } : {}), ...(r.name ? { name: r.name } : {}), ...(r.levels ? { levels: r.levels.map(String) } : {}),
        ...(Array.isArray(r.also) && r.also.length ? { also: r.also.map(String) } : {}), ...(r.use ? { use: r.use } : {}), ...(r.enclosed ? { enclosed: true } : {}), ...(r.through ? { through: true } : {}),
      };
    });
    for (const [i, d] of (lv.doors ?? []).entries()) doors.push({ id: d.id ?? `${json.building.id}-${key}-d${i}`, at: T(d.at), kind: d.kind ?? "yes" });
    levels[String(key)] = {
      ...(lv.label ? { label: String(lv.label), labelFrom: "file" } : {}),
      ...(lv.name ? { name: lv.name } : {}),
      ...(lv.outline ? { outline: pts(lv.outline) } : {}),
      rooms,
      corridors: (lv.corridors ?? []).map((c, i) => ({ id: `${json.building.id}-${key}-c${i}`, kind: "corridor", pts: pts(Array.isArray(c) ? c : c.pts) })),
      doors,
    };
  }
  return {
    id: json.building.id,
    name: json.building.name ?? "",
    ...(json.building.code ? { code: json.building.code } : {}),
    campus: json.campus,
    outline: json.outline ? pts(json.outline) : null,
    newest: json.source.date ?? "",
    levels,
    entrances: (json.entrances ?? []).map((e, i) => ({ id: e.id ?? `e${i}`, kind: e.kind ?? "yes", at: T(e.at), level: String(e.level ?? "0"), ...(e.name ? { name: e.name } : {}), ...(e.wheelchair ? { wheelchair: e.wheelchair } : {}) })),
    connectors: (json.connectors ?? []).map((c) => ({ id: c.id, kind: c.kind, levels: c.levels.map(String), ...(c.room ? { room: c.room } : {}), ...(c.at ? { at: T(c.at) } : {}) })),
    source: {
      kind: "traced",
      credit: json.source.name,
      attribution: json.source.attribution ?? json.source.name,
      licence: json.source.licence ?? "",
      url: json.source.url ?? "",
      date: json.source.date ?? "",
      file: json.file ?? "",
    },
    example: Boolean(json.example),
  };
}

// ---- words ------------------------------------------------------------------------------------

const KIND_WORD = { stairs: "the stairs", elevator: "the elevator", toilet: "the washroom", room: "a room", corridor: "the corridor", area: "the hall" };
const GENERIC = /^(rest ?rooms?|wash ?rooms?|toilets?|w\.?c\.?|stairs?|elevators?|lifts?)$/i;
export const roomLabel = (r) => r.ref ?? (r.name && !GENERIC.test(r.name.trim()) ? r.name : null) ?? KIND_WORD[r.kind] ?? "a room";
const roundM = (m) => (m < 10 ? Math.max(1, Math.round(m)) : Math.round(m / 5) * 5);
const listWords = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

// "the washroom and the washroom" reads as "two washrooms"; an unnamed room is "another room".
const PLURAL = { "the washroom": "washrooms", "the stairs": "stairs", "the elevator": "elevators", "another room": "other rooms" };
const NUM = ["", "", "two", "three", "four", "five"];
function squeeze(labels) {
  const out = [];
  const seen = new Map();
  for (const l of labels) {
    if (PLURAL[l] && seen.has(l)) { out[seen.get(l)].n += 1; continue; }
    seen.set(l, out.length);
    out.push({ l, n: 1 });
  }
  return out.map(({ l, n }) => (n === 1 ? l : `${NUM[n] ?? n} ${PLURAL[l]}`));
}
const throughLabel = (r) => (r.kind === "room" && !nameable(r) ? "another room" : roomLabel(r));

function passedWords(names, side) {
  if (!names.length) return "";
  if (names.length <= 3) return `${listWords(names)} on your ${side}`;
  return `${names.length} doors on your ${side} (${names[0]} to ${names.at(-1)})`;
}

// English for one step; the key and values are what a translation would use.
export function stepText(key, v) {
  switch (key) {
    case "enter":
      return (v.kind === "main" ? `Enter by the main entrance, on the ${v.side} side` : `Enter by the ${v.side} entrance`) + (v.by ? `, by ${v.by}` : "");
    case "enter_through":
      return `Inside, the way passes through ${v.room}`;
    case "leave_room":
      return `Come out of ${v.room}`;
    case "leave_by":
      return (v.kind === "main" ? `Go out by the main entrance, on the ${v.side} side` : `Go out by the ${v.side} door`) + (v.by ? `, by ${v.by}` : "");
    case "floors_unmapped_out":
      return `The way from floor ${v.from} to floor ${v.to}, where the doors out are, is not mapped.${v.via ? ` These are the nearest ${v.via === "elevator" ? "elevators" : "stairs"}.` : ""}`;
    case "start_from":
      return `Start from ${v.from}`;
    case "turn":
      return v.dir === "around" ? "Turn around" : v.dir.startsWith("slight") ? `Bear ${v.dir.slice(7)}` : `Turn ${v.dir}`;
    case "walk": {
      const passed = [passedWords(v.left, "left"), passedWords(v.right, "right")].filter(Boolean);
      // from the door, or out of the lift: which way to face first, where the map can tell
      const lead = v.go ? `${v.from === "lift" ? "Out of the elevator" : "From the door"}, ${v.go === "ahead" ? "go straight ahead" : `turn ${v.go}`}; then ` : "";
      return `${lead}${lead ? "go" : "Go"} ${v.metres} m${v.through?.length ? ` through ${listWords(v.through)}` : v.along ? " along the corridor" : ""}${v.fewSteps ? ", over a few steps" : ""}${passed.length ? `; you pass ${passed.join(" and ")}` : ""}`;
    }
    case "take":
      return `Take ${v.kind === "elevator" ? "the elevator" : "the stairs"}${v.side === "left" || v.side === "right" ? `, on your ${v.side},` : ""} ${v.up ? "up" : "down"} to floor ${v.to}`;
    case "arrive":
      return v.side === "ahead" ? `${v.room} is straight ahead` : `${v.room} is the next door on your ${v.side}`;
    case "arrive_through":
      return `The way into ${v.room} is through ${v.via}`;
    case "arrive_at":
      return `${v.room} is here`;
    case "floors_unmapped":
      return `The way from floor ${v.from} to floor ${v.to} is not mapped. ${v.via ? `These are the nearest ${v.via === "elevator" ? "elevators" : "stairs"}; ` : ""}${v.room} is on floor ${v.to}.`;
    case "not_step_free":
      return `No step-free way to ${v.room} is mapped. This way has steps`;
    case "no_way":
      return `No way to ${v.room} is mapped inside this building`;
    default:
      return key;
  }
}
const step = (key, values) => ({ key, values, text: stepText(key, values) });

// ---- room numbers ------------------------------------------------------------------------------

export function normaliseRoom(text) {
  let s = String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  s = s.replace(/^ROOM(?=[A-Z]?\d)/, "");
  return s;
}
// The ways one room number may be written: as mapped, and without the building's code in front
// ("DH1070" and "1070"; "A101" stays "A101"). Aliases from the file count the same.
function refForms(room, code) {
  const out = new Set();
  for (const r of [room.ref, ...(room.also ?? [])]) {
    if (!r) continue;
    const n = normaliseRoom(r);
    if (!n) continue;
    out.add(n);
    if (code && n.startsWith(code) && n.length > code.length) out.add(n.slice(code.length));
  }
  return out;
}
function queryForms(q, code) {
  const out = new Set([q]);
  if (code && q.startsWith(code) && q.length > code.length) out.add(q.slice(code.length));
  return out;
}

// ---- the model ----------------------------------------------------------------------------------

function normaliseLevel(key, lv, building, source) {
  const outline = lv.outline ? ring(lv.outline) : building.outline;
  const rooms = (lv.rooms ?? []).map((r) => {
    const pts = ring(r.pts);
    return { ...r, pts, level: key, at: labelPoint(pts), area: Math.round(areaOf(pts) * 10) / 10 };
  });
  const corridors = (lv.corridors ?? []).filter((c) => c.pts?.length >= 2);
  const doors = lv.doors ?? [];
  const lifts = lv.lifts ?? [];
  return {
    key,
    label: lv.label ?? (Number(key) >= 0 ? String(Number(key) + 1) : `B${-Number(key)}`),
    labelFrom: lv.labelFrom ?? "osm level",
    ...(lv.name ? { name: lv.name } : {}),
    outline,
    outlineMapped: Boolean(lv.outline),
    rooms,
    corridors,
    doors,
    lifts,
    assumed: lv.assumed ?? 0,
    empty: rooms.length === 0 && corridors.length === 0,
    source,
  };
}

const levelSort = (a, b) => Number(a) - Number(b);

export function createIndoor(sources = []) {
  const list = Array.isArray(sources) ? sources : [sources];
  const byId = new Map();

  function addBuilding(raw, source, campus, meta) {
    const prior = byId.get(raw.id);
    const outline = raw.outline ? ring(raw.outline) : prior?.outline;
    if (!outline || outline.length < 3) throw new Error(`building ${raw.id} has no outline`);
    const b = prior ?? {
      id: raw.id,
      name: raw.name ?? "",
      code: raw.code,
      campus,
      outline,
      levels: new Map(),
      entrances: [],
      connectors: [],
      sources: [],
      quality: raw.quality ?? null,
      example: Boolean(raw.example),
    };
    if (prior) {
      if (!b.name && raw.name) b.name = raw.name;
      if (!b.code && raw.code) b.code = raw.code;
    }
    const src = { ...source, newest: raw.newest ?? meta?.osm_newest_edit ?? "" };
    b.sources.push(src);
    for (const [key, lv] of Object.entries(raw.levels ?? {})) b.levels.set(String(key), normaliseLevel(String(key), lv, b, src));
    // entrances and connectors from a later source replace earlier ones with the same id
    const keep = (arr, more) => {
      const ids = new Set(more.map((x) => x.id));
      return [...arr.filter((x) => !ids.has(x.id)), ...more];
    };
    b.entrances = keep(b.entrances, (raw.entrances ?? []).map((e) => ({ ...e, level: String(e.level ?? "0") })));
    b.connectors = keep(b.connectors, (raw.connectors ?? []).map((c) => ({ ...c, levels: c.levels.map(String) })));
    b.levelKeys = [...b.levels.keys()].sort(levelSort);
    const c = centroidOf(b.outline);
    b.centre = inside(c, b.outline) ? c : labelPoint(b.outline);
    const box = boxOf(b.outline);
    b.middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]; // for "the west entrance": the middle of the footprint, even when it is a courtyard
    b.roomCount = [...b.levels.values()].reduce((s, l) => s + l.rooms.filter((r) => !OPEN.has(r.kind)).length, 0);
    byId.set(b.id, b);
  }

  for (const src of list) {
    if (!src) continue;
    if (src.format || (src.building && src.levels)) {
      const placed = placeTraced(src);
      addBuilding(placed, placed.source, placed.campus);
      continue;
    }
    const meta = src.meta ?? {};
    for (const raw of Object.values(src.buildings ?? {})) addBuilding(raw, { ...OSM_SOURCE }, meta.area, meta);
    for (const t of src.traced ?? []) {
      const placed = placeTraced(t);
      addBuilding(placed, placed.source, placed.campus ?? meta.area);
    }
  }

  const get = (b) => (typeof b === "string" ? byId.get(b) : b && byId.get(b.id)) ?? null;

  function levelOf(b, key) {
    const B = get(b);
    return B ? B.levels.get(String(key)) ?? null : null;
  }

  // Entrances people can use, on which level, nearest first.
  function entrancesOf(b) {
    const B = get(b);
    return B ? B.entrances.filter((e) => e.public !== false && !NOT_IN.has(e.kind)) : [];
  }

  function findAll(b, text) {
    const q = normaliseRoom(text);
    if (!q) return [];
    const pool = b ? [get(b)].filter(Boolean) : [...byId.values()];
    const hits = [];
    for (const B of pool) {
      const code = normaliseRoom(B.code ?? "");
      const qs = queryForms(q, code);
      const codeTyped = qs.size > 1; // the query began with this building's code
      for (const key of B.levelKeys) {
        const lv = B.levels.get(key);
        for (const room of lv.rooms) {
          if (room.levels && room.levels[0] !== key) continue; // a shaft drawn on many floors: match it once
          let score = 0;
          const rs = refForms(room, code);
          if ([...qs].some((x) => rs.has(x))) score = 4;
          else if ([...qs].some((x) => /\d/.test(x) && [...rs].some((r) => r.startsWith(x)))) score = 1;
          if (!score && room.name && room.use !== "closed") {
            const n = normaliseRoom(room.name);
            if (n === q) score = 4;
            else if (q.length >= 3 && /[A-Z]/.test(q) && n.includes(q)) score = 1;
          }
          if (score) hits.push({ building: B, level: key, room, score: score + (codeTyped ? 0.5 : 0) });
        }
      }
    }
    hits.sort((x, y) => y.score - x.score || (x.room.ref ?? x.room.name ?? "").localeCompare(y.room.ref ?? y.room.name ?? "") || x.building.id.localeCompare(y.building.id));
    return hits;
  }

  function findRoom(b, text) {
    const hits = findAll(b, text).filter((h) => h.score >= 3);
    if (!hits.length) return null;
    const { building, level, room } = hits[0];
    return { building: building.id, level, room };
  }

  function searchRooms(b, text, limit = 8) {
    return findAll(b, text).slice(0, limit).map(({ building, level, room, score }) => ({ building: building.id, level, room, exact: score >= 3 }));
  }

  // A room, however it is given: "UC 163", a room from rooms(), or what findRoom returned.
  function roomOf(B, x) {
    if (typeof x === "string") return findRoom(B, x);
    if (x && x.room === undefined && x.pts) return { building: B.id, level: x.level, room: x };
    return x?.room ? x : null;
  }

  // The way inside one building. Where it ends (to): a room ("UC 376", a room, findRoom's answer), one
  // door ({ entrance: id }), or whichever door out is best ({ exit: true }; with exitCost { id: metres },
  // the metres beyond each door are counted too, so the door chosen is the one that makes the whole way
  // shortest). Where it starts (from): left out, the entrance that suits; an entrance id; or a room,
  // given the same ways as `to` (a string that is no entrance's id is looked for as a room).
  function routeInside(b, opts = {}) {
    const B = get(b);
    if (!B) return { ok: false, reason: "no-indoor-data", metres: 0, segments: [], steps: [] };
    let goal;
    const to = opts.to;
    if (to && typeof to === "object" && (to.entrance || to.exit)) {
      const open = B.entrances.filter((e) => e.public !== false && !NOT_IN.has(e.kind));
      const doors = to.entrance ? B.entrances.filter((e) => e.id === to.entrance) : open;
      goal = { kind: "exit", doors };
    } else {
      const target = roomOf(B, to);
      if (!target?.room) return { ok: false, reason: "room-not-found", metres: 0, segments: [], steps: [] };
      goal = { kind: "room", level: target.level, room: target.room };
    }
    let fromRoom = null;
    const f = opts.from;
    if (f && !(typeof f === "string" && B.entrances.some((e) => e.id === f)) && !(typeof f === "object" && !f.pts && !f.room && f.id)) {
      const hit = roomOf(B, f);
      if (!hit?.room) return { ok: false, reason: "room-not-found", metres: 0, segments: [], steps: [] };
      fromRoom = { level: String(hit.level ?? hit.room.level), room: hit.room };
    }
    return planRoute(B, goal, { ...opts, fromRoom });
  }

  return {
    buildings: () => [...byId.values()],
    building: get,
    has: (id) => Boolean(get(id)),
    levels: (b) => {
      const B = get(b);
      return B ? B.levelKeys.map((k) => B.levels.get(k)) : [];
    },
    level: levelOf,
    rooms: (b, key) => levelOf(b, key)?.rooms ?? [],
    entrances: entrancesOf,
    findRoom,
    searchRooms,
    routeInside,
  };
}

// ---- the grid -------------------------------------------------------------------------------------

// A stair block that joins no two mapped floors is a short flight within its floor: walked over
// ("a few steps"), not walked round. An enclosed stairwell (OSM indoor=room, or "enclosed" in a file) is a room.
export function isFlight(building, levelKey, room) {
  if (room.kind !== "stairs" || room.enclosed) return false;
  return !building.connectors.some((c) => c.room === room.id && c.levels.includes(levelKey) && c.levels.filter((l) => building.levels.has(l)).length >= 2);
}

function buildGrid(level, building, avoidStairs = false) {
  const outline = level.outline;
  const rooms = level.rooms;
  const flight = rooms.map((r) => !avoidStairs && isFlight(building, level.key, r));
  const thruRoom = (idx) => Boolean(rooms[idx].through) && SOLID.has(rooms[idx].kind);
  const solid = (idx) => SOLID.has(rooms[idx].kind) && !flight[idx] && !thruRoom(idx);
  const open = rooms.filter((r) => OPEN.has(r.kind));
  const all = [outline, ...open.map((r) => r.pts), ...level.corridors.filter((c) => !c.access).map((c) => c.pts)];
  let [x0, y0, x1, y1] = boxOf(all.flat());
  x0 -= 2 * CELL; y0 -= 2 * CELL; x1 += 2 * CELL; y1 += 2 * CELL;
  const W = Math.ceil((x1 - x0) / CELL);
  const H = Math.ceil((y1 - y0) / CELL);
  const N = W * H;
  const state = new Uint8Array(N); // 0 outside, 1 floor, 2 inside a room
  const owner = new Int16Array(N).fill(-1); // index of the room a cell is in
  const mapped = new Uint8Array(N); // inside a mapped corridor, hall or along a corridor line
  const wall = new Float32Array(N).fill(9); // distance to the nearest wall, up to ~1 m
  const cx = (i) => x0 + (i + 0.5) * CELL;
  const cy = (j) => y0 + (j + 0.5) * CELL;

  // fill cells whose centre is inside the polygon, row by row
  const fill = (poly, fn) => {
    const [, py0, , py1] = boxOf(poly);
    const j0 = Math.max(0, Math.floor((py0 - y0) / CELL));
    const j1 = Math.min(H - 1, Math.ceil((py1 - y0) / CELL));
    for (let j = j0; j <= j1; j += 1) {
      const y = cy(j);
      const xs = [];
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const [xa, ya] = poly[a];
        const [xb, yb] = poly[b];
        if (ya > y !== yb > y) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - x0) / CELL - 0.5));
        const i1 = Math.min(W - 1, Math.floor((xs[k + 1] - x0) / CELL - 0.5));
        for (let i = i0; i <= i1; i += 1) fn(j * W + i);
      }
    }
  };
  const nearSegment = (a, b, reach, fn) => {
    const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - x0) / CELL));
    const i1 = Math.min(W - 1, Math.ceil((Math.max(a[0], b[0]) + reach - x0) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - y0) / CELL));
    const j1 = Math.min(H - 1, Math.ceil((Math.max(a[1], b[1]) + reach - y0) / CELL));
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
      const p = [cx(i), cy(j)];
      const d = dist(p, closestOnSeg(p, a, b));
      if (d <= reach) fn(j * W + i, d);
    }
  };

  fill(outline, (k) => { state[k] = 1; });
  for (const r of open) fill(r.pts, (k) => { state[k] = 1; mapped[k] = 1; });
  const steps = new Uint8Array(N); // on a short flight of steps
  rooms.forEach((r, idx) => { if (flight[idx]) fill(r.pts, (k) => { state[k] = 1; mapped[k] = 1; steps[k] = 1; }); });
  const thru = new Int16Array(N).fill(-1); // inside a room the way may cross
  rooms.forEach((r, idx) => { if (r.through && SOLID.has(r.kind)) fill(r.pts, (k) => { state[k] = 1; mapped[k] = 1; thru[k] = idx; }); });
  rooms.forEach((r, idx) => {
    if (!solid(idx)) return;
    fill(r.pts, (k) => { state[k] = 2; owner[k] = idx; steps[k] = 0; });
  });
  for (const [idx, r] of rooms.entries()) {
    if (!solid(idx)) continue;
    for (let a = 0, b = r.pts.length - 1; a < r.pts.length; b = a++) nearSegment(r.pts[b], r.pts[a], 1.0, (k, d) => { if (d < wall[k]) wall[k] = d; });
  }
  // A room one may walk through keeps its walls, open only at its doors and where it meets a corridor,
  // a hall, a flight of steps or another such room: the plan shows the way in there and nowhere else.
  rooms.forEach((r, idx) => {
    if (!thruRoom(idx)) return;
    const opens = rooms.filter((o, j) => j !== idx && (OPEN.has(o.kind) || flight[j] || thruRoom(j)));
    const doors = level.doors.filter((d) => closestOnRing(d.at, r.pts).d < 0.6).map((d) => d.at);
    for (let a = 0, b = r.pts.length - 1; a < r.pts.length; b = a++) {
      const pa = r.pts[b], pb = r.pts[a];
      const len = dist(pa, pb);
      if (len < 1e-6) continue;
      const nrm = [-(pb[1] - pa[1]) / len, (pb[0] - pa[0]) / len];
      const n = Math.max(1, Math.ceil(len / 0.2));
      let run = null;
      for (let t = 0; t <= n; t += 1) {
        const q = [pa[0] + ((pb[0] - pa[0]) * t) / n, pa[1] + ((pb[1] - pa[1]) * t) / n];
        // just outside the wall: a neighbour that starts here touches it (an opening); one drawn a wall's
        // thickness away (0.25 m and more on a traced plan) is behind a wall
        const o1 = [q[0] + nrm[0] * 0.12, q[1] + nrm[1] * 0.12];
        const out = inside(o1, r.pts) ? [q[0] - nrm[0] * 0.12, q[1] - nrm[1] * 0.12] : o1;
        const open = doors.some((d) => dist(d, q) < 0.8) || opens.some((o) => inside(out, o.pts));
        if (!open) run = run ? [run[0], q] : [q, q];
        if ((open || t === n) && run) {
          nearSegment(run[0], run[1], 1.0, (k, d) => { if (d < wall[k]) wall[k] = d; });
          run = null;
        }
      }
    }
  });
  // The outline is a wall too, except inside a mapped corridor or hall: those sometimes run on
  // through the outline into the next building, and there the way goes on.
  for (let a = 0, b = outline.length - 1; a < outline.length; b = a++) {
    nearSegment(outline[b], outline[a], 1.0, (k, d) => { if (!mapped[k] && d < wall[k]) wall[k] = d; });
  }
  const line = new Uint8Array(N);
  for (const c of level.corridors) {
    if (c.access) continue;
    for (let a = 1; a < c.pts.length; a += 1) {
      nearSegment(c.pts[a - 1], c.pts[a], 0.5, (k) => {
        if (state[k] === 2) return;
        line[k] = 1;
        mapped[k] = 1;
        if (state[k] === 0) state[k] = 1;
      });
    }
  }
  const walk = new Uint8Array(N);
  let hasMapped = false;
  for (let k = 0; k < N; k += 1) {
    walk[k] = state[k] === 1 && (wall[k] >= CLEAR || line[k]) ? 1 : 0;
    if (walk[k] && mapped[k]) hasMapped = true;
  }
  const cost = new Float32Array(N);
  for (let k = 0; k < N; k += 1) {
    if (!walk[k]) continue;
    const base = steps[k] ? 1.8 : thru[k] >= 0 ? 1.5 : mapped[k] || !hasMapped ? 1 : 2; // unmapped space may be a room nobody traced; steps are slower
    cost[k] = base + (wall[k] < 1 ? (1 - wall[k]) * 0.8 : 0); // keep to the middle of a corridor
  }
  // connected pieces of floor (4-neighbour, as the search never cuts corners), largest first
  const comp = new Int32Array(N).fill(-1);
  const sizes = [];
  for (let k0 = 0; k0 < N; k0 += 1) {
    if (!walk[k0] || comp[k0] >= 0) continue;
    const id = sizes.length;
    const stack = [k0];
    comp[k0] = id;
    let n = 0;
    while (stack.length) {
      const k = stack.pop();
      n += 1;
      const i = k % W;
      for (const nb of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) {
        if (nb >= 0 && nb < N && walk[nb] && comp[nb] < 0) { comp[nb] = id; stack.push(nb); }
      }
    }
    sizes.push(n);
  }
  let largest = -1;
  sizes.forEach((n, id) => { if (largest < 0 || n > sizes[largest]) largest = id; });
  return {
    x0, y0, W, H, N, state, owner, mapped, steps, thru, wall, walk, cost, hasMapped, level, building, comp, sizes, largest, avoidStairs,
    cx, cy,
    cellOf: (p) => {
      const i = Math.floor((p[0] - x0) / CELL);
      const j = Math.floor((p[1] - y0) / CELL);
      return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i;
    },
    centre: (k) => [cx(k % W), cy(Math.floor(k / W))],
    fields: new Map(),
  };
}

function gridOf(level, building, avoidStairs = false) {
  if (!level._grids) Object.defineProperty(level, "_grids", { value: {}, enumerable: false });
  const slot = avoidStairs ? "avoid" : "any";
  if (!level._grids[slot]) {
    const g = buildGrid(level, building, avoidStairs);
    level._grids[slot] = g;
    // the pieces of floor that matter: the one people come in on, and the largest
    g.main = new Set(g.largest >= 0 ? [g.largest] : []);
    for (const e of building.entrances) {
      if (e.level !== level.key || e.public === false || NOT_IN.has(e.kind)) continue;
      const s = snap(g, e.at, 6);
      if (s && g.sizes[g.comp[s.i]] >= 0.2 * g.sizes[g.largest]) g.main.add(g.comp[s.i]);
    }
  }
  return level._grids[slot];
}

// Rooms a straight line from a to b passes through (by grid cell), other than the allowed ones.
function crossed(g, a, b, allow = new Set()) {
  const n = Math.max(1, Math.ceil(dist(a, b) / (CELL / 3)));
  const out = [];
  for (let s = 0; s <= n; s += 1) {
    const p = [a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n];
    const k = g.cellOf(p);
    if (k < 0) continue;
    if (g.state[k] === 2 && !allow.has(g.owner[k]) && !out.includes(g.owner[k])) out.push(g.owner[k]);
  }
  return out;
}

// Walkable cells near a point, nearest first. Preferred: one reachable without passing through a room,
// on the main floor (not a sealed pocket between rooms); then one on the main floor through a room;
// then anything.
function snap(g, p, reach, allow = new Set()) {
  const c = g.cellOf(p);
  const r = Math.ceil(reach / CELL);
  const ci = c >= 0 ? c % g.W : Math.floor((p[0] - g.x0) / CELL);
  const cj = c >= 0 ? Math.floor(c / g.W) : Math.floor((p[1] - g.y0) / CELL);
  const cand = [];
  for (let j = Math.max(0, cj - r); j <= Math.min(g.H - 1, cj + r); j += 1) {
    for (let i = Math.max(0, ci - r); i <= Math.min(g.W - 1, ci + r); i += 1) {
      const k = j * g.W + i;
      if (!g.walk[k]) continue;
      const d = dist(p, g.centre(k));
      if (d <= reach) cand.push([d, k]);
    }
  }
  cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const main = g.main ?? new Set([g.largest]);
  const pick = (needMain, needClear) => {
    for (const [d, k] of cand) {
      if (needMain && !main.has(g.comp[k])) continue;
      const through = crossed(g, p, g.centre(k), allow);
      if (needClear && through.length) continue;
      return { i: k, c: d + THROUGH * through.length, at: p, through };
    }
    return null;
  };
  return pick(true, true) ?? pick(true, false) ?? pick(false, true) ?? pick(false, false);
}

// Where a route may end at a room: its mapped doors, or any walkable cell just off its walls.
function roomSeeds(g, level, room) {
  const idx = level.rooms.indexOf(room);
  const allow = new Set([idx]);
  const seeds = [];
  const doors = level.doors.filter((d) => closestOnRing(d.at, room.pts).d < 0.6);
  for (const d of doors) {
    const s = snap(g, d.at, 3, allow);
    if (s) seeds.push({ ...s, door: d.at, doorMapped: true });
  }
  if (seeds.length) return seeds;
  if (room.through && g.thru) {
    const inner = [];
    for (let k = 0; k < g.N; k += 1) {
      if (g.thru[k] !== idx || !g.walk[k]) continue;
      const near = closestOnRing(g.centre(k), room.pts);
      if (near.d <= 1.2) inner.push({ i: k, c: 0, at: near.at, door: near.at, doorMapped: false, through: [] });
    }
    if (inner.length) return inner;
  }
  // No mapped door: any walkable cell just off the room's walls. Farther cells, and cells from which the
  // way in crosses another room, are kept as well but cost more, so a room behind another room (1054C
  // behind 1054) is still reached, and the result says through which.
  const best = new Map();
  for (const [reach, penalty] of [[CLEAR + 2 * CELL, 0], [2.5, THROUGH], [6, 2 * THROUGH], [15, 3 * THROUGH]]) {
    if ([...best.values()].some((x) => g.main.has(g.comp[x.i]))) break;
    for (let a = 0, b = room.pts.length - 1; a < room.pts.length; b = a++) {
      const pa = room.pts[b], pb = room.pts[a];
      const i0 = Math.max(0, Math.floor((Math.min(pa[0], pb[0]) - reach - g.x0) / CELL));
      const i1 = Math.min(g.W - 1, Math.ceil((Math.max(pa[0], pb[0]) + reach - g.x0) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(pa[1], pb[1]) - reach - g.y0) / CELL));
      const j1 = Math.min(g.H - 1, Math.ceil((Math.max(pa[1], pb[1]) + reach - g.y0) / CELL));
      for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
        const k = j * g.W + i;
        if (!g.walk[k] || best.has(k)) continue;
        const c = g.centre(k);
        const near = closestOnRing(c, room.pts);
        if (near.d > reach) continue;
        const through = crossed(g, c, near.at, allow);
        if (!penalty && through.length) continue;
        best.set(k, { i: k, c: near.d + penalty + THROUGH * through.length, at: near.at, door: near.at, doorMapped: false, through });
      }
    }
  }
  return [...best.values()].sort((a, b) => a.i - b.i);
}

// ---- shortest paths ---------------------------------------------------------------------------------

class Heap {
  constructor() { this.k = []; this.c = []; }
  get size() { return this.k.length; }
  push(k, c) {
    const K = this.k, C = this.c;
    let i = K.length;
    K.push(k); C.push(c);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (C[p] < c || (C[p] === c && K[p] <= k)) break;
      K[i] = K[p]; C[i] = C[p]; i = p;
    }
    K[i] = k; C[i] = c;
  }
  pop() {
    const K = this.k, C = this.c;
    const top = K[0], tc = C[0];
    const lk = K.pop(), lc = C.pop();
    if (K.length) {
      let i = 0;
      const n = K.length;
      for (;;) {
        let m = i;
        const l = 2 * i + 1, r = l + 1;
        const less = (a, bc, bk) => C[a] < bc || (C[a] === bc && K[a] < bk);
        let mc = lc, mk = lk;
        if (l < n && less(l, mc, mk)) { m = l; mc = C[l]; mk = K[l]; }
        if (r < n && less(r, mc, mk)) { m = r; mc = C[r]; mk = K[r]; }
        if (m === i) break;
        K[i] = K[m]; C[i] = C[m]; i = m;
      }
      K[i] = lk; C[i] = lc;
    }
    return [top, tc];
  }
}

const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

function dijkstra(g, seeds) {
  const d = new Float64Array(g.N).fill(Infinity);
  const prev = new Int32Array(g.N).fill(-1);
  const heap = new Heap();
  for (const s of seeds) {
    if (s.c < d[s.i]) { d[s.i] = s.c; heap.push(s.i, s.c); }
  }
  const { W, H, walk, cost } = g;
  while (heap.size) {
    const [k, c] = heap.pop();
    if (c > d[k]) continue;
    const i = k % W, j = (k - i) / W;
    for (const [di, dj, len] of DIRS) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const n = nj * W + ni;
      if (!walk[n]) continue;
      if (di && dj && (!walk[j * W + ni] || !walk[nj * W + i])) continue; // no cutting corners
      const nc = c + len * CELL * (cost[k] + cost[n]) * 0.5;
      if (nc < d[n]) { d[n] = nc; prev[n] = k; heap.push(n, nc); }
    }
  }
  return { d, prev };
}

// A grid path, pulled straight wherever the straight line stays on walkable floor.
function sightline(g, a, b, unmappedOk) {
  const n = Math.max(1, Math.ceil(dist(a, b) / (CELL / 2)));
  for (let s = 0; s <= n; s += 1) {
    const k = g.cellOf([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n]);
    if (k < 0 || !g.walk[k]) return false;
    if (!unmappedOk && g.hasMapped && !g.mapped[k]) return false;
  }
  return true;
}

function smooth(g, cells) {
  const pts = cells.map((k) => g.centre(k));
  if (pts.length <= 2) return pts;
  const out = [pts[0]];
  let anchor = 0;
  let unmapped = !g.mapped[cells[0]];
  for (let j = 2; j < pts.length; j += 1) {
    const u = unmapped || !g.mapped[cells[j]] || !g.mapped[cells[j - 1]];
    if (!sightline(g, pts[anchor], pts[j], u)) {
      out.push(pts[j - 1]);
      anchor = j - 1;
      unmapped = !g.mapped[cells[anchor]];
    } else unmapped = u;
  }
  out.push(pts.at(-1));
  return out;
}

// ---- describing a walk ---------------------------------------------------------------------------------

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const turnDeg = (d1, d2) => (Math.atan2(cross(d1, d2), dot(d1, d2)) * 180) / Math.PI; // > 0: to the right (y points south)
const unit = (v) => { const l = hyp(v[0], v[1]); return l > 1e-9 ? [Math.round((v[0] / l) * 1000) / 1000, Math.round((v[1] / l) * 1000) / 1000] : [0, -1]; };
const r1 = (p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
/**
 * Where the walker stands when a step begins, and which way they face: the step's start point and the direction
 * of the way from there (page metres; y points south). `to`, for a walk: where the stretch ends. A page can put a
 * "you are here" mark with a facing cone on it. Not part of the step's words.
 */
function posed(st, at, dir, to = null) {
  st.pose = { at: r1(at), dir: unit(dir), ...(to ? { to: r1(to) } : {}) };
  return st;
}
/** Which way a first stretch goes, seen by someone facing `facing`: "ahead", "left", "right", or null when it turns too far to say. */
function goWord(facing, first) {
  if (!facing || !first || hyp(first[0], first[1]) < 1e-6) return null;
  const t = turnDeg(facing, first);
  if (Math.abs(t) < 35) return "ahead";
  if (Math.abs(t) <= 135) return t > 0 ? "right" : "left";
  return null;
}
/**
 * The direction a person faces having just come in by a door at `p`: across the nearest wall of the outline,
 * into the building. Null when the door is not on the wall (more than 4 m off it) or sits in a corner, where two
 * walls point different ways and the map cannot say which one the door is in.
 */
function inwardAt(poly, p) {
  if (!poly?.length) return null;
  const edges = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    const e = sub(b, a);
    const L = hyp(e[0], e[1]);
    if (L < 0.3) continue;
    edges.push({ d: dist(p, closestOnSeg(p, a, b)), n: [-e[1] / L, e[0] / L] });
  }
  edges.sort((x, y) => x.d - y.d);
  const best = edges[0];
  if (!best || best.d > 4) return null;
  // a corner: another wall about as near that runs a different way
  if (edges.slice(1).some((x) => x.d < best.d + 0.7 && Math.abs(dot(x.n, best.n)) < 0.87)) return null;
  let n = best.n;
  if (!inside([p[0] + n[0] * 1.5, p[1] + n[1] * 1.5], poly)) n = [-n[0], -n[1]];
  return inside([p[0] + n[0] * 1.5, p[1] + n[1] * 1.5], poly) ? n : null;
}

// Rooms beside a stretch of walk: look left and right from every half metre, note the first room wall seen.
function beside(g, parts, skip) {
  const seen = { left: new Map(), right: new Map() };
  let n = 0;
  let along = 0;
  let onSteps = 0;
  const crossing = [];
  let samples = 0;
  for (const [a, b] of parts) {
    const len = dist(a, b);
    if (len < 1e-6) continue;
    const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const normals = { right: [-d[1], d[0]], left: [d[1], -d[0]] };
    for (let s = 0.25; s < len; s += 0.5, n += 1) {
      const p = [a[0] + d[0] * s, a[1] + d[1] * s];
      const k = g.cellOf(p);
      samples += 1;
      if (k >= 0 && g.mapped[k] && !g.steps[k]) along += 1;
      if (k >= 0 && g.steps[k]) onSteps += 1;
      if (k >= 0 && g.thru && g.thru[k] >= 0 && !skip.has(g.thru[k]) && !crossing.includes(g.thru[k])) crossing.push(g.thru[k]);
      for (const side of ["left", "right"]) {
        const nv = normals[side];
        for (let r = 0.2; r <= 5; r += 0.2) {
          const c = g.cellOf([p[0] + nv[0] * r, p[1] + nv[1] * r]);
          if (c < 0 || g.state[c] === 0) break;
          if (g.state[c] === 2) {
            const o = g.owner[c];
            if (!skip.has(o)) {
              const m = seen[side].get(o) ?? { first: n, hits: 0 };
              m.hits += 1;
              seen[side].set(o, m);
            }
            break;
          }
        }
      }
    }
  }
  const pick = (side) => [...seen[side].entries()].filter(([, m]) => m.hits >= 2).sort((x, y) => x[1].first - y[1].first).map(([o]) => o);
  return { left: pick("left"), right: pick("right"), along: samples > 0 && along / samples >= 0.6, fewSteps: onSteps > 0, crossing };
}

// Steps for one floor's stretch: pts runs from the start point to the door.
function describe(g, level, pts, skipRooms, named) {
  const steps = [];
  const body = pts.slice(0, -1); // up to the cell in front of the door
  let legs = [];
  for (let i = 1; i < body.length; i += 1) if (dist(body[i - 1], body[i]) > 0.01) legs.push({ a: body[i - 1], b: body[i], parts: [[body[i - 1], body[i]]] });
  const join = (x, y) => ({ a: x.a, b: y.b, parts: [...x.parts, ...y.parts] });
  // short pieces are a jog, not a turn
  for (let changed = true; changed && legs.length > 1;) {
    changed = false;
    for (let i = 0; i < legs.length; i += 1) {
      if (dist(legs[i].a, legs[i].b) >= 1.5) continue;
      if (i + 1 < legs.length) legs.splice(i, 2, join(legs[i], legs[i + 1]));
      else legs.splice(i - 1, 2, join(legs[i - 1], legs[i]));
      changed = true;
      break;
    }
  }
  const merged = [];
  for (const leg of legs) {
    const last = merged.at(-1);
    if (last && Math.abs(turnDeg(sub(last.b, last.a), sub(leg.b, leg.a))) < 30) merged[merged.length - 1] = join(last, leg);
    else merged.push(leg);
  }
  legs = merged;
  legs.forEach((leg, i) => {
    const heading = unit(sub(leg.b, leg.a));
    if (i > 0) {
      const t = turnDeg(sub(legs[i - 1].b, legs[i - 1].a), sub(leg.b, leg.a));
      const side = t > 0 ? "right" : "left";
      const dir = Math.abs(t) > 150 ? "around" : Math.abs(t) < 60 ? `slight-${side}` : side;
      steps.push(posed(step("turn", { dir }), leg.a, heading));
    }
    const metres = roundM(leg.parts.reduce((s, [a, b]) => s + dist(a, b), 0));
    const near = beside(g, leg.parts, skipRooms);
    const names = (side) => squeeze(near[side].filter((o) => !named.has(o) && nameable(level.rooms[o])).map((o) => { named.add(o); return roomLabel(level.rooms[o]); }));
    const left = names("left");
    const right = names("right");
    const crossing = near.crossing.filter((o) => !named.has(o));
    const through = squeeze(crossing.map((o) => throughLabel(level.rooms[o])));
    for (const o of crossing) named.add(o);
    steps.push(posed(step("walk", { metres, along: near.along && !through.length, left, right, leftCount: left.length, rightCount: right.length, ...(near.fewSteps ? { fewSteps: true } : {}), ...(through.length ? { through } : {}) }), leg.a, heading, leg.b));
  });
  return { steps, lastDir: legs.length ? sub(legs.at(-1).b, legs.at(-1).a) : sub(pts.at(-1), pts[0]), firstDir: legs.length ? sub(legs[0].b, legs[0].a) : sub(pts.at(-1), pts[0]) };
}

// Things worth naming as one walks past: numbered or named rooms, washrooms, stairs and lifts.
// Unnamed rooms and blocks the plan does not cover are never mentioned.
export const nameable = (r) => (r.kind === "room" ? Boolean(r.ref || (r.name && r.use !== "closed")) : r.kind === "toilet" || r.kind === "stairs" || r.kind === "elevator");

// "Enter by the west entrance, by A102": the side of the building, and the numbered room nearest the door.
function enterValues(B, e, avoidStairs) {
  // the side the entrance's own name gives ("West, the passage ..."), else worked out from the footprint
  const said = /\b(north-east|north-west|south-east|south-west|north|south|east|west)\b/i.exec(e.name ?? "");
  const v = { entrance: e.id, side: said ? said[1].toLowerCase() : compassOf(B, e.at), kind: e.kind };
  const lv = B.levels.get(e.level);
  let best = null;
  for (const r of lv?.rooms ?? []) {
    if (r.kind !== "room" || !r.ref) continue;
    const d = closestOnRing(e.at, r.pts).d;
    if (d <= 6 && (!best || d < best.d)) best = { r, d };
  }
  if (best) v.by = best.r.ref;
  return v;
}

function compassOf(B, p) {
  const v = sub(p, B.middle ?? B.centre);
  const deg = ((Math.atan2(v[0], -v[1]) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

// ---- planning ------------------------------------------------------------------------------------------

// goal: { kind: "room", level, room } or { kind: "exit", doors: [entrance, ...] }.
// opts.fromRoom: { level, room } when the way starts in a room instead of at an entrance.
function planRoute(B, goal, opts) {
  const avoidStairs = Boolean(opts.avoidStairs);
  const room = goal.kind === "room" ? goal.room : null;
  const targetKey = room ? String(goal.level) : null;
  const tLevel = room ? B.levels.get(targetKey) : null;
  if (room && !tLevel) return { ok: false, reason: "room-not-found", metres: 0, segments: [], steps: [] };
  const roomName = room ? roomLabel(room) : null;
  const start = opts.fromRoom ?? null;
  const sLevel = start ? B.levels.get(String(start.level)) : null;
  if (start && !sLevel) return { ok: false, reason: "room-not-found", metres: 0, segments: [], steps: [] };
  if (start && room && start.room.id === room.id) {
    return { ok: true, building: B.id, from: { kind: "room", id: room.id, level: targetKey, at: room.at, room: roomName }, to: { room: room.ref ?? room.name ?? room.id, id: room.id, level: targetKey, door: room.at, doorMapped: false }, metres: 0, segments: [], steps: [step("arrive_at", { room: roomName })], sources: [] };
  }
  // the doors a way out may end at, each with what lies beyond it (exitCost: metres)
  const costOf = (e) => (opts.exitCost ? opts.exitCost[e.id] ?? Infinity : 0);
  const exits = goal.kind === "exit" ? goal.doors.filter((e) => B.levels.has(e.level) && Number.isFinite(costOf(e))) : [];
  if (goal.kind === "exit" && !exits.length) return { ok: false, reason: "no-entrance", metres: 0, segments: [], steps: [] };

  let ents = B.entrances.filter((e) => e.public !== false && !NOT_IN.has(e.kind) && B.levels.has(e.level));
  if (start) ents = [];
  else if (opts.from) {
    const want = typeof opts.from === "string" ? opts.from : opts.from.id;
    ents = B.entrances.filter((e) => e.id === want && B.levels.has(e.level));
  } else if (avoidStairs && ents.some((e) => e.wheelchair !== "no")) ents = ents.filter((e) => e.wheelchair !== "no");
  if (!start && !ents.length) return { ok: false, reason: "no-entrance", metres: 0, segments: [], steps: [step("no_way", { room: roomName ?? "the door" })] };

  const usable = (c) => !(avoidStairs && c.kind === "stairs");
  const conns = B.connectors.filter((c) => usable(c));

  // seeds for every place a stretch can start or end, per level
  const seedCache = new Map();
  const entSeeds = (e) => {
    const key = `E|${e.id}`;
    if (!seedCache.has(key)) {
      const lv = B.levels.get(e.level);
      const s = snap(gridOf(lv, B, avoidStairs), e.at, 15);
      seedCache.set(key, s ? [{ ...s, door: e.at }] : []);
    }
    return seedCache.get(key);
  };
  const connSeeds = (c, key) => {
    const ck = `C|${c.id}|${key}`;
    if (!seedCache.has(ck)) {
      const lv = B.levels.get(key);
      const g = gridOf(lv, B, avoidStairs);
      let seeds = [];
      const shaft = c.room ? lv.rooms.find((r) => r.id === c.room) : null;
      if (shaft) seeds = roomSeeds(g, lv, shaft);
      else if (c.at) { const s = snap(g, c.at, 4); if (s) seeds = [{ ...s, door: c.at }]; }
      seedCache.set(ck, seeds);
    }
    return seedCache.get(ck);
  };
  const fieldOf = (key, nodeKey, seeds) => {
    const g = gridOf(B.levels.get(key), B, avoidStairs);
    const fk = `${nodeKey}|${avoidStairs}`;
    if (!g.fields.has(fk)) {
      if (g.fields.size >= 8) g.fields.delete(g.fields.keys().next().value); // each field is ~1 MB on a big floor
      g.fields.set(fk, dijkstra(g, seeds));
    }
    return g.fields.get(fk);
  };
  const reach = (field, seeds) => {
    let best = null;
    for (const s of seeds) {
      const v = field.d[s.i] + s.c;
      if (v < Infinity && (!best || v < best.v)) best = { v, seed: s };
    }
    return best;
  };

  // Dijkstra over the few places that matter (the room, lifts and stairs per floor, entrances),
  // searching from the room outwards; each hop on a floor is a grid search. A stair or lift is two
  // states: reached on foot (the next hop must ride it to another floor) and reached by riding (the
  // next hop is on foot). So a shaft is never a shortcut between two of its own doors on one floor,
  // and a stair or lift is only in the steps where the way changes floor.
  const nodes = new Map(); // key -> { d, prev, via, done, level, kind, mode, ref, seeds, fieldKey }
  const touch = (key, info) => { if (!nodes.has(key)) nodes.set(key, { d: Infinity, done: false, ...info }); return nodes.get(key); };
  // where the search starts: the room the way ends in, or every door it may end at (each already
  // carrying the metres beyond it)
  if (room) touch("T", { level: targetKey, kind: "room", seeds: roomSeeds(gridOf(tLevel, B, avoidStairs), tLevel, room), fieldKey: `T:${room.id}` }).d = 0;
  for (const e of exits) {
    const n = touch(`X:${e.id}`, { level: e.level, kind: "exit", ref: e, seeds: entSeeds(e), fieldKey: `X:${e.id}` });
    n.d = Math.min(n.d, costOf(e));
  }
  // where it may finish: an entrance, or the room the person is in
  const origins = start
    ? [{ key: "S", level: String(start.level), kind: "origin", ref: start.room, seeds: roomSeeds(gridOf(sLevel, B, avoidStairs), sLevel, sLevel.rooms.find((r) => r.id === start.room.id) ?? start.room) }]
    : ents.map((e) => ({ key: `E:${e.id}`, level: e.level, kind: "entrance", ref: e, seeds: null }));
  let found = null;
  for (;;) {
    let u = null;
    for (const [k, n] of nodes) if (!n.done && n.d < Infinity && (!u || n.d < nodes.get(u).d || (n.d === nodes.get(u).d && k < u))) u = k;
    if (!u) break;
    const U = nodes.get(u);
    U.done = true;
    if (U.kind === "entrance" || U.kind === "origin") { found = u; break; }
    if (!U.seeds.length) continue;
    if (U.mode === "walked") {
      const c = U.ref;
      for (const L of c.levels) {
        if (L === U.level || !B.levels.has(L) || !connSeeds(c, L).length) continue;
        const floors = Math.abs(Number(L) - Number(U.level));
        const n = touch(`C:${c.id}@${L}:rode`, { level: L, kind: "connector", mode: "rode", ref: c, seeds: connSeeds(c, L), fieldKey: `C:${c.id}@${L}` });
        const v = c.kind === "elevator" ? 12 + 3 * floors : 7 * floors;
        if (U.d + v < n.d) Object.assign(n, { d: U.d + v, prev: u, via: { vertical: true } });
      }
      continue;
    }
    const field = fieldOf(U.level, U.fieldKey, U.seeds);
    for (const o of origins) {
      if (o.level !== U.level) continue;
      const seeds = o.seeds ?? entSeeds(o.ref);
      const r = reach(field, seeds);
      if (!r) continue;
      const n = touch(o.key, { level: o.level, kind: o.kind, ref: o.ref, seeds });
      if (U.d + r.v < n.d) Object.assign(n, { d: U.d + r.v, prev: u, via: { level: U.level, start: r.seed, field } });
    }
    for (const c of conns) {
      if (!c.levels.includes(U.level) || (U.kind === "connector" && U.ref.id === c.id)) continue;
      const r = reach(field, connSeeds(c, U.level));
      if (!r) continue;
      const n = touch(`C:${c.id}@${U.level}:walked`, { level: U.level, kind: "connector", mode: "walked", ref: c, seeds: connSeeds(c, U.level), fieldKey: `C:${c.id}@${U.level}` });
      if (U.d + r.v < n.d) Object.assign(n, { d: U.d + r.v, prev: u, via: { level: U.level, start: r.seed, field } });
    }
  }

  const stretch = (level, start, field, ends) => {
    // walk the field's predecessors from the start cell to whichever end seed it arrives at
    const g = gridOf(B.levels.get(level), B, avoidStairs);
    const cells = [start.i];
    while (field.prev[cells.at(-1)] >= 0) cells.push(field.prev[cells.at(-1)]);
    const last = cells.at(-1);
    const end = ends.filter((s) => s.i === last).sort((a, b) => a.c - b.c)[0] ?? ends[0];
    const mid = smooth(g, cells);
    return { pts: [start.door ?? start.at, ...mid, end.door ?? end.at], start, end };
  };

  if (!found && avoidStairs && (!opts.from || start)) {
    // No step-free way in the data. If there is a way with steps, give it, and say first that it has steps:
    // better than "not mapped" when the floors are joined and only the steps are in the way.
    const any = planRoute(B, goal, { ...opts, avoidStairs: false });
    if (any.ok) return { ...any, stepFree: false, steps: [step("not_step_free", { room: roomName ?? "the door" }), ...any.steps] };
  }
  if (!found && start) return fallbackFrom(B, sLevel, origins[0].ref, origins[0].seeds, room ? [{ level: targetKey }] : exits, roomName, avoidStairs, fieldOf);
  if (!found) return fallback(B, tLevel, room, ents, avoidStairs, entSeeds, fieldOf);

  // walk the chain from where the way starts (an entrance, or a room) to where it ends (a room, or a door out)
  const chain = [];
  for (let k = found; k; k = nodes.get(k).prev) chain.push(k);
  const segments = [];
  const steps = [];
  const named = new Set();
  const first = nodes.get(found);
  const ent = first.kind === "entrance" ? first.ref : null;
  steps.push(ent ? step("enter", enterValues(B, ent, avoidStairs)) : step("leave_room", { room: roomLabel(first.ref) }));
  let lastDir = null;
  let doorInfo = null;
  let exitDoor = null;
  let startAt = null;
  let prev = null; // the last stretch walked: where it ended, and from where it came up to that end
  for (let i = 0; i < chain.length - 1; i += 1) {
    const here = nodes.get(chain[i]);
    const next = nodes.get(chain[i + 1]);
    if (here.via?.vertical) {
      const from = B.levels.get(here.level), to = B.levels.get(next.level);
      // the stair or lift, seen as one walks up to it: on the left, on the right, or ahead (as for a room's door)
      const side = prev && dist(prev.end, prev.approach) >= 0.05 ? (() => { const t = turnDeg(prev.dir, sub(prev.end, prev.approach)); return Math.abs(t) < 35 ? "ahead" : t > 0 ? "right" : "left"; })() : null;
      const st = step("take", { kind: here.ref.kind, connector: here.ref.id, from: from.label, to: to.label, up: Number(next.level) > Number(here.level), ...(side ? { side } : {}) });
      steps.push(prev ? posed(st, prev.end, prev.dir) : st);
      named.clear();
      continue;
    }
    const lv = B.levels.get(here.level);
    const g = gridOf(lv, B, avoidStairs);
    const s = stretch(here.level, here.via.start, here.via.field, next.seeds);
    if (i === 0) startAt = s.pts[0];
    const endRoom = next.kind === "room" ? room : next.kind === "exit" ? null : next.ref.room ? lv.rooms.find((r) => r.id === next.ref.room) : null;
    const skip = new Set();
    if (endRoom) skip.add(lv.rooms.indexOf(endRoom));
    if (here.kind === "connector" && here.ref.room) skip.add(lv.rooms.findIndex((r) => r.id === here.ref.room));
    if (here.kind === "origin") skip.add(lv.rooms.findIndex((r) => r.id === here.ref.id)); // the room one is leaving is not "passed"
    let throughStep = null;
    if ((here.kind === "entrance" || here.kind === "origin") && s.start.through?.length) {
      const rooms = squeeze(s.start.through.map((o) => throughLabel(lv.rooms[o])));
      throughStep = step("enter_through", { room: listWords(rooms), rooms }); // rooms: the same, unjoined, for a page writing another language
      steps.push(throughStep);
      for (const o of s.start.through) { named.add(o); skip.add(o); }
    }
    const fromStep = here.kind === "connector" ? step("start_from", { from: here.ref.kind === "elevator" ? "the elevator" : "the stairs" }) : null;
    if (fromStep) steps.push(fromStep);
    const d = describe(g, lv, s.pts, skip, named);
    // the walker's place and facing where this stretch begins: at the door, in the room, or out of the stair or lift
    for (const st of [i === 0 ? steps[0] : null, throughStep, fromStep]) if (st) posed(st, s.pts[0], d.firstDir);
    // the first stretch, said from the walker's point of view where the map can tell which way they face:
    // having come in by a door (across its wall), or out of a lift (out of its shaft, through its door)
    const firstWalk = d.steps[0]?.key === "walk" && !throughStep ? d.steps[0] : null;
    if (firstWalk && here.kind === "entrance") {
      const go = goWord(inwardAt(lv.outline?.length ? lv.outline : B.outline, s.pts[0]), d.firstDir);
      if (go) { firstWalk.values = { ...firstWalk.values, go, from: "door" }; firstWalk.text = stepText("walk", firstWalk.values); }
    } else if (firstWalk && here.kind === "connector" && here.ref.kind === "elevator") {
      const shaft = here.ref.room ? lv.rooms.find((r) => r.id === here.ref.room) : null;
      const out = shaft ? sub(s.pts[0], shaft.at) : null;
      const go = out && hyp(out[0], out[1]) >= 0.8 ? goWord(out, d.firstDir) : null;
      if (go) { firstWalk.values = { ...firstWalk.values, go, from: "lift" }; firstWalk.text = stepText("walk", firstWalk.values); }
    }
    steps.push(...d.steps);
    lastDir = d.lastDir;
    prev = { end: s.pts.at(-1), approach: s.pts.at(-2) ?? s.pts[0], dir: d.lastDir };
    const segFrom = here.kind === "entrance" ? { kind: "entrance", id: here.ref.id } : here.kind === "origin" ? { kind: "room", id: here.ref.id } : { kind: here.kind, id: here.ref?.id };
    const segTo = next.kind === "room" ? { kind: "room", id: room.id } : next.kind === "exit" ? { kind: "entrance", id: next.ref.id } : { kind: "connector", id: next.ref.id };
    segments.push({ level: here.level, label: lv.label, pts: s.pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), metres: Math.round(lengthOf(s.pts)), from: segFrom, to: segTo });
    if (next.kind === "room") doorInfo = { end: s.end, approach: s.pts.at(-2), door: s.pts.at(-1), level: lv };
    if (next.kind === "exit") exitDoor = next.ref;
  }
  if (exitDoor) steps.push(prev ? posed(step("leave_by", enterValues(B, exitDoor, avoidStairs)), prev.end, prev.dir) : step("leave_by", enterValues(B, exitDoor, avoidStairs)));
  if (doorInfo) {
    const v = sub(doorInfo.door, doorInfo.approach);
    const dir = lastDir ?? v;
    const t = dist(doorInfo.door, doorInfo.approach) < 0.05 ? 0 : turnDeg(dir, v);
    const side = Math.abs(t) < 35 ? "ahead" : t > 0 ? "right" : "left";
    const viaRooms = doorInfo.end.through?.length ? squeeze(doorInfo.end.through.map((o) => throughLabel(doorInfo.level.rooms[o]))) : null;
    const st = viaRooms ? step("arrive_through", { room: roomName, via: listWords(viaRooms), viaRooms }) : step("arrive", { room: roomName, side });
    steps.push(posed(st, doorInfo.door, dist(doorInfo.door, doorInfo.approach) < 0.05 ? dir : v));
  }
  const metres = Math.round(segments.reduce((s, x) => s + x.metres, 0));
  return {
    ok: true,
    building: B.id,
    from: ent
      ? { kind: "entrance", id: ent.id, level: ent.level, at: ent.at, side: compassOf(B, ent.at), entranceKind: ent.kind, ...(ent.name ? { name: ent.name } : {}) }
      : { kind: "room", id: first.ref.id, level: first.level, at: startAt ?? first.ref.at, room: roomLabel(first.ref) },
    to: room
      ? { room: room.ref ?? room.name ?? room.id, id: room.id, level: String(targetKey), door: doorInfo?.door, doorMapped: Boolean(doorInfo?.end?.doorMapped) }
      : { kind: "entrance", id: exitDoor.id, level: exitDoor.level, at: exitDoor.at, side: compassOf(B, exitDoor.at), entranceKind: exitDoor.kind, ...(exitDoor.name ? { name: exitDoor.name } : {}) },
    metres,
    segments,
    steps,
    sources: [...new Set(segments.map((s) => B.levels.get(s.level).source.credit))],
    ...(avoidStairs ? { stepFree: true } : {}),
  };
}

// No mapped way between floors: take the person to the nearest stairs or lift on the entrance floor and say so.
function fallback(B, tLevel, room, ents, avoidStairs, entSeeds, fieldOf) {
  const roomName = roomLabel(room);
  const sameFloor = ents.some((e) => e.level === tLevel.key);
  if (sameFloor) return { ok: false, reason: "no-way-found", building: B.id, metres: 0, segments: [], steps: [step("no_way", { room: roomName })] };
  const byLevel = new Map();
  for (const e of ents) byLevel.set(e.level, (byLevel.get(e.level) ?? 0) + 1);
  const start = [...byLevel.keys()].sort((a, b) => Math.abs(Number(a) - Number(tLevel.key)) - Math.abs(Number(b) - Number(tLevel.key)) || byLevel.get(b) - byLevel.get(a))[0];
  const lv = B.levels.get(start);
  const g = gridOf(lv, B, avoidStairs);
  let shafts = lv.rooms.filter((r) => r.kind === "elevator" || r.kind === "stairs");
  if (avoidStairs && shafts.some((r) => r.kind === "elevator")) shafts = shafts.filter((r) => r.kind === "elevator");
  const base = { ok: false, reason: "between-floors-not-mapped", building: B.id, to: { room: room.ref ?? room.name ?? room.id, id: room.id, level: tLevel.key } };
  const unmapped = (via, roomRef) => step("floors_unmapped", { from: lv.label, to: tLevel.label, room: roomName, ...(via ? { via, at: roomRef } : {}) });
  if (!shafts.length) return { ...base, metres: 0, segments: [], steps: [unmapped(null)] };
  const seeds = [];
  for (const r of shafts) for (const s of roomSeeds(g, lv, r)) seeds.push({ ...s, room: r });
  const field = fieldOf(start, `shafts:${avoidStairs}`, seeds);
  let best = null;
  for (const e of ents.filter((x) => x.level === start)) {
    for (const s of entSeeds(e)) {
      const v = field.d[s.i] + s.c;
      if (v < Infinity && (!best || v < best.v)) best = { v, e, s };
    }
  }
  if (!best) return { ...base, metres: 0, segments: [], steps: [unmapped(null)] };
  const cells = [best.s.i];
  while (field.prev[cells.at(-1)] >= 0) cells.push(field.prev[cells.at(-1)]);
  const end = seeds.filter((s) => s.i === cells.at(-1)).sort((a, b) => a.c - b.c)[0];
  const pts = [best.e.at, ...smooth(g, cells), end.door];
  const steps = [step("enter", enterValues(B, best.e, avoidStairs))];
  const named = new Set();
  const d = describe(g, lv, pts, new Set([lv.rooms.indexOf(end.room)]), named);
  steps.push(...d.steps, unmapped(end.room.kind, end.room.id));
  return {
    ...base,
    from: { kind: "entrance", id: best.e.id, level: best.e.level, at: best.e.at, side: compassOf(B, best.e.at), entranceKind: best.e.kind },
    stopsAt: { kind: end.room.kind, id: end.room.id, level: start, door: end.door },
    metres: Math.round(lengthOf(pts)),
    segments: [{ level: start, label: lv.label, pts: pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), metres: Math.round(lengthOf(pts)), from: { kind: "entrance", id: best.e.id }, to: { kind: end.room.kind, id: end.room.id } }],
    steps,
  };
}

// From a room, with no mapped way to the other floor: take the person to the nearest stairs or lift on
// their own floor and say so. `targets` are where the way should end (the room's floor, or the doors out).
function fallbackFrom(B, sLevel, startRoom, startSeeds, targets, roomName, avoidStairs, fieldOf) {
  const out = !roomName; // the way out, not a room
  const tKeys = [...new Set(targets.map((x) => String(x.level)))];
  const base = { ok: false, building: B.id, from: { kind: "room", id: startRoom.id, level: sLevel.key, at: startRoom.at, room: roomLabel(startRoom) } };
  if (tKeys.includes(sLevel.key)) return { ...base, reason: "no-way-found", metres: 0, segments: [], steps: [step("no_way", { room: roomName ?? "the door" })] };
  const tKey = tKeys.sort((a, b) => Math.abs(Number(a) - Number(sLevel.key)) - Math.abs(Number(b) - Number(sLevel.key)))[0];
  const tLabel = B.levels.get(tKey)?.label ?? tKey;
  const unmapped = (via) => (out
    ? step("floors_unmapped_out", { from: sLevel.label, to: tLabel, ...(via ? { via } : {}) })
    : step("floors_unmapped", { from: sLevel.label, to: tLabel, room: roomName, ...(via ? { via } : {}) }));
  const g = gridOf(sLevel, B, avoidStairs);
  let shafts = sLevel.rooms.filter((r) => (r.kind === "elevator" || r.kind === "stairs") && r.id !== startRoom.id);
  if (avoidStairs && shafts.some((r) => r.kind === "elevator")) shafts = shafts.filter((r) => r.kind === "elevator");
  base.reason = "between-floors-not-mapped";
  if (!shafts.length || !startSeeds.length) return { ...base, metres: 0, segments: [], steps: [step("leave_room", { room: roomLabel(startRoom) }), unmapped(null)] };
  const seeds = [];
  for (const r of shafts) for (const s of roomSeeds(g, sLevel, r)) seeds.push({ ...s, room: r });
  const field = fieldOf(sLevel.key, `shafts:${avoidStairs}`, seeds);
  let best = null;
  for (const s of startSeeds) {
    const v = field.d[s.i] + s.c;
    if (v < Infinity && (!best || v < best.v)) best = { v, s };
  }
  if (!best) return { ...base, metres: 0, segments: [], steps: [step("leave_room", { room: roomLabel(startRoom) }), unmapped(null)] };
  const cells = [best.s.i];
  while (field.prev[cells.at(-1)] >= 0) cells.push(field.prev[cells.at(-1)]);
  const end = seeds.filter((s) => s.i === cells.at(-1)).sort((a, b) => a.c - b.c)[0];
  const pts = [best.s.door ?? best.s.at, ...smooth(g, cells), end.door];
  const steps = [step("leave_room", { room: roomLabel(startRoom) })];
  const skip = new Set([sLevel.rooms.indexOf(end.room), sLevel.rooms.findIndex((r) => r.id === startRoom.id)]);
  const d = describe(g, sLevel, pts, skip, new Set());
  steps.push(...d.steps, unmapped(end.room.kind));
  const metres = Math.round(lengthOf(pts));
  return {
    ...base,
    stopsAt: { kind: end.room.kind, id: end.room.id, level: sLevel.key, door: end.door },
    metres,
    segments: [{ level: sLevel.key, label: sLevel.label, pts: pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), metres, from: { kind: "room", id: startRoom.id }, to: { kind: end.room.kind, id: end.room.id } }],
    steps,
  };
}
