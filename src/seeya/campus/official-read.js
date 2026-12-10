// Seeya campus map: the questions the page can ask of the university's own campus map (map.utoronto.ca),
// without the data. The data is one module per campus (official-utsg.js, official-utsc.js, official-utm.js,
// built by scripts/build-seeya-campus-official.py); official.js brings all three together with these
// functions, and the map page loads only the one campus it shows, after its first paint. Pure: no DOM, no
// network.
//
// An official module is { campus, fetched, source, layers: { path: count }, places: [...] }, where a place is
// { id, name, code?, at, level?, layers: ["Food/Full Meals", ...], address?, phone?, hours?, text?, where?: [{ label, text, note? }] }.
// Text is as the university wrote it. Positions are the page's metres (x east, y south), the same frame as
// the open-map base and the place library (buildUTSG).
//
// The university's map lists one building once per layer it appears in, each time under its own id: the
// Instructional Centre is a building, an AED location and an emergency shelter point. So "one place" here is
// one id, and a building's facts are gathered over every id that carries its code (whereCanIFind).

/** The link that opens a place on the university's own map. */
export const linkFor = (official, place) => official.source.link.replace("{id}", String(place.id));

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inside = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
function edgeGap(p, ring) {
  let best = Infinity;
  for (let i = 1; i < ring.length; i += 1) {
    const a = ring[i - 1];
    const b = ring[i];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2));
    best = Math.min(best, dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
  }
  return best;
}

/** The top-level layer of a path: "Food/Full Meals" → "Food". */
export const topOf = (path) => path.split("/")[0];

/** Places in a layer: the layer itself and every layer under it ("Food" includes "Food/Full Meals"). */
export function layer(official, path) {
  return official.places.filter((p) => p.layers.some((l) => l === path || l.startsWith(`${path}/`)));
}

/**
 * The building on the page each official place belongs to. In order: the building code the university gives
 * ("Sandford Fleming Building | SF", or "SF | Building #009" in the text) when the page knows that code; the
 * page building whose footprint holds the point; the page building nearest the point within `within` metres
 * (measured to its outline); else none.
 * @returns {Array<{ place, building: object|null, how: "code"|"footprint"|"near"|null, metres: number|null }>}
 */
export function matchBuildings(official, lib, { within = 40 } = {}) {
  const buildings = lib.list().filter((p) => p.kind === "building");
  // each building's box, so a point is tested against the outlines of the few buildings it could be in
  const boxes = new Map(buildings.map((b) => { const xs = b.rings.flat(); return [b, [Math.min(...xs.map((q) => q[0])), Math.min(...xs.map((q) => q[1])), Math.max(...xs.map((q) => q[0])), Math.max(...xs.map((q) => q[1]))]]; }));
  const gapToBox = (p, x) => Math.hypot(Math.max(x[0] - p[0], 0, p[0] - x[2]), Math.max(x[1] - p[1], 0, p[1] - x[3]));
  return official.places.map((place) => {
    const coded = place.code ? lib.byCode.get(place.code)?.place ?? null : null;
    if (coded) return { place, building: coded, how: "code", metres: place.at ? Math.round(Math.min(...coded.rings.map((r) => (inside(place.at, r) ? 0 : edgeGap(place.at, r))))) : null };
    if (!place.at) return { place, building: null, how: null, metres: null };
    const holder = buildings.find((b) => gapToBox(place.at, boxes.get(b)) === 0 && b.rings.some((r) => inside(place.at, r)));
    if (holder) return { place, building: holder, how: "footprint", metres: 0 };
    let best = null;
    for (const b of buildings) {
      if (gapToBox(place.at, boxes.get(b)) > within) continue;
      const d = Math.min(...b.rings.map((r) => edgeGap(place.at, r)));
      if (d <= within && (!best || d < best.metres)) best = { building: b, metres: d };
    }
    return best ? { place, building: best.building, how: "near", metres: Math.round(best.metres) } : { place, building: null, how: null, metres: null };
  });
}

/**
 * What the university's "Where can I find...?" lists say is in a building, over every id that carries its code
 * (one line once, however many layers repeat it).
 * @returns {Array<{ label, text, note?, from: number[] }>}
 */
