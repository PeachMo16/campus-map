// Seeya campus map: the place library for the St. George campus, built by
// joining Seeya's notes and the code table to positions in OpenStreetMap.
//
// Everything the map page can show or route to comes out of this one
// structure: buildings (with the code a timetable uses), services, the places
// the university lists for convocation days, everyday places, landmarks and
// subway entrances. There is no model here.

import { CAMPUSES } from "./campuses.js";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const centre = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
const round = (p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
const ringArea = (pts) => Math.abs(pts.reduce((s, p, i) => s + (i ? pts[i - 1][0] * p[1] - p[0] * pts[i - 1][1] : 0), 0)) / 2;
const inside = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
function nearestOn(ring, p) {
  let best = null;
  for (let i = 1; i < ring.length; i += 1) {
    const a = ring[i - 1];
    const b = ring[i];
    const len = dist(a, b);
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = dist(p, q);
    if (!best || d < best.d) best = { q, d, a, b };
  }
  return best;
}
function stepOut(hit, ring, by = 3) {
  const len = dist(hit.a, hit.b) || 1;
  const n = [-(hit.b[1] - hit.a[1]) / len, (hit.b[0] - hit.a[0]) / len];
  const one = [hit.q[0] + n[0] * by, hit.q[1] + n[1] * by];
  return inside(one, ring) ? [hit.q[0] - n[0] * by, hit.q[1] - n[1] * by] : one;
}

// Eight directions, by which way one point lies from another (y grows southward).
export function bearing(from, to) {
  const deg = (Math.atan2(to[0] - from[0], -(to[1] - from[1])) * 180) / Math.PI;
  return ["n", "ne", "e", "se", "s", "sw", "w", "nw"][Math.round(((deg + 360) % 360) / 45) % 8];
}

const FOOD = new Set(["restaurant", "fast_food", "food_court", "cafe"]);
const ICON = {
  restaurant: "🍽️", fast_food: "🍔", food_court: "🍱", cafe: "☕", library: "📖", pharmacy: "💊", bank: "🏦", atm: "🏧", clinic: "🩺", doctors: "🩺", dentist: "🦷",
  post_office: "📮", pub: "🍺", bar: "🍸", toilets: "🚻", place_of_worship: "🕊️", theatre: "🎭", cinema: "🎬", bicycle_rental: "🚲", drinking_water: "🚰",
  shop_books: "📚", shop_convenience: "🏪", shop_supermarket: "🛒", shop_copyshop: "🖨️", shop_stationery: "✏️", shop_bakery: "🥐", shop_mobile_phone: "📱",
  shop_optician: "👓", shop_hairdresser: "💇", shop_gift: "🎁", fitness_centre: "🏋️", sports_centre: "🏟️", museum: "🏛️",
};
const MARK_ICON = { statue: "🗿", sculpture: "🗿", installation: "🗿", memorial: "🪦", square: "⬜", park: "🌳", garden: "🌿", green: "🌳", walk: "🚶", monument: "🗿", stele: "🪦", plaque: "🪧" };

/**
 * @param {object} base   OSM_UTSG
 * @param {object} graph  buildGraph(base): used once, to put a door-side point on buildings whose doors nobody has mapped
 */
export function buildUTSG(base, graph, pack = CAMPUSES.utsg) {
  const PRE = pack.prefix;
  const CODES = pack.codes;
  const places = new Map();
  const byCode = new Map();
  const byOsm = new Map();
  const add = (p) => {
    places.set(p.id, p);
    if (p.osm) byOsm.set(p.osm, p);
    return p;
  };

  // ---- buildings: one place per name, however many outlines volunteers drew for it
  const entrancesOf = new Map();
  for (const e of base.entrances) if (e.b) (entrancesOf.get(e.b) ?? entrancesOf.set(e.b, []).get(e.b)).push(e);
  const groups = new Map();
  const codeRows = new Map();
  const extra = pack.codesMore.filter((r) => !CODES.some((c) => c.code === r.code));
  for (const row of [...CODES, ...extra]) (codeRows.get(row.osm) ?? codeRows.set(row.osm, []).get(row.osm)).push(row);
  // a building the open map has no name for still gets one if the university lists it by code
  const nameOf = (b) => b.name ?? codeRows.get(b.id)?.[0]?.official_name ?? null;
  for (const b of base.buildings) { const name = nameOf(b); if (name) (groups.get(name) ?? groups.set(name, []).get(name)).push(b); }

  for (const [name, parts] of groups) {
    parts.sort((a, b) => ringArea(b.pts) - ringArea(a.pts));
    const rows = parts.flatMap((b) => codeRows.get(b.id) ?? []).sort((a, b) => a.code.localeCompare(b.code));
    const main = parts.find((b) => codeRows.has(b.id)) ?? parts[0];
    const doors = parts.flatMap((b) => (entrancesOf.get(b.id) ?? []).map((e) => ({ ...e, ring: b.pts })));
    const usable = doors.filter((e) => !["emergency", "exit", "staircase", "service", "garage"].includes(e.kind));
    const door = usable.find((e) => e.kind === "main") ?? usable[0] ?? null;
    let at;
    let doorBasis;
    if (door) {
      at = stepOut(nearestOn(door.ring, door.at), door.ring);
      doorBasis = "mapped";
    } else {
      // No door mapped: the side of the building that faces the nearest path.
      const c = centre(main.pts);
      const snap = graph.snap(c);
      at = snap ? stepOut(nearestOn(main.pts, snap.at), main.pts) : c;
      doorBasis = "side";
    }
    const id = rows.length ? `${PRE}-b-${rows[0].code.toLowerCase()}` : `${PRE}-o-${main.id}`;
    const place = add({
      id, kind: "building", icon: "🏢", osm: main.id, title: name, names: { en: name }, addr: main.addr ?? parts.find((b) => b.addr)?.addr ?? null,
      at: round(at), pin: round(centre(main.pts)), rings: parts.map((b) => b.pts), doorBasis,
      codes: rows.map((r) => ({ code: r.code, official: r.official_name, status: r.status })),
      access: usable.filter((e) => e.wheelchair === "yes").map((e) => round(e.at)), doors: usable.length,
      levels: main.levels ?? null, basis: "osm", cats: [],
    });
    for (const b of parts) byOsm.set(b.id, place);
    for (const r of rows) byCode.set(r.code, { place, row: r });
    if (/librar/i.test(name)) place.cats.push("library");
    if (/residence|\bhouse\b|\bhall\b.*college|college.*\bhall\b/i.test(name) && !rows.length) place.cats.push("residence");
    if (pack.residences?.some((id) => parts.some((b) => b.id === id)) && !place.cats.includes("residence")) place.cats.push("residence");
  }

  // ---- everyday places, landmarks, subway
  const sameName = new Map([...places.values()].map((b) => [b.title.toLowerCase(), b]));
  for (const p of base.pois) {
    // A library mapped once as a building and once as "a library" is one place: the building keeps the opening hours.
    const twin = sameName.get(p.name.toLowerCase());
    if (twin && (twin.rings.some((ring) => inside(p.at, ring)) || dist(twin.pin, p.at) < 80)) {
      twin.hours ??= p.hours ?? null;
      if (!twin.cats.includes(p.kind)) twin.cats.push(p.kind);
      continue;
    }
    // A cafeteria inside a library is reached through the library's door, not through its wall.
    const host = [...sameName.values()].find((b) => b.rings.some((ring) => inside(p.at, ring))) ?? null;
    add({
      id: `${PRE}-p-${p.id}`, kind: "poi", poi: p.kind, icon: ICON[p.kind] ?? "📍", osm: p.id, title: p.name, names: { en: p.name }, at: host ? host.at : p.at, pin: p.at, within: host?.id ?? null,
      addr: p.no && p.street ? `${p.no} ${p.street}` : null, hours: p.hours ?? null, cuisine: p.cuisine ? p.cuisine.split(";").map((c) => c.trim().toLowerCase()) : [],
      diet: p.diet ?? [], wheelchair: p.wheelchair ?? null, basis: "osm", cats: [p.kind, ...(FOOD.has(p.kind) ? ["eat"] : [])],
    });
  }
  for (const m of base.marks) {
    if (m.kind === "information") continue; // plaques: too small to steer by
    add({ id: `${PRE}-m-${m.id}`, kind: "mark", mark: m.kind, icon: MARK_ICON[m.kind] ?? "📍", osm: m.id, title: m.name, names: { en: m.name }, at: m.at, pin: m.at, basis: "osm", cats: ["landmark"] });
  }
  for (const t of base.transit) {
    add({ id: `${PRE}-t-${t.id}`, kind: "transit", icon: "🚇", osm: t.id, title: t.name || "Subway entrance", names: { en: t.name || "Subway entrance" }, at: t.at, pin: t.at, station: t.kind === "station", wheelchair: t.wheelchair ?? null, basis: "osm", cats: ["subway"] });
  }

  // ---- Seeya's own notes: services and convocation-day places
  const resolve = (anchor) => {
    if (anchor.code) return byCode.get(anchor.code)?.place ?? null;
    const ref = anchor.osm ?? anchor.near;
    return byOsm.get(ref) ?? [...places.values()].find((p) => p.osm === ref) ?? null;
  };
  const lost = [];
  for (const s of pack.services) {
    const host = resolve(s.anchor);
    if (!host) { lost.push(s.id); continue; }
    add({ ...s, kind: "service", title: s.names.en, osm: null, host: host.id, at: host.at, pin: host.kind === "building" ? host.pin : host.at, approx: Boolean(s.approx), basis: "official" });
    // The same shop mapped by a volunteer a few metres away would show up twice in every list.
    const last = s.names.en.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4).at(-1);
    if (last) for (const [id, p] of places) if (p.kind === "poi" && p.title.toLowerCase().includes(last) && dist(p.pin, host.pin ?? host.at) < 90) places.delete(id);
  }
  pack.spots.forEach((s, i) => {
    const host = resolve(s.anchor);
    if (!host) { lost.push(s.names.en); return; }
    add({ id: `${PRE}-c-${i + 1}`, kind: "spot", icon: s.cat === "photo" ? "📷" : "🍽️", title: s.names.en, names: s.names, where: host.names, osm: null, host: host.id, at: host.at, pin: host.kind === "building" ? host.pin : host.at,
      facts: [pack.spotFact], basis: "official", cats: ["ceremony", s.cat] });
  });

  // ---- "what is near here": the things a person can actually see and name
  const landmarks = [...places.values()].filter((p) => (p.kind === "building" && p.codes.length) || (p.kind === "mark" && p.mark !== "green") || (p.kind === "transit" && p.station));
  function near(at, { n = 2, max = 170, not = null } = {}) {
    return landmarks
      .filter((p) => p.id !== not)
      .map((p) => ({ place: p, metres: Math.round(dist(at, p.kind === "building" ? p.pin : p.at)), dir: bearing(at, p.kind === "building" ? p.pin : p.at) }))
      .filter((x) => x.metres <= max && x.metres > 8)
      .sort((a, b) => a.metres - b.metres)
      .slice(0, n);
  }

  /** The named building a point is on, if any. For "tap the map". */
  function buildingAt(p) {
    for (const place of places.values()) {
      if (place.kind !== "building") continue;
      if (place.rings.some((ring) => inside(p, ring))) return place;
    }
    return null;
  }

  const get = (id) => places.get(id) ?? null;
  const locate = (id) => {
    const place = get(id);
    return place ? { place, zone: null, inside: false, level: null, levelName: null, approx: Boolean(place.approx) } : null;
  };
  return {
    places, get, locate, list: () => [...places.values()], byCode, byOsm, near, buildingAt, landmarks, lost,
    pointers: pack.pointers, unplaced: pack.unplaced, edition: pack.edition, stamp: base.meta.osm_newest_edit,
    centre: byCode.get(pack.centreCode)?.place.pin ?? [(base.bounds[0] + base.bounds[2]) / 2, (base.bounds[1] + base.bounds[3]) / 2],
    pack, prefix: PRE, safety: pack.safety, rooms: pack.rooms,
  };
}

// An id of a place this file can produce. Used by the server to refuse junk.
export const UTSG_ID = /^(?:uoft-b-[a-z]{2}|utsc-b-[a-z]{2,3}|utm-b-[a-z]{2}|(?:uoft|utsc|utm)-(?:o-w\d{1,12}|p-[nw]\d{1,12}|m-[a-z0-9-]{1,30}|t-n\d{1,12}|s-[a-z-]{2,20}|c-\d{1,2}|u-(?:\d{1,9}|[nw]\d{1,12})))$/;
