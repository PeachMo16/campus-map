// Which buildings have an inside map, and which do not yet: the lists behind ui/seeya-campus/inside.html.
// Pure: no DOM, no network. Worked out from the same files the map page uses (one campus's indoor data and its
// code table), so the numbers on that page are the numbers the map has, counted when the page is opened.
//
//   const { mapped, notMapped, basis } = insideLists({ campus: CAMPUSES.utsg, indoorData: INDOOR_UTSG, classrooms: { rooms: ROOMS, names: ROOM_BUILDINGS } });
//
// mapped: buildings with at least one room drawn inside, most numbered rooms first:
//   { id, code, name, floors: ["B", "1", ...], rooms, numbered, sources: [{ credit, attribution, url, licence, kind, date }] }
//   floors are the floors with something drawn on that floor alone (rooms, washrooms, corridors, a hall): a lift
//   or stairwell drawn through every floor does not make a floor mapped.
// notMapped: the teaching buildings with no room drawn inside. At St. George, the buildings on the university's
//   central classroom list, most classrooms first ({ classrooms: n }); elsewhere, the buildings on the campus
//   map's code table, by code (residences left out). { id | null, code, name, classrooms? }
// basis: "classrooms" or "codes", which of the two the second list was made from.

import { createIndoor } from "./indoor.js";

const ROOMISH = new Set(["room", "toilet"]);

/** The map's place id for a building code, the way src/seeya/campus/utsg.js makes it: a building with several codes takes the first in alphabetical order. */
function idMaker(campus) {
  const rows = [...campus.codes, ...(campus.codesMore ?? []).filter((r) => !campus.codes.some((c) => c.code === r.code))];
  const byOsm = new Map();
  for (const r of rows) if (r.osm) (byOsm.get(r.osm) ?? byOsm.set(r.osm, []).get(r.osm)).push(r.code);
  const ofCode = new Map();
  for (const codes of byOsm.values()) {
    const first = [...codes].sort((a, b) => a.localeCompare(b))[0];
    for (const c of codes) ofCode.set(c, `${campus.prefix}-b-${first.toLowerCase()}`);
  }
  const rowOf = new Map(rows.map((r) => [r.code, r]));
  const codeOfOsm = (osm) => (byOsm.get(osm) ?? []).slice().sort((a, b) => a.localeCompare(b))[0] ?? null;
  return { rows, rowOf, idOfCode: (code) => ofCode.get(code) ?? null, codeOfOsm, idOfOsm: (osm) => (codeOfOsm(osm) ? ofCode.get(codeOfOsm(osm)) : `${campus.prefix}-o-${osm}`) };
}

export function insideLists({ campus, indoorData, classrooms = null }) {
  const ids = idMaker(campus);
  const indoor = createIndoor(indoorData ? [indoorData] : []);
  const mapped = [];
  for (const B of indoor.buildings()) {
    if (B.example) continue;
    let rooms = 0;
    let numbered = 0;
    const floors = [];
    for (const key of B.levelKeys) {
      const lv = B.levels.get(key);
      if (lv.empty) continue;
      const own = lv.rooms.filter((r) => !(r.levels?.length > 1)); // a shaft drawn through every floor is not that floor
      if (own.length) floors.push(lv.label);
      for (const r of own) {
        if (!ROOMISH.has(r.kind)) continue;
        rooms += 1;
        if (r.kind === "room" && r.ref) numbered += 1;
      }
    }
    if (!rooms) continue; // doors or a lift on the open map, but nothing inside to find
    const code = B.code ?? ids.codeOfOsm(B.id);
    const row = code ? ids.rowOf.get(code) : null;
    const sources = [];
    for (const s of B.sources) if (!sources.some((x) => x.credit === s.credit)) sources.push({ credit: s.credit, attribution: s.attribution ?? "", url: s.url ?? "", licence: s.licence ?? "", kind: s.kind ?? "", date: s.date ?? (s.newest ? String(s.newest).slice(0, 10) : "") });
    mapped.push({ id: code ? ids.idOfCode(code) ?? ids.idOfOsm(B.id) : ids.idOfOsm(B.id), code: code ?? null, name: B.name || row?.official_name || code || "", floors, rooms, numbered, sources });
  }
  mapped.sort((a, b) => b.numbered - a.numbered || b.rooms - a.rooms || a.name.localeCompare(b.name));
  const have = new Set(mapped.map((m) => m.code).filter(Boolean));

  let notMapped;
  let basis;
  if (classrooms?.rooms && Object.keys(classrooms.rooms).length) {
    basis = "classrooms";
    notMapped = Object.entries(classrooms.rooms)
      .filter(([code]) => !have.has(code))
      .map(([code, list]) => ({ id: ids.idOfCode(code), code, name: ids.rowOf.get(code)?.official_name ?? classrooms.names?.[code] ?? code, classrooms: list.length }))
      .sort((a, b) => b.classrooms - a.classrooms || a.code.localeCompare(b.code));
  } else {
    basis = "codes";
    const residences = new Set(campus.residences ?? []);
    const seen = new Set();
    notMapped = [];
    for (const r of [...ids.rows].sort((a, b) => a.code.localeCompare(b.code))) {
      if (have.has(r.code) || residences.has(r.osm) || seen.has(r.code)) continue;
      seen.add(r.code);
      notMapped.push({ id: ids.idOfCode(r.code), code: r.code, name: r.official_name ?? r.name ?? r.code });
    }
  }
  return { mapped, notMapped, basis };
}
