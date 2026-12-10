// Seeya campus map: the university's own campus map (map.utoronto.ca, official-<campus>.js) joined to the
// page's own places. Pure: no DOM, no network. The map page loads the data after its first paint and calls
// joinOfficial once; tests/seeya-campus-uni.test.js runs the same call on all three campuses.
//
//   const uni = joinOfficial({ official, lib, exits, base, conv })
//
// What it does to the place library (lib), so that search, the food list and the assistant use the university's
// places with everything the page already had, each thing once:
//   - a place of the university's that is the same as one the page has (the same name within 40 m, the same kind
//     within 15 m, or a note the comparison says agrees with it: compareNotes) is not added again; the page's place
//     carries it in `unis` (its text, its layers, its link) and, for a place to eat, its dietary layers in `diet`
//   - the rest of its places to eat become places of kind "poi" (id `<prefix>-u-<id>`), so the food list, the
//     tastes, stars and "order this" treat them as any other place to eat
//   - defibrillators, emergency phones, shelter points, the Campus Safety office, washrooms, water, microwaves,
//     baby change, infant feeding, prayer rooms and study spaces become places of kind "uni" with the page's own
//     categories (cats), which is what search answers from
//   - emergency phones and defibrillators the open map has (base.safety) are added the same way, but only where
//     the university's map has none of the same kind within 15 m
// And it answers, for the page: the safety things nearest a point, what is in one building (grouped, with the
// page's notes and where they disagree), the accessible entrances paired with the page's doors, Wheel-Trans stops,
// what the university's Fall Convocation layer has that the page lacks, and the counts for the data page.
//
// The university's map lists one place once per layer it is on, each time under its own id. Here one "spot" is
// one name at one point, with every layer and id it has.

import { accessibleEntrances, compareNotes, linkFor, matchBuildings, roomsIn, whereCanIFind } from "./official-read.js";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’'`]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const STOP = new Set(["the", "a", "of", "at", "in", "on", "and", "u", "t", "uoft", "utm", "utsc", "university", "toronto", "campus", "building", "centre", "center", "cafe", "café"]);
const sig = (s) => norm(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w));
const inside = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};

// ---- what a layer is, in the page's words

