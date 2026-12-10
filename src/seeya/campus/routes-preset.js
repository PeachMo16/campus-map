// Preset routes: a situation ("I have just come in by UC's main door and need room 314", "the exam is over, where
// can a car get me", "the way to the bookstore", "convocation day") turned into a seeya-route/1 route by calling
// the same routers the map uses (graph.js outdoors, indoor.js inside, exits.js for doors). Nothing here stores a
// line: a preset is worked out when it is asked for, so it can never disagree with the map.
//
// Every preset answers { ok, kind, route, derived, code, facts, unknown } or { ok: false, reason, unknown }.
//   facts    what the answer rests on: [{ key, values, text, basis: "official" | "osm" | "plan" | "inferred" }]
//   unknown  what the data does not have and someone should look up: [{ key, text }]
// `text` is English; `key` and `values` are for a page writing another language.
//
//   makePreset({ kind: "room", building: "UC", room: "314" }, ctx)
//   makePreset({ kind: "pickup", building: "uoft-b-ex" }, ctx)              (optionally room: the exam room)
//   makePreset({ kind: "bookstore", from?: placeId }, ctx)
//   makePreset({ kind: "convocation", role: "grad" | "guest" | "view", from?: "uoft-qp-nw" | "here" | placeId }, ctx)
//   makePreset({ kind: "walk", from, to, purpose, title }, ctx)
// ctx: { campus: "utsg" | "utsc" | "utm", lib, graph, base, indoor, exits }  (the page already has all of these)

import { CAMPUSES } from "./campuses.js";
import { buildCampus, EDITION, READ_ON, STEPS, PLACES as CONV_PLACES, SOURCES as CONV_SOURCES } from "./convocation-uoft.js";
import { ROUTE_FORMAT, deriveRoute, encodeRoute, thinLine } from "./routes.js";
import { sideWord } from "./exits.js";

export const PRESET_KINDS = ["room", "pickup", "bookstore", "convocation", "walk"];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const fact = (key, values, text, basis) => ({ key, values, text, basis });
const unknown = (key, text, values = {}) => ({ key, values, text });

/** A building place from a place id or a timetable code ("UC"). */
function buildingOf(lib, ref) {
  if (typeof ref !== "string") return null;
  const p = lib.get(ref) ?? lib.byCode.get(ref.toUpperCase())?.place ?? null;
  return p?.kind === "building" ? p : null;
}
/** The indoor building that is a place's inside: the one with the most rooms, as the page picks it. */
function insideOf(indoor, lib, place) {
  let best = null;
  for (const B of indoor?.buildings() ?? []) {
    if (B.example || lib.byOsm.get(B.id) !== place || !indoor.levels(B).some((l) => !l.empty)) continue;
    if (!best || best.roomCount < B.roomCount) best = B;
  }
  return best;
}
/** routeInside's way, as marks: the start, each stair or lift with the floor it reaches, the end. (The page uses it too,
 * to turn the inside part of a walk just finished into a route someone can leave for others.) */
export function marksOf(r, first, last) {
  const marks = [first];
  let seg = 0;
  for (const s of r.steps) {
    if (s.key !== "take") continue;
    seg += 1;
    const level = r.segments[seg]?.level;
    if (level === undefined) break;
    marks.push({ connector: s.values.connector, level: String(level) });
  }
  marks.push(last);
  return marks;
}
function finish(kind, route, ctx, facts, unknowns, extra = {}) {
  const derived = deriveRoute(route, { indoor: ctx.indoor, lib: ctx.lib, base: ctx.base, names: ctx.names });
  if (!derived.ok) return { ok: false, kind, reason: derived.reason, detail: derived.detail ?? null, facts, unknown: unknowns };
  const enc = encodeRoute(derived.route);
  return { ok: true, kind, route: derived.route, derived, code: enc.ok ? enc.code : null, facts, unknown: unknowns, ...extra };
}
/** An outdoor walk between two points by the map's own router, as a route part. */
function walkPart(graph, a, b, { avoidSteps = false } = {}) {
  let r = graph.route(a, b, { avoidSteps });
  if (!r.ok && avoidSteps) r = graph.route(a, b);
  if (!r.ok) return null;
  return { part: { kind: "out", sec: null, pts: thinLine(r.pts.map((p) => [Math.round(p[0]), Math.round(p[1])]), 1) }, steps: r.steps, metres: r.metres };
}

// ---- from a building's main entrance to a room ------------------------------------------------------------------

/**
 * @param {{ building: string, room: string, entrance?: string, avoidStairs?: boolean }} s   building: place id or code
 */
