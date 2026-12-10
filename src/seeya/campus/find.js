// Seeya campus map: finding a place from what someone typed.
//
// This is the "retrieval" the page runs on, and all of it: no model, no
// network. A sentence is read four ways, in this order:
//   1. is it someone in trouble?         → the safety card, nothing else
//   2. is it a timetable room, "BA 1160"? → the building for that code, and the floor the number suggests
//   3. is it a kind of place, "coffee"?   → the nearest places of that kind
//   4. is it a name?                      → buildings, services, shops, landmarks whose names share its words
// It returns candidates for the person to pick from. It never decides for them
// when two answers are close.

import { INTENTS, ROOM_RULE } from "./utsg-notes.js";
import { ROOMS, roomPage } from "./utsg-rooms.js";

const ABBREV = { ctr: "centre", center: "centre", bldg: "building", hse: "house", info: "information", lab: "laboratory", labs: "laboratory", laboratories: "laboratory",
  res: "residence", coll: "college", inst: "institute", lib: "library", eng: "engineering", sci: "science", univ: "university", phys: "physical", st: "st" };
const STOP = new Set(["the", "of", "for", "and", "at", "in", "to", "a", "is", "where", "wheres", "how", "do", "i", "get", "go", "find", "me", "my", "please", "building", "hall",
  "在", "哪", "哪里", "哪儿", "怎么", "走", "去", "我", "想", "要", "找", "的", "吗", "呢", "请问", "où", "est", "le", "la", "les", "des", "du", "de"]);

export function normalize(text) {
  return String(text ?? "").normalize("NFKC").toLowerCase().replace(/[’']/g, "").replace(/(\w)-(\w)/g, "$1$2").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  // \p{M} keeps the vowel signs of Hindi, Punjabi, Thai and Arabic on their letters. Without it कैलेंडर (calendar) falls apart into क ल डर.
}

function stem(w) {
  const x = ABBREV[w] ?? w;
  return x.length > 3 && x.endsWith("s") && !x.endsWith("ss") ? x.slice(0, -1) : x;
}

/** The telling words of a name or a question. Chinese, Japanese and Korean text is kept as typed, since it has no spaces to split on. */
export function words(text) {
  return normalize(text).split(" ").filter(Boolean).map(stem).filter((w) => !STOP.has(w) && (w.length > 1 || /\d/.test(w)));
}

function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 7 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false; // Sandford/Sanford yes, Robarts/Robert no
  if (a.length === b.length) {
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) diff += 1;
    return diff === 1;
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < long.length; i += 1) if (long.slice(0, i) + long.slice(i + 1) === short) return true;
  return false;
}

/** "BA 1160", "ba1160", "SS-2117", "MS B150" → { code, room }. Null when it is not shaped like a room. */
export function parseRoom(text) {
  const m = /^\s*([A-Za-z]{2})\s*[- ]?\s*([A-Za-z]?\d{2,5}[A-Za-z]?)\s*$/.exec(String(text ?? "").normalize("NFKC"));
  return m ? { code: m[1].toUpperCase(), room: m[2].toUpperCase() } : null;
}

/**
 * What the university's own classroom list says about a room.
 * listed: true (it is on the list), false (the building is on the list but this room is not: it may be a
 * department's own room), null (the list does not cover this building at all).
 */
export function registered({ code, room }, rooms = ROOMS) {
  const rows = rooms[code];
  if (!rows) return { listed: null };
  const row = rows.find((r) => r[0] === room);
  return row ? { listed: true, roomName: row[1] || null, page: roomPage(code, row[0]) } : { listed: false };
}

