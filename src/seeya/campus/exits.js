// What is outside each door of a building, in words a stranger can check with their eyes:
// "faces the Student Centre, 45 m; Bladen Wing on your right, 20 m". For someone inside a building at
// night who does not know which door leads where. Pure: no DOM, no network. Used by the campus page
// (ui/seeya-campus/go.js) and tests/seeya-campus-exits.test.js.
//
//   const exits = createExits({ base: OSM_UTSC, lib, indoor, insideOf: (place) => buildingIdOrNull });
//   exits.of(lib.byCode.get("SW").place)          → { doors: [{ key, at, side, kind, items, text, ... }], ... }
//   exits.pickup(place)                            → the door nearest a road, and an address to give a driver
//   exits.nearest(point, "bus" | "subway")         → the nearest stop of that kind, or null
//
// Positions are the base map's page metres (x east, y south); the indoor data uses the same frame.
//
// What counts as a door: the building's entrances on the open map (entrance=* nodes; emergency, service,
// garage and loading doors are left out; an exit-only door is kept and said to be one). Where the page has
// an inside map of the building, its entrances are used instead, because a way can be drawn to them from
// a room. A building with no door mapped gets its four sides, each described the same way.
//
// What counts as a thing outside: named buildings, the campus's student centre, squares, gardens, parks
// and named walks, subway entrances (said by their station: "the subway entrance, St. George station"), and a
// road (from the walking network).
// When the base map carries them, also bus and streetcar stops and loops (base.stops: [{ id, kind: "bus_stop" |
// "bus_station" | "tram_stop", name, at, routes?, on?, loop? }], a platform with `loop` counting as that loop; a stop
// with no name is said by its routes, "the bus stop for routes 38 and 95"; a streetcar stop named for its cross
// street is said with the street it is on, `on`: "the streetcar stop College Street at St George Street"), parking lots
// (base.parking: [{ id, name, pts }], or { id, name, at } for a garage mapped as a point; one with
// type "underground" cannot be seen and is left out) and named streets (base.streets: [{ name, pts }],
// or a name on a piece of road: net.edges[i][5], an index into net.names, which is what
// scripts/build-seeya-campus-base.py writes). Only what can be seen from the door: a thing behind the
// building, or behind another building, is not named. A door that opens into a building joined to this
// one says so.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const COMPASS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const COMPASS_WORD = { n: "north", ne: "north-east", e: "east", se: "south-east", s: "south", sw: "south-west", w: "west", nw: "north-west" };
export const compass = (from, to) => COMPASS[Math.round((((Math.atan2(to[0] - from[0], -(to[1] - from[1])) * 180) / Math.PI + 360) % 360) / 45) % 8];
export const roundM = (m) => (m < 10 ? Math.max(1, Math.round(m)) : Math.round(m / 5) * 5);

// doors that are not a way out for the public
const NOT_OUT = new Set(["emergency", "service", "garage", "loading_dock", "staircase", "elevator", "no", "private"]);
// squares, gardens and the like: places a person can stand in and name
const PLACE_KINDS = new Set(["square", "park", "garden", "walk", "statue", "sculpture", "memorial", "monument", "installation"]);
// how much a kind of thing is worth to someone lost, as a factor on its distance (smaller: named first)
const WEIGHT = { loop: 0.5, bus: 0.6, tram: 0.6, student: 0.7, subway: 0.7, street: 0.8, parking: 0.9, place: 1, building: 1, road: 1.1 };
const ROAD = 2; // the walking network's kind for a road (scripts/build-seeya-campus-base.py)