export function presetRoom({ building, room, entrance = null, avoidStairs = false } = {}, ctx) {
  const { lib, indoor } = ctx;
  const place = buildingOf(lib, building);
  if (!place) return { ok: false, kind: "room", reason: "no_such_building", facts: [], unknown: [] };
  const B = insideOf(indoor, lib, place);
  if (!B) return { ok: false, kind: "room", reason: "no_inside_map", facts: [], unknown: [unknown("inside_not_mapped", `Nobody has mapped the inside of ${place.title} for this page yet.`, { building: place.title })] };
  const floors = B.levelKeys.filter((k) => !B.levels.get(k).empty).map((k) => B.levels.get(k).label);
  const hit = indoor.findRoom(B, String(room ?? ""));
  if (!hit) {
    return { ok: false, kind: "room", reason: "no_such_room", floors, facts: [fact("floors", { building: place.title, floors }, `The plan of ${place.title} has these floors: ${floors.join(", ")}.`, "plan")], unknown: [unknown("room_not_on_plan", `Room ${room} is not on the plan of ${place.title}.`, { room: String(room), building: place.title })] };
  }
  const ents = indoor.entrances(B);
  const main = ents.find((e) => e.kind === "main");
  const unknowns = [];
  let from = entrance ? ents.find((e) => e.id === entrance) : main;
  if (entrance && !from) return { ok: false, kind: "room", reason: "no_such_entrance", facts: [], unknown: [] };
  if (!from) unknowns.push(unknown("main_entrance", `Which door of ${place.title} is the main entrance is not on the plan; the way starts at the door that suits the room.`, { building: place.title }));
  const r = indoor.routeInside(B, { ...(from ? { from: from.id } : {}), to: hit, avoidStairs });
  if (!r.ok) return { ok: false, kind: "room", reason: "cannot_join", detail: r.reason, steps: (r.steps ?? []).map((s) => s.text), facts: [], unknown: unknowns };
  from = ents.find((e) => e.id === r.from.id) ?? from;
  const level = B.levels.get(hit.level);
  const facts = [
    fact("room_floor", { room: r.to.room, floor: level.label, building: place.title }, `Room ${r.to.room} is on floor ${level.label} of ${place.title}.`, "plan"),
    fact("entrance", { name: from.name ?? from.id }, `The way starts at ${from.name ?? from.id}.`, "plan"),
    ...[...new Set(B.sources.map((s) => s.credit))].map((credit) => fact("plan_source", { credit }, `Inside: ${credit}.`, "plan")),
  ];
  if (avoidStairs && r.stepFree === false) unknowns.push(unknown("no_step_free", `No step-free way to ${r.to.room} is on the plan.`, { room: r.to.room }));
  const route = {
    format: ROUTE_FORMAT, campus: lib.pack.id, purpose: "class",
    title: `${place.codes?.[0]?.code ?? place.title} ${from.kind === "main" ? "main entrance" : "door"} to ${r.to.room}`.slice(0, 60),
    note: "", by: "", from: place.id, to: place.id,
    parts: [{ kind: "in", sec: null, building: B.id, marks: marksOf(r, { entrance: from.id }, { room: hit.room.id, level: hit.level }) }],
  };
  return finish("room", route, ctx, facts, unknowns, { steps: r.steps });
}

// ---- after an exam: where a car can pick you up ---------------------------------------------------------------------

function kerbOf(exits, at) {
  let best = null;
  for (const th of exits.things) {
    if ((th.kind !== "road" && th.kind !== "street") || !th.line) continue;
    for (let i = 1; i < th.line.length; i += 1) {
      const a = th.line[i - 1];
      const b = th.line[i];
      const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / len2));
      const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = dist(at, q);
      if (!best || d < best.d) best = { at: q, d, street: th.kind === "street" ? th.name : null };
    }
  }
  return best;
}

/**
 * @param {{ building: string, room?: string }} s   building: place id or code; room: where the person is (the exam room)
 */