/** The floor a room number suggests, by the usual convention: null when the number does not say. */
export function floorOf(room) {
  const m = /^([A-Z])?(\d{1,5})/.exec(room);
  if (!m) return null;
  const digits = m[2];
  // "B024" is a basement room. "B203" is more likely room 203 in a wing called B, and other letters say nothing about the floor.
  if (m[1]) return m[1] === "B" && digits.length === 3 && digits[0] <= "1" ? "B" : null;
  if (digits.length === 5) return Number(digits.slice(0, 2)); // OI 10200, RL 14190: the tall buildings
  return digits.length >= 3 ? Number(digits[0]) : null;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const RUN_ON = /[぀-ヿ㐀-鿿가-힯]/; // kana, Han, Hangul
const wordRe = new Map();

/**
 * Is this word in this sentence? Both already through normalize().
 * Chinese, Japanese and Korean run words together, so there a word may sit inside a longer one.
 * Every other script puts spaces between words, and there it must match whole (with an optional
 * plural s): डर (fear) is not in कैलेंडर (calendar), and "light" is not in "flight".
 */
export function hasWord(q, key) {
  if (!key) return false;
  if (RUN_ON.test(key)) return q.includes(key);
  let re = wordRe.get(key);
  if (!re) wordRe.set(key, (re = new RegExp(`(^| )${key}s?( |$)`, "u")));
  return re.test(q);
}

/**
 * @param {object} lib  buildUTSG(...)
 */
export function createFinder(lib) {
  // The library can grow after the page has opened (the university's own map is joined in after the first paint,
  // src/seeya/campus/uni.js): the list and the name index are made again when the number of places changes.
  let all = [];
  let index = [];
  let size = -1;
  const fresh = () => {
    const n = lib.places?.size ?? lib.list().length;
    if (n === size) return;
    size = n;
    all = lib.list();
    index = all.map((p) => {
      const names = [p.title, p.names?.zh, ...(p.codes ?? []).map((c) => c.official)].filter(Boolean);
      return { p, keys: [...new Set(names.flatMap(words))], raw: names.map(normalize) };
    });
  };
  fresh();
  const intents = INTENTS.map((it) => ({ ...it, keys: it.words.map(normalize).filter(Boolean) }));

  /** What a sentence is asking for, when it is not a name. The longest word that matches wins. */
  function intentOf(text) {
    const q = normalize(text);
    if (!q) return null;
    let best = null;
    let urgentKey = null;
    for (const it of intents) {
      for (const key of it.keys) {
        const hit = hasWord(q, key);
        if (hit && it.urgent && (!urgentKey || key.length > urgentKey.length)) urgentKey = key;
        if (hit && (!best || key.length > best.len || (it.urgent && !best.it.urgent))) best = { it, len: it.urgent ? 99 : key.length };
      }
    }
    // a thing named with a word that also means trouble ("emergency phone", "emergency shelter") is that thing, when the
    // longer name holds the whole of the word that matched: the page lists the phones with the safety numbers above them
    if (best?.it.urgent) {
      let named = null;
      for (const it of intents) {
        if (!it.urgent && it.overUrgent) for (const key of it.keys) if (hasWord(q, key) && key.includes(urgentKey) && key.length > urgentKey.length && (!named || key.length > named.len)) named = { it, len: key.length };
      }
      if (named) return named.it;
    }
    return best?.it ?? null;
  }

  function ofKind(it, from, limit) {
    fresh();
    const origin = from ?? lib.centre;
    let list = [];
    // a service is written once with St. George's prefix; another campus answers to the same name under its own
    if (it.services) list.push(...it.services.map((id) => lib.get(id) ?? lib.get(id.replace(/^uoft-/, `${lib.prefix}-`))).filter(Boolean));
    if (it.kinds) list.push(...all.filter((p) => p.kind === "poi" && it.kinds.includes(p.poi) && (!it.cuisines || it.cuisines.some((c) => p.cuisine.includes(c)))));
    if (it.kinds?.includes("library")) list.push(...all.filter((p) => p.kind === "building" && p.cats.includes("library")));
    // a kind of everyday thing the university's pages place in a building (`cats`), or a kind of place this page gives (`cat`)
    for (const c of [...(it.cat ? [it.cat] : []), ...(it.cats ?? [])]) list.push(...all.filter((p) => p.cats?.includes(c)));
    if (it.transit) list.push(...all.filter((p) => p.kind === "transit"));
    const seen = new Set();
    list = list.filter((p) => !seen.has(p.id) && seen.add(p.id));
    return list.map((p) => ({ place: p, metres: Math.round(dist(origin, p.at)), why: "kind" }))
      // a service the university names comes before a shop of the same kind, then nearest first
      .sort((a, b) => (b.place.kind === "service") - (a.place.kind === "service") || a.metres - b.metres)
      .slice(0, limit);
  }

  function byName(text, limit) {
    fresh();
    const q = words(text);
    if (!q.length) return [];
    const whole = normalize(text);
    const out = [];
    for (const { p, keys, raw } of index) {
      if (!keys.length) continue;
      let hit = 0;
      for (const w of q) {
        if (keys.some((k) => close(k, w))) hit += 1;
        else if (w.length >= 3 && keys.some((k) => k.startsWith(w))) hit += 0.8; // still typing
        else if (/[^\u0000-ɏ]/.test(w) && raw.some((r) => r.includes(w))) hit += 1; // text without spaces
      }
      if (!hit) continue;
      const cover = hit / q.length;
      const fill = Math.min(1, hit / keys.length);
      let score = cover * 0.75 + fill * 0.25;
      if (raw.some((r) => r === whole)) score += 0.3;
      if (p.kind === "building" && p.codes.length) score += 0.08; // a teaching building beats a shop with the same word in its name
      // a service the university names comes first; an everyday thing inside a building ("Bahen Centre: multi-faith
      // space") never comes before the building itself when someone types the building's name
      if (p.kind === "service") score += p.everyday ? -0.2 : 0.1;
      // the same for a thing from the university's map that is inside a building ("AED · Sandford Fleming Building")
      if (p.kind === "uni") score -= 0.25;
      if (cover >= 0.6) out.push({ place: p, score, why: "name" });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /**
   * @param {string} text
   * @param {object} [o]
   * @param {number[]} [o.from]  where the person is, in the base's metres, if known
   * @returns {{kind: string, results: Array, intent?: object, room?: object, pointer?: object, unplaced?: object}}
   *   kind is one of: urgent, room, code, category, pointer, link, name, unplaced, none
   */
  function find(text, { from = null, limit = 6 } = {}) {
    const raw = String(text ?? "").trim();
    if (!raw) return { kind: "none", results: [] };
    const intent = intentOf(raw);
    if (intent?.urgent) return { kind: "urgent", results: [], intent };

    const room = parseRoom(raw);
    if (room) {
      const hit = lib.byCode.get(room.code);
      if (hit) return { kind: "room", results: [{ place: hit.place, score: 1, why: "code" }], room: { ...room, floor: floorOf(room.room), official: hit.row.official_name, status: hit.row.status, rule: ROOM_RULE, ...registered(room, lib.rooms ?? ROOMS) } };
      const known = lib.unplaced.find((u) => u.code === room.code);
      if (known) return { kind: "unplaced", results: [], unplaced: known, room };
    }
    const code = /^\s*([A-Za-z]{2})\s*$/.exec(raw);
    if (code) {
      const hit = lib.byCode.get(code[1].toUpperCase());
      if (hit) return { kind: "code", results: [{ place: hit.place, score: 1, why: "code" }], room: { code: code[1].toUpperCase(), official: hit.row.official_name, status: hit.row.status } };
      const known = lib.unplaced.find((u) => u.code === code[1].toUpperCase());
      if (known) return { kind: "unplaced", results: [], unplaced: known };
    }

    const named = byName(raw, limit);
    // A name that fits well is what was meant, even if one of its words is also a kind of place
    // ("Robarts Library", "Convocation Hall"). A place's whole name, typed exactly, always wins.
    // ...unless the name is a shop's and the word is also a kind of place: "subway" is the trains before it is the sandwiches.
    const exact = named.length && named[0].score >= 1.2 && !(intent && named[0].place.kind === "poi");
    // a thing from the university's map named for its kind ("Emergency phone") never stands for the kind itself
    const kindName = intent && named[0]?.place.kind === "uni";
    if (!kindName && (exact || (named.length && named[0].score >= 0.9 && !(intent && words(raw).length <= 1)))) return { kind: "name", results: named };
    const pointer = intent?.pointer ? lib.pointers.find((p) => p.id === intent.pointer) : null;
    if (pointer) return { kind: "pointer", results: [], intent, pointer };
    if (intent?.link) return { kind: "link", results: [], intent };
    if (intent) {
      const list = ofKind(intent, from, limit);
      // a shop that carries the word as its name still gets a place at the end of the list
      const extra = named.filter((n) => n.score >= 1.2 && !list.some((r) => r.place.id === n.place.id)).slice(0, 2).map((n) => ({ place: n.place, metres: Math.round(dist(from ?? lib.centre, n.place.at)), why: "name" }));
      // an everyday need ("microwave") is answered as a list even when no official one is known here: the page adds what students said
      if (list.length || intent.everyday) return { kind: "category", results: [...list.slice(0, limit - extra.length), ...extra], intent };
    }
    if (named.length) return { kind: "name", results: named };
    return { kind: "none", results: [], intent: intent ?? undefined };
  }

  return { find, intentOf, ofKind, byName };
}