export function whereCanIFind(official, buildingCode) {
  const out = [];
  for (const p of official.places) {
    if (p.code !== buildingCode || !p.where) continue;
    for (const w of p.where) {
      const same = out.find((o) => o.label === w.label && o.text === w.text);
      if (same) same.from.push(p.id);
      else out.push({ ...w, from: [p.id] });
    }
  }
  return out;
}

/** The n places of a layer nearest a point (page metres), nearest first. */
export function nearest(official, path, at, n = 3) {
  return layer(official, path)
    .filter((p) => p.at)
    .map((p) => ({ place: p, metres: Math.round(dist(at, p.at)) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, n);
}

// ---- the university's layers as the page's everyday categories
//
// `intent` is an id in INTENTS (utsg-notes.js), the kind of thing a person types; `cats` are the place
// categories the page's search already answers to (find.js ofKind: p.cats). `taste` is a TASTES id. A rule
// is matched against a layer's last part, or, with `top`, against its first part as well.
const RULES = [
  { re: /^microwaves?$/i, intent: "microwave", cats: ["microwave"] },
  { re: /multi-?faith|prayer/i, intent: "prayer", cats: ["prayer"] },
  { re: /^ablution$/i, intent: "washroom", cats: ["washroom"] },
  { re: /infant.?feeding|lactation/i, intent: "lactation", cats: ["lactation"] },
  { re: /baby change/i, intent: "washroom", cats: ["washroom"] },
  { re: /menstrual/i, intent: "washroom", cats: ["washroom"] },
  { re: /accessible$|single.?user|gender|multi.?stall|^(men|women)'s$/i, top: /^(washrooms|accessibility)$/i, intent: "washroom", cats: ["washroom"] },
  { re: /^water fountains?$/i, intent: "water", cats: ["water"] },
  { re: /^librar(y|ies)$/i, intent: "library", cats: ["library"] },
  { re: /^study spaces?$/i, intent: "library", cats: ["study"] },
  { re: /bookstore/i, intent: "books", cats: ["books"] },
  { re: /^print shop$/i, intent: "print", cats: ["print"] },
  { re: /^technology help$/i, intent: "help", cats: ["help"] },
  { re: /^tcard office$/i, intent: "tcard", cats: ["tcard"] },
  { re: /^registrars?$/i, intent: "registrar", cats: ["registrar"] },
  { re: /^health & (wellness|counselling)$/i, intent: "health", cats: ["health"] },
  { re: /^campus safety$/i, intent: null, cats: ["safety-office"] },
  { re: /^public transit$/i, intent: "subway", cats: [] },
  { re: /^athletics$/i, intent: "gym", cats: [] },
  { re: /convocation/i, intent: "ceremony", cats: ["ceremony"] },
  { re: /^beverages$/i, intent: "coffee", cats: ["eat"] },
  { re: /^halal options$/i, intent: "food", cats: ["eat"], taste: "halal" },
  { re: /^(vegan|vegetarian) options$/i, intent: "food", cats: ["eat"], taste: "vegetarian" },
  { re: /^(full meals|light meals|snacks|what's open|open during summer|off campus dining|gluten-free options|kosher options)$/i, intent: "food", cats: ["eat"] },
];

/** The page's category for one layer path, or null when the page has none for it yet. */
export function categoryOf(path) {
  const parts = path.split("/");
  const leaf = parts.at(-1);
  for (const r of RULES) {
    if (!r.re.test(leaf)) continue;
    if (r.top && !r.top.test(parts[0])) continue;
    return { intent: r.intent, cats: r.cats, ...(r.taste ? { taste: r.taste } : {}) };
  }
  return null;
}

/** Every layer of a campus with its category, and the layers that have none yet. */
export function categoryMap(official) {
  const mapped = {};
  const unmapped = [];
  for (const path of Object.keys(official.layers)) {
    if (!official.layers[path]) continue; // a heading with sub-layers and no places of its own
    const c = categoryOf(path);
    if (c) mapped[path] = c;
    else unmapped.push(path);
  }
  return { mapped, unmapped };
}

// ---- the page's own notes against the university's map

const ROOM = /\b([A-Z]{2,3})[\s-]?(B?\d{2,4}[A-Z]?)\b((?:\s*(?:\/|,|and|&)\s*B?\d{2,4}[A-Z]?\b)*)/g;
const BARE_ROOM = /\b(?:room|rooms|suite)\s+(B?\d{1,4}[A-Z]?)\b/gi;
const PHONE = /\b\d{3}-\d{3}-\d{4}\b/g;
const NOT_ROOM = new Set(["ON", "UTSC", "UTM", "IT", "TTC", "GO"]);

/** Room numbers in a text, as CODE+NUMBER ("SL 279/281" → SL279, SL281; "room 20" in FH → FH20). */
export function roomsIn(text, code = null) {
  const out = new Set();
  for (const m of String(text ?? "").matchAll(ROOM)) {
    if (NOT_ROOM.has(m[1])) continue;
    out.add(m[1] + m[2]);
    for (const more of m[3].matchAll(/B?\d{2,4}[A-Z]?/g)) out.add(m[1] + more[0]);
  }
  if (code) for (const m of String(text ?? "").matchAll(BARE_ROOM)) out.add(code + m[1].toUpperCase());
  return out;
}
const phonesIn = (text) => new Set(String(text ?? "").match(PHONE) ?? []);
// a room is compared by its number: the same room is "SC247" on one page and "room 247" in building XR on another
const numbers = (rooms) => new Set([...rooms].map((r) => r.replace(/^[A-Z]{2,3}(?=B?\d)/, "")));
const officialText = (p) => [p.name, p.address, p.phone, p.text, ...(p.where ?? []).map((w) => `${w.label}: ${w.text}`)].filter(Boolean).join("\n");
const noteText = (s) => [s.where?.en, ...(s.facts ?? []).map((f) => f.t?.en)].filter(Boolean).join("\n");
const meet = (a, b) => [...a].some((x) => b.has(x));
// words that say where in a building, not which spot: they do not tell two spots apart
const COMMON = new Set(["the", "and", "from", "with", "near", "next", "across", "around", "corner", "beside", "between", "inside", "outside", "above", "below", "down", "hall", "floor", "level", "main",
  "ground", "lower", "upper", "first", "second", "third", "fourth", "fifth", "room", "rooms", "suite", "building", "centre", "center", "wing", "complex", "entrance", "south", "north", "east", "west",
  "lobby", "atrium", "area", "seating", "space", "spaces", "study", "prayer", "reflection", "washroom", "washrooms", "microwave", "microwaves", "single", "user", "multi", "gender", "during",
  "exams", "office", "offices", "student", "students", "university", "campus", "this", "that", "they", "their", "there", "these", "those", "open", "available", "located"]);
const wordsOf = (text, skip) => new Set((String(text ?? "").toLowerCase().match(/[a-z][a-z'’]{3,}/g) ?? []).filter((w) => !COMMON.has(w) && !skip.has(w)));
const ALL_GENDER = /all.?gender|gender.?neutral|single.?user/i;
const ONE_PER_BUILDING = new Set(["health", "lostfound", "registrar", "tcard", "safety-office", "books"]);
// how a single office is named in a building's list of offices
const OFFICE_WORDS = { lostfound: /\blost\s*(?:&|and)\s*found\b/i, tcard: /\btcard\b/i, health: /\bhealth\s*(?:&|and)\s*(?:wellness|counselling)\b/i, books: /\bbookstore\b/i };

/**
 * The page's own notes (the pack's services, among them the "everyday" ones) against the university's map.
 * A note is compared with the official places of the same kind (by layer category) on the same page building,
 * or, for a note anchored to a shop or a point, within 40 m of it. For a named office ("Office of the
 * Registrar", "TCard") an official place of that name within 120 m is preferred to anything else.
 *   agree      the official place gives the same room number, phone number, street address or telling words
 *              ("Tim Hortons", "study pods"); `basis` says which, and "building" when only the building is shared
 *   differ     a single office (health centre, registrar, TCard, campus safety, bookstore, lost and found) for
 *              which the official place gives a different room or phone number: both texts given
 *   elsewhere  the same for a kind a building has several of (prayer rooms, microwaves, washrooms): the
 *              university lists one at another room, which is not a contradiction; both texts given
 *   absent     the university's map lists nothing of that kind there
 * A single office with no place of its own on the map is looked for in the buildings' lists of offices
 * ("Lost & Found | 3rd Floor"): in the note's building it agrees (`basis` "mention"), in another it differs.
 * `added` lists official places of the everyday kinds the notes cover, in buildings where the notes have none.
 */
export function compareNotes(official, lib, matches = matchBuildings(official, lib)) {
  const buildingOf = new Map(matches.map((m) => [m.place.id, m.building]));
  const kindsOf = (p) => new Set(p.layers.flatMap((l) => categoryOf(l)?.cats ?? []));
  const titles = new Set(lib.list().filter((p) => p.kind === "building").map((p) => p.title.toLowerCase()));
  const keyOf = (s) => s.names.en.split(/[:,(]/)[0].trim().toLowerCase();
  const onlyBuilding = (p) => p.layers.every((l) => /^buildings?(\/|$)/i.test(l));
  const notes = lib.list().filter((p) => p.kind === "service");
  const agree = [];
  const differ = [];
  const elsewhere = [];
  const absent = [];
  const covered = new Set();
  for (const s of notes) {
    const kinds = new Set((s.everyday ?? s.cats ?? []).filter((k) => k !== "everyday"));
    const host = lib.get(s.host);
    const hb = host?.kind === "building" ? host : host?.within ? lib.get(host.within) : null;
    const spot = s.pin ?? host?.pin ?? host?.at;
    const key = keyOf(s);
    const single = !s.everyday || [...kinds].some((k) => ONE_PER_BUILDING.has(k));
    const byName = single && !titles.has(key) && key.length > 3;
    const named = (p) => byName && p.name.toLowerCase().includes(key) && dist(p.at, spot) <= 120;
    // on the note's building, or within 25 m of its outline (the university's point may sit on the outline next door)
    const here = (p) => (hb ? buildingOf.get(p.id) === hb || Math.min(...hb.rings.map((r) => (inside(p.at, r) ? 0 : edgeGap(p.at, r)))) <= 25 : dist(p.at, spot) <= 40);
    const kindOk = (p) => [...kindsOf(p)].some((k) => kinds.has(k));
    const nt = noteText(s);
    const lowNote = nt.toLowerCase();
    // the official place's street address ("800 Bay Street") written in the note
    const sameStreet = (p) => { const st = p.address?.split("\n")[0].split(",")[0].trim().toLowerCase(); return Boolean(st && /^\d/.test(st) && lowNote.includes(st)); };
    // an office may stand on the building next door on the open map: same kind within 120 m counts for it
    let pool = official.places.filter((p) => !onlyBuilding(p) && (named(p) || (kindOk(p) && (here(p) || (single && dist(p.at, spot) <= 120)))));
    if (pool.some(named)) pool = pool.filter(named);
    if (kinds.has("washroom") && ALL_GENDER.test(`${s.names.en}\n${nt}`)) pool = pool.filter((p) => ALL_GENDER.test(`${officialText(p)}\n${p.layers.join("\n")}`));
    for (const k of kinds) for (const b of [hb, ...pool.map((p) => buildingOf.get(p.id))]) covered.add(`${b?.id}|${k}`);
    if (!pool.length) {
      // a single office the map has no layer for may still be a line of a building's "Main offices:" list
      const said = [...kinds].map((k) => OFFICE_WORDS[k]).find(Boolean);
      // only lines of a list of offices, "Lost & Found | 3rd Floor"; a sentence that mentions a TCard is not one
      const lines = said ? official.places.flatMap((p) => (p.text ?? "").split("\n").filter((l) => said.test(l) && /\|/.test(l)).map((line) => ({ p, line }))) : [];
      const seen = new Set();
      const mentions = lines.filter(({ p, line }) => { const k = `${buildingOf.get(p.id)?.id}|${line}`; return !seen.has(k) && seen.add(k); });
      const there = mentions.find(({ p }) => buildingOf.get(p.id) === hb || sameStreet(p));
      if (there) agree.push({ note: s, basis: "mention", official: there.p, line: there.line });
      else if (mentions.length) differ.push({ note: s, noteText: nt, official: mentions.map(({ p, line }) => ({ place: p, text: `${p.name}${p.address ? `, ${p.address.replace(/\n/g, ", ")}` : ""}: ${line}` })) });
      else absent.push({ note: s, building: hb?.title ?? host?.title ?? null });
      continue;
    }
    const code = hb?.codes?.[0]?.code ?? null;
    const skip = new Set([...wordsOf(hb?.title ?? "", new Set()), ...wordsOf(host?.title ?? "", new Set())]);
    const nr = numbers(roomsIn(nt, code));
    const np = phonesIn(nt);
    const nw = wordsOf(`${s.names.en}\n${s.where?.en ?? ""}`, skip);
    const rows = pool.map((p) => { const text = officialText(p); return { p, text, rooms: numbers(roomsIn(text, code)), phones: phonesIn(text), words: wordsOf(text, skip) }; });
    const room = rows.find((r) => nr.size && meet(nr, r.rooms));
    const phone = rows.find((r) => np.size && meet(np, r.phones));
    const word = rows.find((r) => nw.size && meet(nw, r.words));
    const street = rows.find((r) => sameStreet(r.p));
    const phoneClash = np.size && rows.some((r) => r.phones.size) && !phone;
    const roomClash = nr.size && rows.some((r) => r.rooms.size) && !room;
    if (single && !street && (phoneClash || (roomClash && !phone))) {
      differ.push({ note: s, noteText: nt, official: rows.filter((r) => r.phones.size || r.rooms.size).map((r) => ({ place: r.p, text: r.text })) });
    } else if (room || phone || street) {
      agree.push({ note: s, basis: room ? "room" : phone ? "phone" : "address", official: (room ?? phone ?? street).p });
    } else if (roomClash) {
      elsewhere.push({ note: s, noteText: nt, official: rows.filter((r) => r.rooms.size).map((r) => ({ place: r.p, text: r.text })) });
    } else if (word) {
      agree.push({ note: s, basis: "words", official: word.p });
    } else {
      agree.push({ note: s, basis: "building", official: pool[0] });
    }
  }
  const added = {};
  const EVERYDAY = new Set(["microwave", "prayer", "lactation", "washroom", "study", "print", "help", "health", "water"]);
  for (const p of official.places) {
    const b = buildingOf.get(p.id);
    for (const k of kindsOf(p)) {
      if (!EVERYDAY.has(k) || covered.has(`${b?.id}|${k}`)) continue;
      (added[k] ??= []).push({ place: p, building: b?.title ?? null });
    }
  }
  return { agree, differ, elsewhere, absent, added };
}

const ENTRANCE = /(^|\/)(entrances|(non-)?powered entrances)$/i;
const POWERED = /(^|\/)powered entrances$/i;
const NON_POWERED = /non-powered entrances$/i;

/**
 * Each entrance the university lists, with the nearest door the page already knows.
 * Doors are, with `exits` (createExits), every mapped door of every building; without, each building's
 * wheelchair doors from the open map (place.access) and, where a door is mapped, the point by its main door
 * (place.at, which stands a few metres outside it). An entrance with no known door within `within` metres is
 * listed as unmatched, with the nearest one anyway.
 * @returns {{ pairs: Array<{ place, powered: boolean|null, door, building, metres }>, unmatched: Array<{ place, powered, nearest: object|null }> }}
 */
export function accessibleEntrances(official, lib, exits = null, { within = 25 } = {}) {
  const doors = [];
  for (const b of lib.list()) {
    if (b.kind !== "building") continue;
    if (exits) {
      for (const d of exits.of(b)?.doors ?? []) if (d.mapped) doors.push({ key: d.key, at: d.at, kind: d.kind, name: d.name ?? null, wheelchair: d.wheelchair ?? null, building: b });
    } else {
      for (const at of b.access ?? []) doors.push({ key: `${b.id}:access`, at, kind: "wheelchair", name: null, wheelchair: "yes", building: b });
      if (b.doorBasis === "mapped") doors.push({ key: `${b.id}:main`, at: b.at, kind: "door-side", name: null, wheelchair: null, building: b });
    }
  }
  const pairs = [];
  const unmatched = [];
  for (const place of official.places) {
    const paths = place.layers.filter((l) => ENTRANCE.test(l));
    if (!paths.length || !place.at) continue;
    const powered = paths.some((l) => POWERED.test(l) && !NON_POWERED.test(l)) ? true : paths.some((l) => NON_POWERED.test(l)) ? false : null;
    let best = null;
    for (const d of doors) {
      const m = dist(place.at, d.at);
      if (!best || m < best.metres) best = { door: d, metres: m };
    }
    if (best && best.metres <= within) {
      const { building, ...door } = best.door;
      pairs.push({ place, powered, door, building, metres: Math.round(best.metres) });
    } else {
      unmatched.push({ place, powered, nearest: best ? { building: best.door.building, metres: Math.round(best.metres) } : null });
    }
  }
  return { pairs, unmatched };
}