function inside(p, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
function onSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const n = dx * dx + dy * dy;
  const t = n === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n));
  return [a[0] + t * dx, a[1] + t * dy];
}
/** The nearest point of a line (open) or ring (closed) to p, with the segment it is on. */
function nearestOn(pts, p, closed = true) {
  let best = null;
  const n = pts.length;
  for (let i = closed ? 0 : 1; i < n; i += 1) {
    const a = pts[i === 0 ? n - 1 : i - 1];
    const b = pts[i];
    const q = onSeg(p, a, b);
    const d = dist(p, q);
    if (!best || d < best.d) best = { at: q, d, a, b };
  }
  return best;
}
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segsCross(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
const boxOf = (pts) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};
const boxGap = (b, p) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]));
const boxesMeet = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
function ringCrossed(a, b, ring) {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) if (segsCross(a, b, ring[j], ring[i])) return true;
  return false;
}

/** How far a point is from a building's walls: 0 inside it. */
export function ringGap(p, rings) {
  let best = Infinity;
  for (const ring of rings) {
    if (inside(p, ring)) return 0;
    best = Math.min(best, nearestOn(ring, p).d);
  }
  return best;
}

/** The campus's student centre: the building called that, or its nearest equivalent ("Student Commons"). */
export function studentCentreOf(lib) {
  const bs = lib.list().filter((p) => p.kind === "building");
  return bs.find((p) => /^student (centre|center|commons)$/i.test(p.title)) ?? bs.find((p) => /^student (centre|center|commons)\b/i.test(p.title)) ?? null;
}

