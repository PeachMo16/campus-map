// Seeya campus map: one pack per campus. Everything that differs between two campuses is here:
// which code table, which notes, which phone numbers. The library builder, the search, the
// assistant and the page are the same code for all of them, which is the point: a new campus
// is a new pack and a new extract of the open map, not a new website.

import * as utsgCodes from "./utsg-codes.js";
import * as utscCodes from "./utsc-codes.js";
import * as utmCodes from "./utm-codes.js";
import { CEREMONY_SPOTS, CEREMONY_SPOT_FACT, CODES_FROM_CLASSROOM_LIST, POINTERS, SAFETY, SERVICES } from "./utsg-notes.js";
import { PICKUP_UTSC, POINTERS_UTSC, SAFETY_UTSC, SERVICES_UTSC } from "./utsc-notes.js";
import { PICKUP_UTM, POINTERS_UTM, SAFETY_UTM, SERVICES_UTM } from "./utm-notes.js";
import { ROOMS } from "./utsg-rooms.js";

export const CAMPUSES = {
  utsg: {
    id: "utsg", prefix: "uoft", names: { zh: "St. George（市中心）", en: "St. George (downtown)" },
    codes: utsgCodes.CODES, codesMore: CODES_FROM_CLASSROOM_LIST, unplaced: utsgCodes.CODES_UNPLACED, edition: utsgCodes.CODES_EDITION, editionShort: "2019-20", codeSource: "codes",
    services: SERVICES, spots: CEREMONY_SPOTS, spotFact: CEREMONY_SPOT_FACT, pointers: POINTERS, safety: SAFETY, rooms: ROOMS, centreCode: "CH",
    links: { map: (q) => `https://map.utoronto.ca/?id=1809#!s/${q}`, notices: (q) => `https://notices.aoda.utoronto.ca/?s=${q}`, rooms: "https://lsm.utoronto.ca/" },
    // where a car can pick someone up, as the university names it: no such page was found for St. George
    pickup: null,
    // Where the university itself lists what is on. Each address was opened on 2026-12-07 and answered with an events page.
    events: [
      { names: { zh: "学校的活动日历", en: "The university's events calendar" }, url: "https://www.utoronto.ca/events" },
      { names: { zh: "Student Life 的活动", en: "Student Life events" }, url: "https://www.studentlife.utoronto.ca/events/" },
      { names: { zh: "毕业典礼", en: "Convocation" }, url: "https://www.utoronto.ca/convocation" },
    ],
    // south, west, north, east: used only to offer the right campus to someone whose phone says where they are
    box: [43.6565, -79.4045, 43.669, -79.3855],
  },
  utsc: {
    id: "utsc", prefix: "utsc", names: { zh: "Scarborough（UTSC）", en: "Scarborough (UTSC)" },
    codes: utscCodes.CODES.filter((r) => r.code.length >= 2), codesMore: [], unplaced: utscCodes.CODES_UNPLACED.filter((r) => r.code.length >= 2), edition: utscCodes.CODES_EDITION.title, editionShort: utscCodes.CODES_EDITION.edition, codeSource: "utsc_codes",
    // the townhouses carry one-letter codes on the map (A to M), which no timetable uses; they are listed as residences instead
    residences: utscCodes.CODES.filter((r) => r.code.length === 1 || ["JF", "SRC"].includes(r.code)).map((r) => r.osm),
    services: SERVICES_UTSC, spots: [], spotFact: null, pointers: POINTERS_UTSC, safety: SAFETY_UTSC, rooms: {}, centreCode: "SL", pickup: PICKUP_UTSC,
    links: { map: () => utscCodes.CODES_EDITION.url },
    events: [
      { names: { zh: "UTSC 的活动", en: "Events at UTSC" }, url: "https://utsc.utoronto.ca/news-events/top-events" },
      { names: { zh: "Student Life 的活动", en: "Student Life events" }, url: "https://www.utsc.utoronto.ca/studentlife/events" },
      { names: { zh: "毕业典礼", en: "Convocation" }, url: "https://www.utoronto.ca/convocation" },
    ],
    box: [43.7775, -79.1985, 43.795, -79.1765],
  },
  utm: {
    id: "utm", prefix: "utm", names: { zh: "Mississauga（UTM）", en: "Mississauga (UTM)" },
    // the map's own panel numbers the non-teaching buildings C1 to C12 and the residences R1 to R10; only the
    // two-letter academic codes are codes a timetable prints. The facilities office's list gives the C buildings two-letter codes.
    codes: utmCodes.CODES.filter((r) => /^[A-Z]{2}$/.test(r.code)), codesMore: utmCodes.CODES_FROM_BUILDING_LIST, unplaced: utmCodes.CODES_UNPLACED.filter((r) => /^[A-Z]{2}$/.test(r.code)),
    edition: utmCodes.CODES_EDITION.title, editionShort: utmCodes.CODES_EDITION.edition, codeSource: "utm_codes",
    residences: utmCodes.RESIDENCES.flatMap((r) => r.osm),
    services: SERVICES_UTM, spots: [], spotFact: null, pointers: POINTERS_UTM, safety: SAFETY_UTM, rooms: {}, centreCode: "DV", pickup: PICKUP_UTM,
    links: { map: () => utmCodes.CODES_EDITION.url },
    events: [
      { names: { zh: "UTM 的活动", en: "Events at UTM" }, url: "https://www.utm.utoronto.ca/events" },
      { names: { zh: "毕业典礼", en: "Convocation" }, url: "https://www.utoronto.ca/convocation" },
    ],
    box: [43.5425, -79.672, 43.557, -79.657],
  },
};
export const campusAt = (lat, lon) => Object.values(CAMPUSES).find((c) => lat >= c.box[0] && lat <= c.box[2] && lon >= c.box[1] && lon <= c.box[3])?.id ?? null;