const FOOD_LEAF = /^(full meals|light meals|snacks|beverages|what's open|open during summer|off campus dining|mobile ordering|halal options|vegan options|vegetarian options|gluten-free options|kosher options|dining dollars|tcard\+ \| tbucks|campus flex dollars|residence meal plans|tcard\+ accepted|licensed by llbo|resident meal plan - (basic|flex) dollars|campus value plan)$/i;
const DIET = [[/^halal options$/i, "halal"], [/^vegan options$/i, "vegan"], [/^vegetarian options$/i, "vegetarian"], [/^gluten-free options$/i, "gluten_free"], [/^kosher options$/i, "kosher"]];
const SERVICE_LEAF = /^(registrars?|tcard office|health & (wellness|counselling)|academic support|accessibility services|student life & services|student experience|campus life|career centre|u of t bookstore|bookstore|technology help|print shop|sexual violence prevention and support centre|community safety office|family care office)$/i;

/**
 * The page's kinds for a spot's layers.
 * @returns {{ kinds: Set<string>, diet: Set<string>, wc: Set<string> }}  wc: "acc" (accessible), "single" (single-user), "allgender"
 */
export function kindsOf(layers, text = "") {
  const kinds = new Set();
  const diet = new Set();
  const wc = new Set();
  for (const path of layers) {
    const parts = path.split("/");
    const top = parts[0];
    const leaf = parts.at(-1);
    if (/defibrillator/i.test(leaf)) kinds.add("aed");
    else if (/^emergency phones?$/i.test(leaf)) kinds.add("phone");
    else if (/emergency shelter/i.test(leaf)) kinds.add("shelter");
    else if (/^campus safety$/i.test(leaf)) kinds.add("safetyoffice");
    else if (/health & safety boards/i.test(leaf)) kinds.add("boards");
    else if (/^food/i.test(top)) {
      if (/^microwaves?$/i.test(leaf)) kinds.add("microwave");
      else if (/vending/i.test(leaf)) kinds.add("vending");
      else if (FOOD_LEAF.test(leaf)) {
        if (!/^mobile ordering$/i.test(leaf)) kinds.add("food"); // an app to order with is not a place to eat
        for (const [re, d] of DIET) if (re.test(leaf)) diet.add(d);
      }
    } else if (/water fountains?/i.test(leaf)) kinds.add("water");
    else if (/baby change/i.test(leaf)) kinds.add("babychange");
    else if (/infant.?feeding|lactation/i.test(leaf)) kinds.add("lactation");
    else if (/menstrual/i.test(leaf)) kinds.add("menstrual");
    else if (/^ablution$/i.test(leaf)) kinds.add("ablution");
    else if (/multi-?faith|prayer/i.test(leaf)) kinds.add("prayer");
    else if (/entrances$/i.test(leaf)) kinds.add("entrance");
    else if (/wheel.?trans/i.test(leaf)) kinds.add("wheeltrans");
    else if (/^fall convocation/i.test(top)) kinds.add("conv");
    else if (/^washrooms$/i.test(top) || /accessible washrooms/i.test(path)) {
      kinds.add("washroom");
      if (/accessible/i.test(leaf)) wc.add("acc");
      if (/single.?user/i.test(leaf)) wc.add("single");
      if (/all.?gender|gender.?neutral/i.test(leaf)) wc.add("allgender");
    } else if (/child care|family housing/i.test(leaf)) kinds.add("family");
    else if (SERVICE_LEAF.test(leaf) || /^librar(y|ies)$/i.test(top)) kinds.add("service");
    else if (/^(study spaces?|computer labs?)$/i.test(leaf)) kinds.add("study");
  }
  if (kinds.has("washroom") && /gender.?neutral|all.?gender/i.test(text)) wc.add("allgender");
  return { kinds, diet, wc };
}

/** "Dining Commons | CN" → "Dining Commons"; "Athletic Centre | WS | Warren Stevens Building" → "Athletic Centre · Warren Stevens Building". */
export function cleanName(name, code = null) {
  const parts = String(name ?? "").split("|").map((s) => s.trim()).filter(Boolean).filter((s) => s !== code && !/^Building #\d+$/i.test(s));
  return parts.join(" · ") || String(name ?? "");
}

/** Two names for one thing: one inside the other, or the same first two telling words. */
export function sameName(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if ((x.length >= 5 && y.includes(x)) || (y.length >= 5 && x.includes(y))) return true;
  const wa = sig(a);
  const wb = sig(b);
  if (!wa.length || !wb.length) return false;
  if (wa.length >= 2 && wb.length >= 2 && wa[0] === wb[0] && wa[1] === wb[1]) return true;
  // "Tim Hortons" / "Tim Horton's - Bladen Wing": every telling word of the shorter name is in the longer one
  const [s, l] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  return s.join(" ").length >= 6 && s.every((w) => l.includes(w) || l.some((v) => v.startsWith(w) || w.startsWith(v)));
}

// ---- the join

const GENERIC_CONV = /^(ceremonies|photo spot|parking|food & drinks|public transit|bells|alternate viewing location|frames & gifts)$/i;
const GENERIC_WORD = new Set(["convocation", "canopy", "photo", "plaza", "drinks", "parking", "public", "transit", "locations", "location", "spots"]);

/**
 * @param {object} o
 * @param {object} o.official  an official-<campus>.js module
 * @param {object} o.lib       buildUTSG(...): changed in place (new places, `unis` and `diet` on existing ones)
 * @param {object} [o.exits]   createExits(...): the doors the accessible entrances are paired with
 * @param {object} [o.base]    the open-map base: its emergency exits and its safety points
 * @param {Array}  [o.conv]    the convocation-day places (convocation-uoft.js buildCampus(base).list()), St. George only
 */
export function joinOfficial({ official, lib, exits = null, base = null, conv = [] }) {
  const PRE = lib.prefix;
  const link = (id) => linkFor(official, { id });
  const buildings = lib.list().filter((p) => p.kind === "building");
  const bounds = base?.bounds ?? null;
  const onMap = (at) => !bounds || (at[0] > bounds[0] - 500 && at[0] < bounds[2] + 500 && at[1] > bounds[1] - 500 && at[1] < bounds[3] + 500);
  const matches = matchBuildings(official, lib);
  const buildingOfId = new Map(matches.map((m) => [m.place.id, m.building]));
  const titled = buildings.filter((b) => b.title.length >= 6).sort((a, b) => b.title.length - a.title.length).map((b) => ({ b, n: norm(b.title) }));

  // ---- spots: one name at one point
  const spots = [];
  const spotOfId = new Map();
  const byKey = new Map();
  const far = [];
  for (const p of official.places) {
    if (!p.at || !onMap(p.at)) { far.push(p); continue; }
    const key = `${p.name}|${Math.round(p.at[0])}|${Math.round(p.at[1])}`;
    let s = byKey.get(key) ?? spots.find((x) => x.name === p.name && dist(x.at, p.at) < 1.5);
    if (!s) {
      s = { id: p.id, ids: [], name: p.name, code: p.code ?? null, at: p.at, layers: [], address: p.address ?? null, phone: p.phone ?? null, hours: p.hours ?? null, hoursUrl: p.hoursUrl ?? null, text: p.text ?? null, where: [] };
      spots.push(s);
    }
    byKey.set(key, s);
    s.ids.push(p.id);
    for (const l of p.layers) if (!s.layers.includes(l)) s.layers.push(l);
    for (const w of p.where ?? []) if (!s.where.some((x) => x.label === w.label && x.text === w.text)) s.where.push(w);
    s.text ??= p.text ?? null;
    spotOfId.set(p.id, s);
  }
  for (const s of spots) {
    const k = kindsOf(s.layers, `${s.name}\n${s.text ?? ""}`);
    if (/\bapp$/i.test(cleanName(s.name))) k.kinds.delete("food"); // "U of T Mobile Order App": a way to order, not a place to eat
    Object.assign(s, k, { link: link(s.id), src: "uni" });
    let b = buildingOfId.get(s.id) ?? null;
    // a name that says which building ("Bladen Wing Tim Horton's") is trusted over a point that sits on the outline next
    // door; the point is still where the pin goes
    // "BV Single-User Accessible Washroom": a building code at the start of the name says which building
    const lead = /^([A-Z]{2,4})\b/.exec(s.name)?.[1];
    const byLead = !s.code && lead ? lib.byCode.get(lead)?.place ?? null : null;
    if (byLead && byLead !== b && dist(byLead.pin ?? byLead.at, s.at) < 200) b = byLead;
    else if (!s.code) {
      const name = norm(s.name);
      const said = titled.find((x) => name.includes(x.n))?.b;
      if (said && said !== b && dist(said.pin ?? said.at, s.at) < 200) b = said;
    }
    s.building = b;
    // the building itself, listed on a layer (its AED, its shelter point): not a place of its own inside it
    const first = cleanName(s.name, s.code);
    s.isBuilding = Boolean(b && (s.layers.some((l) => /^buildings?(\/|$)/i.test(l)) || sameName(first.split(" · ")[0], b.title) || (b.codes ?? []).some((c) => c.official && sameName(first.split(" · ")[0], c.official))));
    const street = s.address ? s.address.split("\n")[0] : null;
    s.title = s.code && !s.isBuilding && first.split(" · ").length === 1 && (b ? !sameName(first, b.title) : street) ? `${first} · ${b ? b.title : street}` : first;
  }

  // ---- the page's notes against the university's map
  const cmp = compareNotes(official, lib, matches);
  const sameAs = new Map(); // official place id → the page's note that says the same thing
  for (const a of cmp.agree) {
    const s = spotOfId.get(a.official.id);
    if (!s) continue;
    const nb = lib.get(a.note.host);
    const hb = nb?.kind === "building" ? nb : nb?.within ? lib.get(nb.within) : null;
    if (a.basis === "building") {
      // only the building is shared: the same thing only when it is the one place of that kind there, in that building
      const kinds = new Set((a.note.everyday ?? []).filter((k) => k !== "everyday"));
      const alike = spots.filter((x) => x.building === s.building && [...kinds].some((k) => x.kinds.has(k === "lactation" ? "lactation" : k)));
      if (s.building !== hb || alike.length !== 1) continue;
    }
    if (s.isBuilding) continue; // a building record agreeing is the building, not the thing; its where-lines are folded below
    sameAs.set(s.id, a.note);
  }
  const differ = cmp.differ.map((d) => ({ note: d.note, noteText: d.noteText, official: d.official.map((o) => ({ spot: spotOfId.get(o.place.id) ?? null, id: o.place.id, text: o.text, link: link(o.place.id) })) }));
  const differOf = new Map(differ.map((d) => [d.note.id, d]));

  // ---- the library: the same thing once
  const added = [];
  const sameKind = { aed: ["aed"], phone: ["ephone"], shelter: ["shelter"], safetyoffice: ["safety-office"], microwave: ["microwave"], water: ["water"], washroom: ["washroom"], babychange: ["babychange"], lactation: ["lactation"], prayer: ["prayer"], ablution: ["prayer"], study: ["study"] };
  const catsOf = (s) => {
    const out = new Set();
    for (const k of s.kinds) for (const c of sameKind[k] ?? []) out.add(c);
    if (s.kinds.has("washroom")) { if (s.wc.has("acc")) out.add("washroom-acc"); if (s.wc.has("allgender") || s.wc.has("single")) out.add("washroom-ag"); }
    if (s.kinds.has("babychange")) out.add("washroom");
    return [...out];
  };
  const pagePlaces = lib.list();
  const cat = (p) => new Set([...(p.cats ?? []), ...(p.everyday ?? []), ...(p.poi === "drinking_water" ? ["water"] : []), ...(p.poi === "toilets" ? ["washroom"] : [])]);
  const isFoodPlace = (p) => (p.kind === "poi" && (p.cats?.includes("eat") || p.poi === "cafe")) || (p.kind === "spot" && p.cats?.includes("dining"));
  const titleWords = new Map();
  const wordsOfTitle = (p) => titleWords.get(p.id) ?? titleWords.set(p.id, new Set(sig(p.title).filter((w) => w.length >= 5))).get(p.id);
  // the same thing: the same name within 40 m, or the same kind within 15 m. A place to eat is named: in a food hall two
  // counters 10 m apart are two places, so there "the same kind within 15 m" also needs a telling word in common
  const twinOf = (s, cats, food) => {
    let best = null;
    const short = cleanName(s.name).split(" · ")[0];
    const mine = new Set(sig(`${s.title} ${short}`).filter((w) => w.length >= 5));
    for (const p of pagePlaces) {
      if (p.kind === "building" || p.kind === "uni") continue;
      const m = Math.min(dist(p.pin ?? p.at, s.at), dist(p.at, s.at));
      if (m > 40) continue;
      const kindOk = food ? isFoodPlace(p) : [...cat(p)].some((c) => cats.includes(c));
      if (!kindOk) continue;
      const named = sameName(p.title, s.title) || sameName(p.title, short);
      const near = m <= 15 && (!food || [...wordsOfTitle(p)].some((w) => mine.has(w)));
      if ((named || near) && (!best || m < best.m)) best = { p, m };
    }
    return best?.p ?? null;
  };
  const attach = (p, s) => {
    (p.unis ??= []).push(s);
    s.merged = p.id;
    if (s.diet?.size) {
      p.dietOsm ??= [...(p.diet ?? [])];
      p.uniDiet = [...new Set([...(p.uniDiet ?? []), ...s.diet])];
      p.diet = [...new Set([...(p.diet ?? []), ...s.diet])];
    }
  };
  const numbersOf = (text, code) => new Set([...roomsIn(text, code)].map((r) => r.replace(/^[A-Z]{2,3}(?=B?\d)/, "")));
  const phonesOf = (text) => new Set(String(text ?? "").match(/\b\d{3}-\d{3}-\d{4}\b/g) ?? []);
  const meet = (a, b) => [...a].some((x) => b.has(x));
  const noteText = (n) => `${n.where?.en ?? ""}\n${(n.facts ?? []).map((f) => f.t?.en ?? "").join("\n")}`;
  /** A page note in the same building, of the same kind, that gives one of the same room or phone numbers. */
  const noteTwin = (s) => {
    if (!s.building) return null;
    const code = s.building.codes?.[0]?.code ?? null;
    const text = `${s.name}\n${s.text ?? ""}`;
    const nums = numbersOf(text, code);
    const tel = phonesOf(text);
    if (!nums.size && !tel.size) return null;
    const cats = catsOf(s);
    return pagePlaces.find((p) => p.kind === "service" && p.host === s.building.id && [...cat(p)].some((c) => cats.includes(c)) && ((nums.size && meet(nums, numbersOf(noteText(p), code))) || (tel.size && meet(tel, phonesOf(noteText(p)))))) ?? null;
  };
  const addPlace = (place) => { lib.places.set(place.id, place); added.push(place); return place; };
  const host = (s) => s.building ?? null;
  for (const s of spots) {
    if (s.kinds.has("food")) {
      const twin = sameAs.get(s.id) ?? twinOf(s, [], true);
      if (twin) { attach(twin, s); continue; }
      const only = (re) => s.layers.filter((l) => /^food/i.test(l)).every((l) => re.test(l.split("/").at(-1)));
      const poi = only(/^(beverages|tcard\+ accepted|dining dollars|tcard\+ \| tbucks|campus flex dollars|open during summer|what's open|mobile ordering|campus value plan|resident meal plan.*)$/i) && s.layers.some((l) => /beverages/i.test(l)) ? "cafe" : s.layers.some((l) => /full meals|light meals|what's open|dining|meal plan/i.test(l)) ? "restaurant" : "fast_food";
      const b = host(s);
      addPlace({ id: `${PRE}-u-${s.id}`, kind: "poi", poi, icon: "🍽️", osm: null, title: s.title, names: { en: s.title }, at: b ? b.at : s.at, pin: s.at, within: b?.id ?? null, addr: s.address ? s.address.split("\n")[0] : null, hours: null,
        cuisine: [], diet: [...s.diet], uniDiet: [...s.diet], dietOsm: [], wheelchair: null, basis: "uni", cats: [poi, "eat"], unis: [s], uni: s });
      s.merged = `${PRE}-u-${s.id}`;
      continue;
    }
    const cats = catsOf(s);
    if (!cats.length) continue;
    if (s.isBuilding && !["aed", "phone", "shelter", "safetyoffice"].some((k) => s.kinds.has(k))) continue; // a building on the washroom layer: its where-lines say where
    const note = sameAs.get(s.id) ?? noteTwin(s);
    if (note) { attach(note, s); continue; }
    const twin = twinOf(s, cats, false);
    if (twin && !s.isBuilding) { attach(twin, s); continue; }
    const b = host(s);
    addPlace({ id: `${PRE}-u-${s.id}`, kind: "uni", icon: "📍", osm: null, title: s.title, names: { en: s.title }, at: b && !inside(s.at, b.rings[0]) ? s.at : b ? b.at : s.at, pin: s.at, within: b?.id ?? null,
      basis: "uni", cats, unis: [s], uni: s, ukind: [...s.kinds].find((k) => sameKind[k]) });
    s.merged = `${PRE}-u-${s.id}`;
  }
  // the open map's emergency phones and defibrillators, where the university's map has none of the same kind within 15 m
  const osmAdded = [];
  for (const x of base?.safety ?? []) {
    const k = x.kind === "aed" ? "aed" : "phone";
    if (spots.some((s) => s.kinds.has(k) && dist(s.at, x.at) <= 15)) continue;
    const b = lib.buildingAt?.(x.at) ?? null;
    // no name on the open map: what it is, and the building it is in ("AED · Hart House"); the page says the first part in the reader's language
    const title = x.name ?? `${k === "aed" ? "AED" : "Emergency phone"}${b ? ` · ${b.title}` : ""}`;
    const s = { id: x.id, ids: [], name: x.name ?? null, title, at: x.at, layers: [], kinds: new Set([k]), diet: new Set(), wc: new Set(), where: [], text: x.where ?? null, level: x.level ?? null, building: b, src: "osm", link: `https://www.openstreetmap.org/${x.id[0] === "w" ? "way" : "node"}/${x.id.slice(1)}`, osm: x };
    const place = addPlace({ id: `${PRE}-u-${x.id}`, kind: "uni", icon: "📍", osm: null, title, names: { en: title }, at: b ? b.at : x.at, pin: x.at, within: b?.id ?? null, basis: "osm", cats: k === "aed" ? ["aed"] : ["ephone"], unis: [s], uni: s, ukind: k });
    s.merged = place.id;
    osmAdded.push(s);
  }

  // ---- the safety things, as marks and as "the nearest"
  const safety = { aed: [], phone: [], shelter: [], safetyoffice: [] };
  const aedText = (s) => {
    const w = s.where.filter((x) => /defibrillator|\baed/i.test(x.label)).map((x) => x.text.replace(/\n+/g, " · ")).join(" · ");
    return w || (s.isBuilding ? "" : s.text ?? "");
  };
  for (const s of [...spots, ...osmAdded]) {
    for (const k of Object.keys(safety)) {
      if (!s.kinds.has(k)) continue;
      const place = s.merged ? lib.get(s.merged) : null;
      const where = k === "aed" ? aedText(s) : k === "shelter" ? s.where.filter((x) => /shelter/i.test(x.label)).map((x) => x.text.replace(/\n+/g, " · ")).join(" · ") : "";
      safety[k].push({ kind: k, spot: s, place, at: s.at, building: s.building, where, src: s.src, link: s.link });
    }
  }
  /** The n things of a kind nearest a point, nearest first, with the metres. */
  const nearestOf = (k, at, n = 1) => safety[k].map((x) => ({ ...x, metres: Math.round(dist(at, x.at)) })).sort((a, b) => a.metres - b.metres).slice(0, n);

  // ---- accessible entrances, paired with the page's doors
  // the doors only (exits.doors), not what is outside each: that is worked out when a building is opened
  const ent = exits ? accessibleEntrances(official, lib, exits.doors ? { of: (b) => ({ doors: exits.doors(b) }) } : exits) : { pairs: [], unmatched: [] };
  // one entrance is listed twice at Mississauga (powered and non-powered under two ids, the same point): there it cannot say which
  const doorsBy = new Map();
  const entrances = [];
  for (const pr of [...ent.pairs, ...ent.unmatched]) {
    const s = spotOfId.get(pr.place.id);
    if (!s) continue;
    let e = entrances.find((x) => x.spot === s || (x.name === s.name && dist(x.at, s.at) < 1.5));
    if (!e) { e = { spot: s, name: s.name, at: s.at, text: s.text, link: s.link, powered: new Set(), door: pr.door ?? null, building: pr.building ?? pr.nearest?.building ?? null, metres: pr.metres ?? null }; entrances.push(e); }
    e.powered.add(pr.powered);
  }
  for (const e of entrances) {
    e.powered = e.powered.size === 1 ? [...e.powered][0] : null; // listed both ways: the map does not say
    if (e.door && e.building) (doorsBy.get(e.building.id) ?? doorsBy.set(e.building.id, []).get(e.building.id)).push(e);
  }
  /** The university's accessible entrance at one of a building's doors (by the door's key), or null. */
  const accessAt = (b, key) => (doorsBy.get(b?.id) ?? []).find((e) => e.door.key === key) ?? null;

  // ---- what is in a building
  const GROUP = (label) => (/defibrillator|\baed\b|shelter|health & safety|emergency/i.test(label) ? "safety" : /baby|infant|lactation|nursing|breast|chest.?feeding|family|child/i.test(label) ? "family"
    : /multi-?faith|prayer|reflection|ablution|meditation|quiet room/i.test(label) ? "prayer" : /washroom|toilet|menstrual|sanitary|tampon|change room|shower/i.test(label) ? "washroom"
      : /water|bottle/i.test(label) ? "water" : /microwave/i.test(label) ? "microwave" : /food|caf[eé]|dining|eat|grill|kitchen/i.test(label) ? "food" : /study|lounge|computer lab/i.test(label) ? "study" : "services");
  const groupOfSpot = (s) => (s.kinds.has("aed") || s.kinds.has("phone") || s.kinds.has("shelter") || s.kinds.has("safetyoffice") ? "safety" : s.kinds.has("babychange") || s.kinds.has("lactation") || s.kinds.has("family") ? "family"
    : s.kinds.has("prayer") || s.kinds.has("ablution") ? "prayer" : s.kinds.has("washroom") || s.kinds.has("menstrual") ? "washroom" : s.kinds.has("water") ? "water" : s.kinds.has("microwave") ? "microwave"
      : s.kinds.has("food") || s.kinds.has("vending") ? "food" : s.kinds.has("study") ? "study" : s.kinds.has("service") ? "services" : null);
  const NOTE_GROUP = { microwave: "microwave", print: "services", water: "water", study: "study", studyroom: "study", quiet: "study", prayer: "prayer", lactation: "family", health: "services", lostfound: "services", help: "services", washroom: "washroom", outlets: "study", food: "food" };
  const groupOfNote = (n) => NOTE_GROUP[(n.everyday ?? []).find((k) => NOTE_GROUP[k])] ?? (n.cats?.includes("prayer") ? "prayer" : "services");
  const memo = new Map();
  /**
   * What is in a building: the page's notes, the "Where can I find...?" lines, and the university's places on it,
   * grouped; one thing once. A line from the university that says what a note says (a room or phone number they share)
   * is folded into the note, which then carries both sources.
   * @returns {Array<{ group, items: Array<{ note?, spot?, line?: { label, text }, also: Array<{ link, id }>, differ?, place? }> }>}
   */
  function inBuilding(b) {
    if (!b || b.kind !== "building") return [];
    if (memo.has(b.id)) return memo.get(b.id);
    const code = b.codes?.[0]?.code ?? null;
    const items = [];
    const notes = pagePlaces.filter((p) => p.kind === "service" && p.host === b.id);
    for (const n of notes) {
      const d = differOf.get(n.id) ?? null;
      items.push({ group: groupOfNote(n), note: n, also: (n.unis ?? []).map((s) => ({ link: s.link, id: s.id })), differ: d });
    }
    const codes = (b.codes ?? []).map((c) => c.code);
    const seen = new Set();
    for (const c of codes) {
      for (const w of whereCanIFind(official, c)) {
        const key = `${w.label}|${w.text}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const group = GROUP(w.label);
        const nums = numbersOf(w.text, c);
        const tel = phonesOf(w.text);
        const twin = items.find((x) => x.note && x.group === group && ((nums.size && meet(nums, numbersOf(`${x.note.where?.en ?? ""}\n${(x.note.facts ?? []).map((f) => f.t?.en).join("\n")}`, c))) || (tel.size && meet(tel, phonesOf((x.note.facts ?? []).map((f) => f.t?.en).join("\n"))))));
        if (twin) { twin.also.push({ link: link(w.from[0]), id: w.from[0] }); continue; }
        items.push({ group, line: { label: w.label, text: w.text, note: w.note ?? null }, also: [], src: { link: link(w.from[0]), id: w.from[0] } });
      }
    }
    for (const s of spots) {
      if (s.building !== b || s.isBuilding) continue;
      const group = groupOfSpot(s);
      if (!group) continue;
      const merged = s.merged ? lib.get(s.merged) : null;
      if (merged?.kind === "service" && merged.host === b.id) continue; // folded into its note above
      if (differ.some((d) => d.note.host === b.id && d.official.some((o) => o.spot === s))) continue; // shown under the note it disagrees with
      if (items.some((x) => x.spot && x.spot.name === s.name && x.group === group)) continue;
      items.push({ group, spot: s, place: merged, also: [], src: { link: s.link, id: s.id } });
    }
    // a building the university lists on its AED or shelter layer with no line saying where: one line that it is listed
    for (const s of spots) {
      if (s.building !== b || !s.isBuilding) continue;
      for (const k of ["aed", "shelter"]) {
        if (!s.kinds.has(k) || items.some((x) => x.line && (k === "aed" ? /defibrillator|\baed\b/i : /shelter/i).test(x.line.label))) continue;
        items.push({ group: "safety", line: { label: k === "aed" ? "Automated External Defibrillator (AED)" : "Emergency Shelter Point", text: "", listed: k }, also: [], src: { link: s.link, id: s.id } });
      }
    }
    const order = ["food", "washroom", "water", "microwave", "prayer", "family", "safety", "services", "study"];
    const out = order.map((g) => ({ group: g, items: items.filter((x) => x.group === g) })).filter((g) => g.items.length);
    memo.set(b.id, out);
    return out;
  }

  /** The shelter point a building is, when it is one: the university's lines about it. */
  function shelterOf(b) {
    if (!b) return null;
    const s = spots.find((x) => x.building === b && x.kinds.has("shelter"));
    if (!s) return null;
    const w = [...s.where, ...spots.filter((x) => x.building === b).flatMap((x) => x.where)].find((x) => /shelter/i.test(x.label));
    return { spot: s, text: w ? w.text.replace(/\n+/g, " · ") : "", link: s.link };
  }

  // ---- Wheel-Trans stops
  const wheelTrans = spots.filter((s) => s.kinds.has("wheeltrans")).map((s) => ({ spot: s, at: s.at, name: s.title, text: s.text ?? "", link: s.link }));

  // ---- Fall Convocation: what the university's layer has that the page lacks
  const convSpots = spots.filter((s) => s.kinds.has("conv"));
  const pageConv = [
    ...pagePlaces.filter((p) => p.cats?.includes("ceremony")).map((p) => ({ id: p.id, title: p.title, at: p.pin ?? p.at, host: p.host ?? p.within ?? null })),
    ...conv.filter((p) => p.at).map((p) => ({ id: p.id, title: p.names?.en ?? p.title ?? "", at: p.at, host: null })),
  ];
  const convHave = [];
  const convAdded = [];
  for (const s of convSpots) {
    const label = s.name.replace(/^\d+\.\s*/, "");
    const [what, where = ""] = label.split("|").map((x) => x.trim());
    // matched by what it is ("Flower Pick-Up Canopy", "Regalia"); by where it is only when what it is says no more
    // than its kind ("Photo Spot", "Parking", "Ceremonies"). The same name 250 m off is the same thing: a long walk or a
    // big lawn has its point wherever its mapper put it
    const generic = GENERIC_CONV.test(what);
    const words = (x) => sig(x).filter((w) => w.length > 4 && !GENERIC_WORD.has(w));
    const hit = pageConv.find((p) => dist(p.at, s.at) <= 250 && (generic ? where && sameName(p.title, where) : sameName(p.title, what) || words(p.title).some((w) => words(what).includes(w))));
    if (hit) { convHave.push({ spot: s, page: hit.id }); continue; }
    const b = s.building;
    const place = addPlace({ id: `${PRE}-u-${s.id}`, kind: "uni", icon: "🎓", osm: null, title: `${what}${where ? ` · ${where}` : ""}`, names: { en: `${what}${where ? ` · ${where}` : ""}` }, at: b ? b.at : s.at, pin: s.at, within: b?.id ?? null,
      basis: "uni", cats: ["ceremony", "uni-conv"], unis: [s], uni: s, ukind: "conv", convNo: Number((/^(\d+)\./.exec(s.name) ?? [])[1]) || null });
    s.merged = place.id;
    convAdded.push(place);
  }
  convAdded.sort((a, b) => (a.convNo ?? 99) - (b.convNo ?? 99));

  // ---- counts, for the data page and the report
  const counts = {
    places: official.places.length,
    spots: spots.length,
    far: far.length,
    aed: safety.aed.length,
    aedOsm: osmAdded.filter((s) => s.kinds.has("aed")).length,
    phone: safety.phone.length,
    phoneOsm: osmAdded.filter((s) => s.kinds.has("phone")).length,
    shelter: safety.shelter.length,
    safetyoffice: safety.safetyoffice.length,
    entrances: entrances.length,
    entrancesPaired: entrances.filter((e) => e.door).length,
    entrancesPowered: entrances.filter((e) => e.powered === true).length,
    entrancesUnknown: entrances.filter((e) => e.powered === null).length,
    food: spots.filter((s) => s.kinds.has("food")).length,
    foodMerged: spots.filter((s) => s.kinds.has("food") && s.merged && !String(s.merged).includes("-u-")).length,
    foodAdded: added.filter((p) => p.kind === "poi").length,
    added: added.length,
    wheelTrans: wheelTrans.length,
    convHave: convHave.length,
    convAdded: convAdded.length,
    differ: differ.length,
  };
  return { official, fetched: official.fetched, link, spots, spotOf: (id) => spotOfId.get(id) ?? null, added, safety, nearestOf, entrances, accessAt, doorsOf: (b) => doorsBy.get(b?.id) ?? [], inBuilding, shelterOf, wheelTrans, conv: { have: convHave, added: convAdded }, differ, differOf: (id) => differOf.get(id) ?? null, counts };
}

/** Things the university's map says that are known to be older than what it says elsewhere: shown with a note. */
export const STALE = [
  {
    campus: "utsc",
    match: /near Room SL270 \(Health and Wellness\)/,
    note: { zh: "这一句可能比健康中心搬家早：学校的地图在 Sam Ibrahim 楼（IA）里写着 Health & Wellness Centre 在 5 楼。AED 本身是不是还在 SL270 旁边，地图没有说。", en: "This line may be older than the Health & Wellness Centre's move: the university's map lists the Health & Wellness Centre on the 5th floor of the Sam Ibrahim Building (IA). Whether the AED itself is still near SL270, the map does not say." },
  },
];