export function presetPickup({ building, room = null } = {}, ctx) {
  const { lib, indoor, exits, graph } = ctx;
  const place = buildingOf(lib, building);
  if (!place) return { ok: false, kind: "pickup", reason: "no_such_building", facts: [], unknown: [] };
  const pk = exits.pickup(place);
  const unknowns = [
    unknown("cars_may_stop", "Whether cars may stop at this door (a lay-by, a no-stopping sign) is not on the map."),
    unknown("door_lit", "Whether this door and the kerb are lit at night is not on the map."),
    unknown("door_open_hours", "When this door is unlocked is not on the map."),
  ];
  if (!pk?.door || pk.roadMetres === null) return { ok: false, kind: "pickup", reason: "no_road_door", facts: [], unknown: [unknown("pickup_door", `No door of ${place.title} near a road is on the map.`, { building: place.title }), ...unknowns] };
  const door = pk.door;
  const kerb = kerbOf(exits, door.at);
  const facts = [
    fact("pickup_door", { side: door.side, name: door.name ?? null, text: door.text }, `The door nearest a road: ${door.name ?? `the ${sideWord(door.side)} door`}. ${door.text}.`, "osm"),
    fact("road_metres", { metres: pk.roadMetres, street: pk.street }, `${pk.roadMetres} m from the door to ${pk.street ?? "the road"}.`, "osm"),
  ];
  if (pk.addr) facts.push(fact("address", { addr: pk.addr }, `Address to give the driver: ${pk.addr}.`, "osm"));
  else if (pk.near) facts.push(fact("address_near", { name: pk.near.name, addr: pk.near.addr, metres: pk.near.metres }, `This building has no address on the map; the nearest one is ${pk.near.addr} (${pk.near.name}, ${pk.near.metres} m away).`, "osm"));
  else unknowns.push(unknown("address", `No street address for ${place.title} or near it is on the map.`, { building: place.title }));
  const parts = [];
  // from the room, when the building's inside is mapped and the door is one of its doors
  const B = insideOf(indoor, lib, place);
  if (room && B && door.mapped && door.level !== null) {
    const hit = indoor.findRoom(B, String(room));
    if (!hit) unknowns.push(unknown("room_not_on_plan", `Room ${room} is not on the plan of ${place.title}; the way starts at the door.`, { room: String(room), building: place.title }));
    else {
      const r = indoor.routeInside(B, { from: hit, to: { entrance: door.key } });
      if (r.ok) parts.push({ kind: "in", sec: null, building: B.id, marks: marksOf(r, { room: hit.room.id, level: hit.level }, { entrance: door.key }) });
      else unknowns.push(unknown("room_to_door", `The way from ${room} to this door is not on the plan.`, { room: String(room) }));
    }
  } else if (room) unknowns.push(unknown("inside_not_mapped", `Nobody has mapped the inside of ${place.title} for this page yet; the way starts at the door.`, { building: place.title }));
  if (kerb && kerb.d >= 2) {
    const w = graph ? walkPart(graph, door.at, kerb.at) : null;
    parts.push(w && w.metres <= kerb.d * 3 + 20 ? w.part : { kind: "out", sec: null, pts: [door.at, kerb.at].map((p) => [Math.round(p[0]), Math.round(p[1])]) });
  }
  if (!parts.length) return { ok: false, kind: "pickup", reason: "door_is_kerb", facts, unknown: unknowns };
  const route = { format: ROUTE_FORMAT, campus: lib.pack.id, purpose: "ride", title: `${place.title}: where a car can pick you up`.slice(0, 60), note: "", by: "", from: place.id, to: place.id, parts };
  return finish("pickup", route, ctx, facts, unknowns, { door: { key: door.key, side: door.side, at: door.at, text: door.text }, kerb: kerb ? { at: kerb.at.map((v) => Math.round(v)), street: kerb.street } : null });
}

// ---- the campus bookstore -------------------------------------------------------------------------------------------

// Which place is the bookstore, per campus, and what that rests on. Only what the campus data already holds.
const BOOKSTORE = {
  // utsg-notes.js: the U of T Bookstore, 214 College Street, in the Koffler Student Services Centre (official pages)
  utsg: { id: "uoft-s-bookstore", basis: "official" },
  // utsc-notes.js: the Bookstore's own page gives 40 Pan Am Drive; the building (the Retail and Parking Commons) is the
  // open map's. Without that note, the open map's "University of Toronto Bookstore" point.
  utsc: { id: "utsc-s-bookstore", title: "University of Toronto Bookstore", basis: "official" },
  // utm-notes.js: the university's page, first floor of the William G. Davis Building; else the open map's point there
  utm: { id: "utm-s-bookstore", title: "University of Toronto Bookstore", basis: "official" },
};