export function createExits({ base, lib, indoor = null, insideOf = () => null, reach = 120 }) {
  const student = studentCentreOf(lib);
  // ---- the things a door can face, gathered once
  const things = [];
  for (const p of lib.list()) {
    if (p.kind !== "building") continue;
    const pts = p.rings.flat();
    things.push({ kind: p === student ? "student" : "building", name: p.title, id: p.id, rings: p.rings, box: boxOf(pts) });
  }
  for (const m of base.marks ?? []) if (m.name && PLACE_KINDS.has(m.kind)) things.push({ kind: "place", mark: m.kind, name: m.name, at: m.at, box: [m.at[0], m.at[1], m.at[0], m.at[1]] });
  // a subway entrance is said by its station, the nearest one within 350 m (the station's own point is the station)
  const stations = (base.transit ?? []).filter((tr) => tr.kind === "station" && tr.name);
  for (const tr of base.transit ?? []) {
    const st = tr.kind === "station" ? tr : stations.map((x) => ({ x, d: dist(x.at, tr.at) })).filter((x) => x.d <= 350).sort((a, b) => a.d - b.d)[0]?.x ?? null;
    things.push({ kind: "subway", name: tr.name || "", station: st?.name ?? "", isStation: tr.kind === "station", at: tr.at, box: [tr.at[0], tr.at[1], tr.at[0], tr.at[1]] });
  }
  // a platform inside a loop (s.loop: the loop's id) is the loop, by the loop's name
  const loopOf = new Map((base.stops ?? []).filter((s) => s.kind === "bus_station").map((s) => [s.id, s]));
  for (const s of base.stops ?? []) {
    const lp = s.loop ? loopOf.get(s.loop) : null;
    const kind = s.kind === "tram_stop" ? "tram" : s.kind === "bus_station" || lp ? "loop" : "bus";
    things.push({ kind, name: (lp ? lp.name : s.name) || "", routes: (lp ? lp.routes : s.routes) ?? [], on: kind === "tram" ? s.on ?? null : null, at: s.at, box: [s.at[0], s.at[1], s.at[0], s.at[1]] });
  }
  for (const k of base.parking ?? []) {
    if (k.type === "underground") continue; // under a lawn or a building: nothing to see from a door
    if (k.pts?.length >= 3) things.push({ kind: "parking", name: k.name || "", rings: [k.pts], box: boxOf(k.pts) });
    else if (k.at) things.push({ kind: "parking", name: k.name || "", at: k.at, box: [k.at[0], k.at[1], k.at[0], k.at[1]] }); // a garage mapped as a point
  }
  for (const s of base.streets ?? []) if (s.name && s.pts?.length >= 2) things.push({ kind: "street", name: s.name, line: s.pts, box: boxOf(s.pts) });
  // a piece of road carries its street's name as edge[5], an index into net.names, when the map has one
  const names = base.net?.names ?? [];
  for (const e of base.net?.edges ?? []) {
    if (e[3] !== ROAD || !(e[4]?.length >= 2)) continue;
    const name = e[5] != null ? names[e[5]] : null;
    things.push({ kind: name ? "street" : "road", name: name || "", line: e[4], box: boxOf(e[4]) });
  }
  const blockers = (base.buildings ?? []).map((b) => ({ id: b.id, pts: b.pts, box: boxOf(b.pts) }));
  const placeOfOsm = (id) => lib.byOsm?.get(id) ?? null;
  // a place's outlines on the open map (a building drawn as several parts has several)
  const osmOf = new Map();
  for (const [k, v] of lib.byOsm ?? []) (osmOf.get(v.id) ?? osmOf.set(v.id, []).get(v.id)).push(k);

  /** What a stop or an entrance carries besides its name: routes, the street it is on, its station. */
  function extra(th) {
    const x = {};
    if (th.routes?.length) x.routes = th.routes;
    if (th.on) x.on = th.on;
    if (th.station) x.station = th.station;
    if (th.isStation) x.isStation = true;
    return x;
  }
  /** The nearest point of a thing to p. */
  function pointOf(th, p) {
    if (th.at) return { at: th.at, d: dist(th.at, p) };
    if (th.line) { const n = nearestOn(th.line, p, false); return { at: n.at, d: n.d }; }
    let best = null;
    for (const ring of th.rings) {
      if (inside(p, ring)) return { at: p, d: 0 };
      const n = nearestOn(ring, p);
      if (!best || n.d < best.d) best = { at: n.at, d: n.d };
    }
    return best;
  }
  /** Is the line from a to b clear of every building but the ones named? */
  function clear(a, b, skip) {
    const box = boxOf([a, b]);
    for (const bl of blockers) {
      if (skip.has(bl.id) || !boxesMeet(box, bl.box)) continue;
      if (ringCrossed(a, b, bl.pts) || inside(b, bl.pts)) return false;
    }
    return true;
  }

  /** The way a door faces: away from its building's wall. */
  function outward(at, rings, middle) {
    let best = null;
    for (const ring of rings) { const n = nearestOn(ring, at); if (!best || n.d < best.d) best = n; }
    if (best && best.d < 8) {
      const len = dist(best.a, best.b) || 1;
      let u = [-(best.b[1] - best.a[1]) / len, (best.b[0] - best.a[0]) / len];
      const probe = [best.at[0] + u[0] * 1.5, best.at[1] + u[1] * 1.5];
      if (rings.some((r) => inside(probe, r))) u = [-u[0], -u[1]];
      return { u, wall: best.at };
    }
    const v = [at[0] - middle[0], at[1] - middle[1]];
    const n = Math.hypot(v[0], v[1]) || 1;
    return { u: [v[0] / n, v[1] / n], wall: at };
  }

  /** What a person standing outside a door sees: up to three things, nearest first. */
  function around(at, place, middle) {
    const own = osmOf.get(place.id) ?? [];
    const { u, wall } = outward(at, place.rings, middle);
    const q = [wall[0] + u[0] * 2.5, wall[1] + u[1] * 2.5];
    // a door between this building and another one joined to it opens into that one, not outdoors
    const into = blockers.find((bl) => !own.includes(bl.id) && boxGap(bl.box, q) === 0 && inside(q, bl.pts));
    if (into) {
      const pl = placeOfOsm(into.id);
      return [{ kind: "into", name: pl && pl.id !== place.id ? pl.title : "", id: pl?.id ?? null, metres: 0, rel: "ahead", dir: compass(wall, q) }];
    }
    const seen = [];
    for (const th of things) {
      if (th.id === place.id) continue;
      if (boxGap(th.box, q) > reach) continue;
      const pt = pointOf(th, q);
      if (!pt || pt.d > reach) continue;
      if (th.kind === "road" && pt.d > 40) continue; // an unnamed road is only worth saying when it is right there
      const v = [pt.at[0] - q[0], pt.at[1] - q[1]];
      const len = Math.hypot(v[0], v[1]);
      let rel = "ahead";
      if (len > 1) {
        const ang = (Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180) / Math.PI; // > 0: to the right (y points south)
        if (Math.abs(ang) > 135) continue; // behind the person, back across the building
        rel = Math.abs(ang) <= 60 ? "ahead" : ang > 0 ? "right" : "left";
        // seen from the door, not through a wall: the line must not cross this building or another one
        const skip = new Set([...own, ...(th.id ? osmOf.get(th.id) ?? [] : [])]);
        const tip = [pt.at[0] - (v[0] / len) * 0.6, pt.at[1] - (v[1] / len) * 0.6]; // stop just short of the thing's own wall
        if (!clear(q, tip, skip)) continue;
      }
      seen.push({ kind: th.kind, name: th.name, id: th.id ?? null, ...extra(th), metres: roundM(pt.d), rel, dir: compass(q, pt.at), score: Math.max(pt.d, 4) * (WEIGHT[th.kind] ?? 1) });
    }
    seen.sort((a, b) => a.score - b.score);
    const out = [];
    for (const s of seen) {
      if (out.length >= 3) break;
      if ((s.kind === "road" || s.kind === "street") && out.some((o) => o.kind === "road" || o.kind === "street")) continue;
      if (s.kind === "road" && seen.some((o) => o.kind === "street" && o.metres <= s.metres + 10)) continue;
      if (out.some((o) => o.name && o.name === s.name)) continue;
      if (s.kind === "subway" && s.station && out.some((o) => o.kind === "subway" && o.station === s.station)) continue; // two entrances of one station read the same
      out.push(s);
    }
    out.sort((a, b) => a.metres - b.metres);
    return out.map(({ score, ...rest }) => rest);
  }

  /** The doors of a building, from the inside map when the page has one, else from the open map. */
  function doorsOf(place) {
    const B = insideOf(place);
    if (B && indoor) {
      return { inside: B, doors: indoor.entrances(B).map((e) => ({ key: e.id, at: e.at, level: e.level, kind: e.kind, name: e.name ?? null, wheelchair: e.wheelchair ?? null, mapped: true })) };
    }
    const own = new Set(osmOf.get(place.id) ?? []);
    const doors = [];
    for (const e of base.entrances ?? []) {
      if (NOT_OUT.has(e.kind)) continue;
      const mine = e.b ? own.has(e.b) || placeOfOsm(e.b) === place : place.rings.some((r) => inside(e.at, r) || nearestOn(r, e.at).d < 3);
      if (!mine) continue;
      if (doors.some((d) => dist(d.at, e.at) < 2)) continue; // one door mapped twice
      doors.push({ key: e.id, at: e.at, level: null, kind: e.kind, name: e.name ?? null, wheelchair: e.wheelchair ?? null, mapped: true });
    }
    return { inside: null, doors };
  }
  /** No door mapped: the middle of each of the four sides, where the side meets a line out from the middle. */
  function sidesOf(place, middle) {
    const out = [];
    for (const [side, d] of [["n", [0, -1]], ["e", [1, 0]], ["s", [0, 1]], ["w", [-1, 0]]]) {
      let far = null;
      for (const ring of place.rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
          const a = ring[j];
          const b = ring[i];
          // where the ray middle + t·d meets the edge a→b
          const ex = b[0] - a[0];
          const ey = b[1] - a[1];
          const den = d[0] * ey - d[1] * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((a[0] - middle[0]) * ey - (a[1] - middle[1]) * ex) / den;
          const s = ((a[0] - middle[0]) * d[1] - (a[1] - middle[1]) * d[0]) / den;
          if (t > 0 && s >= 0 && s <= 1 && (!far || t > far)) far = t;
        }
      }
      if (far) out.push({ key: `side-${side}`, at: [middle[0] + d[0] * far, middle[1] + d[1] * far], level: null, kind: "side", name: null, wheelchair: null, mapped: false, side });
    }
    return out;
  }

  const memo = new Map();
  /**
   * The ways out of a building and what is outside each. With `from` (a point), the nearest door first;
   * without, the main entrance first and then round the building from the north.
   */
  function of(place, { from = null } = {}) {
    if (!place || place.kind !== "building") return null;
    let base0 = memo.get(place.id);
    if (!base0) {
      const box = boxOf(place.rings.flat());
      const middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      const { inside: B, doors: found } = doorsOf(place);
      const doors = (found.length ? found : sidesOf(place, middle)).map((d) => {
        // the side the door's own name gives ("Main entrance, south, under the tower") comes first, as it does in the
        // steps inside: one door is never "south" in one sentence and "south-east" in the next
        const said = /\b(north-east|north-west|south-east|south-west|north|south|east|west)\b/i.exec(d.name ?? "");
        const side = d.side ?? (said ? Object.keys(COMPASS_WORD).find((k) => COMPASS_WORD[k] === said[1].toLowerCase()) : null) ?? compass(middle, d.at);
        const items = around(d.at, place, middle);
        return { ...d, side, items, text: describe(items) };
      });
      base0 = { place, inside: B, middle, mappedDoors: found.length, doors };
      memo.set(place.id, base0);
    }
    const order = (d) => (d.kind === "main" ? 0 : 1) * 1000 + ((COMPASS.indexOf(d.side) + 8) % 8) * 10;
    const doors = base0.doors.map((d) => ({ ...d, metres: from ? Math.round(dist(from, d.at)) : null }));
    doors.sort((a, b) => (from ? a.metres - b.metres : order(a) - order(b)) || a.key.localeCompare(b.key));
    return { ...base0, doors };
  }

  /**
   * Where a car can come: the door nearest a road, and the words to give a driver: the building's own
   * address from the open map, else the building's name and the nearest street address around it.
   */
  function pickup(place) {
    const o = of(place);
    if (!o) return null;
    let door = null;
    for (const d of o.doors) {
      if (d.items[0]?.kind === "into") continue; // not outdoors
      for (const th of things) {
        if (th.kind !== "road" && th.kind !== "street") continue;
        if (boxGap(th.box, d.at) > 150) continue;
        const pt = pointOf(th, d.at);
        if (pt && (!door || pt.d < door.metres)) door = { door: d, metres: Math.round(pt.d), street: th.kind === "street" ? th.name : null };
      }
    }
    let near = null;
    if (!place.addr) {
      for (const p of lib.list()) {
        if (p.kind !== "building" || !p.addr || p === place) continue;
        const d = dist(p.pin ?? p.at, place.pin ?? place.at);
        if (d < 300 && (!near || d < near.metres)) near = { name: p.title, addr: p.addr, metres: Math.round(d) };
      }
    }
    return { place, addr: place.addr ?? null, near, door: door?.door ?? o.doors[0] ?? null, roadMetres: door?.metres ?? null, street: door?.street ?? null };
  }

  /** The nearest bus stop or loop ("bus"), streetcar stop ("tram"), or subway entrance ("subway"), to a point; null when the map has none. */
  function nearest(p, kind) {
    const want = kind === "bus" ? new Set(["bus", "loop"]) : new Set([kind]);
    let best = null;
    for (const th of things) {
      if (!want.has(th.kind)) continue;
      const d = dist(th.at, p);
      if (!best || d < best.metres) best = { kind: th.kind, name: th.name, ...extra(th), at: th.at, metres: Math.round(d) };
    }
    return best;
  }

  /** A building's mapped doors only (key, position, kind), without working out what is outside each: cheap enough for every building at once. */
  const doors = (place) => (place?.kind === "building" ? doorsOf(place).doors : []);

  /**
   * The doors of a building that are not ways out for everyone: the open map's emergency exits (entrance=emergency) and,
   * where the page has an inside map, that map's own emergency and exit-only doors. Never part of a route; each with what
   * is outside it, so a person can recognise it.
   */
  const emMemo = new Map();
  function emergency(place) {
    if (!place || place.kind !== "building") return [];
    if (emMemo.has(place.id)) return emMemo.get(place.id);
    const own = new Set(osmOf.get(place.id) ?? []);
    const out = [];
    for (const e of base.entrances ?? []) {
      if (e.kind !== "emergency") continue;
      const mine = e.b ? own.has(e.b) || placeOfOsm(e.b) === place : place.rings.some((r) => inside(e.at, r) || nearestOn(r, e.at).d < 3);
      if (mine && !out.some((d) => dist(d.at, e.at) < 2)) out.push({ key: e.id, at: e.at, kind: "emergency", level: e.level ?? null, note: e.note ?? null, src: "osm" });
    }
    const B = insideOf(place);
    if (B && indoor) {
      for (const e of indoor.building(B)?.entrances ?? []) {
        if (e.kind !== "emergency" && e.kind !== "exit") continue;
        const same = out.find((d) => d.key === e.id || dist(d.at, e.at) < 2);
        if (same) { same.plan = true; same.level ??= e.level ?? null; continue; }
        out.push({ key: e.id, at: e.at, kind: e.kind, level: e.level ?? null, note: null, src: "plan", plan: true });
      }
    }
    const box = boxOf(place.rings.flat());
    const middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const list = out.map((d) => { const items = around(d.at, place, middle); return { ...d, side: compass(middle, d.at), items, text: describe(items) }; });
    emMemo.set(place.id, list);
    return list;
  }

  return { of, doors, emergency, pickup, nearest, student, things, counts: Object.fromEntries(Object.keys(WEIGHT).map((k) => [k, things.filter((x) => x.kind === k).length])) };
}