export function presetBookstore({ from = null, avoidSteps = false } = {}, ctx) {
  const { lib, graph } = ctx;
  const campus = lib.pack.id;
  const rule = BOOKSTORE[campus];
  const shop = (rule.id ? lib.get(rule.id) : null) ?? (rule.title ? lib.list().find((p) => p.kind === "poi" && p.poi === "shop_books" && p.title === rule.title) : null) ?? null;
  const unknowns = [];
  if (!shop) return { ok: false, kind: "bookstore", reason: "not_known", facts: [], unknown: [unknown("bookstore_place", "Where the bookstore is on this campus is not in the map data.")] };
  const start = from ? lib.get(from) : lib.byCode.get(lib.pack.centreCode)?.place ?? null;
  if (!start) return { ok: false, kind: "bookstore", reason: "bad_from", facts: [], unknown: [] };
  const facts = [];
  if (campus === "utsg") {
    facts.push(fact("bookstore_where", { where: shop.where?.en }, `${shop.title}: ${shop.where?.en}.`, "official"));
    for (const f of shop.facts ?? []) facts.push(fact("bookstore_fact", { text: f.t.en }, f.t.en, f.basis));
    // the open map has a second point with the same name, at 78 Queen's Park; the university's page names only 214 College Street
    const twin = lib.list().find((p) => p.kind === "poi" && p.poi === "shop_books" && /^University of Toronto Bookstore$/i.test(p.title));
    if (twin) unknowns.push(unknown("bookstore_second_point", `The open map also has a "University of Toronto Bookstore" in ${twin.within ? lib.get(twin.within)?.title : "another building"}${twin.addr ? ` (${twin.addr})` : ""}. Whether that is a second shop, a counter or an old entry is not known; the way here goes to 214 College Street, which is what the university's page says.`, { within: twin.within ? lib.get(twin.within)?.title : null, addr: twin.addr }));
  } else {
    const host = lib.get(shop.within ?? shop.host ?? "") ?? null;
    if (shop.kind === "service") {
      // the campus's own note: where it is and what it sells, each fact with what it rests on
      facts.push(fact("bookstore_where", { where: shop.where?.en, name: shop.title, building: host?.title ?? null }, `${shop.title}: ${shop.where?.en}${host ? ` (${host.title})` : ""}.`, "official"));
      for (const f of shop.facts ?? []) facts.push(fact("bookstore_fact", { text: f.t.en }, f.t.en, f.basis));
    } else facts.push(fact("bookstore_where", { name: shop.title, building: host?.title ?? null }, `${shop.title}${host ? `, in ${host.title}` : ""}, as the open map has it.`, "osm"));
    if (campus === "utsc") unknowns.push(unknown("bookstore_official_place", "The university's campus map lists a Bookstore (code BS) but gives it no position this page can read. The building used is the open map's; nobody from this page has checked it."));
    if (campus === "utm") facts.push(fact("bookstore_print_shop", {}, "The university's page for the Print Shop says it is in the Davis Building, Suite 1132, down the hall from the Bookstore.", "official"));
    if (!shop.hours) unknowns.push(unknown("bookstore_hours", "Opening hours are not on the map."));
  }
  const w = walkPart(graph, start.at, shop.at, { avoidSteps });
  if (!w) return { ok: false, kind: "bookstore", reason: "no_way", facts, unknown: unknowns };
  const route = { format: ROUTE_FORMAT, campus, purpose: "shop", title: `To the bookstore from ${start.title}`.slice(0, 60), note: "", by: "", from: start.id, to: shop.id, parts: [w.part] };
  return finish("bookstore", route, ctx, facts, unknowns, { place: shop.id });
}

// ---- convocation -----------------------------------------------------------------------------------------------------

/**
 * Convocation day at St. George, for one role: from the subway (or from where the person is, a place id) through each
 * place the university names, in order, with the times relative to the ceremony and what is not known.
 * @param {{ role?: "grad" | "guest" | "view", from?: string }} s
 */
export function presetConvocation({ role = "grad", from = "uoft-qp-nw" } = {}, ctx) {
  const { lib, graph, base } = ctx;
  if (lib.pack.id !== "utsg") return { ok: false, kind: "convocation", reason: "not_this_campus", facts: [], unknown: [unknown("convocation_campus", "Convocation is held at Convocation Hall on the St. George campus; this page has no convocation day for this campus.")] };
  if (!STEPS[role]) return { ok: false, kind: "convocation", reason: "bad_role", facts: [], unknown: [] };
  const conv = buildCampus(base);
  // a convocation place, as the map's own place: the same subway entrance, mark or building
  const PRE = lib.prefix;
  const libId = (id) => {
    const note = CONV_PLACES.find((p) => p.id === id);
    const a = note?.anchor ?? {};
    const tries = [];
    if (a.transit) tries.push(`${PRE}-t-${a.transit}`);
    if (a.mark) tries.push(`${PRE}-m-${a.mark}`);
    if (a.entrance) { const e = base.entrances.find((x) => x.id === a.entrance); if (e?.b) tries.push(lib.byOsm.get(e.b)?.id); }
    if (a.building) tries.push(lib.byOsm.get(a.building)?.id);
    return tries.find((x) => x && lib.get(x)) ?? id;
  };
  const stops = [];
  for (const s of STEPS[role]) {
    if (!s.place || s.place === "meet") continue;
    const p = conv.get(s.place);
    if (!p?.at) continue;
    stops.push({ step: s.id, id: s.place, place: libId(s.place), names: p.names, at: p.at, by: s.by, after: s.after ?? null, title: s.title, facts: s.facts.map((f) => ({ text: f.t.en, t: f.t, basis: f.basis, src: f.src.map((k) => CONV_SOURCES[k]?.url ?? k) })), unknown: (s.unknown ?? []).map((u) => ({ text: u.en, t: u })) });
  }
  const unknowns = [unknown("edition", EDITION.wording.en)];
  for (const s of STEPS[role]) for (const u of s.unknown ?? []) unknowns.push(unknown(`step_${s.id}`, u.en));
  // the starting point: the subway entrance, a place on the map, or here (no first walk)
  let first = null;
  if (from && from !== "here") {
    const cp = conv.get(from);
    const lp = lib.get(from);
    first = cp?.at ? { id: libId(from), at: cp.at } : lp ? { id: lp.id, at: lp.at } : null;
    if (!first) return { ok: false, kind: "convocation", reason: "bad_from", facts: [], unknown: [] };
  }
  const points = [...(first ? [first] : []), ...stops.map((s) => ({ id: s.place, at: s.at }))];
  const parts = [];
  const legs = [];
  for (let i = 1; i < points.length; i += 1) {
    if (dist(points[i - 1].at, points[i].at) < 5) continue; // the same door: no walk between two steps there
    const w = walkPart(graph, points[i - 1].at, points[i].at);
    if (!w) return { ok: false, kind: "convocation", reason: "no_way", facts: [], unknown: unknowns };
    parts.push(w.part);
    legs.push({ from: points[i - 1].id, to: points[i].id, metres: w.metres, steps: w.steps });
  }
  if (!parts.length) return { ok: false, kind: "convocation", reason: "nothing_to_walk", stops, facts: [], unknown: unknowns };
  const facts = [fact("source", { url: CONV_SOURCES.conv_map.url }, `Places and times: the university's convocation pages, read ${READ_ON}.`, "official")];
  const titles = { grad: "Convocation day: graduate", guest: "Convocation day: guest with a ticket", view: "Convocation day: guest at the live stream" };
  const names = (id) => conv.get(id)?.names?.en ?? null;
  const route = { format: ROUTE_FORMAT, campus: "utsg", purpose: "event", title: titles[role], note: "", by: "", from: points[0].id, to: points.at(-1).id, parts };
  return finish("convocation", route, { ...ctx, names }, facts, unknowns, { stops, legs, role });
}

// ---- any two places --------------------------------------------------------------------------------------------------

/** A walk between two places on the map ("hungry: to this café", "a gift: to this shop"). */
export function presetWalk({ from, to, purpose = "other", title = null, avoidSteps = false } = {}, ctx) {
  const { lib, graph } = ctx;
  const a = lib.get(from);
  const b = lib.get(to);
  if (!a || !b) return { ok: false, kind: "walk", reason: !a ? "bad_from" : "bad_to", facts: [], unknown: [] };
  const w = walkPart(graph, a.at, b.at, { avoidSteps });
  if (!w) return { ok: false, kind: "walk", reason: "no_way", facts: [], unknown: [] };
  const route = { format: ROUTE_FORMAT, campus: lib.pack.id, purpose, title: (title ?? `${a.title} to ${b.title}`).slice(0, 60), note: "", by: "", from: a.id, to: b.id, parts: [w.part] };
  return finish("walk", route, ctx, [], []);
}

/** One entrance for all of them: a situation → a preset. */
export function makePreset(situation, ctx) {
  const s = situation ?? {};
  if (!ctx?.lib || !CAMPUSES[ctx.lib.pack?.id]) return { ok: false, kind: s.kind ?? null, reason: "no_lib", facts: [], unknown: [] };
  switch (s.kind) {
    case "room": return presetRoom(s, ctx);
    case "pickup": return presetPickup(s, ctx);
    case "bookstore": return presetBookstore(s, ctx);
    case "convocation": return presetConvocation(s, ctx);
    case "walk": return presetWalk(s, ctx);
    default: return { ok: false, kind: s.kind ?? null, reason: "bad_kind", facts: [], unknown: [] };
  }
}