/** "38", "38 and 95", "38, 95 and 905". */
const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const routesWords = (rs) => `${rs.length === 1 ? "route" : "routes"} ${andList(rs)}`;
/** A stop, a loop or an entrance as a person says it, in English. */
export function thingName(it) {
  if (it.kind === "road") return "a road";
  if (it.kind === "bus") return it.name ? `the bus stop ${it.name}` : it.routes?.length ? `the bus stop for ${routesWords(it.routes)}` : "the bus stop";
  if (it.kind === "tram") return it.name ? `the streetcar stop ${it.on ? `${it.on} at ${it.name}` : it.name}` : it.routes?.length ? `the streetcar stop for ${routesWords(it.routes)}` : "the streetcar stop";
  if (it.kind === "loop") return `the bus loop${it.name ? ` (${it.name})` : ""}`;
  if (it.kind === "subway") return it.isStation && it.station ? `${it.station} station` : it.station ? `the subway entrance, ${it.station} station` : `the subway entrance${it.name ? ` ${it.name}` : ""}`;
  if (it.kind === "parking") return it.name || "a parking lot";
  return it.name;
}
/** One door's surroundings in English: what the page writes in other languages from the same items. */
export function describe(items) {
  if (!items.length) return "Nothing named within 120 m of this door";
  if (items[0].kind === "into") return `Opens into ${items[0].name || "a building joined to this one"}`;
  const name = thingName;
  const parts = items.map((it, i) => {
    if (it.rel === "ahead") return ["road", "street", "bus", "tram", "loop"].includes(it.kind) && i === 0 ? `opens onto ${name(it)}, ${it.metres} m` : `faces ${name(it)}, ${it.metres} m`;
    return `${name(it)} on your ${it.rel}, ${it.metres} m`;
  });
  const s = parts.join("; ");
  return s[0].toUpperCase() + s.slice(1);
}

export const sideWord = (s) => COMPASS_WORD[s] ?? s;
