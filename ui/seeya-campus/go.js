// Seeya campus map: the map is the page.
// It works the way a phone map app works: a full-screen map, a search pill that opens a search view,
// a place sheet with three stops, a directions step with From and To, then navigation. Seeya, the
// assistant, is a small round button at the lower right. Same rules as the rest of Seeya: every fact
// shows what it rests on, the phone's location never leaves the phone, and nothing here needs a
// language model.

import { GO_LANGS, STR } from "./go-strings.js";
import { WELCOME } from "./welcome-strings.js";
import { PHOTOS } from "./photos.js";
import { WANT, makeTranslator } from "../../src/seeya/i18n.js";
import { OPEN_FACTOR, buildGraph, minutes } from "../../src/seeya/campus/graph.js";
import { buildUTSG } from "../../src/seeya/campus/utsg.js";
import { createFinder, parseRoom, registered } from "../../src/seeya/campus/find.js";
import { closestOnRing, createIndoor, pageToLatLng as inLL } from "../../src/seeya/campus/indoor.js";
import { createIndoorView } from "./indoor-view.js";
import { createExits, ringGap } from "../../src/seeya/campus/exits.js";
import { describeRoute, progress } from "../../src/seeya/campus/directions.js";
import { createCampusAgent } from "../../src/seeya/campus/agent.js";
import { READ_ON, ROOM_RULE, TASTES, SOURCES as SOURCES_UTSG } from "../../src/seeya/campus/utsg-notes.js";
import { SOURCES_UTSC } from "../../src/seeya/campus/utsc-notes.js";
import { SOURCES_UTM } from "../../src/seeya/campus/utm-notes.js";
import { CAMPUSES, campusAt } from "../../src/seeya/campus/campuses.js";
import { hasServer, shared } from "./space.js";
import { DISH_MAX, loadRatings, rate } from "./ratings.js";
import { enableOffline } from "./offline.js";
import { MAX_CLASSES, NAME_MAX as CLASS_NAME_MAX, cleanClass, parseTime, planDay } from "../../src/seeya/campus/classes.js";
import { floorOf } from "../../src/seeya/campus/find.js";
import { isCampusPlaceId } from "../../src/seeya/campus/places.js";
import { ROUTE_LIMITS, cleanRoute, createFollower, createRecorder, decodeRoute, deriveRoute, encodeRoute, nearbyEnds } from "../../src/seeya/campus/routes.js";
import { makePreset, marksOf } from "../../src/seeya/campus/routes-preset.js";

// ---------- which campus ----------
// One page, several campuses. The choice is kept on the phone; "?campus=utsc" in a link picks one for whoever opens it.
const CAMPUS_KEY = "seeya.campus.which";
const asked = new URLSearchParams(location.search).get("campus");
let kept = null;
try { kept = localStorage.getItem(CAMPUS_KEY); } catch { /* private mode */ }
const campus = CAMPUSES[asked] ?? CAMPUSES[kept] ?? CAMPUSES.utsg;
// each campus is one extract of the open map; only the one in use is downloaded
const BASE = campus.id === "utsc" ? (await import("./osm-utsc-base.js")).OSM_UTSC : campus.id === "utm" ? (await import("./osm-utm-base.js")).OSM_UTM : (await import("./osm-utsg-base.js")).OSM_UTSG;
const SOURCES = { ...SOURCES_UTSG, ...SOURCES_UTSC, ...SOURCES_UTM };
// the inside of the buildings that have one mapped: also one file a campus, and the page works without it
let indoor;
try {
  const INSIDE = campus.id === "utsc" ? (await import("./indoor-utsc.js")).INDOOR_UTSC : campus.id === "utm" ? (await import("./indoor-utm.js")).INDOOR_UTM : (await import("./indoor-utsg.js")).INDOOR_UTSG;
  indoor = createIndoor([INSIDE]);
} catch { indoor = createIndoor([]); }
function switchCampus(id) {
  if (!CAMPUSES[id] || id === campus.id) return;
  try { localStorage.setItem(CAMPUS_KEY, id); } catch { /* it will last for this visit only */ }
  state.fitNext = true; // the new campus opens on the whole of itself
  save();
  location.replace(`${location.pathname}?campus=${id}`);
}

const Lf = window.L;
const graph = buildGraph(BASE);
const lib = buildUTSG(BASE, graph, campus);
const SAFETY = lib.safety;
// the university's own campus map for this campus, joined to the page after the first paint (loadUni, below)
let uni = null;
let uniStale = [];
const UNI_DATE = "2026-12-09";
const finder = createFinder(lib);
const agent = createCampusAgent({ lib, finder });
const $ = (sel) => document.querySelector(sel);
const KEY = "seeya.campus.go.v1";
const nowS = () => Date.now() / 1000;
const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---------- positions: the base's metres ↔ the map's latitude and longitude ----------

const { lat: LAT0, lon: LON0 } = BASE.meta.origin;
const KX = Math.cos((LAT0 * Math.PI) / 180) * 111320;
const KY = 110574;
const ll = (p) => [LAT0 - p[1] / KY, LON0 + p[0] / KX];
const xy = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const [BX0, BY0, BX1, BY1] = BASE.bounds;
const onCampus = (p) => p[0] > BX0 - 150 && p[0] < BX1 + 150 && p[1] > BY0 - 150 && p[1] < BY1 + 150;

// ---------- state ----------

// classes: today's classes, kept on this phone only; rated / studied: which places this phone has rated or called a good
// place to study (the server keeps no record of who did); tilesVia: "server" once map images have come through the project's server
const fresh = () => ({ lang: "zh", welcomed: false, noteSeen: false, origin: null, chat: [], session: {}, pace: "usual", big: false, hc: false, speak: false, noSteps: false, shareWalks: null, walks: [], recent: [], guided: false, floorHintSeen: false, wayIn: {}, classes: [], classesDay: null, rated: {}, studied: {}, tilesVia: null, ways: [] });
let state = fresh();
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved && typeof saved === "object") state = { ...fresh(), ...saved };
} catch { /* private mode or a damaged record: start clean */ }
// Language and display settings follow the person; where they started from, what they walked, what they searched
// and what they said to Seeya belong to one campus. Each campus keeps its own, and only the one in use is in hand.
// ways: the routes this phone has kept ("Ways I left"), as their link codes, one list a campus
const LISTS = ["origin", "chat", "session", "walks", "recent", "classes", "classesDay", "ways"];
state.per = state.per && typeof state.per === "object" ? state.per : {};
if ((state.listsOf ?? "utsg") !== campus.id) {
  state.per[state.listsOf ?? "utsg"] = Object.fromEntries(LISTS.map((k) => [k, state[k]]));
  Object.assign(state, { origin: null, chat: [], session: {}, walks: [], recent: [], classes: [], classesDay: null, ways: [] }, state.per[campus.id] ?? {});
}
state.listsOf = campus.id;
delete state.per[campus.id];
if (!Array.isArray(state.chat)) state.chat = [];
if (!Array.isArray(state.walks)) state.walks = [];
if (!Array.isArray(state.recent)) state.recent = [];
const WAYS_MAX = 30;
state.ways = (Array.isArray(state.ways) ? state.ways : []).filter((x) => x && typeof x.code === "string" && decodeRoute(x.code).ok).slice(-WAYS_MAX);
for (const k of ["rated", "studied"]) if (!state[k] || typeof state[k] !== "object" || Array.isArray(state[k])) state[k] = {};
state.classes = (Array.isArray(state.classes) ? state.classes : []).map((c) => cleanClass(c, { isPlace: (id) => Boolean(lib.get(id)) })).filter(Boolean).slice(0, MAX_CLASSES);
// the door a person came into each building by, kept on the phone for 12 hours (place ids name their campus)
const WAY_IN_S = 12 * 3600;
state.wayIn = state.wayIn && typeof state.wayIn === "object" ? Object.fromEntries(Object.entries(state.wayIn).filter(([, v]) => v && Date.now() / 1000 - v.t < WAY_IN_S)) : {};
if (state.origin && (state.origin.id ? !lib.get(state.origin.id) : !(state.origin.at && onCampus(state.origin.at)))) state.origin = null; // a starting point on the other campus is no use here
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify({ ...state, chat: state.chat.slice(-60), walks: state.walks.slice(-40), recent: state.recent.slice(0, 12), ways: state.ways.slice(-WAYS_MAX) })); } catch { /* nothing to do */ }
};
// sheets: what covers the bottom of the screen, bottom-most first; only the last one shows.
const ui = { sheets: [], dir: null, nav: null, search: null, chat: false, me: null, watch: null, loc: "idle", strayed: 0, askedArrived: false, follow: true, popular: [], popularTotal: 0, crowd: {}, reports: null, reportsAt: 0, hints: {}, timer: null, pressed: 0, dragged: 0, coverH: 0, inBack: null, inCtx: null, inFocus: null, guide: null,
  // stars and dishes by place, the stars picked on a form before sending, what students said by kind, study thumbs-ups,
  // the class being added, whether the page works offline
  ratings: {}, ratingsAt: 0, ratePick: {}, kindHints: {}, study: {}, classDraft: null, offline: null,
  // routes students shared, by purpose (with a server); a walk being recorded; the walk just finished, to leave for others
  stuWays: {}, rec: null, lastWalk: null, wayReps: {} };
Object.defineProperty(ui, "sheet", { get: () => ui.sheets.at(-1) ?? null });

/** Large text and high contrast are classes on the page; everything else follows from the stylesheet. */
function applyPrefs() {
  document.body.classList.toggle("big", Boolean(state.big));
  document.body.classList.toggle("hc", Boolean(state.hc));
}
const VOICE = { zh: "zh-CN", en: "en-CA", fr: "fr-CA", "zh-Hant": "zh-TW", hi: "hi-IN", pa: "pa-IN", ko: "ko-KR", ja: "ja-JP" };
/** Read a sentence aloud, when the person has asked for that. The phone's own voice; nothing is sent anywhere. */
function speak(text) {
  if (!state.speak || !("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = VOICE[state.lang] ?? "en-CA";
    window.speechSynthesis.speak(u);
  } catch { /* no voice on this phone */ }
}

const packs = {};
const { t, L: say } = makeTranslator({ getLang: () => state.lang, STR, getPack: () => packs[state.lang] ?? null });
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
if (!GO_LANGS.some((l) => l.code === state.lang)) state.lang = "zh";
const langStatus = () => GO_LANGS.find((l) => l.code === state.lang)?.status;
/** Chinese and English are built in; any other language is one file, fetched when someone picks it. */
async function useLang(code) {
  if (!GO_LANGS.some((l) => l.code === code)) return false;
  if (!STR[code] && !packs[code]) {
    try { packs[code] = (await import(`./lang/go-${code}.js`)).default; } catch { return false; }
  }
  state.lang = code;
  document.documentElement.lang = code === "zh" ? "zh-CN" : code;
  save();
  return true;
}

// ---------- icons: one small set, drawn here, in the text's own colour ----------

const ICON = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  directions: '<path d="M12 2.8l9.2 9.2-9.2 9.2L2.8 12z"/><path d="M9 15v-3a1.5 1.5 0 0 1 1.5-1.5H15M13 8.5l2 2-2 2"/>',
  start: '<path class="f" d="M12 2.5l7.5 18.5-7.5-4.2-7.5 4.2z"/>',
  walk: '<circle cx="13.5" cy="4.3" r="1.7"/><path d="M9 20.5l2.4-6.2M14.6 20.5l-1.9-4.7-1.2-2.4.9-4-3.4 1.5-1.4 3M12.8 9.5l1.7 2.6 3 1"/>',
  pin: '<path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  locate: '<circle cx="12" cy="12" r="6.5"/><circle class="f" cx="12" cy="12" r="2.4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  chat: '<path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v9a1.5 1.5 0 0 1-1.5 1.5h-8l-4.5 3.5v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01"/>',
  share: '<circle cx="17.5" cy="5.5" r="2.3"/><circle cx="6.5" cy="12" r="2.3"/><circle cx="17.5" cy="18.5" r="2.3"/><path d="M8.5 10.8l7-4.1M8.5 13.2l7 4.1"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  stairs: '<path d="M3.5 20h5v-4h4v-4h4V8h4"/>',
  swap: '<path d="M8 19V4.5M4.5 8L8 4.5 11.5 8M16 5v14.5M12.5 16l3.5 3.5 3.5-3.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  ext: '<path d="M14 4.5h5.5V10M19.5 4.5l-8.5 8.5M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10"/>',
  phone: '<path d="M5.5 4h3.5l1.8 4.6-2.3 1.4a11 11 0 0 0 5.5 5.5l1.4-2.3 4.6 1.8v3.5a1.5 1.5 0 0 1-1.5 1.5A15.5 15.5 0 0 1 4 5.5 1.5 1.5 0 0 1 5.5 4z"/>',
  alert: '<path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5M12 17h.01"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
  down: '<path d="M6 9.5l6 6 6-6"/>',
  send: '<path d="M4 12l16-7.5L13.5 20l-2.5-6z"/><path d="M11 14l9-9.5"/>',
  flag: '<path d="M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.4 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.4-3.5-8.5s1.1-6 3.5-8.5z"/>',
  food: '<path d="M7 3v8M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 11v10M16.5 21V3c-2.2 1-3.5 3.6-3.5 7.5h3.5"/>',
  coffee: '<path d="M4.5 9h11.5v4.5a5.5 5.5 0 0 1-5.5 5.5h-.5a5.5 5.5 0 0 1-5.5-5.5zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3.5v2.5M12 3.5v2.5"/>',
  library: '<path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5c-3.5-.5-6.5 0-8.5 1.5zM12 6.5v13"/>',
  bag: '<path d="M5 8h14l-1 12.5H6zM9 8V6.5a3 3 0 0 1 6 0V8"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.6 15.6c.6-1.3 1.6-2 2.9-2s2.3.7 2.9 2M14 10h4M14 13.5h3"/>',
  subway: '<rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 10.5h12M9 21l1.5-4M15 21l-1.5-4M9.5 13.8h.01M14.5 13.8h.01"/>',
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  door: '<path d="M6 21V3.5h10V21M16 5.5h3V21M3.5 21h17"/><path d="M12.5 12.5h.01"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  cap: '<path d="M2.5 9.5L12 5l9.5 4.5L12 14z"/><path d="M6.5 11.5v4c1.5 1.4 3.4 2 5.5 2s4-.6 5.5-2v-4M21.5 9.5v5.5"/>',
  building: '<path d="M4.5 21V6.5l7.5-3 7.5 3V21M3 21h18M10 21v-4h4v4M8.5 9.5h.01M12 9.5h.01M15.5 9.5h.01M8.5 13h.01M12 13h.01M15.5 13h.01"/>',
  landmark: '<path d="M12 3l2 3v12h-4V6zM6.5 21h11M8.5 18h7"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  plus: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8v8M8 12h8"/>',
  bank: '<path d="M3 9.5L12 4l9 5.5M5.5 10.5v7M10 10.5v7M14 10.5v7M18.5 10.5v7M3 20.5h18"/>',
  print: '<path d="M7 9V4h10v5M7 17H4.5V9h15v8H17M7 14h10v6H7z"/>',
  gym: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  bed: '<path d="M3 18.5V6.5M3 14h18v4.5M21 14v-2.5a2.5 2.5 0 0 0-2.5-2.5H11v5M6.5 11.5h.01"/>',
  doc: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19.5c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M16 5.5a3 3 0 0 1 0 5.5M17.5 14.7c1.6.7 2.6 2.4 3 4.8"/>',
  lift: '<rect x="5" y="3" width="14" height="18" rx="2"/><path class="f" d="M12 6l-3 3.6h6zM12 18l-3-3.6h6z"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.4a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.9M12 16.9h.01"/>',
  out: '<path d="M10 4.5H5.5v15H10M14.5 8l4 4-4 4M18.5 12H9"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  bus: '<rect x="5" y="3.5" width="14" height="14" rx="2.5"/><path d="M5 11h14M8 20.5v-3M16 20.5v-3M8.5 14.5h.01M15.5 14.5h.01"/>',
  car: '<path d="M5 16.5V12l1.8-4.6A1.5 1.5 0 0 1 8.2 6.5h7.6a1.5 1.5 0 0 1 1.4.9L19 12v4.5zM5 12h14M7.5 19v-2.5M16.5 19v-2.5"/><path d="M8 14.2h.01M16 14.2h.01"/>',
  star: '<path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  starOn: '<path class="f" d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  thumb: '<path d="M7.5 10.5v9h-3v-9zM7.5 10.5L11 4c1.3 0 2.2 1.1 2 2.4l-.6 3.1h5.4a1.8 1.8 0 0 1 1.8 2.1l-1.2 6.5a2 2 0 0 1-2 1.4H7.5"/>',
  micro: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><rect x="5.5" y="8" width="10" height="8" rx="1"/><path d="M18.3 9h.01M18.3 12h.01M18.3 15h.01"/>',
  drop: '<path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/>',
  leaf: '<path d="M5 19c0-8 5-13.5 14-14 0 9-5.5 14-14 14z"/><path d="M5 19l8-8"/>',
  bottle: '<path d="M10 3.5h4v2.5l1.5 2v11.5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V8l1.5-2z"/><path d="M8.5 12h7"/>',
  wc: '<circle cx="7" cy="5" r="1.7"/><circle cx="17" cy="5" r="1.7"/><path d="M5 9h4v6.5H8V20.5H6V15.5H5zM15.5 9h3l1.5 7h-1.8v4.5h-2.4V16H14zM12 3.5v17"/>',
  plug: '<rect x="4.5" y="4.5" width="15" height="15" rx="3.5"/><path d="M10 9.5v2.5M14 9.5v2.5M12 15.5h.01"/>',
  // the university's map: a defibrillator (a heart with a spark), an emergency phone, a shelter point, Campus Safety,
  // a powered door, an emergency exit, a baby change station
  aed: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/><path d="M12.8 9.5l-2.3 3.7h3l-2.3 3.6"/>',
  sos: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6.5h4M12 17.5h.01M9.5 10.5l2.5 2.5 2.5-2.5"/>',
  shelter: '<path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5"/><circle cx="12" cy="13.2" r="1.6"/><path d="M9.5 20v-2.2a2.5 2.5 0 0 1 5 0V20"/>',
  shield: '<path d="M12 3.2l7 2.6v5.4c0 4.6-3 8-7 9.6-4-1.6-7-5-7-9.6V5.8z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  autodoor: '<path d="M6 21V3.5h10V21M3.5 21h17"/><path d="M12.5 12.5h.01M18.5 8.5a3 3 0 0 1 0 5M20.5 6.5a6 6 0 0 1 0 9"/>',
  emexit: '<path d="M14 3.5h5.5V21H14M3.5 21h17"/><circle cx="9" cy="5.2" r="1.6"/><path d="M6.5 20.5l2-5 2.5 2v3.5M8.5 15.5l1-4.5-3 1.2-1 2.3M9.5 11l2 2.2 2.3.6"/>',
  baby: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3.5a6 6 0 0 1 12 0V21M9.5 13.5l2.5 2 2.5-2"/>',
};
const ic = (name, cls = "") => `<svg class="i${cls ? ` ${cls}` : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON[name] ?? ICON.pin}</svg>`;
const EAT = new Set(["restaurant", "fast_food", "food_court"]);
// Everyday kinds, official and from students, as one list: what each is called on a card and the icon it is drawn with.
// A student's "printer" is the same kind as the university's "print".
const EV_ICON = { microwave: "micro", print: "print", water: "drop", study: "library", studyroom: "people", quiet: "leaf", prayer: "leaf", lactation: "bottle", health: "plus", lostfound: "bag", help: "help", washroom: "wc", outlets: "plug", food: "food", other: "info" };
const EV_ORDER = Object.keys(EV_ICON);
const evKind = (k) => (k === "printer" ? "print" : k);
/** A place to eat: the open map's restaurants, cafés and food courts, and the dining rooms the university lists. */
const isFood = (p) => Boolean(p && ((p.kind === "poi" && p.cats?.includes("eat")) || (p.kind === "spot" && p.cats?.includes("dining"))));
/** The icon for a kind of place. */
function iconOf(p) {
  if (!p) return "pin";
  if (p.kind === "building") return p.cats?.includes("library") ? "library" : p.cats?.includes("residence") ? "bed" : "building";
  if (p.kind === "transit") return "subway";
  if (p.kind === "mark") return "landmark";
  if (p.kind === "spot") return p.cats?.includes("photo") ? "camera" : "food";
  if (p.kind === "service" && p.everyday) return EV_ICON[p.everyday[0]] ?? "info";
  if (p.kind === "uni") return { aed: "aed", phone: "sos", shelter: "shelter", safetyoffice: "shield", microwave: "micro", water: "drop", washroom: "wc", babychange: "baby", lactation: "bottle", prayer: "leaf", ablution: "leaf", study: "library", conv: "cap" }[p.ukind] ?? "info";
  if (p.kind === "service") return /tcard/.test(p.id) ? "card" : /bookstore|flowers|gift|booth/.test(p.id) ? "bag" : /registrar/.test(p.id) ? "doc" : "info";
  return { restaurant: "food", fast_food: "food", food_court: "food", cafe: "coffee", shop_books: "bag", pharmacy: "plus", bank: "bank", atm: "bank", shop_copyshop: "print", fitness_centre: "gym", sports_centre: "gym", library: "library" }[p.poi ?? ""] ?? "pin";
}

// ---------- the small server, if there is one ----------

// "online" means a server answers behind this page. On a static host everything below still runs on the phone,
// and the parts that would send something in (reports, what students know, walking times, counts) are not shown.
const online = await hasServer();
const sent = new Set();
function signal(key, { every = false } = {}) {
  if (!online || (!every && sent.has(key))) return;
  sent.add(key);
  shared("/api/signal").then((url) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) })).catch(() => {});
}
async function loadPopular() {
  if (!online) return;
  try {
    const r = await (await fetch(await shared("/api/popular"))).json();
    ui.popularTotal = r.total ?? 0;
    ui.popular = (r.top ?? []).map((x) => x.place).filter((id) => lib.get(id));
  } catch { /* no server: popularity stays unknown, and the assistant says so */ }
}

// ---------- the map ----------

// The map is the campus, not the city: its limits are the box round every building with a timetable code and
// every service the page can send someone to, widened by 350 m on each side. The view cannot leave it, and cannot
// zoom out past the zoom at which the whole box just fits the screen.
const CAMPUS_BOX = (() => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); };
  for (const p of lib.list()) {
    if (p.kind === "building" && p.codes?.length) for (const ring of p.rings) for (const q of ring) add(q);
    else if (p.kind === "service") { add(p.at); if (p.pin) add(p.pin); }
  }
  if (!Number.isFinite(x0)) [x0, y0, x1, y1] = [BX0, BY0, BX1, BY1];
  const M = 350;
  return [x0 - M, y0 - M, x1 + M, y1 + M];
})();
const BOX_LL = Lf.latLngBounds(ll([CAMPUS_BOX[0], CAMPUS_BOX[3]]), ll([CAMPUS_BOX[2], CAMPUS_BOX[1]]));
const map = Lf.map("map", { zoomControl: false, maxZoom: 21, preferCanvas: true, maxBounds: BOX_LL, maxBoundsViscosity: 1 });
map.attributionControl.setPrefix(false);
/** The furthest out the map goes: the zoom at which the campus box just fits. Worked out again when the screen changes. */
function campusZoom() {
  map.options.minZoom = 0; // getBoundsZoom never answers below the current limit
  const z = map.getBoundsZoom(BOX_LL, false);
  map.setMinZoom(z);
  return z;
}
const fitCampus = () => { campusZoom(); map.fitBounds(BOX_LL, { animate: false }); };
campusZoom();
if (!state.welcomed || state.fitNext) fitCampus();
else map.setView(ll(lib.centre), Math.max(16, map.getMinZoom()));
if (state.fitNext) { delete state.fitNext; save(); }
map.on("resize", campusZoom);
window.addEventListener("orientationchange", () => setTimeout(() => { map.invalidateSize(); campusZoom(); }, 200));
// outside the box the base map is dimmed, so the campus reads as the subject: one polygon with the box as its hole
map.createPane("campusMask").style.zIndex = "250";
{
  const W = 50000;
  const [a, b, c, d] = CAMPUS_BOX;
  const ring = (x0, y0, x1, y1) => [ll([x0, y0]), ll([x1, y0]), ll([x1, y1]), ll([x0, y1])];
  Lf.polygon([ring(a - W, b - W, c + W, d + W), ring(a, b, c, d)], { pane: "campusMask", renderer: Lf.svg({ pane: "campusMask", padding: 0.5 }), className: "campus-mask", interactive: false, stroke: true, weight: 1.5, color: "#1f2633", opacity: 0.25, fillColor: "#1f2633", fillOpacity: 0.2 }).addTo(map);
}
// With a server, map images come through it (it keeps a copy of each, and the reader's browser talks to nobody else).
// Without one, they come straight from OpenStreetMap's tile servers, which ask to be told which site is asking.
// A page that was served by the project's server once and now has no network still asks the server's address: the
// service worker answers it from what it kept, and the server's content policy would refuse OpenStreetMap's address anyway.
if (online && state.tilesVia !== "server") { state.tilesVia = "server"; save(); }
const viaServer = online || state.tilesVia === "server";
const tiles = Lf.tileLayer(viaServer ? "/tiles/osm/{z}/{x}/{y}.png" : "https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 21, maxNativeZoom: 19, ...(viaServer ? {} : { referrerPolicy: "strict-origin-when-cross-origin" }), attribution: `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${h(t("credit"))}</a>` }).addTo(map);
let tilesOk = 0;
let tilesBad = 0;
let drewFallback = false;
tiles.on("tileload", () => { tilesOk += 1; });
tiles.on("tileerror", () => {
  tilesBad += 1;
  if (!tilesOk && tilesBad >= 4 && !drewFallback) {
    // No tiles (a static host, or no connection): draw the buildings ourselves so the page still works.
    drewFallback = true;
    const group = Lf.layerGroup().addTo(map);
    for (const b of BASE.buildings) Lf.polygon(b.pts.map(ll), { color: "#c3ccd9", weight: 1, fillColor: b.name ? "#c9d6ee" : "#dfe4ec", fillOpacity: 0.9, interactive: false }).addTo(group);
    group.eachLayer((layer) => layer.bringToBack());
    toast(t("tilesDown"));
  }
});
const layers = { hi: Lf.layerGroup().addTo(map), route: Lf.layerGroup().addTo(map), pins: Lf.layerGroup().addTo(map), me: Lf.layerGroup().addTo(map) };
const pinIcon = (cls) => Lf.divIcon({ className: "", html: `<div class="pin ${cls}"><b></b></div>`, iconSize: cls ? [18, 18] : [30, 30], iconAnchor: cls ? [9, 9] : [15, 34] });
const labelIcon = (text) => Lf.divIcon({ className: "", html: `<div class="pin-label">${h(text)}</div>`, iconSize: [0, 0], iconAnchor: [-12, 34] });
const dotIcon = (p) => Lf.divIcon({ className: "rpin-wrap", html: `<div class="rpin">${ic(iconOf(p))}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] });

function drawMe() {
  layers.me.clearLayers();
  if (!ui.me) return;
  Lf.circleMarker(ll(ui.me), { radius: 8, color: "#fff", weight: 3, fillColor: "#1a5fd0", fillOpacity: 1, interactive: false }).addTo(layers.me);
}

function markPlace(place, { pin = true } = {}) {
  if (place.kind === "building") for (const ring of place.rings) Lf.polygon(ring.map(ll), { color: "#c5221f", weight: 2, fillColor: "#c5221f", fillOpacity: 0.08, interactive: false }).addTo(layers.hi);
  // its emergency exits, on its outline: a mark of their own, never part of a way
  if (place.kind === "building") {
    for (const d of exits.emergency(place)) {
      const label = `${t("uk_emexit")} · ${cap(t(d.kind === "exit" ? "emExitOnly" : "emDoor", { side: t(`dir_${d.side}`) }))}`;
      Lf.marker(ll(d.at), { icon: Lf.divIcon({ className: "", html: `<div class="em-mark${ui.emShown === d.key ? " on" : ""}">${ic("emexit")}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: label, alt: label, keyboard: true, zIndexOffset: 250 })
        .on("click", () => pushSheet({ type: "umark", what: "emexit", id: place.id, key: d.key })).addTo(layers.pins);
    }
  }
  if (!pin) return; // a room: the room itself is lit on the floor, and a pin would cover it
  Lf.marker(ll(place.pin ?? place.at), { icon: pinIcon(""), interactive: false }).addTo(layers.pins);
  Lf.marker(ll(place.pin ?? place.at), { icon: labelIcon(nameOf(place)), interactive: false }).addTo(layers.pins);
}

function drawRoute(route, from, { preview = false } = {}) {
  if (!route?.ok) return;
  const line = route.pts.map(ll);
  if (preview) { Lf.polyline(line, { color: "#1a5fd0", weight: 4, opacity: 0.5, dashArray: "1 8", interactive: false }).addTo(layers.route); return; }
  Lf.polyline(line, { color: "#fff", weight: 10, opacity: 0.95, interactive: false }).addTo(layers.route);
  Lf.polyline(line, { color: "#1a5fd0", weight: 6, opacity: 0.95, dashArray: route.via === "open" ? "2 10" : null, interactive: false }).addTo(layers.route);
  if (from && !from.gps) Lf.marker(ll(from.at), { icon: pinIcon("from"), interactive: false }).addTo(layers.route);
}

/** How much of the screen the things at the top and the sheet at the bottom cover. */
function topCover() {
  let b = 0;
  for (const sel of ["#top", "#navtop"]) { const el = $(sel); if (el && !el.hidden && getComputedStyle(el).display !== "none") b = Math.max(b, el.getBoundingClientRect().bottom); }
  return b;
}
function sheetCover() {
  const s = cur();
  if (!s || $("#sheet").hidden) return 0;
  return DRAG.has(s.type) ? ui.coverH : $("#sheet").offsetHeight;
}
/** Fit points between the top bar and the sheet. */
function fitTo(points, { maxZoom = 18 } = {}) {
  if (!points.length) return;
  ui.inBack = null; // the map was put somewhere on purpose: leaving a building has nothing to go back to
  const H = map.getSize().y;
  map.fitBounds(Lf.latLngBounds(points.map(ll)), { paddingTopLeft: [36, topCover() + 16], paddingBottomRight: [36, Math.min(sheetCover(), H * 0.6) + 24], animate: false, maxZoom });
}
/** Put a point where it can be seen: above whatever is covering the bottom of the screen. */
function reveal(p, zoom) {
  ui.inBack = null;
  map.setView(ll(p), Math.max(map.getZoom(), zoom ?? 17), { animate: false });
  keepVisible(p, true);
}
function keepVisible(p, centre = false) {
  const H = map.getSize().y;
  const lo = topCover() + 30;
  const hi = H - Math.min(sheetCover(), H * 0.75) - 40;
  if (hi - lo < 40) return;
  const y = map.latLngToContainerPoint(ll(p)).y;
  if (centre || y < lo || y > hi) map.panBy([0, y - (lo + hi) / 2], { animate: false });
}

// ---------- small pieces ----------

function toast(msg, action = null) {
  const el = $("#toast");
  el.textContent = msg;
  if (action) {
    // one thing the person can take back, said beside what just happened
    const b = document.createElement("button");
    b.type = "button";
    b.className = "toast-act";
    b.dataset.act = action.act;
    b.textContent = action.label;
    el.append(" ", b);
  }
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, action ? 7000 : 3200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast(t("copied")); } catch { toast(t("copyFail")); }
}
const BASIS = { official: "basisOfficial", osm: "basisOsm", inferred: "basisInferred", general: "basisGeneral" };
function srcLine(fact) {
  const basis = t(BASIS[fact.basis] ?? "basisOsm", { date: fact.read ?? READ_ON });
  const links = (fact.src ?? []).map((key) => SOURCES[key]).filter(Boolean).map((s) => `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(s.org)} · ${h(s.title)}</a>`).join("; ");
  return `<span class="src">${h(basis)}${links ? ` · ${links}` : ""}</span>`;
}
/** A name from the open map is a proper name and is shown as written; only the names this page gave (services, ceremony spots) have translations. */
const nameOf = (p) => (p.osm ? p.title : p.kind === "uni" && p.uni?.src === "osm" && !p.uni.name ? [ukWord(p.ukind), p.within ? lib.get(p.within)?.title : ""].filter(Boolean).join(" · ") : say(p.names) || p.title);
/** Building photos (Wikimedia Commons) are keyed by OSM way; a building drawn as several same-named parts takes the photo of whichever part has one. */
const photoByName = new Map(BASE.buildings.filter((b) => b.name && PHOTOS[b.id]).map((b) => [b.name, PHOTOS[b.id]]));
const photoOf = (p) => (p.osm && PHOTOS[p.osm]) || (p.kind === "building" ? photoByName.get(p.title) : null) || null;
/** The photo with its credit right beside it: author, licence and a link to the file's page, as the licences ask. */
function photoCredit(ph) {
  return `<a href="${h(ph.page)}" target="_blank" rel="noopener noreferrer">${h(t("photoCredit", { by: ph.by, licence: ph.licence }))}</a>`;
}
function photoImg(p, ph, cls) {
  return `<img class="${cls}" src="./${h(ph.file)}" width="${Number(ph.w) || ""}" height="${Number(ph.h) || ""}" alt="${h(nameOf(p))}" loading="lazy" decoding="async">`;
}
/** The marks that join pieces of a sentence, in the reader's own typography. */
const punct = () => (["zh", "zh-Hant", "ja"].includes(state.lang) ? { colon: "：", semi: "；", comma: "，" } : state.lang === "fr" ? { colon: " : ", semi: " ; ", comma: ", " } : { colon: ": ", semi: "; ", comma: ", " });
/** "A, B and C" in the reader's language ("A、B和C"); the phone's own list rules, commas where it has none. */
const LIST_LOCALE = { en: "en-GB", zh: "zh-CN", "zh-Hant": "zh-TW" };
function listJoin(xs) {
  if (xs.length <= 1) return xs.join("");
  try { return new Intl.ListFormat(LIST_LOCALE[state.lang] ?? state.lang, { style: "long", type: "conjunction" }).format(xs); } catch { return xs.join(punct().comma); }
}
const factItem = (f) => `<li>${h(say(f.t))}${srcLine(f)}</li>`;
const extLink = (url, label, cls = "") => `<a class="${cls}" href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(label)} ${ic("ext", "sm")}</a>`;

function origin() {
  if (ui.me) return { at: ui.me, label: t("you"), id: null, gps: true };
  if (state.origin?.id) {
    const p = lib.get(state.origin.id);
    const r = state.origin.inner ? inRoom(state.origin.inner) : null;
    if (p && r) return { at: p.at, label: roomTitle(state.origin.inner.b, r), id: p.id, inner: state.origin.inner };
    if (p) return { at: p.at, label: p.title, id: p.id };
  }
  if (state.origin?.at) return { at: state.origin.at, label: t("pickedPoint"), id: null };
  return null;
}
/** One end of a route, from what is kept about it: a place, a point, or the phone. */
function endOf(e) {
  if (!e) return null;
  if (e.me) return ui.me ? { at: ui.me, label: t("you"), id: null, gps: true } : null;
  if (e.id && e.inner) { const p = lib.get(e.id); const r = inRoom(e.inner); if (p && r) return { at: p.at, label: roomTitle(e.inner.b, r), id: p.id, place: p, inner: e.inner }; }
  if (e.id && e.door) {
    // one door of a building: "the north-east door, Science Wing"
    const p = lib.get(e.id);
    const d = p ? doorOf(p, e.door) : null;
    if (d) return { at: d.at, label: cap(t("lostDoorOf", { door: doorTitle(d), name: nameOf(p) })), id: p.id, place: p, door: d.key };
  }
  if (e.id) { const p = lib.get(e.id); return p ? { at: p.at, label: nameOf(p), id: p.id, place: p } : null; }
  // a point; or the door of a building a person has just come in by (inDoor: the inside map's entrance), so the way
  // inside starts there and nowhere else
  return e.at ? { at: e.at, label: e.label ?? t(e.labelKey ?? "pickedPoint"), id: null, ...(e.inDoor ? { inDoor: e.inDoor } : {}) } : null;
}
/** A name for where the phone is standing, if there is an honest one: the building it is on, else a landmark within 60 m. */
function namedAt(p) {
  const b = lib.buildingAt(p);
  if (b) return b.id;
  return lib.near(p, { n: 1, max: 60 })[0]?.place.id ?? null;
}
/** The named start of a walk from here: a place, or where the phone stands. Never the position itself. */
const startId = (from) => (from ? from.id ?? (from.gps ? namedAt(from.at) : null) : null);
/** The person's own last walk to a place: from the same named start, or, when the start has no name, from anywhere. */
function lastWalk(toId, from) {
  const sid = startId(from);
  const mine = [...state.walks].reverse().filter((x) => x.to === toId);
  if (sid) { const w = mine.find((x) => x.from === sid); return w ? { w, from: null } : null; }
  return mine[0] ? { w: mine[0], from: mine[0].from } : null;
}
function lastWalkLine(toId, from) {
  const last = lastWalk(toId, from);
  if (!last) return "";
  const n = Math.max(1, Math.round(last.w.s / 60));
  const text = last.from === null ? (last.w.from === null || startId(from) ? t("walkYours", { n }) : t("walkYoursFrom", { n, from: t("pickedPoint") })) : t("walkYoursFrom", { n, from: lib.get(last.from)?.title ?? t("pickedPoint") });
  return `<p class="line">${ic("clock", "sm")} ${h(text)}</p>`;
}

function walkTo(place, from = origin()) {
  if (!from || !place) return null;
  // "Avoid steps" on: to a building, the way goes to the nearest of the doors the university marks accessible
  const acc = place.kind === "building" && !inOf(place) ? accDoorNear(place, from.at) : null;
  const to = acc ? acc.door.at : place.at;
  const straight = Math.round(dist(from.at, to));
  if (straight < 4) return { ok: true, metres: 0, straight: 0, lo: 0, hi: 0, pts: [from.at, to], via: "open", steps: 0, acc };
  let r = graph.route(from.at, to, { avoidSteps: Boolean(state.noSteps) });
  let stepsForced = false;
  // No way round the steps on the map: show the way with steps and say so, rather than no way at all.
  if (!r.ok && state.noSteps) { r = graph.route(from.at, to); stepsForced = r.ok; }
  if (!r.ok) return { ok: false };
  const hi = minutes(r.metres, state.pace);
  const wandering = r.via === "paths" && r.metres > straight * 1.6;
  return { ...r, straight, hi, lo: wandering ? minutes(straight * OPEN_FACTOR, state.pace) : hi, stepsForced, acc };
}
/** Minutes for a walk outdoors and so many metres more inside, worked out as one walk. */
function totalOf(w, inM = 0) {
  const metres = w.metres + inM;
  const hi = minutes(metres, state.pace);
  return { metres, hi, lo: w.lo === w.hi ? hi : Math.min(hi, minutes(w.straight * OPEN_FACTOR + inM, state.pace)) };
}

// ---------- the inside of buildings ----------
// Where volunteers (or someone with a floor plan) have mapped a building's rooms, the page goes inside:
// the floors are drawn on the map, a room can be searched, and a walk goes on from the right door to the room's.

const fromIn = (p) => { const [la, lo] = inLL(p); return xy(la, lo); };
const IN = new Map(); // place id → the indoor building that is its inside
for (const B of indoor.buildings()) {
  if (B.example || !indoor.levels(B).some((l) => !l.empty)) continue;
  const p = lib.byOsm.get(B.id);
  if (!p || p.kind !== "building") continue;
  const was = IN.get(p.id);
  if (!was || indoor.building(was).roomCount < B.roomCount) IN.set(p.id, B.id);
}
const IN_BOUNDS = [...IN.values()].map((b) => { const ring = indoor.building(b).outline.map(inLL); return { b, ring, bounds: Lf.latLngBounds(ring) }; });
/** Is a point inside a ring of [lat, lng]? (Small enough here for latitude and longitude to be treated as flat.) */
function inRing(c, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    if ((yi > c.lat) !== (yj > c.lat) && c.lng < ((xj - xi) * (c.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** How far, in screen pixels, the centre of the map is from a building's outline (0 inside it). */
function pxFromCentre(x, c, cp) {
  if (x.bounds.contains(c) && inRing(c, x.ring)) return 0;
  const pts = x.ring.map((p) => map.latLngToContainerPoint(p));
  let d = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = dx || dy ? Math.max(0, Math.min(1, ((cp.x - a.x) * dx + (cp.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    d = Math.min(d, Math.hypot(cp.x - (a.x + k * dx), cp.y - (a.y + k * dy)));
  }
  return d;
}
/**
 * The building with an inside map that the centre of the map is on; between buildings, the nearest one on screen.
 * The one already showing stays until another is clearly nearer, so panning across a lane does not flick it back and forth.
 */
function centreBuilding() {
  const vb = map.getBounds();
  const c = map.getCenter();
  const cp = map.latLngToContainerPoint(c);
  const was = ui.inCtx?.key?.startsWith("zoom|") ? ui.inCtx.b : null;
  let best = null;
  let wasD = Infinity;
  for (const x of IN_BOUNDS) {
    if (!vb.intersects(x.bounds)) continue;
    const d = pxFromCentre(x, c, cp);
    if (x.b === was) wasD = d;
    if (!best || d < best.d) best = { b: x.b, d };
  }
  if (!best) return null;
  if (was && best.b !== was && best.d > 0 && wasD < best.d + 40) return was;
  return best.b;
}
const inOf = (p) => (p?.kind === "building" ? IN.get(p.id) ?? null : null);
// the ways out of each building and what is outside each door (src/seeya/campus/exits.js)
const exits = createExits({ base: BASE, lib, indoor, insideOf: (p) => inOf(p) });
const placeOfIn = (b) => { const p = lib.byOsm.get(b); return p && IN.get(p.id) === b ? p : null; };
const levelLabel = (b, key) => indoor.level(b, key)?.label ?? String(key);
const inRoom = (inner) => (inner ? indoor.rooms(inner.b, inner.level).find((r) => r.id === inner.id) ?? null : null);
/** The floor people come in on: the mapped floor with the most public entrances. */
function entLevel(b) {
  const B = indoor.building(b);
  const n = new Map();
  for (const e of indoor.entrances(B)) if (B.levels.has(e.level) && !B.levels.get(e.level).empty) n.set(e.level, (n.get(e.level) ?? 0) + 1);
  const best = [...n.keys()].sort((a, c) => n.get(c) - n.get(a) || Math.abs(Number(a)) - Math.abs(Number(c)))[0];
  return best ?? B.levelKeys.find((k) => !B.levels.get(k).empty) ?? B.levelKeys[0];
}
const KIND_KEY = { stairs: "inKindStairs", elevator: "inKindLift", toilet: "inKindToilet" };
/** A room as people write it: "DH 1070", whether the map has "DH1070" or just "1070". */
function roomTitle(b, r) {
  if (!r) return "";
  const code = String(indoor.building(b)?.code ?? placeOfIn(b)?.codes?.[0]?.code ?? "").toUpperCase();
  if (r.ref) {
    const ref = String(r.ref).trim();
    const m = /^([A-Za-z]{1,4})\s*-?\s*(\d.*)$/.exec(ref);
    if (m && code && m[1].toUpperCase() === code) return `${code} ${m[2]}`;
    return /^\d/.test(ref) && code ? `${code} ${ref}` : ref;
  }
  return r.name ?? t(KIND_KEY[r.kind] ?? "inKindRoom");
}
/** What the university's classroom list says about a mapped room, when the room has a number. */
function listedOf(b, r) {
  const m = /^([A-Z]{2})\s(\S+)$/.exec(roomTitle(b, r));
  if (!r?.ref || !m) return null;
  const spec = { code: m[1], room: m[2].toUpperCase() };
  return { ...spec, ...registered(spec, lib.rooms ?? undefined) };
}
const COMPASS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const SIDE = { north: "n", "north-east": "ne", east: "e", "south-east": "se", south: "s", "south-west": "sw", west: "w", "north-west": "nw" };
function sideOf(B, p) {
  const deg = ((Math.atan2(p[0] - B.centre[0], -(p[1] - B.centre[1])) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}
/** Where a stair or lift is on one floor: its shaft's room, or the point it was mapped as. */
function connAt(b, cid, level) {
  const c = indoor.building(b)?.connectors.find((x) => x.id === cid);
  if (!c) return null;
  const room = c.room ? indoor.rooms(b, level).find((x) => x.id === c.room) ?? null : null;
  return { c, room, at: room ? room.at : c.at ?? null };
}
/** A stair or lift, named so it can be found: by the room beside it, or by the side of the building it is on. */
function connName(b, cid, level, kind) {
  const k = connAt(b, cid, level);
  const what = kind === "elevator" ? "in_lift" : "in_stairs";
  if (!k?.at) return t(what);
  let near = null;
  for (const r of indoor.rooms(b, level)) {
    if (r.kind !== "room" || !(r.ref || r.name)) continue;
    const d = Math.hypot(r.at[0] - k.at[0], r.at[1] - k.at[1]);
    if (d < 25 && (!near || d < near.d)) near = { r, d };
  }
  return near ? t(`${what}_by`, { room: roomTitle(b, near.r) }) : t(`${what}_side`, { side: t(`dir_${sideOf(indoor.building(b), k.at)}`) });
}
/** Each step of the way inside, with the floor it is walked on. */
function decorate(r) {
  const segs = r?.segments ?? [];
  let i = 0;
  const out = [];
  for (const st of r?.steps ?? []) {
    const level = segs[Math.min(i, Math.max(0, segs.length - 1))]?.level ?? null;
    if (st.key === "take") i += 1;
    const prev = out.at(-1);
    // What comes just before a stretch (the door, the turn, stepping out of the lift or the room) and the stretch itself
    // are one thing to do, and one tap: "Turn right at 167, along the corridor, about 25 m".
    if (st.key === "walk" && prev && ["turn", "enter", "start_from", "leave_room"].includes(prev.key) && prev.level === level) {
      let cur = { ...st, level, before: prev, pose: st.pose ?? prev.pose };
      // a kink in the line (a slight turn, a few metres, another slight turn) is not something a walker does twice
      const back = out.at(-2);
      if (prev.key === "turn" && /slight/.test(String(prev.values?.dir)) && back?.key === "walk" && (back.values?.metres ?? 99) < 6 && back.before?.key === "turn" && /slight/.test(String(back.before.values?.dir))) {
        out.pop();
        cur = { ...cur, before: back.before, values: { ...cur.values, metres: (cur.values?.metres ?? 0) + back.values.metres }, pose: cur.pose && back.pose ? { ...cur.pose, at: back.pose.at } : cur.pose };
      }
      out[out.length - 1] = cur;
    } else out.push({ ...st, level });
  }
  return out;
}
/** The engine's words for a room with no number ("the washroom", "two washrooms", "another room") in the reader's language. */
const IN_WORD = { "the washroom": "toilet", "the stairs": "stairs", "the elevator": "elevator", "a room": "room", "the corridor": "corridor", "the hall": "area", "another room": "other" };
const IN_PLURAL = { washrooms: "toilet", stairs: "stairs", elevators: "elevator", "other rooms": "other" };
const IN_NUM = { two: 2, three: 3, four: 4, five: 5 };
function inWord(x) {
  if (state.lang === "en") return x; // the engine writes English already
  if (IN_WORD[x]) return t(`in_w_${IN_WORD[x]}`);
  const m = /^(two|three|four|five|\d+) (washrooms|stairs|elevators|other rooms)$/.exec(x);
  return m ? t(`in_w_${IN_PLURAL[m[2]]}_n`, { n: IN_NUM[m[1]] ?? m[1] }) : x;
}
/**
 * Something to turn at, where a person can see it: a numbered room, a stair, a lift or a washroom whose wall is
 * within 2.5 m of the turning point on that floor. Null when nothing is that close (then the turn is said alone).
 */
function turnMark(b, level, at) {
  if (!b || level == null || !at) return null;
  let best = null;
  for (const r of indoor.rooms(b, level)) {
    const word = r.kind === "room" ? (r.ref ? null : undefined) : { stairs: "the stairs", elevator: "the elevator", toilet: "the washroom" }[r.kind];
    if (word === undefined) continue;
    const d = closestOnRing(at, r.pts)?.d ?? Infinity;
    if (d <= 2.5 && (!best || d < best.d)) best = { d, r, word };
  }
  return best ? best.word ?? best.r.ref : null;
}
/**
 * One indoor step in the reader's language; the English the engine wrote when the page has no words for it.
 * With `split`, the step as the navigation bar shows it: { head, dist, rest }: what to do first ("Turn right at 167",
 * "Enter by the main entrance, on the south side, go straight ahead"), the distance as a figure of its own ("25 m"),
 * and what is passed on the way, for a smaller line. The whole sentence stays for the list of steps and for speech.
 */
function inStepText(st, ctx, split = false) {
  const v = st.values ?? {};
  const has = (k) => Object.prototype.hasOwnProperty.call(STR.en, k);
  const tt = (k, vars) => (has(k) ? t(k, vars) : null);
  const pretty = (x) => String(x ?? "").replace(/^([A-Z]{2,4})(?=\d)/, "$1 "); // "DH1055" as people write it
  const name = (x) => (ctx?.room && x && [ctx.room.ref, ctx.room.name].includes(x) ? roomTitle(ctx.b, ctx.room) : pretty(x));
  const list = (xs) => listJoin(xs.map((x) => pretty(inWord(x))));
  const pass = (xs, side) => (!xs?.length ? "" : xs.length <= 3 ? tt("in_past", { rooms: list(xs), side: t(`side_${side}`) }) : tt("in_past_many", { n: xs.length, first: pretty(inWord(xs[0])), last: pretty(inWord(xs.at(-1))), side: t(`side_${side}`) }));
  // the thing first: "Turn right at 158", "Turn left at the stairs"
  const turnSaid = (ts) => {
    const dir = ts.values?.dir;
    const turn = tt(`in_turn_${String(dir).replace("-", "_")}`);
    const mark = turn && dir !== "around" ? turnMark(ctx?.b, ts.level, ts.pose?.at) : null;
    return mark ? tt("in_turn_at", { turn, room: pretty(inWord(mark)) }) : turn;
  };
  let out = null;
  switch (st.key) {
    case "enter": out = tt(v.kind === "main" ? "in_enter_main" : "in_enter", { side: t(`dir_${SIDE[v.side] ?? "n"}`) }); if (out && v.by) out += tt("in_by", { room: pretty(v.by) }) ?? ""; break;
    case "enter_through": out = tt("in_through", { room: v.rooms ? list(v.rooms) : v.room }); break;
    case "leave_room": out = tt("in_leave_room", { room: ctx?.from ? roomTitle(ctx.b, ctx.from) : pretty(v.room) }); break;
    case "leave_by": out = tt(v.kind === "main" ? "in_leave_by_main" : "in_leave_by", { side: t(`dir_${SIDE[v.side] ?? "n"}`) }); if (out && v.by) out += tt("in_by", { room: pretty(v.by) }) ?? ""; break;
    case "floors_unmapped_out": out = tt(v.via === "elevator" ? "in_gap_out_lift" : v.via ? "in_gap_out_stairs" : "in_gap_out", { from: v.from, to: v.to }); break;
    case "start_from": out = tt(/elevator/.test(String(v.from)) ? "in_from_lift" : "in_from_stairs"); break;
    case "turn": out = turnSaid(st); break;
    case "walk": {
      // what the walker sees first (which way from the door or the lift, the corridor, the doors passed), the metres last:
      // "From the door, turn left, past 140 and 143 on your right, about 20 m"
      let first = st.before ? (st.before.key === "turn" ? turnSaid(st.before) : inStepText(st.before, ctx)) : null;
      let lead = v.go ? tt(`${v.from === "lift" ? "in_lift_go" : "in_go"}_${v.go}`) : null;
      // said once: "Out of the elevator, go straight ahead" already says the lift was left; after "Enter by the south
      // door" the way on is said short: "go straight ahead", "turn left"
      if (lead && st.before?.key === "start_from") first = null;
      else if (lead && st.before?.key === "enter") lead = (v.go === "ahead" ? tt("in_straight") : tt(`in_turn_${v.go}`))?.toLowerCase() ?? lead;
      const what = v.through?.length ? tt("in_through_part", { rooms: list(v.through) }) : v.along ? tt("in_along") : null;
      const passed = [pass(v.left, "left"), pass(v.right, "right"), v.fewSteps ? tt("in_over_steps") : null].filter(Boolean);
      if (split) {
        const head = [first, lead].filter(Boolean);
        if (!head.length && what) head.push(what);
        const rest = [head.includes(what) ? null : what, ...passed].filter(Boolean);
        const about = head.length ? null : tt("in_go_about", { m: v.metres });
        return zhSpaced({ head: head.length ? head.join(punct().comma) : about ?? st.text, dist: head.length ? t("metres", { m: v.metres }) : null, rest: rest.join(punct().comma) });
      }
      const parts = [first, lead, what, ...passed].filter(Boolean);
      const about = tt(parts.length ? "in_about" : "in_go_about", { m: v.metres });
      if (!about) break;
      const said = parts.length ? `${parts.join(punct().comma)}${punct().comma}${about}` : about;
      out = said.charAt(0).toUpperCase() + said.slice(1);
      break;
    }
    case "take": {
      const vars = { what: ctx?.b ? connName(ctx.b, v.connector, st.level, v.kind) : t(v.kind === "elevator" ? "in_lift" : "in_stairs"), updown: t(v.up ? "in_up" : "in_down"), n: v.to };
      const lift = v.kind === "elevator";
      out = v.side === "left" || v.side === "right" ? tt(lift ? "in_take_lift_side" : "in_take_stairs_side", { ...vars, side: t(`side_${v.side}`) }) : tt(lift ? "in_take_lift" : "in_take_stairs", vars);
      break;
    }
    case "arrive": out = tt(`in_arrive_${v.side === "ahead" ? "ahead" : v.side}`, { room: name(v.room) }); break;
    case "arrive_through": out = tt("in_arrive_through", { room: name(v.room), via: v.viaRooms ? list(v.viaRooms) : v.via }); break;
    case "arrive_at": out = tt("in_arrive_at", { room: name(v.room) }); break;
    case "floors_unmapped": out = tt(v.via === "elevator" ? "in_gap_lift" : v.via ? "in_gap_stairs" : "in_gap", { from: v.from, to: v.to, room: name(v.room) }); break;
    case "no_way": out = tt("in_no_way", { room: name(v.room) }); break;
    case "not_step_free": out = tt("in_not_step_free", { room: name(v.room) }); break;
    default: break;
  }
  out = zhSpace(out);
  const said = out && !/\{[a-z]+\}/.test(out) ? out : st.text;
  return split ? { head: said, dist: null, rest: "" } : said;
}
/** Chinese sets a number or a Latin word off with a space on each side, and nothing between two Chinese words. */
function zhSpace(out) {
  if (!out || !/^zh/.test(state.lang)) return out;
  return out.replace(/([0-9A-Za-z])和/g, "$1 和").replace(/和([0-9A-Za-z])/g, "和 $1").replace(/(經過|经过) (?=[^\x00-\x7f])/g, "$1").replace(/([坐走])([A-Za-z0-9])/g, "$1 $2");
}
/** The navigation bar's pieces of one step, each spaced as the reader's language does, the first letter a capital. */
function zhSpaced(b) {
  const up = (x) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
  return { head: up(zhSpace(b.head)), dist: b.dist, rest: up(zhSpace(b.rest)) };
}
/** Indoor steps as list items, numbered on from `start`, with the floor written where it changes. */
function inStepsLis(steps, ctx, start = 0, curIdx = -1) {
  let lv = null;
  return steps.map((st, i) => {
    let lab = "";
    if (st.level !== null && st.level !== lv) { lv = st.level; lab = `<li class="flr">${h(t("inFloorTag", { n: levelLabel(ctx.b, lv) }))}</li>`; }
    return `${lab}<li${i === curIdx ? ' class="cur" aria-current="step"' : ""}><span class="n">${start + i + 1}</span><span>${h(inStepText(st, ctx))}</span></li>`;
  }).join("");
}
/** The floor a room is on, and how one gets there from the door: "Floor 3 · up the east stairs from floor 1". */
function floorWay(j) {
  const n = levelLabel(j.b, j.room.level);
  const r = j.inside;
  const take = j.steps.find((s) => s.key === "take");
  let how = null;
  if (r.reason === "between-floors-not-mapped") how = t("inWayGap");
  else if (take) how = t(take.values.up ? "inWayUp" : "inWayDown", { what: connName(j.b, take.values.connector, take.level, take.values.kind), n: take.values.from });
  else if (r.ok) how = t("inWaySame");
  return how ? t("inFloorWay", { n, how }) : t("inFloorTag", { n });
}
/** What the inside rests on: the source of each floor the way uses. */
function inSources(b, r) {
  const B = indoor.building(b);
  const keys = r?.segments?.length ? [...new Set(r.segments.map((s) => s.level))] : B.levelKeys.filter((k) => !B.levels.get(k).empty);
  const seen = new Map();
  for (const k of keys) { const s = B.levels.get(k)?.source; if (s && !seen.has(s.credit)) seen.set(s.credit, s); }
  return [...seen.values()].map((s) => {
    const tag = [s.attribution !== s.credit ? s.attribution : "", s.licence].filter(Boolean).join(", ");
    const link = s.url ? `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">${h(tag || s.url)}</a>` : h(tag);
    return `<p class="line">${h(s.credit)}<span class="src">${link}${s.newest ? `${link ? " · " : ""}${h(t("inLastEdit", { date: String(s.newest).slice(0, 10) }))}` : ""}</span></p>`;
  }).join("");
}

/**
 * The whole way to a room: outdoors from the start to a door, then inside to the room. The door is the one that
 * makes the whole walk shortest, so a person standing by the back door is not sent round to the front.
 */
const jMemo = new Map();
function journeyTo(inner, from) {
  const key = `${inner.b}|${inner.level}|${inner.id}|${from ? from.at.map((v) => Math.round(v)).join(",") : "-"}|${from?.inDoor ?? ""}|${state.noSteps ? 1 : 0}|${state.pace}`;
  if (jMemo.has(key)) return jMemo.get(key);
  const room = inRoom(inner);
  const avoid = Boolean(state.noSteps);
  const base = room ? indoor.routeInside(inner.b, { to: room, avoidStairs: avoid }) : { ok: false, reason: "room-not-found", metres: 0, segments: [], steps: [] };
  let best = null;
  if (room && from) {
    let ents = indoor.entrances(inner.b).filter((e) => indoor.level(inner.b, e.level));
    if (from.inDoor && ents.some((e) => e.id === from.inDoor)) ents = ents.filter((e) => e.id === from.inDoor); // "I came in by this door"
    else if (avoid && ents.some((e) => e.wheelchair !== "no")) ents = ents.filter((e) => e.wheelchair !== "no");
    // "Avoid steps" on: the doors the university marks accessible, when it marks any of this building's
    if (avoid && !from.inDoor && uni) { const P = placeOfIn(inner.b); const marked = ents.filter((e) => uni.accessAt(P, e.id)); if (marked.length) ents = marked; }
    for (const e of ents) {
      const r = e.id === base.from?.id ? base : indoor.routeInside(inner.b, { to: room, from: e.id, avoidStairs: avoid });
      if (!r.segments?.length) continue;
      const entAt = fromIn(e.at);
      const w = walkTo({ at: entAt }, from);
      if (!w?.ok) continue;
      const metres = w.metres + r.metres;
      // a way in through someone else's room counts as the engine counts it: 25 m more for each room crossed
      const cost = metres + 25 * r.steps.filter((x) => /_through$/.test(x.key)).reduce((n, x) => n + String(x.values.via ?? x.values.room).split(/, | and /).length, 0);
      if (!best || (r.ok && !best.inside.ok) || (r.ok === best.inside.ok && cost < best.cost)) best = { inside: r, walk: w, ent: e, entAt, metres, cost };
    }
  }
  const j = best ? { ...best, ...totalOf(best.walk, best.inside.metres) } : { inside: base, walk: null, metres: base.metres ?? 0 };
  Object.assign(j, { b: inner.b, room, steps: decorate(j.inside) });
  if (jMemo.size > 60) jMemo.clear();
  jMemo.set(key, j);
  return j;
}

// the floors on the map, and the stairs and lifts of a journey drawn large enough to find
const inMarks = Lf.layerGroup().addTo(map);
let dashRenderer = null; // made once the walker's pane exists (below)
const inNote = document.createElement("div"); // the view's own note: the sheet says where the data comes from instead
let view = null;
let viewLang = null;
let inKey = null;
let watched = null;
const panelWatch = new MutationObserver(() => { decoratePanel(); drawInMarks(); });
function makeView() {
  view?.destroy();
  view = createIndoorView(map, Lf, {
    toLatLng: inLL,
    data: indoor,
    noteContainer: inNote,
    onRoom: tapRoom,
    onFloor: tapFloor,
    shortName: (B) => { const p = placeOfIn(B.id); return p?.codes?.[0]?.code ?? B.code ?? (p ? nameOf(p) : B.name); },
    strings: { head: t("inFloorHead"), floors: (name) => t("inFloors", { name: name || t("inThisBuilding") }), floor: (n) => t("inFloorTag", { n }), floorEmpty: (n) => t("inFloorEmpty", { n }), notMapped: t("inNotMapped"), door: t("inDoor"), exit: t("inExit"), start: t("inStart"), stack: t("inStack"), stackClose: t("inStackClose") },
  });
  viewLang = state.lang;
  inKey = null;
}
makeView();
const floorPanel = () => map.getContainer().querySelector(".indoor-floors");

/** What the inside should show right now: follows the moment, not one rule. */
function indoorWant() {
  const nav = ui.nav;
  if (nav?.way) {
    // walking someone's route: inside, the part being walked, on the floor of the step on screen
    const n = nav.cur;
    if (!n) return null;
    const here = n.steps[n.idx]?.level ?? n.entLevel;
    return { b: n.b, room: n.room, result: n.result, level: here, journey: true, steps: n.steps, dest: n.destLevel, here, key: `way|${n.b}|${nav.pi}|${here}`, focus: `nav|${n.b}|${here}` };
  }
  if (nav?.pre && nav.phase === "pre") {
    // leaving the building the walk starts in: the start room lit, the floor the walker is on, the door's floor marked
    const n = nav.pre;
    const here = n.steps[n.idx]?.level ?? n.entLevel;
    return { b: n.b, room: n.room, result: n.result, level: here, journey: true, steps: n.steps, dest: n.result.to?.level ?? null, here, key: `nav|${n.b}|${n.room.id}|pre|${here}`, focus: `nav|${n.b}|${here}` };
  }
  if (nav?.inner) {
    const n = nav.inner;
    const here = nav.phase === "in" ? n.steps[n.idx]?.level ?? n.entLevel : n.entLevel;
    return { b: n.b, room: n.room, result: n.result, level: here, journey: true, steps: n.steps, dest: n.room.level, here, key: `nav|${n.b}|${n.room.id}|${nav.phase}|${here}`, focus: nav.phase === "in" ? `nav|${n.b}|${here}` : null };
  }
  const s = ui.sheets.findLast((x) => ["place", "results", "dir", "nav", "dropped", "lost", "way", "sit", "rec"].includes(x.type));
  const W = s?.type === "way" ? s.w : s?.type === "sit" ? s.way : null;
  const WP = W ? wayParts(W).find((p) => p.kind === "in") : null;
  if (WP) {
    // a route's card: the first building it goes through, its line drawn floor by floor
    return { b: WP.b, room: WP.room, result: WP.result, level: WP.result.segments[0]?.level ?? WP.entLevel, journey: true, steps: WP.steps, dest: WP.destLevel, key: `way|${W.code}|${WP.b}` };
  }
  if (s?.type === "sit" && s.b) { const b = inOf(lib.get(s.b)); if (b) return { b, level: entLevel(b), key: `sit|${b}` }; }
  if (s?.type === "rec" && ui.rec?.on) {
    // recording inside: the building's floors, to tap what is passed; the floor stays the one the person chose
    const st = ui.rec.r.state();
    if (st.mode === "in") return { b: st.building, level: ui.rec.level ?? entLevel(st.building), key: `rec|${st.building}`, focus: `rec|${st.building}` };
  }
  if (s?.type === "place" && s.inner) {
    const j = journeyTo(s.inner, origin());
    if (j.room) return { b: j.b, room: j.room, result: j.inside, level: j.room.level, journey: true, steps: j.steps, dest: j.room.level, key: `room|${j.b}|${j.room.id}|${j.inside.from?.id ?? ""}|${j.inside.segments?.length ?? 0}`, focus: `room|${j.b}|${j.room.id}` };
  }
  if (s?.type === "place") {
    // the floors belong to the building whose card is open, and to no other: a café's are its building's
    const p = lib.get(s.id);
    const b = inOf(p) ?? inOf(lib.get(p?.within ?? p?.host ?? ""));
    // a building's own card fits its floor; a café's card shows its building's floors without moving the map
    return b ? { b, level: entLevel(b), key: `place|${b}`, focus: inOf(p) ? `place|${b}` : null } : null;
  }
  if (s?.type === "dir" && ui.dir?.leave) {
    // a walk that starts in a room: the way out of that building, from the room
    const L = ui.dir.leave;
    return { b: L.b, room: L.room, result: L.inside, level: L.room.level, journey: true, steps: L.steps, dest: L.inside.to?.level ?? null, key: `dirout|${L.b}|${L.room.id}|${L.inside.to?.id ?? ""}|${L.inside.segments?.length ?? 0}` };
  }
  if (s?.type === "lost" && s.here) {
    // where the person said they are: the floor of the room they named, lit, or the building's entrance floor
    const room = s.here.inner ? inRoom(s.here.inner) : null;
    if (room) return { b: s.here.inner.b, room, result: null, level: room.level, key: `lost|${s.here.inner.b}|${room.id}` };
    const b = inOf(lib.get(s.here.id));
    return b ? { b, level: entLevel(b), key: `lost|${b}` } : null;
  }
  if (s?.type === "dir" && ui.dir?.toEnd?.inner && ui.dir.journey?.room) {
    const j = ui.dir.journey;
    return { b: j.b, room: j.room, result: j.inside, level: j.inside.segments?.[0]?.level ?? j.room.level, journey: true, steps: j.steps, dest: j.room.level, key: `dir|${j.b}|${j.room.id}|${j.inside.from?.id ?? ""}|${j.inside.segments?.length ?? 0}` };
  }
  // browsing with the phone's location on, and the blue dot inside a building that has an inside map: its entrance floor
  if (!s && !nav && ui.meIn) return { b: ui.meIn, level: entLevel(ui.meIn), here: entLevel(ui.meIn), key: `me|${ui.meIn}` };
  if (map.getZoom() >= 18) {
    const b = centreBuilding();
    if (b) return { b, level: entLevel(b), key: `zoom|${b}` };
  }
  return null;
}
/** The building with an inside map that a point (the base's metres) stands in, if any. */
function inBuildingAt(p) {
  if (!p) return null;
  const c = Lf.latLng(ll(p));
  return IN_BOUNDS.find((x) => x.bounds.contains(c) && inRing(c, x.ring))?.b ?? null;
}
/** Draw (or take away) the inside to match the moment. Does nothing when nothing changed, so a floor the person picked stays. */
function syncIndoor() {
  if (!view) return;
  const raw = indoorWant();
  // "See outside" / "See inside": the person's own choice holds for the building it was made in, until they go in or out again
  if (ui.inOut && (!raw || raw.b !== ui.inOut.b)) ui.inOut = null;
  const outside = Boolean(raw && ui.inOut?.out);
  const w = outside ? null : raw;
  ui.inRaw = raw;
  ui.inCtx = w;
  if (!w) {
    if (inKey) { view.hide(); inKey = null; }
  } else if (w.key !== inKey) {
    inKey = w.key;
    view.show(w.b, w.level);
    view.route(w.result ?? null);
    view.highlight(w.room ?? null);
    if (w.level != null && view.current()?.level !== String(w.level)) view.show(w.b, w.level);
    const panel = floorPanel();
    if (panel && panel !== watched) { panelWatch.disconnect(); panelWatch.observe(panel, { childList: true }); watched = panel; }
  }
  // going inside zooms in by itself; coming out goes back to where the person was
  // (walking inside, the camera is the walk-in view's: close, on the walker, see syncWalk)
  const focus = outside ? ui.inFocus : w?.focus ?? null;
  if (focus && focus !== ui.inFocus) {
    if (!ui.inBack) ui.inBack = { c: map.getCenter(), z: map.getZoom() };
    ui.inFocus = focus;
    if (focus.startsWith("room|") && w.room) fitRoom(w.room, w.result);
    else if (focus.startsWith("nav|")) { /* the walk-in view places the camera */ }
    else fitFloor(w.b, view.current()?.level ?? w.level);
  } else if (!focus && ui.inFocus) {
    ui.inFocus = null;
    clearTimeout(syncIndoor.back);
    // after anything else this tap does: a place that opens puts the map where it wants, and that wins
    syncIndoor.back = setTimeout(() => {
      const b = ui.inBack;
      if (!b || ui.inFocus) return;
      ui.inBack = null;
      map.setView(b.c, b.z, { animate: !still() });
    }, 0);
  }
  decoratePanel();
  drawInMarks();
  placeFloors();
  syncWalk();
  renderInBar(raw, outside);
}

// ---------- the walk-in view: what a person sees having walked into a building ----------
// Close in, about one stretch of corridor across the screen, a little ahead of where the walker stands, with a mark for
// the walker and a cone for the way they face. A phone cannot tell where it is indoors: the walker's point is the door
// they came in by, then the start of each step as they tap Next or "I'm on floor N".
const walkPane = map.createPane("walkMe");
walkPane.style.zIndex = "470";
walkPane.style.pointerEvents = "none";
const walkLayer = Lf.layerGroup().addTo(map);
dashRenderer = Lf.svg({ pane: "walkMe", padding: 0.5 });
/** Where the walker is, inside, if the page is showing a person inside a building; null otherwise. */
function walkPose() {
  const nav = ui.nav;
  const P = inPart(nav);
  if (P) {
    const st = P.steps[P.idx];
    // a step with no place of its own (a note that the floors are not joined): the place of the step before it
    const back = P.steps.slice(0, P.idx + 1).reverse().find((x) => x.pose) ?? P.steps.find((x) => x.pose);
    const pose = st?.pose ?? back?.pose;
    if (!pose) return null;
    // how much is ahead: the stretch this step walks, or the next one
    const leg = P.steps.slice(P.idx).find((x) => x.key === "walk" && x.pose?.to);
    const len = leg ? dist(leg.pose.at, leg.pose.to) : 25;
    return { b: P.b, level: String(st?.level ?? back?.level ?? P.entLevel), at: pose.at, dir: pose.dir, cone: true, span: Math.max(25, Math.min(70, len * 1.15 + 8)), key: `nav|${nav.phase}|${P.b}|${P.room?.id ?? ""}|${P.idx}` };
  }
  const s = cur();
  if (s?.type === "lost" && s.here?.inner && inRoom(s.here.inner)) {
    // "I'm lost" with a door number read: the person stands at that room's door. Which way they face is not known,
    // so no cone.
    const room = inRoom(s.here.inner);
    const L = leaveFrom(s.here.inner, {});
    const at = L.inside.segments?.[0]?.pts[0] ?? room.at;
    return { b: s.here.inner.b, level: String(room.level), at, dir: null, cone: false, span: 30, key: `lost|${s.here.inner.b}|${room.id}` };
  }
  return null;
}
/** The zoom at which `span` metres fill the open part of the screen across its narrower side. */
function walkZoom(span, px) {
  const lat = map.getCenter().lat;
  const z = Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180) * px) / span);
  return Math.max(19, Math.min(21, Math.round(z)));
}
/** Put the camera on the walker: close, the walker a little behind the middle of the open part of the screen. */
function walkCam(w) {
  if (!w) return;
  const S = map.getSize();
  const tl = Lf.point(18, topCover() + 14);
  const br = Lf.point(state.big ? 86 : 78, Math.min(sheetCover(), S.y * 0.75) + 14);
  const px = Math.max(160, Math.min(S.x - tl.x - br.x, S.y - tl.y - br.y));
  const z = walkZoom(w.span, px);
  const ahead = w.dir ? [w.at[0] + w.dir[0] * w.span * 0.22, w.at[1] + w.dir[1] * w.span * 0.22] : w.at;
  const c = map.unproject(map.project(inLL(ahead), z).add(br.subtract(tl).divideBy(2)), z);
  if (!ui.nav) ui.inBack = null; // put here on purpose: nothing to go back to afterwards
  ui.selfMove = Date.now();
  if (still() || map.getZoom() < 16) map.setView(c, z, { animate: false });
  else map.flyTo(c, z, { duration: 0.6 });
}
/** The walker's mark: a dot, and a cone the way the walk goes on (none where that is not known). */
function drawWalkMe(w) {
  walkLayer.clearLayers();
  if (!w) return;
  const deg = w.dir ? (Math.atan2(w.dir[0], -w.dir[1]) * 180) / Math.PI : 0;
  const label = t(ui.demo ? "inYouDemo" : "inYou");
  const cone = w.cone && w.dir ? '<svg class="you-cone" viewBox="-50 -50 100 100" aria-hidden="true"><path d="M0 0 L-24 -44 A50 50 0 0 1 24 -44 Z"/></svg>' : "";
  const html = `<div class="you${ui.demo ? " demo" : ""}" role="img" aria-label="${h(label)}" style="--hd:${deg.toFixed(0)}deg">${cone}<b class="you-dot"></b></div>`;
  Lf.marker(inLL(w.at), { icon: Lf.divIcon({ className: "you-wrap", html, iconSize: [0, 0] }), pane: "walkMe", interactive: false, keyboard: false, title: label }).addTo(walkLayer);
}
/** The walk-in view to match the moment: the mark where the walker is now, and the camera on it when the step changed. */
function syncWalk() {
  const w = walkPose();
  ui.walk = w;
  document.body.classList.toggle("walking-in", Boolean(w));
  const c = view?.current();
  const outside = Boolean(ui.inOut?.out);
  // the mark is on its own floor: on another floor the person is looking at, it is not drawn
  drawWalkMe(w && (outside || !c || (c.building === w.b && String(c.level) === w.level)) ? w : null);
  if (!w) { ui.walkKey = null; return; }
  if (w.key === ui.walkKey) return;
  ui.walkKey = w.key;
  if (ui.follow && !outside) walkCam(w);
  else if (!ui.follow) $("#recentre").hidden = false;
}
/** The two controls on the left while an inside is shown: "See outside" / "See inside", and "Whole floor" in the walk-in view. */
function renderInBar(raw, outside) {
  const el = $("#inbar");
  if (!el) return;
  // walking towards the building, still outdoors: "See outside" would be a button for where the person already is
  if (raw && ui.nav && !inPart(ui.nav) && !ui.walk) raw = null;
  if (!raw) { if (!el.hidden) { el.hidden = true; el.innerHTML = ""; } return; }
  const whole = ui.walk && !outside ? `<button type="button" class="inbtn" data-act="in-whole">${ic("building", "sm")}<span>${h(t("inWhole"))}</span></button>` : "";
  const html = `<button type="button" class="inbtn" data-act="in-out" aria-pressed="${outside}">${ic(outside ? "door" : "out", "sm")}<span>${h(t(outside ? "inSeeInside" : "inSeeOutside"))}</span></button>${whole}`;
  if (el.innerHTML !== html) el.innerHTML = html;
  const bp = placeOfIn(raw.b);
  el.setAttribute("aria-label", t("inFloors", { name: bp ? nameOf(bp) : t("inThisBuilding") }));
  el.hidden = false;
}
/** "See outside" or "See inside": the person's choice, held for this building. */
function toggleInOut() {
  const raw = ui.inRaw;
  if (!raw) return;
  const out = !ui.inOut?.out;
  ui.inOut = { b: raw.b, out };
  syncIndoor();
  ui.selfMove = Date.now();
  if (out) {
    // the outside: the streets round the building, the walker's mark still on it
    const at = ui.walk ? inLL(ui.walk.at) : Lf.latLngBounds(indoor.building(raw.b).outline.map(inLL)).getCenter();
    map.setView(at, Math.min(map.getZoom(), 18), { animate: !still() });
  } else if (ui.walk) { ui.follow = true; $("#recentre").hidden = true; walkCam(ui.walk); }
}
/** Fit one floor between the top bar and the sheet, leaving the floor buttons their edge. */
function fitFloor(b, level) {
  const lv = indoor.level(b, level);
  const pts = lv?.outline ?? indoor.building(b)?.outline;
  if (!pts?.length) return;
  const H = map.getSize().y;
  map.fitBounds(Lf.latLngBounds(pts.map(inLL)), { paddingTopLeft: [18, topCover() + 14], paddingBottomRight: [state.big ? 86 : 78, Math.min(sheetCover(), H * 0.75) + 14], maxZoom: 21, animate: !still() });
}
/**
 * A room's card: the room, the corridor corner nearest it, and as much of the way in (from the door or the stair it is
 * reached by) as fits; never further out than zoom 19, so the room can be seen and tapped. A floor as large as
 * University College's only fits whole at zoom 17, where a room is a few pixels across.
 */
function fitRoom(room, result) {
  const H = map.getSize().y;
  const tl = Lf.point(18, topCover() + 14);
  const br = Lf.point(state.big ? 86 : 78, Math.min(sheetCover(), H * 0.75) + 14);
  const pad = tl.add(br);
  const roomLL = room.pts.map(inLL);
  const seg = (result?.segments ?? []).filter((g) => String(g.level) === String(room.level)).at(-1);
  let tail = seg?.pts ?? [];
  let bounds = Lf.latLngBounds(roomLL);
  // the way in is cut from its far end until the room and what is left of it fit at zoom 19 or closer
  while (tail.length) {
    const bb = Lf.latLngBounds([...roomLL, ...tail.map(inLL)]);
    if (map.getBoundsZoom(bb, false, pad) >= 19) { bounds = bb; break; }
    tail = tail.slice(1);
  }
  const z = Math.min(20, map.getBoundsZoom(bounds, false, pad));
  if (z >= 19) { map.fitBounds(bounds, { paddingTopLeft: tl, paddingBottomRight: br, maxZoom: 20, animate: !still() }); return; }
  // a room too large to fit at 19: its middle at 19, in the space between the top and the sheet
  const c = map.project(bounds.getCenter(), 19).add(br.subtract(tl).divideBy(2));
  map.setView(map.unproject(c, 19), 19, { animate: !still() });
}
/** The floor buttons: where the room is, and where the walker is. */
function decoratePanel() {
  const panel = floorPanel();
  if (!panel) return;
  const w = ui.inCtx;
  for (const btn of panel.querySelectorAll(".indoor-floor-btn")) {
    const dest = Boolean(w?.dest != null && btn.dataset.level === String(w.dest));
    const here = Boolean(w?.here != null && btn.dataset.level === String(w.here));
    btn.classList.toggle("is-dest", dest);
    btn.classList.toggle("is-here", here);
    const base = (btn.getAttribute("aria-label") ?? "").split(" · ")[0];
    btn.setAttribute("aria-label", [base, dest ? t("inDestFloor") : "", here ? t("inHereFloor") : ""].filter(Boolean).join(" · "));
  }
}
/** During a journey every stair and lift on the floor shown is drawn large; the one the way uses says where it goes. */
function drawInMarks() {
  inMarks.clearLayers();
  drawRecMarks();
  const w = ui.inCtx;
  const cur = view?.current();
  const on = Boolean(w?.journey && cur && cur.building === w.b);
  document.body.classList.toggle("in-journey", on);
  if (!on) return;
  const B = indoor.building(cur.building);
  const use = new Map();
  const takeAt = new Map(); // walking: the stair or lift the way rides from this floor, and which step that is
  for (const [i, st] of (w.steps ?? []).entries()) if (st.key === "take" && String(st.level) === String(cur.level)) { use.set(st.values.connector, t(st.values.up ? "inUpTo" : "inDownTo", { n: st.values.to })); takeAt.set(st.values.connector, i); }
  const P = inPart(ui.nav);
  const walking = Boolean(P && P.b === cur.building && P.steps === w.steps);
  // the last metres into a floor change, dashed: from here on the way is the stair or lift, not the corridor
  for (const g of w.result?.segments ?? []) {
    if (String(g.level) !== String(cur.level) || g.to?.kind !== "connector" || g.pts.length < 2) continue;
    const tail = [g.pts.at(-1)];
    let m = 0;
    for (let i = g.pts.length - 2; i >= 0 && m < 7; i -= 1) {
      const a = g.pts[i];
      const b = tail[0];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (m + d > 7) { const k = (7 - m) / d; tail.unshift([b[0] + (a[0] - b[0]) * k, b[1] + (a[1] - b[1]) * k]); m = 7; break; }
      tail.unshift(a);
      m += d;
    }
    Lf.polyline(tail.map(inLL), { pane: "walkMe", renderer: dashRenderer, className: "in-dash", color: "#fff", weight: 4, opacity: 1, dashArray: "2 9", interactive: false }).addTo(inMarks);
  }
  const items = new Map();
  for (const r of indoor.rooms(B, cur.level)) if (r.kind === "stairs" || r.kind === "elevator") items.set(r.id, { at: r.at, kind: r.kind, label: null });
  for (const c of B.connectors) {
    if (!c.levels.includes(cur.level)) continue;
    const k = connAt(B.id, c.id, cur.level);
    if (!k?.at) continue;
    const id = k.room ? k.room.id : c.id;
    items.set(id, { at: k.at, kind: c.kind, label: use.get(c.id) ?? items.get(id)?.label ?? null, cid: use.has(c.id) ? c.id : items.get(id)?.cid ?? null });
  }
  // Which ones are drawn: the one the way uses, always, with where it goes. The rest only from zoom 19, where a
  // floor is large enough for them, and never one on top of another (the lesser one is left out: a stair gives way
  // to a lift) or on top of the room that is lit.
  const z = map.getZoom();
  const size = state.big ? 36 : 30;
  const frame = map.getContainer().getBoundingClientRect();
  const box = (pts) => { const ps = pts.map((p) => map.latLngToContainerPoint(inLL(p))); return { l: Math.min(...ps.map((p) => p.x)), t: Math.min(...ps.map((p) => p.y)), r: Math.max(...ps.map((p) => p.x)), b: Math.max(...ps.map((p) => p.y)) }; };
  const meets = (a, c, gap) => a.l < c.r + gap && c.l < a.r + gap && a.t < c.b + gap && c.t < a.b + gap;
  const lit = w.room && String(w.room.level) === String(cur.level) ? box(w.room.pts) : null;
  const rank = (x) => (x.label ? 2 : 0) + (x.kind === "elevator" ? 1 : 0);
  const list = [...items.values()].filter((x) => x.label || z >= 19).sort((a, c) => rank(c) - rank(a));
  const placed = [];
  for (const x of list) {
    const p = map.latLngToContainerPoint(inLL(x.at));
    const r = { l: p.x - size / 2, t: p.y - size / 2, r: p.x + size / 2, b: p.y + size / 2 };
    if (!x.label && (placed.some((q) => meets(r, q, 3)) || (lit && meets(r, lit, 1)))) continue;
    // walking: the stair or lift the way rides is itself a button, the same as "I'm on floor N" (pressed once there)
    const tap = walking && x.label && x.cid && takeAt.has(x.cid) && takeAt.get(x.cid) >= P.idx ? takeAt.get(x.cid) : null;
    const html = `<div class="in-conn${x.label ? " use" : ""}${tap !== null ? " tap" : ""}">${ic(x.kind === "elevator" ? "lift" : "stairs")}${x.label ? `<span>${h(x.label)}</span>` : ""}</div>`;
    const title = tap !== null ? t("inOnFloor", { n: w.steps[tap].values.to }) : "";
    const m = Lf.marker(inLL(x.at), { icon: Lf.divIcon({ className: "in-conn-wrap", html, iconSize: [0, 0] }), interactive: tap !== null, keyboard: tap !== null, bubblingMouseEvents: false, title, alt: title, zIndexOffset: x.label ? 200 : 0 }).addTo(inMarks);
    if (tap !== null) {
      m.on("click", (e) => { if (e.originalEvent) Lf.DomEvent.stop(e.originalEvent); const n = inPart(ui.nav); if (!n || n.steps !== w.steps) return; n.idx = tap; stepInside(); });
      m.getElement()?.setAttribute("role", "button");
    }
    // a label reaches to the right of its icon: what is drawn is measured, so nothing is put over it
    const el = m.getElement()?.querySelector(".in-conn");
    const b = el?.getBoundingClientRect();
    placed.push(b?.width ? { l: b.left - frame.left, t: b.top - frame.top, r: b.right - frame.left, b: b.bottom - frame.top } : r);
  }
}
/** The floor buttons sit at the right edge between the top bar and whatever is below them; with no room, they step away. */
function placeFloors(cover = sheetCover()) {
  const top = Math.round(topCover() + 12);
  let bottom = window.innerHeight - Math.max(0, cover) - 12;
  for (const sel of ["#fab", "#locate"]) {
    const el = $(sel);
    if (!el || el.hidden || getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.height) bottom = Math.min(bottom, r.top - 10);
  }
  const room = Math.floor(bottom - top);
  document.body.style.setProperty("--fl-top", `${top}px`);
  document.body.style.setProperty("--fl-max", `${Math.max(0, room)}px`);
  document.body.classList.toggle("fl-off", room < (state.big ? 112 : 98)); // the header and at least one floor
  floorHint();
}
/**
 * The first time a person sees the floor buttons, one line beside them says what they are. Any tap puts it away,
 * and it is not shown again (kept with the page's other settings).
 */
function floorHint() {
  const el = $("#flhint");
  const panel = floorPanel();
  const r = panel && !document.body.classList.contains("fl-off") && getComputedStyle(panel).display !== "none" ? panel.getBoundingClientRect() : null;
  const can = Boolean(r?.height) && !ui.guide && $("#welcome").hidden;
  if (!can) { if (!el.hidden) el.hidden = true; return; }
  if (el.hidden) {
    if (state.floorHintSeen) return;
    state.floorHintSeen = true;
    save();
    el.textContent = t("inFloorHint");
    el.hidden = false;
  }
  el.style.top = `${Math.round(r.top)}px`;
  el.style.right = `${Math.round(window.innerWidth - r.left + 12)}px`;
}
const dropFloorHint = () => { const el = $("#flhint"); if (!el.hidden) el.hidden = true; };
/** A room tapped on the map: its own card. */
function tapRoom(ref, r) {
  if (ui.rec?.on && cur()?.type === "rec" && ui.rec.r.state().mode === "in") { recTapRoom(r); return; }
  if (ui.nav || ui.dir || ui.search || ui.chat) return;
  const c = view?.current();
  if (!c || !placeOfIn(c.building)) return;
  const top = cur();
  openRoom({ b: c.building, level: r.level, id: r.id }, { replace: Boolean(top?.type === "place" && top.inner), push: Boolean(top?.type === "place" && !top.inner) });
}
function openRoom(inner, { push = false, replace = false } = {}) {
  const place = placeOfIn(inner.b);
  const room = inRoom(inner);
  if (!place || !room) return;
  const s = { type: "place", id: place.id, inner: { b: inner.b, level: room.level, id: room.id }, room: listedOf(inner.b, room), stop: "peek", base: "peek" };
  if (replace) setSheets([...ui.sheets.slice(0, -1), s]);
  else if (push) pushSheet(s);
  else resetSheets(s);
  signal(`open:${place.id}`, { every: true });
}
/** The building whose card is on top, if it has an inside: a bare room number is looked for there. */
function openIn() {
  const s = cur();
  return s?.type === "place" ? s.inner?.b ?? inOf(lib.get(s.id)) : null;
}
/** A room the indoor data has, for what was typed: "DH 1070", "dh1070", or "1070" with Deerfield Hall open. */
function roomHit(text, found = null) {
  const raw = String(text ?? "").trim();
  if (!raw || (found && ["urgent", "pointer", "link", "category"].includes(found.kind))) return null;
  const pr = parseRoom(raw);
  const coded = pr ? lib.byCode.get(pr.code)?.place ?? null : null;
  let hit = null;
  if (coded && inOf(coded)) hit = indoor.findRoom(inOf(coded), raw);
  const ob = openIn();
  if (!hit && ob && !coded) hit = indoor.findRoom(ob, raw);
  // a room's own name ("Black Room"), anywhere on this campus, unless a place goes by that name
  if (!hit && !pr && /[A-Za-z]/.test(raw) && raw.length >= 3 && !(found?.kind === "name" && found.results[0]?.score >= 1.2)) hit = indoor.findRoom(null, raw);
  if (!hit || !placeOfIn(hit.building)) return null;
  return { b: hit.building, level: hit.level, id: hit.room.id };
}
/** Rooms to offer while typing. */
function roomSuggest(text) {
  const raw = text.trim();
  if (!/\d/.test(raw) && raw.length < 3) return [];
  const pr = parseRoom(raw);
  const coded = pr ? inOf(lib.byCode.get(pr.code)?.place) : null;
  let list = coded ? indoor.searchRooms(coded, raw, 6) : [];
  const ob = openIn();
  if (!list.length && ob && !coded) list = indoor.searchRooms(ob, raw, 6);
  if (!list.length) list = indoor.searchRooms(null, raw, 6);
  return list.filter((x) => placeOfIn(x.building)).slice(0, 5);
}
function roomRow(x, from = origin()) {
  const p = placeOfIn(x.building);
  const d = from ? t("metres", { m: Math.round(dist(from.at, p.at)) }) : "";
  return `<button type="button" class="row" data-act="pick-room" data-b="${h(x.building)}" data-level="${h(x.level)}" data-room="${h(x.room.id)}"><span class="ico" aria-hidden="true">${ic(x.room.kind === "elevator" ? "lift" : x.room.kind === "stairs" ? "stairs" : "door")}</span><span class="t"><b>${h(roomTitle(x.building, x.room))}</b><span>${h(`${nameOf(p)} · ${t("inFloorTag", { n: levelLabel(x.building, x.level) })}`)}</span></span><span class="d">${h(d)}</span></button>`;
}

function agoWords(tSec) {
  const m = Math.max(0, Math.round((nowS() - tSec) / 60));
  return m < 1 ? t("agoNow") : m < 60 ? t("agoMin", { n: m }) : m < 1440 ? t("agoHour", { n: Math.floor(m / 60) }) : t("agoDay", { n: Math.floor(m / 1440) });
}
const REPORT_KINDS = ["seen", "closed", "works", "queue", "gone"];
async function loadReports(force = false) {
  if (!online || (!force && nowS() - ui.reportsAt < 60)) return;
  try { const r = await (await fetch(await shared("/api/reports"))).json(); if (r.ok) { ui.reports = r.reports; ui.reportsAt = nowS(); } } catch { /* keep what we had */ }
}
async function loadCrowd(from, to) {
  if (!online || !from || ui.crowd[`${from}>${to}`]) return false;
  try {
    const r = await (await fetch(`/api/campus/walks?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)).json();
    if (r.ok) { ui.crowd[`${from}>${to}`] = r; return Boolean(r.enough); }
  } catch { /* no campus counters on this host */ }
  return false;
}
async function loadHints(id) {
  if (!online) return;
  try { const r = await (await fetch(`/api/campus/hints?place=${encodeURIComponent(id)}`)).json(); if (r.ok) ui.hints[id] = r.hints; } catch { /* none */ }
}
/** Stars and dishes for places to eat, kept for this visit. With `force`, asked again (after this phone has rated one). */
async function loadStars(ids, { force = false } = {}) {
  if (!online) return false;
  const want = [...new Set(ids)].filter((id) => force || !(id in ui.ratings));
  if (!want.length) return false;
  const got = await loadRatings(want);
  for (const id of want) ui.ratings[id] = got[id] ?? { n: 0, enough: false };
  return true;
}
/** Every place to eat on this campus, for the assistant's "most popular": asked at most once every five minutes. */
async function loadAllStars() {
  if (!online || nowS() - ui.ratingsAt < 300) return;
  ui.ratingsAt = nowS();
  await loadStars(lib.list().filter((p) => isFood(p)).map((p) => p.id), { force: true });
}
/** What students said about one kind of thing on this campus ("microwave"), approved ones only. */
async function loadKindHints(kind, { force = false } = {}) {
  if (!online || (!force && ui.kindHints[kind])) return false;
  try {
    const r = await (await fetch(`/api/campus/hints?kind=${encodeURIComponent(kind)}&prefix=${encodeURIComponent(lib.prefix)}`)).json();
    if (r.ok) { ui.kindHints[kind] = r.hints.filter((x) => lib.get(x.place)); return true; }
  } catch { /* no server, or an old one */ }
  return false;
}
/** How many people said a place is a good place to study. */
async function loadStudy(ids) {
  if (!online || !ids.length) return false;
  try {
    const r = await (await fetch(`/api/campus/study?ids=${ids.slice(0, 60).map(encodeURIComponent).join(",")}`)).json();
    if (r.ok) { for (const id of ids) ui.study[id] = r.places[id] ?? 0; return true; }
  } catch { /* none */ }
  return false;
}
/** A place people might sit down and study at: a library, a study space the university lists, or a building students said so of. */
const isStudy = (p) => Boolean(p && (p.cats?.includes("library") || p.everyday?.some((k) => k === "study" || k === "studyroom") || (p.kind === "building" && (ui.hints[p.id] ?? []).some((x) => x.kind === "study" || x.kind === "quiet"))));
function reportsBlock(p) {
  if (!online) return ""; // nowhere to send a report, so none is asked for
  const now = nowS();
  const active = (ui.reports ?? []).filter((r) => r.place === p.id && r.expires > now).sort((a, b) => b.last - a.last);
  // what people walking there said about the way (sent from the navigation bar), with the floor when it was inside
  const ib = inOf(p);
  const way = (ui.wayReps[p.id] ?? []).map((r) => `<p class="line way-rep">${h(t("repLine", { kind: t(`wrep_${r.kind}`), n: r.n, ago: agoWords(r.last) }))}${r.level !== null && r.level !== undefined && ib ? ` · ${h(t("inFloorTag", { n: levelLabel(ib, r.level) }))}` : ""}</p>`).join("");
  const list = active.length || way ? `${way}${active.map((r) => `<p class="line">${h(t("repLine", { kind: t(`rep_${r.kind}`), n: r.count, ago: agoWords(r.last) }))}</p>`).join("")}` : `<p class="line quiet">${h(t("repNone"))}</p>`;
  const buttons = REPORT_KINDS.map((k) => `<button type="button" class="chip line-chip" data-act="report" data-id="${h(p.id)}" data-kind="${k}">${h(t(`rep_${k}`))}</button>`).join("");
  return `<h3 class="sec">${h(t("repTitle"))}</h3>${list}<div class="wrapchips">${buttons}</div>`;
}
function hintLine(x) {
  const bits = [x.floor ? (x.floor.startsWith("B") ? t("hintFloorB") : t("hintFloorLine", { n: x.floor })) : "", x.name || (x.room ?? ""), x.next ? t("hintNextLine", { name: x.next }) : "", x.via ? t(`via_${x.via}`) : ""].filter(Boolean);
  return `<p class="line">${bits.length ? `<b>${h(bits.join(" · "))}</b>` : ""}${x.text ? `${bits.length ? "<br>" : ""}“${h(x.text)}”` : ""}</p>`;
}
/** The inside of a building, as far as anyone has told the page: what students left, and a form to leave more. */
function hintsBlock(p, room) {
  if (p.kind !== "building") return "";
  const floorKey = (x) => (x.floor ? (x.floor.startsWith("B") ? -1 : Number(x.floor) || 0) : 99);
  // a note with a kind ("a microwave") is shown under "What is here"; this section is the way inside
  const shown = (ui.hints[p.id] ?? []).filter((x) => !x.kind && (!room?.room || !x.room || x.room === room.room)).sort((a, b) => floorKey(a) - floorKey(b));
  const list = shown.length ? `<p class="line quiet">${h(t("hintShown"))}</p>${shown.map(hintLine).join("")}` : "";
  const floors = ["B", ...Array.from({ length: Math.max(6, Math.min(25, Number(p.levels) || 6)) }, (_, k) => String(k + 1))];
  const opt = (v, label) => `<option value="${h(v)}">${h(label)}</option>`;
  // a building with an inside map shows it above; one without says where an inside map comes from, and where to see which have one
  const none = inOf(p) ? "" : `<p class="line quiet">${h(t("inNoMap"))} <a href="./inside.html?campus=${campus.id}&amp;lang=${h(state.lang)}">${h(t("insideLink"))}</a></p>`;
  if (!online) return none ? `<h3 class="sec">${h(t("hintTitle"))}</h3>${none}` : "";
  return `<h3 class="sec">${h(t("hintTitle"))}</h3>${none}${list}
    <form class="hint" data-id="${h(p.id)}" data-room="${h(room?.room ?? "")}">
      <p class="line quiet">${h(t("hintIntro"))}</p>
      <label>${h(t("hintName"))}<input type="text" name="name" maxlength="60" value="${h(room?.room ? `${room.code} ${room.room}` : "")}"></label>
      <label>${h(t("hintFloor"))}<select name="floor">${opt("", t("hintAny"))}${floors.map((f) => opt(f, f === "B" ? t("hintFloorB") : f)).join("")}</select></label>
      <label>${h(t("hintNext"))}<input type="text" name="next" maxlength="60"></label>
      <label>${h(t("hintVia"))}<select name="via">${opt("", t("hintAny"))}${["level", "stairs", "elevator", "ramp"].map((v) => opt(v, t(`via_${v}`))).join("")}</select></label>
      <label>${h(t("hintTitle"))}<input type="text" name="text" maxlength="140" placeholder="${h(t("hintPh"))}"></label>
      <button type="submit" class="btn">${h(t("hintSend"))}</button>
    </form>`;
}
function linksBlock(p) {
  const name = p.kind === "building" ? p.title : lib.get(p.host ?? p.within ?? "")?.title ?? p.title;
  const q = encodeURIComponent(name.split(" (")[0]);
  const link = (url, label) => `<p class="line">${extLink(url, t(label))}</p>`;
  return `<h3 class="sec">${h(t("linksTitle"))}</h3>${campus.links.map ? link(campus.links.map(q), "linkMap") : ""}${campus.links.notices ? link(campus.links.notices(q), "linkNotices") : ""}${campus.id === "utsg" && p.codes?.some((c) => c.code === "UC") ? link("https://www.uc.utoronto.ca/building-navigation", "floorMaps") : ""}${campus.links.rooms && p.codes?.length ? link(campus.links.rooms, "linkLsm") : ""}${link("https://studentlife.utoronto.ca/service/askme-anything-faqs", "linkAskme")}`;
}
// ---------- what people share: stars and dishes, what is in a building, good places to study ----------

/** A floor as a card says it: "Floor 3", "Below ground", "Ground floor". */
function floorWord(f) {
  if (!f) return "";
  return String(f).startsWith("B") ? t("hintFloorB") : f === "G" ? t("floorGround") : f === "M" ? t("floorMezz") : t("hintFloorLine", { n: f });
}
/** Five stars, as many filled as the mean rounds to. Read out as "4.3 out of 5 stars". */
function starIcons(v) {
  const n = Math.round(v);
  return `<span class="stars" role="img" aria-label="${h(t("starsOf", { s: v.toFixed(1) }))}">${[1, 2, 3, 4, 5].map((i) => ic(i <= n ? "starOn" : "star", "sm")).join("")}</span>`;
}
/** A list row's line of stars, when at least five people have rated the place. */
function starsLine(p) {
  const r = online && isFood(p) ? ui.ratings[p.id] : null;
  return r?.enough ? `<span class="rs">${starIcons(r.stars)}<em>${h(r.stars.toFixed(1))} · ${h(t("ratedBy", { n: r.n }))}</em></span>` : "";
}
/**
 * Stars and "order this" on a place to eat. What has been said (once five people have rated it), then, for anyone,
 * five stars as buttons and one short field. Stars count at once; a dish is shown after a person has read it.
 * Nothing of this on a page with no server behind it.
 */
function ratingBlock(p) {
  if (!online || !isFood(p)) return "";
  const r = ui.ratings[p.id];
  const out = [`<h3 class="sec">${h(t("rateTitle"))}</h3>`];
  if (r?.enough) {
    out.push(`<p class="line rate-sum">${starIcons(r.stars)} <b>${h(r.stars.toFixed(1))}</b> <span class="quiet">${h(t("ratedBy", { n: r.n }))}</span></p>`);
    // a dish is shown as it was written, with the place's own name, so it can be shown to whoever takes the order
    if (r.dishes?.length) out.push(`<p class="line">${h(t("dishesAt", { name: nameOf(p) }))}</p><ul class="dishes">${r.dishes.map((d) => `<li><span class="dish" dir="auto">${h(d.text)}</span> <span class="quiet">${h(t("dishBy", { n: d.n }))}</span></li>`).join("")}</ul>`);
    out.push(`<p class="line"><span class="src">${h(t("basisStars"))}${r.dishes?.length ? ` · ${h(t("basisDishes"))}` : ""}</span></p>`);
  } else if (r) out.push(`<p class="line quiet rate-few">${h(t("rateFew", { n: r.n, min: 5 }))}</p>`);
  const pick = ui.ratePick[p.id] ?? 0;
  const mine = state.rated[p.id];
  out.push(`<form class="rate" data-id="${h(p.id)}" autocomplete="off">
      <fieldset class="starpick"><legend>${h(t("rateThis"))}</legend>${[1, 2, 3, 4, 5].map((i) => `<button type="button" class="starbtn" data-act="star" data-id="${h(p.id)}" data-v="${i}" aria-pressed="${i === pick}" aria-label="${h(t("starsN", { n: i }))}">${ic(i <= pick ? "starOn" : "star")}</button>`).join("")}</fieldset>
      <label>${h(t("orderAsk"))}<input type="text" name="dish" maxlength="${DISH_MAX}" dir="auto" placeholder="${h(t("orderPh"))}"></label>
      <p class="line quiet">${h(t("dishNote"))}</p>
      <button type="submit" class="btn primary">${ic("check", "sm")} ${h(t("rateSend"))}</button>
    </form>${mine ? `<p class="line quiet">${h(t("rateMine", { n: mine }))}</p>` : ""}`);
  return out.join("");
}
/** The five stars on a rating form, redrawn in place so the dish typed so far stays where it is. */
function pickStars(form, id, n) {
  ui.ratePick[id] = n;
  for (const b of form.querySelectorAll(".starbtn")) {
    const i = Number(b.dataset.v);
    b.setAttribute("aria-pressed", String(i === n));
    b.innerHTML = ic(i <= n ? "starOn" : "star");
  }
}
/** "A good place to study": a thumbs-up, one per address per place, and how many people gave one. */
function studyBlock(p) {
  if (!online || !isStudy(p)) return "";
  const n = ui.study[p.id] ?? 0;
  const mine = Boolean(state.studied[p.id]);
  return `<div class="studyvote"><button type="button" class="btn" data-act="study-vote" data-id="${h(p.id)}" aria-pressed="${mine}">${ic("thumb", "sm")} ${h(t("studyGood"))}</button>
    <p class="line">${h(n ? t("studyCount", { n }) : t("studyNone"))}<span class="src">${h(t("basisStudy"))}</span></p></div>`;
}
const STUDENT_KINDS = ["microwave", "printer", "water", "study", "quiet", "outlets", "washroom", "food", "other"];
// the building's list, in this order; a kind of everyday thing (official or from students) goes under one heading
const HERE_ORDER = ["food", "washroom", "water", "microwave", "prayer", "family", "safety", "services", "study", "other"];
const HERE_ICON = { food: "food", washroom: "wc", water: "drop", microwave: "micro", prayer: "leaf", family: "bottle", safety: "aed", services: "info", study: "library", other: "info" };
const HERE_OF = { microwave: "microwave", print: "services", water: "water", study: "study", studyroom: "study", quiet: "study", prayer: "prayer", lactation: "family", health: "services", lostfound: "services", help: "services", washroom: "washroom", outlets: "study", food: "food", other: "other" };
/** A note of the page's in a building's list: where it is (one tap opens it), its source, and the university's when it says the same or not. */
function hereNote(x, item = null) {
  const fact = x.facts?.find((f) => f.basis === "official") ?? x.facts?.[0];
  const label = x.everyday ? [floorWord(x.floor), say(x.where)].filter(Boolean).join(" · ") : [nameOf(x), say(x.where)].filter(Boolean).join(" · ");
  // the university's map saying the same thing, under one or several of its ids: one source line, to the first
  const also = item?.also?.length ? uniSrcId(item.also[0].id) : "";
  return `<li><button type="button" class="here-o" data-act="open-push" data-id="${h(x.id)}">${h(label || nameOf(x))}</button>${fact ? srcLine(fact) : ""}${also}${differHtml(item?.differ)}</li>`;
}
/**
 * What is in a building, one closed row on its card: the "Where can I find...?" lines and the places the university's
 * map puts in it, the page's own notes from the departments' pages, and what students said (each saying it was a
 * student, read by a person before it was shown), grouped by kind; a thing said by two of them once, with both sources,
 * and where they disagree, both. Where there is a server, a short form to tell the next person, at the end.
 */
function hereBlock(p) {
  if (p.kind !== "building") return "";
  const said = (ui.hints[p.id] ?? []).filter((x) => x.kind && x.kind !== "floorplan"); // a floor-map note is for whoever draws the inside next
  const groups = new Map();
  const put = (k, html) => (groups.get(k) ?? groups.set(k, []).get(k)).push(html);
  let aedHere = false;
  const hg = (k) => t(k === "safety" && !aedHere ? "hg_safetyOnly" : `hg_${k}`);
  if (uni) {
    for (const g of uni.inBuilding(p)) {
      for (const x of g.items) {
        // the row says "AED" only where the building has one
        if (g.group === "safety" && (x.line ? x.line.listed === "aed" || /defibrillator|\baed\b/i.test(x.line.label ?? "") : x.spot?.kinds?.has?.("aed"))) aedHere = true;
        if (x.note) { put(g.group, hereNote(x.note, x)); continue; }
        if (x.line) {
          const text = x.line.listed ? t(`hereListed_${x.line.listed}`) : x.line.text.replace(/\n+/g, " · ");
          put(g.group, `<li class="here-u"><p>${x.line.listed ? "" : `<b>${h(x.line.label)}</b> `}<span dir="auto">${h(text)}</span>${x.line.note ? `<br><span class="quiet">${h(x.line.note)}</span>` : ""}${staleNote(x.line.text)}</p>${uniSrcId(x.src.id)}</li>`);
          continue;
        }
        const sp = x.spot;
        const head = x.place ? `<button type="button" class="here-o" data-act="open-push" data-id="${h(x.place.id)}">${h(sp.title)}</button>` : `<b>${h(sp.title)}</b>`;
        const text = sp.text ? sp.text.replace(/\n+/g, " · ") : "";
        put(g.group, `<li class="here-u">${head}${text ? `<p dir="auto">${h(text.length > 160 ? `${text.slice(0, 150)}…` : text)}</p>` : ""}${uniSrc(sp)}</li>`);
      }
    }
  } else {
    // before the university's map has arrived: the page's own notes, as they were
    for (const x of lib.list().filter((y) => y.kind === "service" && y.host === p.id)) put(x.everyday ? HERE_OF[x.everyday.find((k) => HERE_OF[k])] ?? "services" : "services", hereNote(x));
  }
  for (const x of said) {
    const head = [floorWord(x.floor), x.next ? t("hintNextLine", { name: x.next }) : ""].filter(Boolean).join(" · ");
    put(HERE_OF[evKind(x.kind)] ?? "other", `<li><p>${head ? `<b>${h(head)}</b>` : ""}${x.text ? `${head ? "<br>" : ""}<span dir="auto">“${h(x.text)}”</span>` : ""}</p><span class="src">${h(t("basisStudent"))}</span></li>`);
  }
  const keys = HERE_ORDER.filter((k) => groups.has(k));
  const list = keys.map((k) => `<h4 class="here-k" data-g="${k}">${ic(k === "safety" && !aedHere ? "shield" : HERE_ICON[k], "sm")} ${h(hg(k))}</h4><ul class="here-l">${groups.get(k).join("")}</ul>`).join("");
  const floors = ["B", "G", ...Array.from({ length: Math.max(6, Math.min(25, Number(p.levels) || 6)) }, (_, k) => String(k + 1))];
  const opt = (v, label) => `<option value="${h(v)}">${h(label)}</option>`;
  const form = online ? `<details class="tell"><summary>${ic("plus", "sm")} ${h(t("tellTitle"))}</summary>
      <form class="tellform" data-id="${h(p.id)}" autocomplete="off">
        <p class="line quiet">${h(t("tellIntro"))}</p>
        <label>${h(t("tellKind"))}<select name="kind">${opt("", t("tellPick"))}${STUDENT_KINDS.map((k) => opt(k, t(`tk_${k}`))).join("")}</select></label>
        <label>${h(t("hintFloor"))}<select name="floor">${opt("", t("hintAny"))}${floors.map((f) => opt(f, floorWord(f))).join("")}</select></label>
        <label>${h(t("hintNext"))}<input type="text" name="next" maxlength="60" placeholder="${h(t("tellNextPh"))}"></label>
        <label>${h(t("tellLine"))}<input type="text" name="text" maxlength="140" placeholder="${h(t("tellLinePh"))}"></label>
        <button type="submit" class="btn primary">${h(t("hintSend"))}</button>
      </form></details>` : "";
  if (!keys.length && !online) return "";
  const sum = keys.map(hg).join(" · ");
  return `<details class="here-all"><summary class="row"><span class="ico" aria-hidden="true">${ic("building")}</span><span class="t"><b>${h(t("hereAll"))}</b><span>${h(sum || t("hereAllNone"))}</span></span><span class="d">${ic("down", "sm")}</span></summary>
    <div class="here-in">${list || `<p class="line quiet">${h(t("hereAllNone"))}</p>`}${form}</div></details>`;
}
/** In a list of search results: what students said about that kind of thing, each saying so. */
function saidRows(kind) {
  const list = ui.kindHints[kind] ?? [];
  if (!list.length) return "";
  const from = origin()?.at ?? null;
  return `<h3 class="sec">${h(t("saidTitle"))}</h3>${list.map((x) => {
    const b = lib.get(x.place);
    const bits = [floorWord(x.floor), x.next ? t("hintNextLine", { name: x.next }) : ""].filter(Boolean).join(" · ");
    return `<button type="button" class="row said" data-act="open-push" data-id="${h(b.id)}"><span class="ico" aria-hidden="true">${ic(EV_ICON[evKind(x.kind)] ?? "info")}</span><span class="t"><b>${h(nameOf(b))}</b>${bits ? `<span>${h(bits)}</span>` : ""}${x.text ? `<span class="q" dir="auto">“${h(x.text)}”</span>` : ""}<span class="lab">${h(t("basisStudent"))}</span></span><span class="d">${from ? h(t("metres", { m: Math.round(dist(from, b.at)) })) : ""}</span></button>`;
  }).join("")}`;
}

const etaText = (w) => (w.lo === w.hi ? t("eta", { n: w.hi }) : t("etaRange", { lo: w.lo, hi: w.hi }));
const subOf = (p) => {
  if (p.kind === "building") return [p.codes.length ? t("codes", { codes: p.codes.map((c) => c.code).join(" · ") }) : "", p.addr ?? ""].filter(Boolean).join(" · ");
  if (p.where) return say(p.where);
  if (p.kind === "uni") return [p.ukind ? ukWord(p.ukind) : "", p.within && lib.get(p.within) ? nameOf(lib.get(p.within)) : ""].filter(Boolean).join(" · ");
  if (p.kind === "poi") return [p.within ? t("insideOf", { name: lib.get(p.within).title }) : "", p.cuisine?.length ? p.cuisine.join(", ").replace(/_/g, " ") : "", p.addr ?? ""].filter(Boolean).join(" · ");
  return "";
};
const roundBtn = (act, icon, label, extra = "") => `<button type="button" class="round" data-act="${act}" aria-label="${h(label)}" ${extra}>${ic(icon)}</button>`;
const closeBtn = () => roundBtn("sheet-close", "close", t("close"));

// ---------- "I'm lost": where am I, which way out, what is outside that door, somewhere I know, who will come ----------
// For someone inside a building at night, alone, who cannot find the stairs or the door they came in by. Three ways
// to say where they are (the number on a door, the phone, or "I don't know"), then the ways out of that building
// with what is outside each door, then places they know, and the campus's own safety numbers, always on the sheet.
// Nothing typed here and no position is ever sent; the signals below are counts of which step was used.

const CITY = { utsg: "Toronto", utsc: "Toronto", utm: "Mississauga" };
/** The walk-with-me service's own name, as the campus's notes give it. */
const walkName = () => (/(TravelSafer|Travel Safer|Walk Safe)/.exec(SAFETY.walk.t.en ?? "") ?? [])[1] ?? "Campus Safety";
/** After 6 p.m. or before 7 a.m. by the phone's own clock, the safety numbers come first. */
const evening = () => { const hr = new Date().getHours(); return hr >= 18 || hr < 7; };
/** One door of a building, by its key, as the ways-out list has it. */
const doorOf = (p, key) => (p?.kind === "building" ? exits.of(p).doors.find((d) => d.key === key) ?? null : null);
/** A door as people say it: "north-east door", "main entrance, south side", "west exit, out only". */
function doorTitle(d) {
  const side = t(`dir_${d.side}`);
  return t(d.kind === "side" ? "doorUnmapped" : d.kind === "main" ? "doorMain" : d.kind === "exit" ? "doorExit" : "doorYes", { side });
}
const cap = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
/** A thing outside a door, or the nearest stop, as people say it: by name; a stop with no name by its routes; a streetcar
 * stop with the street it is on; a subway entrance by its station. */
function stopWords(it) {
  const routes = it.routes?.length ? listJoin(it.routes) : "";
  if (it.kind === "road") return t("outRoad");
  if (it.kind === "bus") return it.name ? t("outBus", { name: it.name }) : routes ? t(it.routes.length === 1 ? "outBusRoute1" : "outBusRoutes", { routes }) : t("outBusNo");
  if (it.kind === "tram") return it.name ? (it.on ? t("outTramAt", { on: it.on, name: it.name }) : t("outTram", { name: it.name })) : routes ? t("outTramRoutes", { routes }) : t("outTramNo");
  if (it.kind === "loop") return it.name ? t("outLoop", { name: it.name }) : t("outLoopNo");
  if (it.kind === "subway") return it.isStation && it.station ? t("outStation", { station: it.station }) : it.station ? t("outSubwayStation", { station: it.station }) : t("outSubway", { name: it.name || "" }).trim();
  if (it.kind === "parking") return it.name || t("outParking");
  return it.name;
}
/** What is outside one door, in the reader's language. */
function outsideText(d) {
  if (!d.items.length) return t("outNone");
  if (d.items[0].kind === "into") return d.items[0].name ? t("outInto", { name: d.items[0].name }) : t("outIntoNone");
  const what = stopWords;
  const parts = d.items.map((it, i) => {
    if (it.rel === "ahead") return t(["road", "street", "bus", "tram", "loop"].includes(it.kind) && i === 0 ? "outOnto" : "outFaces", { name: what(it), m: it.metres });
    return t(it.rel === "left" ? "outLeft" : "outRight", { name: what(it), m: it.metres });
  });
  const s = parts.join(punct().semi);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
/** The door a person came in by, kept on the phone for 12 hours: nothing is sent. */
function rememberWayIn(placeId, key, at) {
  if (!placeId || !key) return;
  state.wayIn[placeId] = { key, at: at ? at.map((v) => Math.round(v * 10) / 10) : null, t: Math.round(nowS()) };
  save();
}
/** The way in for a building, if it is from the last 12 hours, matched to one of its doors as listed now. */
function wayInOf(p) {
  const rec = p ? state.wayIn[p.id] : null;
  if (!rec || nowS() - rec.t > WAY_IN_S) return null;
  const doors = exits.of(p).doors;
  const door = doors.find((d) => d.key === rec.key) ?? (rec.at ? doors.map((d) => ({ d, m: dist(d.at, rec.at) })).filter((x) => x.m < 10).sort((a, b) => a.m - b.m)[0]?.d : null);
  return door ? { door, t: rec.t } : null;
}
/** Buildings nearest a point, by the distance to their walls. */
function nearBuildings(p, n = 5, max = 400) {
  return lib.list().filter((x) => x.kind === "building").map((b) => ({ b, m: Math.round(ringGap(p, b.rings)) })).filter((x) => x.m <= max).sort((a, b) => a.m - b.m).slice(0, n);
}

/** The campus's own safety numbers, as call buttons: the emergency line and the walk-with-me service. */
function lostSafety() {
  const tel = (x) => x.replace(/[^0-9+]/g, "");
  return `<div class="lost-safe" role="group" aria-label="${h(t("lostSafeLabel"))}">
    <a class="btn danger" href="tel:${tel(SAFETY.tel)}" data-act="lost-call">${ic("phone", "sm")}<span>${h(t("lostCall", { name: t("lostSafetyName"), tel: SAFETY.tel }))}</span></a>
    <a class="btn" href="tel:${tel(SAFETY.walkTel)}" data-act="lost-call">${ic("phone", "sm")}<span>${h(t("lostCall", { name: walkName(), tel: SAFETY.walkTel }))}</span></a>
    <p>${h(t(`lostWalk_${campus.id}`))} ${h(t("lostLife"))}</p>${campus.id === "utsg" ? `<p class="lost-app">${h(t("lostApp"))} ${extLink("https://www.campussafety.utoronto.ca/u-of-t-safety-app", t("lostAppLink"))}</p>` : ""}</div>`;
}

/** The ways out of a building, each with what is outside it; from a room, a way to each door. */
function exitList(p, { from = null, inner = null, act = true } = {}) {
  const o = exits.of(p, { from });
  // "Avoid steps" on: the doors the university marks accessible come first (the order is otherwise kept)
  if (state.noSteps && uni) o.doors = [...o.doors].sort((a, b) => Boolean(uni.accessAt(p, b.key)) - Boolean(uni.accessAt(p, a.key)));
  const b = inOf(p);
  const rooms = b ? indoor.building(b).roomCount > 0 : false;
  // one line on what can and cannot be done here: no door mapped; no inside map (or one with no rooms on it); or say a room number
  const head = !o.mappedDoors ? `<p class="line quiet">${h(t("exitsSides"))}</p>` : !act ? "" : !b ? `<p class="line quiet">${h(t("lostNoInside"))}</p>` : !rooms ? `<p class="line quiet">${h(t("lostNoRooms"))}</p>` : !inner ? `<p class="line quiet">${h(t("lostNeedRoom"))}</p>` : "";
  const rows = o.doors.map((d, i) => {
    const far = d.metres !== null && d.metres !== undefined ? ` · ${t("metres", { m: d.metres })}` : "";
    const name = d.name && d.name !== cap(doorTitle(d)) ? `<span class="dname">${h(d.name)}</span>` : "";
    const btn = !act ? "" : inner && b && d.mapped ? `<button type="button" class="btn" data-act="lost-out" data-k="${h(d.key)}">${ic("out", "sm")} ${h(t("lostTakeDoor"))}</button>` : `<button type="button" class="linkbtn" data-act="lost-show" data-k="${h(d.key)}">${h(t("lostShowDoor"))}</button>`;
    return `<div class="exit"><span class="ico num" aria-hidden="true">${i + 1}</span><div class="t"><b>${h(cap(doorTitle(d)))}${h(far)}</b>${name}${accLabel(p, d.key)}<span class="out">${h(outsideText(d))}</span>${btn ? `<span class="acts">${btn}</span>` : ""}</div></div>`;
  }).join("");
  return `${head}<div class="exits">${rows}</div>${emExitsHtml(p, { act })}`;
}

/** Where the person is, for the start of a walk: the room they named, the phone, or the building. */
function lostFrom(s) {
  if (s.here?.inner && inRoom(s.here.inner)) return { id: s.here.id, inner: s.here.inner };
  if (s.here?.how === "gps" && ui.me) return { me: true };
  return s.here ? { id: s.here.id } : null;
}
/** The point the person is at, as far as they said: the room, the phone, or nowhere in particular. */
function lostAt(s) {
  const r = s.here?.inner ? inRoom(s.here.inner) : null;
  if (r) return fromIn(r.at);
  if (s.here?.how === "gps" && ui.me) return ui.me;
  return null;
}

function lostSheet(s) {
  const night = evening();
  const safety = lostSafety();
  let title;
  let sub = "";
  let body = "";
  if (s.step === "ask") {
    title = t("lostTitle");
    sub = t("lostSub");
    body = `<form class="lost-door" id="lostform" autocomplete="off">
        <label class="lost-q" for="lostq">${h(t("lostDoorAsk"))}</label>
        <div class="lost-in"><input id="lostq" type="text" enterkeyhint="go" autocapitalize="characters" spellcheck="false" placeholder="${h(t("lostDoorPh"))}" value="${h(s.typed ?? "")}"><button type="submit" class="btn primary">${h(t("lostDoorGo"))}</button></div>
        <p class="line quiet">${h(t("lostDoorHint"))}</p>
        ${s.note ? `<p class="line lost-note" role="status">${h(s.note)}</p>` : ""}
      </form>
      <button type="button" class="row" data-act="lost-gps"><span class="ico blue" aria-hidden="true">${ic("locate")}</span><span class="t"><b>${h(t(s.waitGps ? "lostGpsWait" : "lostGps"))}</b><span>${h(t("lostGpsSub"))}</span></span></button>
      <button type="button" class="row" data-act="lost-unknown"><span class="ico" aria-hidden="true">${ic("help")}</span><span class="t"><b>${h(t("lostUnknown"))}</b><span>${h(t("lostUnknownSub"))}</span></span></button>
      <p class="line"><button type="button" class="linkbtn" data-act="lost-skip">${h(t("lostSkip"))}</button></p>`;
  } else if (s.step === "pick") {
    title = t("lostPickTitle");
    sub = s.note ?? "";
    const q = s.q ?? "";
    let list = [];
    if (q.trim()) {
      const found = finder.find(q, { from: ui.me ?? null, limit: 12 });
      const seen = new Set();
      for (const r of found.results) {
        const b = r.place.kind === "building" ? r.place : lib.get(r.place.within ?? r.place.host ?? "");
        if (b?.kind === "building" && !seen.has(b.id)) { seen.add(b.id); list.push({ b, m: ui.me ? Math.round(ringGap(ui.me, b.rings)) : null }); }
      }
    } else if (s.only?.length) list = s.only.map((id) => ({ b: lib.get(id), m: null })).filter((x) => x.b);
    else if (ui.me) list = nearBuildings(ui.me, 6);
    else list = state.recent.map((r) => (r.id ? lib.get(r.id) : null)).map((p) => (p?.kind === "building" ? p : p ? lib.get(p.within ?? p.host ?? "") : null)).filter((p, i, a) => p?.kind === "building" && a.indexOf(p) === i).slice(0, 6).map((b) => ({ b, m: null }));
    const label = q.trim() ? "" : s.only?.length ? "" : ui.me ? t("lostPickNear") : list.length ? t("lostPickRecent") : "";
    body = `<form class="lost-door" id="lostpick" autocomplete="off"><label class="lost-q" for="lostb">${h(t("lostPickAsk"))}</label>
        <div class="lost-in"><input id="lostb" type="search" enterkeyhint="search" spellcheck="false" placeholder="${h(t("lostPickPh"))}" value="${h(q)}"></div></form>
      ${label ? `<h3 class="sec">${h(label)}</h3>` : ""}
      <div id="lostlist">${list.map(({ b, m }) => `<button type="button" class="row" data-act="lost-pick" data-id="${h(b.id)}"><span class="ico" aria-hidden="true">${ic(iconOf(b))}</span><span class="t"><b>${h(nameOf(b))}</b><span>${h(subOf(b))}</span></span><span class="d">${m !== null ? h(t("metres", { m })) : ""}</span></button>`).join("") || (q.trim() ? `<p class="line quiet">${h(t("resNone"))}</p>` : "")}</div>
      <p class="line"><button type="button" class="linkbtn" data-act="lost-again">${h(t("back"))}</button> <button type="button" class="linkbtn" data-act="lost-skip">${h(t("lostSkip"))}</button></p>`;
  } else {
    // where they are, the ways out, and somewhere they know (or, skipped, only somewhere they know)
    const p = s.here ? lib.get(s.here.id) : null;
    const room = s.here?.inner ? inRoom(s.here.inner) : null;
    const at = lostAt(s);
    if (p) {
      const name = `${nameOf(p)}${p.codes?.[0] ? ` (${p.codes[0].code})` : ""}`;
      title = t(s.here.how === "gps" && !s.here.onIt ? "lostHereNear" : "lostHereIn", { name });
      sub = room ? t("lostByRoom", { room: roomTitle(s.here.inner.b, room), n: levelLabel(s.here.inner.b, room.level) }) : s.here.how === "gps" ? t("lostByGps") : s.here.how === "door" && s.here.typed ? t("lostByCode", { q: s.here.typed }) : t("lostByPick");
    } else { title = t("lostKnownTitle"); sub = t("lostKnownSub"); }
    const parts = [];
    if (p) {
      parts.push(`<p class="line"><button type="button" class="linkbtn" data-act="lost-again">${h(t("lostChange"))}</button> <button type="button" class="linkbtn" data-act="lost-jump">${h(t("lostJump"))}</button> <button type="button" class="linkbtn" data-act="lost-tell">${ic("share", "sm")} ${h(t("lostTell"))}</button></p>`);
      if (s.here.roomMissing) parts.push(`<p class="line quiet">${h(t("lostRoomMissing", { room: s.here.roomMissing }))}</p>`);
      parts.push(`<h3 class="sec">${h(t("lostOutTitle"))}</h3>${at ? `<p class="line quiet">${h(t("lostOutNear"))}</p>` : ""}${exitList(p, { from: at, inner: room ? s.here.inner : null })}`);
      parts.push(nearSafety(at ?? p.pin ?? p.at, p));
    } else if (ui.me) parts.push(nearSafety(ui.me));
    parts.push(`<h3 class="sec" id="lost-known" tabindex="-1">${h(t("lostKnownTitle"))}</h3>${knownRows(s, p)}`);
    if (p) parts.push(pickupBlock(s, p));
    body = parts.join("");
  }
  const back = `<button type="button" class="round" data-act="sheet-close" aria-label="${h(t("close"))}">${ic("close")}</button>`;
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><span class="ico red" aria-hidden="true">${ic("help")}</span><h2 tabindex="-1">${h(title)}${sub ? `<span class="sub">${h(sub)}</span>` : ""}</h2>${back}</div>${night ? `<div class="lost-pin top">${safety}</div>` : ""}</div>
    <div class="sh-body">${body}</div>${night ? "" : `<div class="sh-foot pin lost-pin">${safety}</div>`}`;
}

/** Big rows for places a person knows, each starting directions from where they said they are. */
function knownRows(s, p) {
  const at = lostAt(s) ?? (p ? p.pin ?? p.at : ui.me ?? null);
  const row = (k, icon, title, subText, extra = "") => `<button type="button" class="row big-row" data-act="lost-go" data-k="${k}" ${extra}><span class="ico blue" aria-hidden="true">${ic(icon)}</span><span class="t"><b>${h(title)}</b>${subText ? `<span>${h(subText)}</span>` : ""}</span></button>`;
  const far = (q) => (at && q ? t("metres", { m: Math.round(dist(at, q)) }) : "");
  const rows = [];
  const sc = exits.student;
  if (sc && sc.id !== p?.id) rows.push(row("student", "people", nameOf(sc), [t("lostStudentSub"), far(sc.pin ?? sc.at)].filter(Boolean).join(" · ")));
  const bus = at ? exits.nearest(at, "bus") : null;
  if (bus) rows.push(row("bus", "bus", t(bus.kind === "loop" ? "lostToLoop" : "lostToBus"), [bus.name || (bus.routes?.length ? stopWords(bus) : ""), far(bus.at)].filter(Boolean).join(" · ")));
  const sub = at ? lib.list().filter((x) => x.kind === "transit").map((x) => ({ x, m: dist(at, x.at) })).sort((a, b) => a.m - b.m)[0] : null;
  if (sub && sub.m < 2000) rows.push(row("subway", "subway", t("lostToSubway"), [sub.x.title, far(sub.x.at)].filter(Boolean).join(" · ")));
  const wi = p ? wayInOf(p) : null;
  if (wi) rows.push(row("in", "door", t("lostToIn"), `${cap(doorTitle(wi.door))} · ${agoWords(wi.t)}`));
  if (!rows.length) return `<p class="line quiet">${h(t("lostKnownNone"))}</p>`;
  return rows.join("");
}

/** Somewhere a car can come: the address to give the driver, large, with a copy button, and the door nearest the road. */
function pickupBlock(s, p) {
  const pk = exits.pickup(p);
  if (!pk) return "";
  const city = CITY[campus.id] ? `, ${CITY[campus.id]}` : "";
  const addr = pk.addr ? `${pk.addr}${city}` : pk.near ? t("lostPickupNear", { name: nameOf(p), addr: `${pk.near.addr}${city}` }) : `${nameOf(p)}${city}`;
  const d = pk.door;
  const room = s.here?.inner ? inRoom(s.here.inner) : null;
  const doorLine = d && pk.roadMetres !== null ? `<p class="line">${ic("door", "sm")} ${h(t("lostPickupDoor", { door: doorTitle(d), m: pk.roadMetres }))}</p>` : "";
  const go = d ? (room && inOf(p) && d.mapped ? `<button type="button" class="btn" data-act="lost-out" data-k="${h(d.key)}">${ic("out", "sm")} ${h(t("lostTakeDoor"))}</button>` : `<button type="button" class="linkbtn" data-act="lost-show" data-k="${h(d.key)}">${h(t("lostShowDoor"))}</button>`) : "";
  return `<div class="pickup"><h3 class="sec">${ic("car", "sm")} ${h(t("lostPickupTitle"))}</h3>
    <p class="addr" id="lost-addr">${h(addr)}</p><p class="line">${h(t("lostPickupSay"))}</p>
    <p class="line"><button type="button" class="btn primary" data-act="lost-copy" data-v="${h(addr)}">${ic("copy", "sm")} ${h(t("lostCopy"))}</button></p>${doorLine}${go ? `<p class="line">${go}</p>` : ""}</div>`;
}

function openLost() {
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  dropFloorHint();
  const top = cur();
  // a building or room card that was open: a bare room number is looked for there first
  const ctx = top?.type === "place" ? { id: top.id, inner: top.inner ?? null } : null;
  const s = { type: "lost", step: "ask", stop: "full", base: "full", ctx, here: null, note: null };
  setSheets([...ui.sheets.filter((x) => x.type !== "lost"), s]);
  signal("help:lost_open", { every: true });
  setTimeout(() => $("#sheet h2")?.focus({ preventScroll: true }), 0);
}
function setLostStep(s, step, stop) {
  s.step = step;
  s.stop = stop;
  s.base = stop;
  showSheet();
}
/** Where the person is, now said: show it, the ways out, and fit the map to the building and its doors. */
function setHere(s, here) {
  ui.doorShown = null;
  s.here = here;
  s.note = null;
  s.waitGps = false;
  setLostStep(s, "here", "half");
  // a door number by an entrance: that entrance is likely the way they came in
  const p = lib.get(here.id);
  const room = here.inner ? inRoom(here.inner) : null;
  if (room) {
    const at = fromIn(room.at);
    const near = exits.of(p).doors.filter((d) => d.mapped && (d.level === null || d.level === room.level)).map((d) => ({ d, m: dist(d.at, at) })).sort((a, b) => a.m - b.m)[0];
    if (near && near.m <= 15 && !wayInOf(p)) rememberWayIn(p.id, near.d.key, near.d.at);
  }
  if (!room) fitLost(s); // with a room read, the walk-in view: close, on that room's door (syncWalk)
}
function fitLost(s) {
  const p = s.here ? lib.get(s.here.id) : null;
  if (!p) return;
  const pts = [...p.rings.flat(), ...exits.of(p).doors.map((d) => d.at)];
  const at = lostAt(s);
  if (at) pts.push(at);
  fitTo(pts, { maxZoom: 19 });
}
/** "SW 304", "sw304", "304" with a building open, "SW", or a building's name. */
function lostByDoor(s, text) {
  const raw = String(text ?? "").trim();
  s.typed = raw;
  if (!raw) return;
  const m = /^([A-Za-z]{2,4})\s*[- ]?\s*([A-Za-z]?\d[\w-]*)?$/.exec(raw.normalize("NFKC"));
  const coded = m ? lib.byCode.get(m[1].toUpperCase())?.place ?? null : null;
  let place = coded;
  let inner = null;
  let roomMissing = null;
  if (coded && m[2]) {
    const b = inOf(coded);
    const hit = b ? indoor.findRoom(b, raw) : null;
    if (hit && placeOfIn(hit.building)) inner = { b: hit.building, level: hit.level, id: hit.room.id };
    else roomMissing = `${m[1].toUpperCase()} ${m[2].toUpperCase()}`;
  } else if (!coded && /\d/.test(raw)) {
    // a number without the building's letters: in the building whose card was open, else wherever it is the only one
    const ctxB = s.ctx ? inOf(lib.get(s.ctx.id)) : null;
    let hit = ctxB ? indoor.findRoom(ctxB, raw) : null;
    if (!hit) {
      const all = indoor.searchRooms(null, raw, 30).filter((x) => x.exact && placeOfIn(x.building));
      const bs = [...new Set(all.map((x) => x.building))];
      if (bs.length === 1) hit = { building: all[0].building, level: all[0].level, room: all[0].room };
      else if (bs.length > 1) {
        s.only = bs.map((b) => placeOfIn(b).id);
        s.note = t("lostDoorMany", { q: raw });
        s.q = "";
        signal("help:lost_door", { every: true });
        setLostStep(s, "pick", "full");
        return;
      }
    }
    if (hit) { place = placeOfIn(hit.building); inner = { b: hit.building, level: hit.level, id: hit.room.id }; }
    else if (s.ctx) { place = lib.get(s.ctx.id); roomMissing = raw; }
  } else if (!coded) {
    const r = finder.find(raw, { limit: 5 }).results.map((x) => (x.place.kind === "building" ? x.place : lib.get(x.place.within ?? x.place.host ?? ""))).find((x) => x?.kind === "building");
    place = r ?? null;
  }
  if (!place) { s.note = t("lostDoorNone", { q: raw }); renderSheet(); $("#lostq")?.focus(); return; }
  signal("help:lost_door", { every: true });
  setHere(s, { id: place.id, inner, how: "door", typed: raw, roomMissing });
}
/** The phone's position: the building it is on, or one within 40 m; else the nearest to choose from. */
function lostByGps(s) {
  s.waitGps = false;
  const b = lib.buildingAt(ui.me);
  if (b) { setHere(s, { id: b.id, inner: null, how: "gps", onIt: true }); return; }
  const near = nearBuildings(ui.me, 6);
  if (near[0] && near[0].m <= 40) { setHere(s, { id: near[0].b.id, inner: null, how: "gps", onIt: false }); return; }
  s.note = t("lostGpsFar");
  s.q = "";
  s.only = null;
  setLostStep(s, "pick", "full");
}
function lostGpsFailed(why) {
  const s = cur();
  if (s?.type !== "lost" || !s.waitGps) return;
  s.waitGps = false;
  s.note = t(why);
  s.q = "";
  s.only = null;
  setLostStep(s, "pick", "full");
}

// ---------- the university's own campus map: loaded after the first paint ----------
// map.utoronto.ca, read on 2026-12-09 into one module a campus (src/seeya/campus/official-<campus>.js, the
// university's public data) and joined to the page's own places by src/seeya/campus/uni.js. It is not part of the
// first paint: it is asked for once the page has drawn, kept by the offline cache as the other data is, and until it
// has arrived the page works as it did without it. Everything taken from it says so, and links to that place there.

function loadUni() {
  if (loadUni.busy) return loadUni.busy;
  loadUni.busy = (async () => {
    try {
      const [U, data, conv] = await Promise.all([
        import("../../src/seeya/campus/uni.js"),
        import(`../../src/seeya/campus/official-${campus.id}.js`),
        campus.id === "utsg" ? import("../../src/seeya/campus/convocation-uoft.js") : null,
      ]);
      uni = U.joinOfficial({ official: data.default, lib, exits, base: BASE, conv: conv ? conv.buildCampus(BASE).list() : [] });
      uniStale = U.STALE.filter((x) => x.campus === campus.id);
    } catch { uni = null; return null; }
    document.body.dataset.uni = "ready";
    onUni();
    return uni;
  })();
  return loadUni.busy;
}
/** The university's map has arrived: what is on screen is drawn again with it. */
function onUni() {
  const s = cur();
  if (s?.type === "results" && s.text) {
    const found = finder.find(s.text, { from: origin()?.at ?? null, limit: 20 });
    if (found.kind === s.found.kind) s.found = { ...found, room: s.found.room ?? found.room };
  }
  jMemo.clear();
  if (s && !drag) { renderSheet(); drawOverlays(); }
  drawUniMarks();
}
/** The source line of a thing from the university's map (or, for an emergency phone or AED it lacks, the open map's). */
function uniSrc(spot) {
  if (!spot) return "";
  if (spot.src === "osm") return `<span class="src uni-src">${h(t("srcOsmMap"))} · <a href="${h(spot.link)}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a></span>`;
  return `<span class="src uni-src"><a href="${h(spot.link)}" target="_blank" rel="noopener noreferrer">${h(t("srcUni", { date: uni?.fetched ?? UNI_DATE }))}</a></span>`;
}
const uniSrcId = (id) => uniSrc({ src: "uni", link: uni ? uni.link(id) : `https://map.utoronto.ca/?id=1809#!m/${id}` });
/** A line the university's map has that is known to be older than what it says elsewhere: the note under it. */
const staleNote = (text) => uniStale.filter((x) => x.match.test(text ?? "")).map((x) => `<span class="stale">${h(say(x.note))}</span>`).join("");
const UK_ICON = { aed: "aed", phone: "sos", shelter: "shelter", safetyoffice: "shield", microwave: "micro", water: "drop", washroom: "wc", babychange: "baby", lactation: "bottle", prayer: "leaf", ablution: "leaf", study: "library", conv: "cap" };
/** What a thing from the university's map is, in the reader's language. */
const ukWord = (k) => t(`uk_${k === "ablution" ? "prayer" : k}`);
/** The words for where one safety thing is: its building and the university's line for where in it. */
function safetyWhat(x) {
  const unnamed = x.spot.isBuilding || (x.src === "osm" && !x.spot.name);
  const name = x.building && unnamed ? nameOf(x.building) : unnamed ? "" : x.spot.title;
  return [name, x.where].filter(Boolean).join(" · ") || ukWord(x.kind);
}
/** One "nearest" line: the phone or the AED nearest a point, a tap away. */
function nearLine(k, at, cls) {
  const x = uni?.nearestOf(k, at)[0];
  if (!x) return "";
  const what = safetyWhat(x);
  const text = t(k === "aed" ? "nearAed" : "nearPhone", { what, m: x.metres });
  const btn = x.place ? `<button type="button" class="linkbtn near-go" data-act="open-push" data-id="${h(x.place.id)}">${ic(UK_ICON[k], "sm")} ${h(text)}</button>` : `${ic(UK_ICON[k], "sm")} ${h(text)}`;
  return `<p class="line ${cls}">${btn}${staleNote(x.where)}${uniSrc(x.spot)}</p>`;
}
/** The nearest emergency phone and AED to a point, and the shelter point a building is, when it is one. */
function nearSafety(at, b = null) {
  if (!uni || !at) return "";
  const out = [nearLine("phone", at, "near-phone"), nearLine("aed", at, "near-aed")];
  const sh = b ? uni.shelterOf(b) : null;
  if (sh) out.push(`<p class="line near-shelter">${ic("shelter", "sm")} ${h(t("nearShelter", { text: sh.text || nameOf(b) }))}${uniSrc(sh.spot)}</p>`);
  return `<div class="near-safe">${out.join("")}</div>`;
}
/** A building's emergency exits: never on a route, each with what is outside it and where it comes from. */
function emExitsHtml(p, { act = true } = {}) {
  const list = exits.emergency(p);
  if (!list.length) return "";
  const rows = list.map((d) => {
    const side = t(`dir_${d.side}`);
    const title = cap(t(d.kind === "exit" ? "emExitOnly" : "emDoor", { side }));
    const floor = d.level !== null && d.level !== undefined && d.plan && inOf(p) ? ` · ${t("emFloor", { n: levelLabel(inOf(p), d.level) })}` : "";
    const src = d.src === "plan" ? t("srcPlan") : t("srcOsmMap");
    const show = act ? `<span class="acts"><button type="button" class="linkbtn" data-act="em-show" data-id="${h(p.id)}" data-k="${h(d.key)}">${h(t("lostShowDoor"))}</button></span>` : "";
    return `<div class="exit em"><span class="ico em" aria-hidden="true">${ic("emexit")}</span><div class="t"><b>${h(title)}${h(floor)}</b>${d.note ? `<span class="dname" dir="auto">“${h(d.note)}”</span>` : ""}<span class="out">${h(outsideText(d))}</span><span class="src">${h(src)}</span>${show}</div></div>`;
  }).join("");
  return `<h3 class="sec em-title">${ic("emexit", "sm")} ${h(t("emTitle"))}</h3><p class="line quiet">${h(t("emNote"))}</p><div class="exits em-exits">${rows}</div>`;
}
/** The university's accessible entrance at a door of a building, as one quiet label. */
function accLabel(p, key) {
  const e = uni?.accessAt(p, key);
  if (!e) return "";
  return `<span class="acc">${ic("door", "sm")} ${h(cap(t("accDoor")))}${e.powered ? ` · ${h(t("uk_powered"))}` : ""}</span>`;
}
/** With "Avoid steps" on: the door of a building, among those the university marks accessible, nearest a point. */
function accDoorNear(p, at) {
  if (!uni || !state.noSteps || p?.kind !== "building") return null;
  const list = uni.doorsOf(p);
  if (!list.length) return null;
  return list.map((e) => ({ e, m: at ? dist(at, e.door.at) : 0 })).sort((a, b) => a.m - b.m)[0].e;
}

// ---- marks on the map: up close only (or with Safety on), so the whole campus stays clean
const uniLayer = Lf.layerGroup().addTo(map);
const CLOSE_ZOOM = 18;
const safetyOn = () => ui.sheets.some((x) => x.type === "safety");
function drawUniMarks() {
  uniLayer.clearLayers();
  if (!uni) return;
  const close = map.getZoom() >= CLOSE_ZOOM;
  if (!close && !safetyOn()) return;
  const box = map.getBounds().pad(0.25);
  for (const k of ["aed", "phone", "shelter", "safetyoffice"]) {
    for (const x of uni.safety[k]) {
      if (!box.contains(ll(x.at))) continue;
      const label = `${ukWord(k)} · ${safetyWhat(x)}`;
      Lf.marker(ll(x.at), { icon: Lf.divIcon({ className: "", html: `<div class="umark um-${k}">${ic(UK_ICON[k])}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }), title: label, alt: label, keyboard: true, zIndexOffset: -100 })
        .on("click", () => { if (x.place) openPlace(x.place.id, { push: true }); }).addTo(uniLayer);
    }
  }
  if (!close) return;
  for (const e of uni.entrances) {
    if (!box.contains(ll(e.at))) continue;
    const label = `${cap(t("accDoor"))}${e.powered ? ` · ${t("uk_powered")}` : ""}`;
    Lf.marker(ll(e.at), { icon: Lf.divIcon({ className: "", html: `<div class="umark um-door${e.powered ? " powered" : ""}">${ic(e.powered ? "autodoor" : "door")}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: label, alt: label, keyboard: true, zIndexOffset: -150 })
      .on("click", () => pushSheet({ type: "umark", what: "entrance", e })).addTo(uniLayer);
  }
}
map.on("zoomend moveend", drawUniMarks);

/** The small card of a mark that is not a place: an accessible entrance, or an emergency exit. */
function umarkSheet(s) {
  let title;
  let body = "";
  if (s.what === "entrance") {
    const e = s.e;
    title = cap(t("accDoor"));
    const b = e.building;
    body = `<p class="line"><b>${h(e.spot.title || e.name)}</b>${e.powered ? ` · ${h(t("uk_powered"))}` : ""}</p>${e.text ? `<p class="line" dir="auto">${h(e.text)}</p>` : ""}<p class="line">${uniSrc(e.spot)}</p>
      ${b ? `<p class="line"><button type="button" class="linkbtn" data-act="open-push" data-id="${h(b.id)}">${ic("building", "sm")} ${h(nameOf(b))}</button></p>` : ""}`;
  } else {
    const p = lib.get(s.id);
    const d = exits.emergency(p).find((x) => x.key === s.key);
    title = t("uk_emexit");
    body = d ? `<p class="line"><b>${h(cap(t(d.kind === "exit" ? "emExitOnly" : "emDoor", { side: t(`dir_${d.side}`) })))}</b> · ${h(nameOf(p))}</p>${d.note ? `<p class="line" dir="auto">“${h(d.note)}”</p>` : ""}<p class="line">${h(outsideText(d))}</p><p class="line quiet">${h(t("emNote"))}</p><p class="line"><span class="src">${h(t(d.src === "plan" ? "srcPlan" : "srcOsmMap"))}</span></p>` : "";
  }
  return `<div class="sh-head"><span class="ico blue" aria-hidden="true">${ic(s.what === "entrance" ? "door" : "emexit")}</span><h2>${h(title)}</h2>${closeBtn()}</div><div class="sh-body">${body}</div>`;
}

// ---- the Safety chip: the marks at any zoom, and the nearest of each kind
function safetyFrom() {
  if (ui.me) return { at: ui.me, me: true };
  const c = map.getCenter();
  return { at: xy(c.lat, c.lng), me: false };
}
function openSafety() {
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  const s = { type: "safety", stop: "half", base: "half", from: safetyFrom() };
  resetSheets(s);
  signal("need:safety", { every: true });
  drawUniMarks();
  loadUni().then(() => { if (cur() === s) { renderSheet(); drawUniMarks(); fitSafety(s); } });
  if (uni) fitSafety(s);
}
function safetyRows(s) {
  if (!uni) return `<p class="line quiet">${h(t("safetyWait"))}</p>`;
  const rows = ["aed", "phone", "shelter", "safetyoffice"].map((k) => {
    const x = uni.nearestOf(k, s.from.at)[0];
    if (!x) return `<div class="row safety-row" data-k="${k}"><span class="ico" aria-hidden="true">${ic(UK_ICON[k])}</span><span class="t"><b>${h(ukWord(k))}</b><span>${h(t("safetyNone"))}</span></span></div>`;
    return `<button type="button" class="row safety-row" data-k="${k}" data-act="open-push" data-id="${h(x.place?.id ?? "")}"><span class="ico red" aria-hidden="true">${ic(UK_ICON[k])}</span><span class="t"><b>${h(ukWord(k))}</b><span>${h(safetyWhat(x))}</span>${x.src === "osm" ? `<span class="lab">${h(t("srcOsmMap"))}</span>` : `<span class="lab">${h(t("srcUni", { date: uni.fetched }))}</span>`}</span><span class="d">${h(t("metres", { m: x.metres }))}</span></button>`;
  }).join("");
  return `<h3 class="sec">${h(t(s.from.me ? "safetyFromYou" : "safetyFromMap"))}</h3>${rows}<p class="line quiet">${h(t("safetyMarks"))}</p>`;
}
function safetySheet(s) {
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><span class="ico red" aria-hidden="true">${ic("shield")}</span><h2>${h(t("safetyTitle"))}</h2>${closeBtn()}</div></div>
    <div class="sh-body">${lostSafety()}${safetyRows(s)}</div>`;
}
function fitSafety(s) {
  if (!uni) return;
  const pts = ["aed", "phone", "shelter"].map((k) => uni.nearestOf(k, s.from.at)[0]).filter(Boolean).map((x) => x.at);
  if (pts.length) fitTo([...pts, s.from.at], { maxZoom: 18 });
}

// ---- a place's card: what the university's map says about it
/** The university's text for a place, its hours, the diet it lists, and the link to it there. */
function uniBlock(p) {
  if (!p.unis?.length) return "";
  const out = [];
  for (const sp of p.unis) {
    const parts = [];
    if (p.kind === "uni" && p.ukind === "aed") {
      const where = sp.where.filter((w) => /defibrillator|\baed\b/i.test(w.label)).map((w) => w.text.replace(/\n+/g, " · ")).join(" · ");
      if (where) parts.push(`<b>${h(where)}</b>${staleNote(where)}`);
      const note = sp.where.find((w) => /defibrillator|\baed\b/i.test(w.label) && w.note)?.note;
      if (note) parts.push(h(note));
    }
    if (p.kind === "uni" && p.ukind === "shelter") { const sh = uni?.shelterOf(lib.get(p.within)); if (sh?.text) parts.push(`<b>${h(sh.text)}</b>`); }
    if (sp.text && !(sp.isBuilding && p.kind === "uni")) parts.push(`<span dir="auto">${h(sp.text.length > 420 ? `${sp.text.slice(0, 400)}…` : sp.text)}</span>`);
    if (sp.hours) parts.push(h(sp.hours));
    if (sp.phone) parts.push(h(sp.phone));
    if (!parts.length && sp.src === "osm" && sp.level) parts.push(h(t("emFloor", { n: sp.level })));
    out.push(`<p class="line uni-line">${parts.join("<br>")}${parts.length ? "<br>" : ""}${uniSrc(sp)}</p>`);
  }
  const diet = (p.uniDiet ?? []).map((d) => t(`diet_${d}`));
  if (diet.length) out.unshift(`<p class="line uni-diet">${h(t("uniDiet", { list: listJoin(diet) }))}</p>`);
  return `<h3 class="sec">${h(t("uniTitle"))}</h3>${out.join("")}`;
}
/** A note of the page's that the university's map contradicts: the note's own source first, then the map's words and link. */
function differHtml(d) {
  if (!d) return "";
  return d.official.map((o) => {
    const sp = o.spot;
    const text = /: /.test(o.text) && !sp?.phone ? o.text.replace(/\n/g, ", ") : [sp ? cleanUniName(sp) : "", sp?.address?.split("\n")[0], sp?.phone].filter(Boolean).join(" · ") || o.text.split("\n")[0];
    return `<div class="differ"><p class="line">${ic("alert", "sm")} ${h(t("differLine", { text }))}</p>${uniSrcId(o.id)}</div>`;
  }).join("");
}
const cleanUniName = (sp) => String(sp.name ?? "").split("|")[0].trim();

// ---------- the layer stack and the Back button ----------
// Each layer (a sheet, a sheet pulled above the stop it opened at, the search view, the conversation)
// is one entry in the browser's history, so Back, and Android's back gesture, close the top one.

const DRAG = new Set(["place", "results", "dir", "lost", "way", "sit", "safety"]);
const RANK = { peek: 0, half: 1, full: 2 };
const STOPS = ["peek", "half", "full"];
const cur = () => ui.sheets.at(-1) ?? null;
const expanded = (s) => DRAG.has(s.type) && RANK[s.stop] > RANK[s.base];
const depth = () => ui.sheets.reduce((n, s) => n + 1 + (expanded(s) ? 1 : 0), 0) + (ui.search ? 1 : 0) + (ui.chat ? 1 : 0);
let hist = Number(history.state?.seeya) || 0;
let popping = false;
let popTimer = null;
let syncQueued = false;
/** A room as a link: "UC:163" (the building's code, else its place id, and the room's number or name). */
function roomLink(inner) {
  const p = placeOfIn(inner.b);
  const r = inRoom(inner);
  if (!p || !r) return "";
  return `${encodeURIComponent(p.codes?.[0]?.code ?? p.id)}:${encodeURIComponent(String(r.ref ?? r.name ?? r.id))}`;
}
/** A link a friend can open: the room's card (#r=) when there is a room, else the place's (#p=); with the campus when it is not St. George. */
function linkTo(id, inner = null) {
  const r = inner ? roomLink(inner) : "";
  return `${location.origin}${location.pathname}${campus.id === "utsg" ? "" : `?campus=${campus.id}`}${r ? `#r=${r}` : `#p=${id}`}`;
}
/** The room a "#r=" link names, if this campus's inside maps have it. */
function roomFromLink(v) {
  const i = String(v ?? "").indexOf(":");
  if (i < 1) return null;
  const key = decodeURIComponent(v.slice(0, i));
  const ref = decodeURIComponent(v.slice(i + 1));
  const p = lib.byCode.get(key.toUpperCase())?.place ?? lib.get(key);
  const b = inOf(p);
  const hit = b && ref ? indoor.findRoom(b, ref) : null;
  return hit ? { place: p, inner: { b: hit.building, level: hit.level, id: hit.room.id } } : p ? { place: p, inner: null } : null;
}
function urlNow() {
  if (ui.demo) { const p = lib.get(ui.demo.place); return `${location.pathname}${location.search}#demo=${encodeURIComponent(p?.codes?.[0]?.code ?? ui.demo.place)}:${encodeURIComponent(ui.demo.ref)}`; }
  const p = [...ui.sheets].reverse().find((s) => s.type === "place");
  const wy = ui.sheets.findLast((s) => s.type === "way");
  if (wy?.w.code && ui.sheets.indexOf(wy) > ui.sheets.indexOf(p)) return `${location.pathname}${location.search}#w=${wy.w.code}`;
  const r = p?.inner && inRoom(p.inner) ? roomLink(p.inner) : "";
  return `${location.pathname}${location.search}${r ? `#r=${r}` : p ? `#p=${p.id}` : ""}`;
}
function schedSync() {
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => { syncQueued = false; sync(); });
}
function sync() {
  if (popping) return;
  const want = depth();
  if (want < hist) {
    popping = true;
    history.go(want - hist);
    popTimer = setTimeout(() => { popping = false; hist = Number(history.state?.seeya) || 0; sync(); }, 800);
    return;
  }
  while (hist < want) { hist += 1; history.pushState({ seeya: hist }, "", urlNow()); }
  history.replaceState({ seeya: hist }, "", urlNow());
}
/** Close the top-most layer, as Back would. */
function closeTop() {
  if (ui.chat) { ui.chat = false; renderChat(); return true; }
  if (ui.search) { closeSearch(); return true; }
  const s = cur();
  if (!s) return false;
  if (expanded(s)) { setStop(s.base); return true; }
  popSheet();
  if (s.fromChat) { ui.chat = true; renderChat(); }
  return true;
}
window.addEventListener("popstate", (e) => {
  const at = Number(e.state?.seeya) || 0;
  if (popping) { popping = false; clearTimeout(popTimer); hist = at; sync(); return; }
  hist = at;
  for (let guard = 0; guard < 20 && depth() > hist && closeTop(); guard += 1) { /* one layer each */ }
  sync();
});

function setSheets(list) {
  if (ui.nav && ui.demo && !list.some((s) => s.type === "nav")) list = list.filter((s) => s.type !== "dir"); // a demonstration leaves nothing of itself behind
  ui.sheets = list;
  if (ui.nav && !list.some((s) => s.type === "nav")) stopNav();
  ui.dir = list.findLast((s) => s.type === "dir") ?? null;
  if (list.length && !state.noteSeen) { state.noteSeen = true; save(); renderNote(); }
  showSheet();
}
const pushSheet = (s) => setSheets([...ui.sheets, s]);
const popSheet = () => setSheets(ui.sheets.slice(0, -1));
const resetSheets = (s) => setSheets(s ? [s] : []);
function showSheet() {
  if (ui.dir) planDir(ui.dir);
  renderTop();
  renderSheet();
  drawOverlays();
  renderNavTop();
  schedSync();
}

// ---------- top: the search pill and its chips, or the From and To card ----------

const CHIPS = [
  { act: "q", q: "food", k: "chipFood", icon: "food" },
  { act: "q", q: "study", k: "chipStudy", icon: "library" },
  { act: "events", k: "chipEvents", icon: "calendar" },
  { act: "hint-class", k: "chipClass", icon: "door" },
  { act: "explore", k: "exploreChip", icon: "compass" },
  { act: "safety", k: "chipSafety", icon: "shield" },
  { act: "q", q: "coffee", k: "chipCoffee", icon: "coffee" },
  { act: "q", q: "library", k: "chipLibrary", icon: "library" },
  { act: "q", q: "bookstore", k: "chipBookstore", icon: "bag" },
  { act: "q", q: "tcard", k: "chipTcard", icon: "card" },
  { act: "q", q: "subway", k: "chipSubway", icon: "subway" },
  { act: "q", q: "photo", k: "chipPhoto", icon: "camera" },
  { href: "./index.html#/day", k: "chipCeremony", icon: "cap" },
  { act: "classes", k: "chipClasses", icon: "calendar" },
  { act: "q", q: "microwave", k: "ek_microwave", icon: "micro" },
  { act: "q", q: "print", k: "ek_print", icon: "print" },
];
// the other everyday things: rows in the search view, not chips, so the row under the search box stays short
const EVERYDAY = [
  { act: "q", q: "water", k: "ek_water", icon: "drop" },
  { act: "q", q: "quiet study", k: "ek_quiet", icon: "leaf" },
  { act: "q", q: "study room", k: "ek_studyroom", icon: "people" },
  { act: "q", q: "washroom", k: "ek_washroom", icon: "wc" },
  { act: "q", q: "outlet", k: "ek_outlets", icon: "plug" },
  { act: "q", q: "prayer", k: "ek_prayer", icon: "leaf" },
  { act: "q", q: "lactation", k: "ek_lactation", icon: "bottle" },
  { act: "q", q: "baby change", k: "uk_babychange", icon: "baby" },
  { act: "q", q: "accessible washroom", k: "agIntent_washroomacc", icon: "wc" },
  { act: "q", q: "AED", k: "uk_aed", icon: "aed" },
  { act: "q", q: "emergency phone", k: "uk_phone", icon: "sos" },
  { act: "q", q: "health", k: "ek_health", icon: "plus" },
  { act: "q", q: "lost and found", k: "ek_lostfound", icon: "bag" },
  { act: "q", q: "help desk", k: "ek_help", icon: "help" },
];
const chipAttrs = (c) => (c.href ? `href="${c.href}"` : `data-act="${c.act}"${c.q ? ` data-q="${c.q}" data-label="${h(t(c.k))}"` : ""}`);
const chipHtml = (c) => (c.href ? `<a class="chip" ${chipAttrs(c)}>${ic(c.icon, "sm")}${h(t(c.k))}</a>` : `<button type="button" class="chip" ${chipAttrs(c)}>${ic(c.icon, "sm")}${h(t(c.k))}</button>`);
const chipRow = (c) => `<${c.href ? "a" : 'button type="button"'} class="row" ${chipAttrs(c)}><span class="ico" aria-hidden="true">${ic(c.icon)}</span><span class="t"><b>${h(t(c.k))}</b></span></${c.href ? "a" : "button"}>`;

let topHtml = "";
function renderTop() {
  const d = ui.dir;
  let html;
  if (d) {
    const f = d.fromEnd;
    const asking = !f && d.from?.me && ui.loc === "asking";
    const fromText = f ? f.label : asking ? t("you") : t("chooseStart");
    html = `<div class="dircard">
      ${roundBtn("dir-back", "back", t("back"))}
      <div class="ends">
        <button type="button" class="end${f ? "" : " empty"}" data-act="dir-from" aria-label="${h(t("dirFromLabel", { name: fromText }))}"><span class="dot from" aria-hidden="true"></span><span class="tx">${h(fromText)}</span></button>
        <button type="button" class="end" data-act="dir-to" aria-label="${h(t("dirToLabel", { name: d.toEnd?.label ?? "" }))}"><span class="dot to" aria-hidden="true"></span><span class="tx">${h(d.toEnd?.label ?? "")}</span></button>
      </div>
      ${roundBtn("dir-swap", "swap", t("swap"), f ? "" : "disabled")}
    </div>`;
  } else {
    const s = cur();
    const shown = s?.type === "place" ? (s.inner ? roomTitle(s.inner.b, inRoom(s.inner)) : nameOf(lib.get(s.id))) : s?.type === "results" ? s.q : "";
    html = `<div class="search" id="pill">
      <span class="lead" aria-hidden="true">${ic("search")}</span>
      <button type="button" class="pill-q${shown ? " has" : ""}" data-act="search-open" aria-label="${h(shown ? `${t("searchPh")}: ${shown}` : t("searchPh"))}">${h(shown || t("searchPh"))}</button>
      ${shown ? roundBtn("pill-clear", "close", t("clear")) : `<span class="tag">${h(t("unofficial"))}</span>`}
      ${roundBtn("lang", "settings", t("langTitle"))}
    </div>${s?.type === "place" || s?.type === "lost" ? "" : `<div class="chips" role="group" aria-label="${h(t("browseTitle"))}">${CHIPS.map(chipHtml).join("")}</div>`}`;
  }
  if (html !== topHtml) { $("#top").innerHTML = html; topHtml = html; }
  if (typeof tiles !== "undefined" && map.attributionControl) {
    // the credit was written when the map was made; say it again in the language now chosen
    const credit = `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${h(t("credit"))}</a>`;
    if (tiles.options.attribution !== credit) { map.attributionControl.removeAttribution(tiles.options.attribution); tiles.options.attribution = credit; map.attributionControl.addAttribution(credit); }
  }
  $("#locate").innerHTML = ic("locate");
  $("#lost").innerHTML = `${ic("help")}<span>${h(t("lostBtn"))}</span>`;
  $("#locate").setAttribute("aria-label", t("locate"));
  $("#fab").innerHTML = ic("chat");
  $("#fab").setAttribute("aria-label", t("agentOpen"));
  $("#recentre").innerHTML = `${ic("start", "sm")}${h(t("recentre"))}`;
  if (viewLang !== state.lang) { makeView(); syncIndoor(); } // the floor buttons speak the language now chosen
}
/** On the first run, one quiet sentence says what this is, without covering the map. */
function renderNote() {
  const el = $("#note");
  if (state.noteSeen || !state.welcomed) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = (WELCOME[state.lang] ?? WELCOME.en).l3;
}

// ---------- the search view ----------

function renderSearchShell() {
  const q = $("#q")?.value ?? "";
  $("#search").innerHTML = `<form class="search sv-bar" id="searchform" role="search">
      ${roundBtn("search-back", "back", t("back"))}
      <input id="q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false">
      ${roundBtn("clear", "close", t("clear"))}
    </form><div class="sv-list" id="svlist"></div>`;
  $("#q").value = q;
  if (ui.search) labelSearch();
}
function labelSearch() {
  const ph = t(ui.search.mode === "from" ? "chooseStart" : ui.search.mode === "to" ? "chooseDest" : ui.search.mode === "class" ? "clsRoomPh" : "searchPh");
  $("#q").placeholder = ph;
  $("#q").setAttribute("aria-label", ph);
  $("#search").setAttribute("aria-label", ph);
}
function openSearch(mode = "find", { hint = false } = {}) {
  ui.search = { mode, hint };
  const s = cur();
  $("#q").value = mode === "find" && s?.type === "results" ? s.q : "";
  labelSearch();
  $("#search").hidden = false;
  document.body.classList.add("searching");
  renderSuggest();
  $("#q").focus();
  if (!state.noteSeen) { state.noteSeen = true; save(); renderNote(); }
  schedSync();
}
function closeSearch() {
  ui.search = null;
  $("#search").hidden = true;
  document.body.classList.remove("searching");
  $("#q").blur();
  schedSync();
}
/** Searches and opened places, newest first, kept on this phone only. */
function remember(item) {
  const same = (r) => (item.q ? r.q && r.q.toLowerCase() === item.q.toLowerCase() : r.id === item.id);
  state.recent = [item, ...state.recent.filter((r) => !same(r))].slice(0, 12);
  save();
}
function placeRow(p, { act = "pick", from = origin(), extra = "" } = {}) {
  const d = from ? t("metres", { m: Math.round(dist(from.at, p.at)) }) : "";
  // an everyday thing from the university's pages says so in the list, as what students said does
  const lab = p.everyday ? `<span class="lab">${h(t("labOfficial", { date: READ_ON }))}</span>` : p.unis?.length ? `<span class="lab">${h(p.unis[0].src === "osm" ? t("srcOsmMap") : t("srcUni", { date: uni?.fetched ?? UNI_DATE }))}</span>` : "";
  return `<button type="button" class="row" data-act="${act}" data-id="${h(p.id)}" ${extra}><span class="ico" aria-hidden="true">${ic(iconOf(p))}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h(subOf(p))}</span>${starsLine(p)}${lab}</span><span class="d">${h(d)}</span></button>`;
}
function renderSuggest() {
  const m = ui.search;
  if (!m) return;
  const text = $("#q").value;
  let html = "";
  if (!text.trim()) {
    if (m.mode === "find") html += sitRows();
    if (m.mode === "find") html += `<button type="button" class="row lost-row" data-act="lost-open"><span class="ico red" aria-hidden="true">${ic("help")}</span><span class="t"><b>${h(t("lostBtn"))}</b><span>${h(t("lostRowSub"))}</span></span></button>
      <button type="button" class="row" data-act="classes"><span class="ico blue" aria-hidden="true">${ic("calendar")}</span><span class="t"><b>${h(t("clsTitle"))}</b><span>${h(state.classes.length ? t("clsRowSome", { n: state.classes.length }) : t("clsRowSub"))}</span></span></button>`;
    if (m.mode === "class") html += `<p class="line sv-hint">${h(t("clsRoomHint"))}</p>`;
    if (m.mode === "from") html += `<button type="button" class="row" data-act="origin-gps"><span class="ico blue" aria-hidden="true">${ic("locate")}</span><span class="t"><b>${h(t("you"))}</b><span>${h(t("locNote"))}</span></span></button>
      <button type="button" class="row" data-act="origin-map"><span class="ico" aria-hidden="true">${ic("pin")}</span><span class="t"><b>${h(t("chooseOnMap"))}</b><span>${h(t("originHint"))}</span></span></button>`;
    if (m.hint) html += `<p class="line sv-hint">${h(t("classHint"))}</p>`;
    const rec = state.recent.filter((r) => (r.id ? lib.get(r.id) : m.mode === "find")).slice(0, 8);
    if (rec.length) {
      html += `<div class="sv-sec"><h3 class="sec">${h(t("recentTitle"))}</h3><button type="button" class="linkbtn" data-act="recent-clear">${h(t("recentClear"))}</button></div>`;
      html += rec.map((r) => (r.id ? placeRow(lib.get(r.id)) : `<button type="button" class="row" data-act="recent-q" data-q="${h(r.q)}"><span class="ico" aria-hidden="true">${ic("clock")}</span><span class="t"><b>${h(r.q)}</b></span></button>`)).join("");
      html += `<p class="line quiet">${h(t("recentNote"))}</p>`;
    }
    if (m.mode === "find") html += `<h3 class="sec">${h(t("browseTitle"))}</h3>${CHIPS.map(chipRow).join("")}<h3 class="sec">${h(t("evTitle"))}</h3>${EVERYDAY.map(chipRow).join("")}`;
  } else {
    const found = finder.find(text, { from: origin()?.at ?? null, limit: 8 });
    m.found = found;
    // rooms the indoor data has come first: they are the most exact answer a search can give
    const rooms = found.kind !== "urgent" ? roomSuggest(text).map((x) => roomRow(x)).join("") : ""; // a room is a start too
    const rows = rooms + found.results.map((r) => placeRow(r.place)).join("");
    if (m.mode !== "find") html = rows || `<p class="line quiet">${h(t("resNone"))}</p>`;
    else if (["urgent", "pointer", "link", "unplaced"].includes(found.kind)) html = foundBody(found);
    else if (found.kind === "category") html = `<button type="button" class="row" data-act="q" data-q="${h(text)}" data-label="${h(text)}"><span class="ico blue" aria-hidden="true">${ic("search")}</span><span class="t"><b>${h(t("seeAll", { name: found.intent.name ? say(found.intent.name) : text }))}</b></span></button>${rows}`;
    else html = rows || `<p class="line quiet">${h(t("resNone"))}</p>`;
  }
  $("#svlist").innerHTML = html;
}
/** A row picked in the search view: open it, or, when choosing an end of a route, use it. */
function pickPlace(id) {
  const m = ui.search ?? { mode: "find" };
  const found = m.found;
  if (m.mode === "find") {
    const room = found?.room && found.results[0]?.place.id === id ? found.room : null;
    if (room && ["room", "code"].includes(found.kind)) remember({ q: $("#q").value.trim() });
    closeSearch();
    openPlace(id, { room });
    return;
  }
  closeSearch();
  if (m.mode === "class") {
    const room = found?.kind === "room" && found.results[0]?.place.id === id ? found.room : null;
    setClassRoom({ id, code: room?.code ?? null, num: room?.room ?? null });
    return;
  }
  if (m.mode === "from") { setStart({ id }); return; }
  if (ui.dir) { ui.dir.to = { id }; showSheet(); fitDir(); }
}
/** A starting point chosen by the person: kept for next time, and used by the directions on screen. */
function setStart(spec) {
  if (spec.id) state.origin = spec.inner ? { id: spec.id, inner: spec.inner } : { id: spec.id };
  else if (spec.at) state.origin = { at: spec.at };
  save();
  if (ui.dir) { ui.dir.from = spec; showSheet(); fitDir(); return; }
  showSheet();
  const s = cur();
  if (s?.type === "place") fitPlace(s);
}

function safetyHtml() {
  return `<div class="warn safety"><b>${ic("alert", "sm")} ${h(say(SAFETY.names))}</b><p>${h(say(SAFETY.say.t))}${srcLine(SAFETY.say)}</p>
    <p><a class="btn danger" href="tel:${SAFETY.tel.replace(/[^0-9+]/g, "")}">${ic("phone", "sm")} ${h(t("callBtn", { tel: SAFETY.tel }))}</a></p>
    <p>${h(say(SAFETY.walk.t))}</p><p><a class="btn" href="tel:${SAFETY.walkTel.replace(/[^0-9+]/g, "")}">${ic("phone", "sm")} ${h(t("callBtn", { tel: SAFETY.walkTel }))}</a></p></div>`;
}
function foundBody(found) {
  if (found.kind === "urgent") return safetyHtml();
  if (found.kind === "unplaced") return `<div class="warn">${h(t("resUnplaced", { code: found.unplaced.code, official: found.unplaced.official_name }))}</div>`;
  if (found.kind === "pointer") return `<ul class="facts">${factItem(found.pointer.say)}</ul>${found.pointer.link ? `<p class="line">${extLink(found.pointer.link, t("openLink"), "btn")}</p>` : ""}`;
  if (found.kind === "link") return `<p class="line">${h(t("agCeremony"))}</p><p class="line"><a class="btn primary" href="./index.html#/day">${h(t("ceremonyLink"))}</a></p>${convUniRows()}`;
  return "";
}

// ---------- the sheets ----------

const grip = () => `<button type="button" class="grip" data-act="sheet-cycle" aria-label="${h(t("sheetSize", { stop: t(`stop_${cur()?.stop ?? "peek"}`) }))}"></button>`;

/** The rows a results sheet shows: what the search found, or the places with the taste picked above the list. */
function resultRows(s) {
  const rows = tasteRows(s);
  if (!s.byStars) return rows;
  // best rated first; a place with fewer than five ratings has no stars to sort by and keeps its place after them
  const sc = (r) => (ui.ratings[r.place.id]?.enough ? ui.ratings[r.place.id].stars : -1);
  return [...rows].sort((a, b) => sc(b) - sc(a));
}
function tasteRows(s) {
  if (!s.taste) return s.found.results;
  const tt = TASTES.find((x) => x.id === s.taste);
  if (!tt) return s.found.results;
  const kinds = tt.kinds ? new Set(tt.kinds) : EAT;
  const from = origin()?.at ?? lib.centre;
  const fits = (p) => Boolean(tt.cuisines?.some((c) => p.cuisine?.includes(c)) || (tt.diet && p.diet?.includes(tt.diet)) || (tt.altDiet && p.diet?.includes(tt.altDiet)));
  return lib.list().filter((p) => p.kind === "poi" && (kinds.has(p.poi) || (!tt.kinds && p.poi === "cafe")) && fits(p))
    .map((place) => ({ place, metres: Math.round(dist(from, place.at)) })).sort((a, b) => a.metres - b.metres).slice(0, 20);
}
function resultsSheet(s) {
  const { found } = s;
  const from = origin();
  const food = found.kind === "category" && found.intent?.id === "food";
  const rows = found.results.length || s.taste ? resultRows(s) : [];
  let body = foundBody(found);
  const hint = found.kind === "category" ? found.intent?.hint ?? null : null;
  const said = hint && online ? saidRows(hint) : "";
  if (!body) {
    body = rows.map((r) => placeRow(r.place, { act: "open", from })).join("");
    if (!rows.length) body = said ? "" : `<p class="line quiet">${h(s.taste ? t("agNoTaste", { taste: t(`agTaste_${s.taste}`) }) : found.intent?.everyday ? t("evNone") : t("resNone"))}</p>`;
    // no official one here and nothing from students yet: the university's pages read for this map do not say where
    else if (found.intent?.everyday && !rows.some((r) => r.place.everyday || r.place.unis?.length) && !said) body += `<p class="line quiet">${h(t("evNoneOfficial"))}</p>`;
    // an AED, an emergency phone or a shelter: the numbers to call above the list
    if (["aed", "ephone", "shelter"].includes(found.intent?.id)) body = lostSafety() + body;
    body += said;
  }
  if (food) body = `<button type="button" class="row ask" data-act="ask-food"><span class="ico blue" aria-hidden="true">${ic("chat")}</span><span class="t"><b>${h(t("askChoose"))}</b><span>${h(t("agentName"))}</span></span></button>${body}`;
  const title = found.kind === "category" && found.intent.name ? say(found.intent.name) : s.q;
  const sub = rows.length ? t("resTitle", { n: rows.length }) : "";
  // with a server and a place to eat in the list: best rated first, as a choice
  const anyFood = online && rows.some((r) => isFood(r.place));
  const sortChip = anyFood ? `<button type="button" class="chip line-chip" data-act="sort-stars" aria-pressed="${Boolean(s.byStars)}">${ic("star", "sm")}${h(t("sortStars"))}</button>` : "";
  if (s.byStars && anyFood && !rows.some((r) => ui.ratings[r.place.id]?.enough)) body = `<p class="line quiet">${h(t("sortNone"))}</p>${body}`;
  const tastes = food ? `<div class="tastes" role="group" aria-label="${h(t("tastesLabel"))}">${sortChip}${TASTES.filter((x) => !["near", "popular"].includes(x.id)).map((x) => `<button type="button" class="chip line-chip" data-act="taste" data-v="${x.id}" aria-pressed="${s.taste === x.id}">${h(t(`agTaste_${x.id}`))}</button>`).join("")}</div>` : sortChip ? `<div class="tastes" role="group" aria-label="${h(t("sortLabel"))}">${sortChip}</div>` : "";
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><h2>${h(title)}<span class="sub">${h(sub)}</span></h2>${closeBtn()}</div>${tastes}</div>
    <div class="sh-body">${body}${s.sit ? studentsBlock(s.sit) : ""}${rows.some((r) => r.place.kind === "poi" && r.place.basis === "osm") ? `<p class="line quiet">${h(t("agOsmNote"))}</p>` : ""}${anyFood && rows.some((r) => ui.ratings[r.place.id]?.enough) ? `<p class="line quiet">${h(t("basisStars"))}</p>` : ""}</div>`;
}

function placeSheet(s) {
  if (s.inner && inRoom(s.inner)) return roomSheet(s);
  const { id, room } = s;
  const p = lib.get(id);
  const from = origin();
  const w = walkTo(p, from);
  const name = nameOf(p);
  const ph = photoOf(p);
  // peek: the name, one line, the time, the actions
  const ib = inOf(p);
  const nFloors = ib ? indoor.levels(ib).filter((l) => !l.empty).length : 0;
  // "has an inside map" only where numbered rooms are drawn; a corridor and a washroom are not a map someone can find a room on
  const inRooms = ib ? indoor.levels(ib).some((l) => l.rooms.some((r) => r.kind === "room" && r.ref)) : false;
  const inLine = ib ? `<p class="peek-in">${ic("building", "sm")} ${h(inRooms ? (nFloors === 1 ? t("inMap1") : t("inMap", { n: nFloors })) : (nFloors === 1 ? t("inMapBare1") : t("inMapBare", { n: nFloors })))}</p>` : "";
  const time = (from && w?.ok ? `<p class="peek-time">${ic("walk", "sm")} <b>${h(etaText(w))}</b> · ${h(t("metres", { m: w.metres }))}</p>` : "") + inLine;
  const acts = [`<button type="button" class="pill primary" data-act="dir" data-id="${h(id)}">${ic("directions", "sm")}${h(t("navBtn"))}</button>`];
  if (from && w?.ok) acts.push(`<button type="button" class="pill" data-act="nav" data-id="${h(id)}">${ic("start", "sm")}${h(t("startBtn"))}</button>`);
  if (ib && p.kind === "building" && demoRoom(ib)) acts.push(`<button type="button" class="pill" data-act="demo" data-b="${h(ib)}">${ic("door", "sm")}${h(t("demoShort"))}</button>`);
  if (room?.listed === true) acts.push(`<a class="pill" href="${h(room.page)}" target="_blank" rel="noopener noreferrer">${ic("door", "sm")}${h(t("roomPageShort"))}</a>`);
  acts.push(`<button type="button" class="pill" data-act="share" data-id="${h(id)}">${ic("share", "sm")}${h(t("shareShort"))}</button>`);
  // half: the photo, the walk, the room, what kind of place it is, what is around it, how it is right now
  const half = [];
  if (ib && p.kind === "building") {
    // standing at a door of this building: straight to a room from it; or, from anywhere, what walking in looks like
    half.push(walkInForm(p));
    const dr = demoRoom(ib);
    if (dr) half.push(`<button type="button" class="row" data-act="demo" data-b="${h(ib)}"><span class="ico blue" aria-hidden="true">${ic("walk")}</span><span class="t"><b>${h(t("demoBtn"))}</b><span>${h(t("demoBtnSub", { room: roomTitle(ib, dr) }))}</span></span></button>`);
  }
  if (ph) half.push(`<figure class="photo">${photoImg(p, ph, "photo-img")}<figcaption class="pcredit">${photoCredit(ph)}</figcaption></figure>`);
  if (!from) half.push(`<button type="button" class="row" data-act="origin" data-id="${h(id)}"><span class="ico blue" aria-hidden="true">${ic("pin")}</span><span class="t"><b>${h(t("originAsk"))}</b><span>${h(t("originWhy"))}</span></span></button>`);
  else if (!w?.ok) half.push(`<p class="line walk">${h(t("routeNone"))}</p>`);
  else half.push(`<div class="line walk">${ic("pin", "sm")} ${h(t("fromLine", { from: from.label }))} <button type="button" class="linkbtn" data-act="origin" data-id="${h(id)}">${h(t("change"))}</button>${w.lo !== w.hi ? `<small>${h(t("rangeWhy"))}</small>` : ""}</div>`);
  half.push(lastWalkLine(id, from));
  const crowd = startId(from) ? ui.crowd[`${startId(from)}>${id}`] : null;
  if (crowd?.enough) half.push(`<p class="line">${ic("people", "sm")} ${h(t("walkCrowd", { n: crowd.n, min: Math.max(1, Math.round(crowd.p50 / 60)) }))}</p>`);
  if (w?.stepsForced) half.push(`<div class="warn">${ic("stairs", "sm")} ${h(t("noStepsNone"))}</div>`);
  if (w?.acc) half.push(`<p class="line acc-line">${ic("door", "sm")} ${h(cap(t("accDoor")))}${w.acc.powered ? ` · ${h(t("uk_powered"))}` : ""}${uniSrc(w.acc.spot)}</p>`);
  if (ib && !room?.room) half.push(`<p class="line quiet">${h(t("inSearchHint"))}</p>`);
  if (room?.room) half.push(`<p class="line"><b>${h(room.floor === "B" ? t("roomLineB", { code: room.code, room: room.room }) : room.floor !== null && room.floor !== undefined ? t("roomLine", { code: room.code, room: room.room, n: room.floor }) : `${room.code} ${room.room}`)}</b></p>`);
  if (room?.listed === true) half.push(`<p class="line">${ic("check", "sm")} ${h(room.roomName ? t("roomNamed", { name: room.roomName }) : t("roomListed"))} ${extLink(room.page, t("roomPage"))}</p>`);
  else if (room?.listed === false) half.push(`<p class="line quiet">${h(t("roomNotListed"))}</p>`);
  const tags = [...(p.cuisine ?? []), ...(p.dietOsm ?? p.diet ?? [])].map((x) => x.replace(/_/g, " "));
  if (tags.length) half.push(`<div class="tags" aria-label="${h(t("cuisine", { c: tags.join(", ") }))}">${tags.map((x) => `<span>${h(x)}</span>`).join("")}</div>`);
  if (p.hours) half.push(`<p class="line">${ic("clock", "sm")} ${h(t("hours", { h: p.hours }))}</p>`);
  if (p.facts?.length) half.push(`<ul class="facts plain">${p.facts.map((f) => `<li>${h(say(f.t))}</li>`).join("")}</ul>`);
  // a note the university's map contradicts: both, the note's first; and what the university's map says about this place
  if (uni && p.kind === "service") half.push(differHtml(uni.differOf(p.id)));
  half.push(uniBlock(p));
  if (p.kind === "uni" && p.within && lib.get(p.within)) half.push(`<p class="line"><button type="button" class="linkbtn" data-act="open-push" data-id="${h(p.within)}">${ic("building", "sm")} ${h(t("insideOf", { name: nameOf(lib.get(p.within)) }))}</button></p>`);
  // an everyday thing in a building: the building it is in, one tap away
  if (p.everyday && p.host && lib.get(p.host)) half.push(`<p class="line"><button type="button" class="linkbtn" data-act="open-push" data-id="${h(p.host)}">${ic("building", "sm")} ${h(t("insideOf", { name: nameOf(lib.get(p.host)) }))}</button></p>`);
  // what people share: stars and dishes on a place to eat, a thumbs-up on a place to study, what is in a building
  half.push(ratingBlock(p), studyBlock(p), hereBlock(p));
  const near = lib.near(p.pin ?? p.at, { not: p.host ?? p.within ?? p.id });
  if (near.length) half.push(`<h3 class="sec">${h(t("nearTitle"))}</h3>${near.map((n) => `<p class="line">${ic("landmark", "sm")} ${h(t("nearLine", { name: n.place.title, dir: t(`dir_${n.dir}`), m: n.metres }))}</p>`).join("")}`);
  // the ways out and what is outside each, so a person can look before they are lost
  if (p.kind === "building") half.push(`<h3 class="sec">${h(t("lostOutTitle"))}</h3>${exitList(p, { act: false })}`);
  half.push(reportsBlock(p));
  // full: everything else, and what each fact rests on
  const full = [];
  for (const c of p.codes ?? []) {
    if (c.official && c.official !== p.title) full.push(`<p class="line">${h(c.code)} · ${h(t("codeOfficial", { official: c.official }))}${srcLine({ basis: "official", src: ["codes"] })}</p>`);
    if (c.status === "position_only") full.push(`<div class="warn">${h(t("codeNamesDiffer"))}</div>`);
  }
  if (p.kind === "building") full.push(`<p class="line">${h(t(p.doorBasis === "mapped" ? "doorMapped" : "doorSide"))}${p.access?.length ? ` ${h(t("accessCount", { n: p.access.length }))}` : ""}</p>`);
  if (p.approx) full.push(`<p class="line">${h(t("approxNote"))}</p>`);
  full.push(`<h3 class="sec">${h(t("srcTitle"))}</h3>`);
  if (p.facts?.length) full.push(`<ul class="facts">${p.facts.map(factItem).join("")}</ul>`);
  else if (p.basis === "uni") full.push(`<p class="line">${uniSrc(p.uni)}</p>`);
  else full.push(`<p class="line">${srcLine({ basis: p.basis, src: [p.basis === "osm" ? "osm" : "codes"] })}</p>`);
  if (room?.room) full.push(`<p class="line">${h(t("roomRuleLine"))}${srcLine(ROOM_RULE)}</p>`);
  full.push(hintsBlock(p, room), linksBlock(p));
  full.push(`<p class="line"><button type="button" class="btn quiet" data-act="share" data-id="${h(id)}">${ic("share", "sm")} ${h(t("share"))}</button></p><p class="line quiet">${h(t("aboutLine2", { edition: campus.editionShort }))}</p>`);
  const back = s.fromChat ? roundBtn("back-chat", "back", t("backChat")) : "";
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag">${back}<div class="sh-title"><h2>${h(name)}</h2><p class="sub one">${h(subOf(p))}</p>${time}</div>${closeBtn()}</div>
      <div class="actions">${acts.join("")}</div></div>
    <div class="sh-body">${half.join("")}${full.join("")}</div>`;
}

/** A room's card: the room, its building and floor, the whole walk's time, and the way in from the door. */
function roomSheet(s) {
  const p = lib.get(s.id);
  const room = inRoom(s.inner);
  const { b } = s.inner;
  const from = origin();
  const j = journeyTo(s.inner, from);
  const r = j.inside;
  const listed = s.room;
  const time = from && j.walk ? `<p class="peek-time">${ic("walk", "sm")} <b>${h(etaText(j))}</b> · ${h(t("metres", { m: j.metres }))}</p>` : "";
  const acts = [`<button type="button" class="pill primary" data-act="dir-room">${ic("directions", "sm")}${h(t("navBtn"))}</button>`];
  if (from && j.walk) acts.push(`<button type="button" class="pill" data-act="nav-room">${ic("start", "sm")}${h(t("startBtn"))}</button>`);
  if (listed?.listed === true) acts.push(`<a class="pill" href="${h(listed.page)}" target="_blank" rel="noopener noreferrer">${ic("door", "sm")}${h(t("roomPageShort"))}</a>`);
  acts.push(`<button type="button" class="pill" data-act="share" data-id="${h(s.id)}">${ic("share", "sm")}${h(t("shareShort"))}</button>`);
  const half = [];
  if (!from) half.push(`<button type="button" class="row" data-act="origin" data-id="${h(s.id)}"><span class="ico blue" aria-hidden="true">${ic("pin")}</span><span class="t"><b>${h(t("originAsk"))}</b><span>${h(t("originWhy"))}</span></span></button>`);
  else if (!j.walk) half.push(`<p class="line walk">${h(t("routeNone"))}</p>`);
  else half.push(`<div class="line walk">${ic("pin", "sm")} ${h(t("fromLine", { from: from.label }))} <button type="button" class="linkbtn" data-act="origin" data-id="${h(s.id)}">${h(t("change"))}</button><small>${h(t("inSplit", { out: j.walk.metres, in: r.metres }))}</small></div>`);
  if (r.reason === "between-floors-not-mapped") half.push(`<div class="warn">${ic("stairs", "sm")} ${h(t("inGapWarn", { n: levelLabel(b, room.level) }))}</div>`);
  if (!r.segments?.length) half.push(`<div class="warn">${h(t("in_no_way", { room: roomTitle(b, room) }))}</div>`);
  if (r.steps?.length) half.push(`<h3 class="sec">${h(t("inWayTitle"))}</h3><ol class="steps in-steps">${inStepsLis(j.steps, { b, room })}</ol><p class="line quiet">${h(t("inStepsNote"))}</p>`);
  if (listed?.listed === true) half.push(`<p class="line">${ic("check", "sm")} ${h(listed.roomName ? t("roomNamed", { name: listed.roomName }) : t("roomListed"))} ${extLink(listed.page, t("roomPage"))}</p>`);
  else if (listed?.listed === false) half.push(`<p class="line quiet">${h(t("roomNotListed"))}</p>`);
  half.push(`<h3 class="sec">${h(t("srcTitle"))}</h3>${inSources(b, r)}`);
  if (indoor.level(b, room.level)?.labelFrom === "osm level") half.push(`<p class="line quiet">${h(t("inFloorGuess"))}</p>`);
  const full = [linksBlock(p), `<p class="line"><button type="button" class="btn quiet" data-act="share" data-id="${h(s.id)}">${ic("share", "sm")} ${h(t("share"))}</button></p><p class="line quiet">${h(t("aboutLine2", { edition: campus.editionShort }))}</p>`];
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><div class="sh-title"><h2>${h(roomTitle(b, room))}</h2><p class="sub one">${h(nameOf(p))}</p><p class="peek-floor">${ic(j.steps.some((x) => x.key === "take") ? "stairs" : "door", "sm")} ${h(floorWay(j))}</p>${time}</div>${closeBtn()}</div>
      <div class="actions">${acts.join("")}</div></div>
    <div class="sh-body">${half.join("")}${full.join("")}</div>`;
}
/**
 * The steps of a whole walk, numbered through: inside the building it starts in (pre), outdoors (outs), and inside
 * the building it ends in (inner), each floor written where it changes. `cur` marks the step on screen while walking.
 */
function routeList({ pre = null, outs = [], inner = null, toLabel = "" }, cur = null) {
  let n = 0;
  let lis = "";
  if (pre?.steps?.length) { lis += inStepsLis(pre.steps, { b: pre.b, room: pre.room, from: pre.room }, n, cur?.phase === "pre" ? cur.idx : -1); n += pre.steps.length; }
  const o = inner ? outs.filter((x) => x.turn !== "arrive") : outs;
  lis += o.map((x, i) => `<li${cur?.phase === "out" && cur.idx === i ? ' class="cur" aria-current="step"' : ""}><span class="n">${n + i + 1}</span><span>${h(stepText(x, { inner: null, toLabel }))}</span></li>`).join("");
  n += o.length;
  if (inner?.steps?.length) lis += inStepsLis(inner.steps, { b: inner.b, room: inner.room, from: inner.from ?? null }, n, cur?.phase === "in" ? cur.idx : -1);
  const notes = [o.length ? t("stepsNote") : "", pre?.steps?.length || inner?.steps?.length ? t("inStepsNote") : ""].filter(Boolean);
  return `<ol class="steps">${lis}</ol>${notes.map((x) => `<p class="line quiet">${h(x)}</p>`).join("")}`;
}

function stepText(s, nav) {
  const b = stepBits(s, nav);
  return b.rest ? `${b.head}${punct().comma}${b.rest}` : b.head;
}
/** An outdoor step as the navigation bar shows it: what to do (with its distance), and what is passed, for a smaller line. */
function stepBits(s, nav) {
  if (s.turn === "arrive") return { head: nav.inner ? t("inAtEntrance", { name: nameOf(nav.inner.place) }) : t("turn_arrive", { name: nav.toLabel }), rest: "" };
  const head = t(`turn_${s.turn}`, { dir: t(`dir_${s.dir}`), m: s.metres });
  return { head, rest: (s.passes ?? []).map((p) => t("pass", { name: p.name, side: t(`side_${p.side}`) })).join(punct().comma) };
}

/** A walk of no length: the whole way is inside, or the way ends at the door it starts from. */
const standWalk = (at) => ({ ok: true, metres: 0, straight: 0, lo: 0, hi: 0, pts: [at, at], via: "open", steps: 0, none: true });
const inMemo = new Map();
function memoIn(key, fn) {
  if (inMemo.has(key)) return inMemo.get(key);
  const v = fn();
  if (inMemo.size > 60) inMemo.clear();
  inMemo.set(key, v);
  return v;
}
/**
 * Out of the building a walk starts in: from the room to one door (toDoor), or to the door that makes the whole
 * walk shortest, counting the walk outdoors from each door towards `toward`.
 */
function leaveFrom(fi, { toDoor = null, toward = null } = {}) {
  const room = inRoom(fi);
  const avoid = Boolean(state.noSteps);
  const key = `leave|${fi.b}|${room.id}|${toDoor ?? ""}|${toward ? toward.map((v) => Math.round(v)).join(",") : "-"}|${avoid ? 1 : 0}`;
  return memoIn(key, () => {
    const doors = indoor.entrances(fi.b).filter((e) => indoor.level(fi.b, e.level));
    let r;
    let pickId = toDoor;
    if (toDoor) r = indoor.routeInside(fi.b, { from: room, to: { entrance: toDoor }, avoidStairs: avoid });
    else {
      const costs = {};
      for (const e of doors) {
        const w = toward ? walkTo({ at: toward }, { at: fromIn(e.at) }) : { ok: true, metres: 0 };
        if (w?.ok) costs[e.id] = w.metres;
      }
      r = indoor.routeInside(fi.b, { from: room, to: { exit: true }, exitCost: costs, avoidStairs: avoid });
      // no way inside mapped: the door nearest as the crow flies, with the walk after it
      pickId = r.to?.kind === "entrance" ? r.to.id : doors.filter((e) => costs[e.id] !== undefined).sort((a, c) => dist(room.at, a.at) + costs[a.id] - dist(room.at, c.at) - costs[c.id])[0]?.id ?? null;
    }
    const ent = doors.find((e) => e.id === pickId) ?? null;
    return { b: fi.b, room, inside: r, steps: decorate(r), ent, entAt: ent ? fromIn(ent.at) : fromIn(room.at) };
  });
}
/** The directions step: where from, where to, how long, and the two things that change a route. */
function planDir(d) {
  if (d.from?.me && !ui.me && ui.loc !== "asking") d.from = null; // the phone said no: fall back to a chosen start
  d.fromEnd = d.from ? endOf(d.from) : origin();
  d.toEnd = endOf(d.to);
  d.journey = null;
  d.leave = null;
  let from = d.fromEnd;
  const fi = from?.inner && inRoom(from.inner) ? from.inner : null;
  if (fi && d.toEnd) {
    const fromRoom = inRoom(fi);
    if (d.toEnd.inner && d.toEnd.inner.b === fi.b && inRoom(d.toEnd.inner)) {
      // room to room in one building: the whole way is inside
      const toRoom = inRoom(d.toEnd.inner);
      const avoid = Boolean(state.noSteps);
      const r = memoIn(`same|${fi.b}|${fromRoom.id}|${toRoom.id}|${avoid ? 1 : 0}`, () => indoor.routeInside(fi.b, { from: fromRoom, to: toRoom, avoidStairs: avoid }));
      const w = standWalk(fromIn(fromRoom.at));
      d.journey = { b: fi.b, room: toRoom, from: fromRoom, inside: r, steps: decorate(r), walk: w, same: true, ...totalOf(w, r.metres) };
      d.walk = w;
      d.steps = [];
      return;
    }
    if (d.toEnd.door && d.toEnd.id === from.id) {
      // to one of this building's own doors: inside only
      d.leave = leaveFrom(fi, { toDoor: d.toEnd.door });
      d.walk = standWalk(d.leave.entAt);
      d.steps = [];
      return;
    }
    d.leave = leaveFrom(fi, { toward: d.toEnd.inner ? d.toEnd.place.at : d.toEnd.at });
    from = { at: d.leave.entAt, label: from.label, id: from.id };
  }
  if (d.toEnd?.inner && from) {
    // to a room: outdoors to the door the way in starts at, then inside
    d.journey = journeyTo(d.toEnd.inner, from);
    if (d.journey.walk) {
      d.walk = d.journey.walk;
      // from the door itself ("I just walked in"): no walk outdoors to describe
      d.steps = from.inDoor && !d.walk.metres ? [] : describeRoute(d.walk.pts, lib, { from: from.id, to: d.toEnd.id });
      return;
    }
  } else if (d.toEnd?.inner) d.journey = journeyTo(d.toEnd.inner, null);
  d.walk = from && d.toEnd ? walkTo(d.toEnd, from) : null;
  d.steps = d.walk?.ok ? describeRoute(d.walk.pts, lib, { from: from.id, to: d.toEnd.place?.host ?? d.toEnd.id }) : [];
}
/** The whole of a walk's length and time: the part inside the building it starts in, outdoors, and inside the one it ends in. */
function dirTotal(d) {
  const J = d.journey?.walk ? d.journey : null;
  if (J?.same) return { T: J, inM: J.inside.metres };
  const inM = (d.leave?.inside.metres ?? 0) + (J?.inside.metres ?? 0);
  return { T: d.leave ? totalOf(d.walk, inM) : J ?? d.walk, inM };
}
function dirSheet(d) {
  const w = d.walk;
  const opts = `<div class="opts">
      <button type="button" class="chip line-chip" data-act="opt" data-k="noSteps" aria-pressed="${Boolean(state.noSteps)}">${ic("stairs", "sm")}${h(t("setNoSteps"))}</button>
      <button type="button" class="chip line-chip" data-act="opt" data-k="slow" aria-pressed="${state.pace === "slow"}">${ic("walk", "sm")}${h(t("optSlow"))}</button></div>`;
  let top;
  if (!d.fromEnd) {
    const asking = d.from?.me && ui.loc === "asking";
    top = `<div class="sh-drag dir-sum"><p class="line">${h(t(asking ? "locating" : "chooseStartFirst"))}</p></div>
      <div class="actions"><button type="button" class="pill primary" data-act="dir-from">${ic("pin", "sm")}${h(t("chooseStart"))}</button></div>`;
  } else if (!w?.ok) {
    top = `<div class="sh-drag dir-sum"><p class="line">${h(t("routeNone"))}</p></div>${opts}`;
  } else {
    const J = d.journey?.walk ? d.journey : null;
    const L = d.leave;
    const { T, inM } = dirTotal(d);
    const gap = J?.inside.reason === "between-floors-not-mapped" ? `<div class="warn">${ic("stairs", "sm")} ${h(t("inGapWarn", { n: levelLabel(J.b, J.room.level) }))}</div>` : "";
    const noIn = (d.journey && !J) || (J?.same && !J.inside.segments?.length && !J.inside.ok) ? `<div class="warn">${h(t("in_no_way", { room: d.toEnd.label }))}</div>` : "";
    const gapOut = L?.inside.reason === "between-floors-not-mapped" ? `<div class="warn">${ic("stairs", "sm")} ${h(t("inGapOutWarn"))}</div>` : L && !L.inside.segments?.length ? `<div class="warn">${h(t("lostNoWayOut"))}</div>` : "";
    const split = J?.same ? t("inOnly", { in: inM }) : L || J ? t("inSplit", { out: w.metres, in: inM }) : "";
    top = `<div class="sh-drag dir-sum"><p class="dir-time">${ic("walk")}<b>${h(etaText(T))}</b><span>${h(t("metres", { m: T.metres }))}</span></p>${split ? `<p class="line quiet in-split">${h(split)}</p>` : ""}${w.lo !== w.hi ? `<p class="line quiet">${h(t("rangeWhy"))}</p>` : ""}${w.stepsForced ? `<div class="warn">${h(t("noStepsNone"))}</div>` : ""}${gapOut}${gap}${noIn}${lastWalkLine(d.toEnd.id, d.fromEnd)}</div>
      ${opts}
      <div class="actions"><button type="button" class="pill primary big" data-act="nav-start">${ic("start", "sm")}${h(t("startBtn"))}</button><button type="button" class="pill" data-act="steps" aria-expanded="${d.stop === "full"}">${ic("list", "sm")}${h(t(d.stop === "full" ? "stepsHide" : "stepsBtn"))}</button></div>`;
  }
  const J = d.journey?.walk ? d.journey : null;
  const any = d.steps.length || J?.steps.length || d.leave?.steps.length;
  return `<div class="sh-top">${grip()}${top}</div><div class="sh-body">${any && d.walk?.ok ? routeList({ pre: d.leave, outs: d.steps, inner: J, toLabel: d.toEnd.label }) : ""}</div>`;
}

const clock = (min) => new Date(Date.now() + min * 60000).toLocaleTimeString(VOICE[state.lang] ?? "en-CA", { hour: "numeric", minute: "2-digit" });
/** The part of a walk inside a building that is under way: leaving the first one, or inside the last one. */
const inPart = (nav) => (nav?.way ? (nav.phase === "in" ? nav.cur : null) : nav?.phase === "pre" ? nav.pre : nav?.phase === "in" ? nav.inner : null);
function navSheet(s) {
  const nav = ui.nav;
  if (nav.way) return wayNavSheet(s);
  const w = nav.walk;
  const T = nav.total;
  const n = nav.inner;
  const inAfter = n ? n.result.metres : 0;
  const left = nav.phase === "in" ? inLeft(nav.inner) : nav.phase === "pre" ? inLeft(nav.pre) + (w.none ? 0 : w.metres) + inAfter : Math.max(0, nav.left ?? w.metres) + inAfter;
  const f = T.metres ? left / T.metres : 0;
  const hi = Math.max(1, Math.round(T.hi * f));
  const lo = Math.min(hi, Math.max(1, Math.round(T.lo * f)));
  const walked = Math.floor((nowS() - nav.t0) / 60);
  const P = inPart(nav);
  const where = P ? ` · ${t("inFloorTag", { n: levelLabel(P.b, P.steps[P.idx]?.level ?? P.entLevel) })}` : "";
  // what the button does: outdoors "I am here" (or, on the way to a room, "At the door");
  // inside, where a phone cannot know where it is, the walker says so: Next, "I'm on floor 3", and "I am here" at the end
  let act = `<button type="button" class="pill small" data-act="arrived">${ic("check", "sm")}${h(t("walkArrived"))}</button>`;
  if (n && nav.phase === "out") act = `<button type="button" class="pill small" data-act="nav-inside">${ic("door", "sm")}${h(t("inAtDoor"))}</button>`;
  else if (P) {
    const st = P.steps[P.idx];
    // the last step out of the first building: "I'm outside", unless the walk ends at that door
    const lastOut = nav.phase === "pre" && !(w.none && !n);
    if (st?.key === "take") act = `<button type="button" class="pill primary" data-act="nav-floor">${ic(st.values.kind === "elevator" ? "lift" : "stairs", "sm")}${h(t("inOnFloor", { n: st.values.to }))}</button>`;
    else if (P.idx < P.steps.length - 1) act = `<button type="button" class="pill primary" data-act="nav-next">${h(t("inNext"))}${ic("next", "sm")}</button>`;
    else if (lastOut) act = `<button type="button" class="pill primary" data-act="nav-outside">${ic("out", "sm")}${h(t("inOutside"))}</button>`;
    else act = `<button type="button" class="pill primary" data-act="arrived">${ic("check", "sm")}${h(t(ui.demo ? "demoDone" : "walkArrived"))}</button>`;
  }
  const quiet = (ui.demo ? `<p class="line nb-demo">${h(t("demoSheet"))}</p>` : "") + (P && P.idx === 0 && !ui.demo ? `<p class="line quiet nb-note">${h(t("inNoGps"))}</p>` : "") + (P && P.steps[P.idx]?.key === "take" ? `<p class="line quiet nb-note nb-floor">${h(t("inFloorTap", { n: P.steps[P.idx].values.to }))}</p>` : "");
  // walking inside a building: somewhere else in it, from the door the walk came in by
  const other = nav.phase === "in" && n?.place ? (s.other ? walkInForm(n.place, { door: n.entId, inNav: true }) : `<p class="line"><button type="button" class="linkbtn" data-act="walkin-other">${ic("door", "sm")} ${h(t("walkInOther"))}</button></p>`) : "";
  const list = routeList({ pre: nav.pre, outs: nav.steps, inner: n, toLabel: nav.toLabel }, { phase: nav.phase, idx: P ? P.idx : nav.idx });
  const why = nav.doorWhy && P && P.idx === 0 ? `<p class="line quiet nb-note">${h(nav.doorWhy)}</p>` : "";
  return `<div class="nb">${roundBtn("nav-end", "close", t("navExit"))}
      <div class="nb-mid"><b class="nb-min">${h(lo === hi ? t("eta", { n: hi }) : t("etaRange", { lo, hi }))}</b><span class="nb-sub">${h(t("metres", { m: left }))}${h(where)} · ${h(t("navArrive", { time: lo === hi ? clock(hi) : `${clock(lo)}–${clock(hi)}` }))}</span></div>
      ${navReportBtn(s)}${roundBtn("steps", "list", t(s.steps ? "stepsHide" : "stepsBtn"), `aria-expanded="${Boolean(s.steps)}"`)}</div>
    <div class="nb-row"><span class="quiet">${ic("clock", "sm")} ${h(t("walkElapsed", { n: walked }))} · ${h(t("fromLine", { from: nav.fromLabel }))}</span>${act}</div>${quiet}${why}${navReportPanel(s)}${other}
    ${s.steps ? `<div class="sh-body">${list}</div>` : ""}`;
}
/** Metres still to walk inside one building, from the step on screen. */
function inLeft(part) {
  return part.steps.slice(part.idx).reduce((m, st) => m + (st.key === "walk" ? Number(st.values.metres) || 0 : 0), 0);
}
function arrivedSheet(s) {
  const foot = s.ask
    ? `<button type="button" class="btn quiet" data-act="share-walks" data-v="no">${h(t("walkShareNo"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="share-walks" data-v="yes">${h(t("walkShareYes"))}</button>`
    : `<span class="grow"></span><button type="button" class="btn primary" data-act="arrived-ok">${h(t("done"))}</button>`;
  return `<div class="sh-head"><span class="ico ok" aria-hidden="true">${ic("check")}</span><h2>${h(t("arrivedTitle"))}<span class="sub">${h(s.label)}</span></h2></div>
    <div class="sh-body">${s.n ? `<p class="line">${ic("clock", "sm")} ${h(t("walkSaved", { n: s.n }))}</p>` : `<p class="line quiet">${h(t("arrivedShort"))}</p>`}${s.ask ? `<p class="line">${h(t("walkShareAsk"))}</p>` : ""}${arrivedWay(s)}</div>
    <div class="sh-foot">${foot}</div>`;
}
function droppedSheet(s) {
  const near = lib.near(s.at, { n: 3, max: 300 });
  const [lat, lon] = ll(s.at);
  return `<div class="sh-head"><span class="ico red" aria-hidden="true">${ic("pin")}</span><h2>${h(t("droppedPin"))}<span class="sub">${lat.toFixed(5)}, ${lon.toFixed(5)}</span></h2>${closeBtn()}</div>
    <div class="sh-body">${near.length ? `<h3 class="sec">${h(t("nearTitle"))}</h3>${near.map((n) => `<p class="line">${ic("landmark", "sm")} ${h(t("nearLine", { name: n.place.title, dir: t(`dir_${n.dir}`), m: n.metres }))}</p>`).join("")}` : ""}</div>
    <div class="sh-foot"><button type="button" class="btn" data-act="drop-from">${ic("pin", "sm")} ${h(t("startHere"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="drop-dir">${ic("directions", "sm")} ${h(t("dirHere"))}</button></div>`;
}

function originSheet() {
  const c = map.getCenter();
  const near = lib.near(xy(c.lat, c.lng), { n: 5, max: 320 });
  const rows = near.map((n) => `<button type="button" class="row" data-act="origin-place" data-id="${h(n.place.id)}"><span class="ico" aria-hidden="true">${ic(iconOf(n.place))}</span><span class="t"><b>${h(n.place.title)}</b></span><span class="d">${h(t("metres", { m: n.metres }))}</span></button>`).join("");
  return `<div class="sh-head"><h2>${h(t("originAsk"))}<span class="sub">${h(t("originHint"))}</span></h2>${closeBtn()}</div>
    <div class="sh-body"><p class="line"><button type="button" class="btn primary" data-act="origin-here">${ic("check", "sm")} ${h(t("originHere"))}</button> <button type="button" class="btn" data-act="locate">${ic("locate", "sm")} ${h(t("originGps"))}</button></p>
    <p class="line quiet">${h(t("locNote"))}</p>${rows ? `<p class="line">${h(t("originNear"))}</p>${rows}` : ""}</div>`;
}

function langSheet() {
  const tick = (on) => `<span class="ico${on ? " blue" : ""}">${on ? ic("check") : ""}</span>`;
  const rows = GO_LANGS.map((l) => `<button type="button" class="row" data-act="set-lang" data-v="${l.code}" lang="${l.code}">${tick(l.code === state.lang)}<span class="t"><b>${h(l.name)}</b>${l.status === "draft" ? `<span>${h(t("draftTag"))}</span>` : ""}</span></button>`).join("");
  const pace = ["usual", "slow"].map((p) => `<button type="button" class="row" data-act="set-pace" data-v="${p}">${tick(p === state.pace)}<span class="t"><b>${h(t(p === "usual" ? "paceUsual" : "paceSlow"))}</b></span></button>`).join("");
  const toggle = (key, label, note = "") => `<button type="button" class="row" data-act="toggle" data-k="${key}" aria-pressed="${Boolean(state[key])}">${tick(state[key])}<span class="t"><b>${h(t(label))}</b>${note ? `<span>${h(t(note))}</span>` : ""}</span></button>`;
  const walks = [...state.walks].reverse().slice(0, 8).map((x) => `<p class="line">${h(t("walksLine", { from: x.from ? lib.get(x.from)?.title ?? "?" : t("pickedPoint"), to: x.to ? lib.get(x.to)?.title ?? "?" : t("droppedPin"), n: Math.max(1, Math.round(x.s / 60)), m: x.m }))} <small>${h(agoWords(x.t))}</small></p>`).join("");
  const w = WELCOME[state.lang] ?? WELCOME.en;
  return `<div class="sh-head"><h2>${h(t("langTitle"))}</h2>${closeBtn()}</div>
    <div class="sh-body">${langStatus() === "draft" ? `<div class="warn">${h(t("draftNote"))}</div>` : ""}${rows}
    <h3 class="sec">${h(t("campusTitle"))}</h3>${Object.values(CAMPUSES).map((c) => `<button type="button" class="row" data-act="campus" data-v="${c.id}">${tick(c.id === campus.id)}<span class="t"><b>${h(say(c.names))}</b></span></button>`).join("")}
    <h3 class="sec">${h(t("setTitle"))}</h3>${toggle("big", "setBig")}${toggle("hc", "setContrast")}${toggle("speak", "setSpeak")}${toggle("noSteps", "setNoSteps", "setNoStepsNote")}
    <h3 class="sec">${h(t("paceTitle"))}</h3>${pace}
    <h3 class="sec">${h(t("walksTitle"))}</h3>${walks || `<p class="line quiet">${h(t("walksNone"))}</p>`}${online ? toggle("shareWalks", "walksShare") : ""}${state.walks.length ? `<p class="line"><button type="button" class="btn quiet" data-act="walks-clear">${h(t("walksClear"))}</button></p>` : ""}
    ${waysSection()}
    <h3 class="sec">${h(t("clsTitle"))}</h3><button type="button" class="row" data-act="classes"><span class="ico blue" aria-hidden="true">${ic("calendar")}</span><span class="t"><b>${h(t("clsTitle"))}</b><span>${h(state.classes.length ? t("clsRowSome", { n: state.classes.length }) : t("clsRowSub"))}</span></span></button>
    <h3 class="sec">${h(t("guideTitle"))}</h3><button type="button" class="row" data-act="guide"><span class="ico blue" aria-hidden="true">${ic("compass")}</span><span class="t"><b>${h(t("guideTitle"))}</b><span>${h(t("guideOpenNote"))}</span></span></button>
    <h3 class="sec">${h(t("aboutTitle"))}</h3><p class="line">${h(w.title)}</p><p class="line quiet">${h(w.l1)}</p><p class="line quiet">${h(w.l2)}</p><p class="line quiet">${h(w.l3)}</p>
    <p class="line"><a href="./inside.html?campus=${campus.id}&amp;lang=${h(state.lang)}" id="inside-link">${h(t("insideLink"))}</a></p>
    <p class="line"><a href="./about.html">${h(t("aboutLink"))}</a></p>
    <p class="line quiet">${h(t("aboutLine2", { edition: campus.editionShort }))}</p>
    ${ui.offline ? `<p class="line quiet" id="offline-line">${h(t(ui.offline.ok ? "offlineReady" : "offlineNo"))}</p>` : ""}</div>`;
}

// ---------- the first screen: a language, before anything else ----------

function renderWelcome() {
  const el = $("#welcome");
  if (state.welcomed) { el.hidden = true; return; }
  el.hidden = false;
  const have = new Set(GO_LANGS.map((l) => l.code));
  const langs = GO_LANGS.map((l) => `<button type="button" class="w-lang" data-act="pick-lang" data-v="${l.code}" lang="${l.code}">${h(l.name)}${l.status === "draft" ? `<small>${h(WELCOME[l.code]?.draft ?? "draft")}</small>` : ""}</button>`).join("");
  const want = WANT.filter(([code]) => !have.has(code) && code !== "other").map(([code, name]) => `<button type="button" data-act="want-lang" data-v="${h(code)}" lang="${h(code)}">${h(name)}</button>`).join("");
  el.innerHTML = `<div class="w-in">
    <div class="w-brand">出口见 Seeya <span class="tag">非官方 · Unofficial</span></div>
    <h1>${h(WELCOME.zh.pick)} · ${h(WELCOME.en.pick)}</h1>
    <p class="w-sub">${["fr", "hi", "pa", "ko", "ja"].map((c) => `<span lang="${c}">${h(WELCOME[c].pick)}</span>`).join(" · ")}</p>
    <div class="w-langs">${langs}</div>
    <p class="w-want">${h(WELCOME.zh.want)}<br>${h(WELCOME.en.want)}</p>
    <div class="w-chips">${want}</div>
    <div class="w-campus">${Object.values(CAMPUSES).map((c) => `<button type="button" data-act="campus" data-v="${c.id}" aria-pressed="${c.id === campus.id}">${h(c.names.en)}</button>`).join("")}</div>
    <p class="w-foot">University of Toronto · not a University of Toronto page</p>
  </div>`;
}

// ---------- the first time: a short guide to the controls ----------
// Six small cards, each beside the real control it is about. Nothing is covered that the card is talking about,
// the map stays usable the whole time (a tap anywhere else ends it), and it is shown once; the settings sheet has it again.

const GUIDE = [
  { k: "guideSearch", at: () => elBox($("#pill")) },
  { k: "guideChips", at: () => chipsBox() },
  { k: "guideBuilding", at: () => buildingSpot(), spot: true },
  { k: "guideLocate", at: () => elBox($("#locate")), round: true },
  { k: "guideLost", at: () => elBox($("#lost")) },
  { k: "guideAgent", at: () => elBox($("#fab")), round: true },
];
function elBox(el) {
  if (!el || el.hidden || el.closest("[hidden]") || getComputedStyle(el).display === "none") return null;
  const b = el.getBoundingClientRect();
  return b.width && b.height ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null;
}
/** The first three chips (food, study spots, events), the part of the row the card talks about. */
function chipsBox() {
  const boxes = [...document.querySelectorAll("#top .chips .chip")].slice(0, 3).map(elBox).filter(Boolean);
  if (!boxes.length) return null;
  return { left: Math.max(0, Math.min(...boxes.map((b) => b.left))), top: Math.min(...boxes.map((b) => b.top)), right: Math.min(window.innerWidth, Math.max(...boxes.map((b) => b.right))), bottom: Math.max(...boxes.map((b) => b.bottom)) };
}
/** A building on screen to point at: one with an inside map if one is in the open part of the screen, else the campus's middle. */
function buildingSpot() {
  const W = window.innerWidth;
  const top = topCover() + 40;
  const bottom = Math.min(window.innerHeight - 40, (elBox($("#fab"))?.top ?? window.innerHeight) - 30);
  const free = (pt) => pt.x > 40 && pt.x < W - 80 && pt.y > top && pt.y < bottom;
  const mid = { x: W / 2, y: (top + bottom) / 2 };
  const at = (p) => map.latLngToContainerPoint(ll(p.pin ?? p.at));
  const near = (list) => list.map((p) => ({ p, pt: at(p) })).filter((x) => free(x.pt)).sort((a, b) => Math.hypot(a.pt.x - mid.x, a.pt.y - mid.y) - Math.hypot(b.pt.x - mid.x, b.pt.y - mid.y))[0] ?? null;
  const hit = near([...IN.keys()].map((id) => lib.get(id)).filter(Boolean)) ?? near(lib.list().filter((p) => p.kind === "building" && p.codes?.length));
  const pt = hit?.pt ?? mid;
  const r = state.big ? 22 : 18;
  return { left: pt.x - r, top: pt.y - r, right: pt.x + r, bottom: pt.y + r };
}
function startGuide({ from = null } = {}) {
  if (!$("#welcome").hidden) return;
  if (ui.chat) { ui.chat = false; renderChat(); }
  if (ui.search) closeSearch();
  // the guide is about the map as it first looks; a card left open would hide the row it points at
  if (!ui.nav && ui.sheets.length) resetSheets(null);
  state.guided = true;
  save();
  dropFloorHint();
  ui.guide = { i: 0, from: from ?? document.activeElement };
  renderGuide({ focus: true });
}
function endGuide() {
  if (!ui.guide) return;
  const back = ui.guide.from;
  const card = $("#guide");
  const hadFocus = card.contains(document.activeElement); // a keyboard is in the card: give it back where it was
  ui.guide = null;
  card.hidden = true;
  $("#guide-ring").hidden = true;
  if (hadFocus) {
    const to = back && back.isConnected && back !== document.body && elBox(back) ? back : $('[data-act="search-open"]');
    to?.focus({ preventScroll: true });
  }
  floorHint();
}
function guideStep(d) {
  if (!ui.guide) return;
  const i = ui.guide.i + d;
  if (i < 0) return;
  if (i >= GUIDE.length) { endGuide(); return; }
  ui.guide.i = i;
  renderGuide({ focus: true });
}
function renderGuide({ focus = false } = {}) {
  const g = ui.guide;
  const card = $("#guide");
  if (!g) return;
  const step = GUIDE[g.i];
  const last = g.i === GUIDE.length - 1;
  // the last card: what walking into a building looks like, for anyone not standing at one
  const db = last ? demoBuilding() : null;
  const demo = db && placeOfIn(db) ? `<p class="g-demo"><button type="button" class="btn" data-act="demo" data-b="${h(db)}">${ic("walk", "sm")} ${h(t("demoGuide", { name: nameOf(placeOfIn(db)) }))}</button></p>` : "";
  card.innerHTML = `<p class="g-count" id="g-count">${h(t("guideStep", { i: g.i + 1, n: GUIDE.length }))}<span class="g-title"> · ${h(t("guideTitle"))}</span></p>
    <p class="g-text" id="g-text">${h(t(step.k))}</p>${demo}
    <div class="g-acts"><button type="button" class="linkbtn g-skip" data-act="guide-skip">${h(t("guideSkip"))}</button><span class="grow"></span>${g.i ? `<button type="button" class="btn quiet" data-act="guide-back">${h(t("guideBack"))}</button>` : ""}<button type="button" class="btn primary" data-act="guide-next">${h(t(last ? "guideDone" : "guideNext"))}</button></div>
    <span class="g-arrow" aria-hidden="true"></span>`;
  card.setAttribute("aria-label", t("guideTitle"));
  card.hidden = false;
  placeGuide();
  if (focus) card.focus({ preventScroll: true });
}
/** Put the card beside its control: below or above it, else to one side, always wholly on the screen and never over it. */
function placeGuide() {
  const g = ui.guide;
  if (!g) return;
  const card = $("#guide");
  const ring = $("#guide-ring");
  const step = GUIDE[g.i];
  const T = step.at();
  const W = window.innerWidth;
  const H = window.innerHeight;
  const m = 10;
  const gap = 14;
  const w = card.offsetWidth;
  const hh = card.offsetHeight;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let pos = null;
  if (T) {
    const cx = (T.left + T.right) / 2;
    const cy = (T.top + T.bottom) / 2;
    const left = clamp(cx - w / 2, m, W - m - w);
    const mid = clamp(cy - hh / 2, m, H - m - hh);
    const below = T.bottom + gap + hh <= H - m ? { side: "below", top: T.bottom + gap, left } : null;
    const above = T.top - gap - hh >= m ? { side: "above", top: T.top - gap - hh, left } : null;
    const side = T.left - gap - w >= m ? { side: "left", top: mid, left: T.left - gap - w } : T.right + gap + w <= W - m ? { side: "right", top: mid, left: T.right + gap } : null;
    pos = (cy < H / 2 ? [below, above, side] : [above, below, side]).find(Boolean) ?? null;
    if (pos) {
      const ax = pos.side === "below" || pos.side === "above" ? clamp(cx - pos.left, 18, w - 18) : null;
      const ay = pos.side === "left" || pos.side === "right" ? clamp(cy - pos.top, 18, hh - 18) : null;
      card.style.setProperty("--ax", `${ax ?? 0}px`);
      card.style.setProperty("--ay", `${ay ?? 0}px`);
    }
    const pad = 5;
    Object.assign(ring.style, { left: `${T.left - pad}px`, top: `${T.top - pad}px`, width: `${T.right - T.left + pad * 2}px`, height: `${T.bottom - T.top + pad * 2}px`, borderRadius: step.round || step.spot ? "50%" : "18px" });
    ring.hidden = false;
  } else ring.hidden = true;
  // nothing to point at (it is hidden just now): the card sits low in the middle and says its piece anyway
  if (!pos) pos = { side: "none", top: H - hh - m - 80, left: (W - w) / 2 };
  card.dataset.side = pos.side;
  card.style.left = `${Math.round(pos.left)}px`;
  card.style.top = `${Math.round(pos.top)}px`;
}

/**
 * A walk past what is worth seeing nearby: for a visitor, a family on convocation day, a new student with an hour.
 * The stops are landmarks from the open map, nearest first, each next one the closest to the last. It is this
 * page's own ordering and says so; it is not the university's tour.
 */
function exploreStops() {
  const start = origin()?.at ?? lib.centre;
  const pool = lib.list().filter((p) => (p.kind === "mark" && ["statue", "sculpture", "memorial", "garden", "square", "monument", "installation"].includes(p.mark)) || p.kind === "spot" || (p.kind === "building" && p.cats.includes("library") && p.codes.length))
    .filter((p) => dist(start, p.pin ?? p.at) < 650);
  const stops = [];
  let at = start;
  let metres = 0;
  while (stops.length < 6 && pool.length) {
    pool.sort((a, b) => dist(at, a.pin ?? a.at) - dist(at, b.pin ?? b.at));
    const next = pool.shift();
    if (stops.some((x) => dist(x.pin ?? x.at, next.pin ?? next.at) < 45)) continue; // two plaques on one wall are one stop
    const r = graph.route(at, next.at);
    metres += r.ok ? r.metres : Math.round(dist(at, next.at) * 1.3);
    stops.push(next);
    at = next.at;
  }
  return { stops, metres };
}
function exploreSheet() {
  const { stops, metres } = exploreStops();
  const rows = stops.map((p, i) => `<button type="button" class="row" data-act="open" data-id="${h(p.id)}"><span class="ico num" aria-hidden="true">${i + 1}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h(subOf(p))}</span></span></button>`).join("");
  return `<div class="sh-head"><h2>${h(t("exploreTitle"))}</h2>${closeBtn()}</div>
    <div class="sh-body">${stops.length ? `<p class="line">${h(t("exploreLoop", { min: minutes(metres, state.pace), m: metres }))}</p>${rows}` : `<p class="line">${h(t("resNone"))}</p>`}<p class="line quiet">${h(t("exploreNote"))}</p></div>
    ${stops.length ? `<div class="sh-foot"><span class="grow"></span><button type="button" class="btn primary" data-act="tour-start">${ic("start", "sm")} ${h(t("exploreStart"))}</button></div>` : ""}`;
}

/**
 * What is on. The page has no events of its own: the university's pages do, and none of them publishes a feed
 * that says which building an event is in. So this is a short list of where the university lists them.
 */
function eventsSheet() {
  const rows = (campus.events ?? []).map((e) => `<a class="row" href="${h(e.url)}" target="_blank" rel="noopener noreferrer"><span class="ico" aria-hidden="true">${ic("calendar")}</span><span class="t"><b>${h(say(e.names))}</b><span>${h(new URL(e.url).hostname.replace(/^www\./, ""))}</span></span><span class="d">${ic("ext", "sm")}</span></a>`).join("");
  return `<div class="sh-head"><h2>${h(t("eventsTitle"))}</h2>${closeBtn()}</div>
    <div class="sh-body">${rows}<p class="line quiet">${h(t("eventsNote"))}</p></div>`;
}

function campusSheet({ to }) {
  return `<div class="sh-head"><h2>${h(t("campusTitle"))}</h2></div><div class="sh-body"><p class="line">${h(t("campusHere", { name: say(CAMPUSES[to].names) }))}</p></div>
    <div class="sh-foot"><button type="button" class="btn quiet" data-act="sheet-close">${h(t("campusStay"))}</button><span class="grow"></span><button type="button" class="btn primary" data-act="campus" data-v="${h(to)}">${h(t("campusSwitch"))}</button></div>`;
}

// ---------- today's classes: where each one is, and whether there is time to walk between them ----------
// Kept on this phone only (in the page's saved settings, one list a campus). Nothing about a class is sent anywhere.

const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** The room chosen for the class being added: a room on an inside map, a timetable room, or a building. */
function setClassRoom({ id, inner = null, code = null, num = null }) {
  const p = lib.get(id);
  if (!p) return;
  let room = inner;
  // "BA 1160" typed, and the building has an inside map with that room on it: the room itself
  if (!room && code && num && inOf(p)) {
    const hit = indoor.findRoom(inOf(p), `${code} ${num}`);
    if (hit && placeOfIn(hit.building)) room = { b: hit.building, level: hit.level, id: hit.room.id };
  }
  const r = room ? inRoom(room) : null;
  const label = r ? roomTitle(room.b, r) : code && num ? `${code} ${num}` : nameOf(p);
  ui.classDraft = { ...(ui.classDraft ?? {}), note: null, room: { id: p.id, inner: r ? room : null, code: r ? null : code, num: r ? null : num, label } };
  if (cur()?.type !== "classes") openClasses();
  else renderSheet();
  setTimeout(() => $('#sheet [data-act="cls-room"]')?.focus({ preventScroll: true }), 0);
}
function openClasses() {
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  setSheets([...ui.sheets.filter((x) => !["classes", "lang"].includes(x.type)), { type: "classes" }]);
  signal("use:classes", { every: true });
}
/** Where a class is, in words: the room, its building, its floor, and whether the inside map has it. */
function classWhere(c) {
  const p = lib.get(c.place);
  const r = c.inner ? inRoom(c.inner) : null;
  const room = r ? roomTitle(c.inner.b, r) : c.code && c.room ? `${c.code} ${c.room}` : "";
  const f = r ? null : c.room ? floorOf(c.room) : null;
  const floor = r ? t("inFloorTag", { n: levelLabel(c.inner.b, r.level) }) : f === "B" ? t("clsFloorRuleB") : f !== null ? t("clsFloorRule", { n: f }) : "";
  const inside = r ? t("clsOnInside") : inOf(p) && room ? t("clsNotOnInside") : "";
  return { p, room, floor, inside };
}
/** Minutes on foot from one class to the next: out of the first room, across, and in to the second; null when there is no way on the map. */
function classWalk(a, b) {
  const pa = lib.get(a.place);
  const pb = lib.get(b.place);
  if (!pa || !pb) return null;
  const ra = a.inner && inRoom(a.inner) ? a.inner : null;
  const rb = b.inner && inRoom(b.inner) ? b.inner : null;
  if (ra && rb && ra.b === rb.b) {
    const r = indoor.routeInside(ra.b, { from: inRoom(ra), to: inRoom(rb), avoidStairs: Boolean(state.noSteps) });
    return r.segments?.length ? minutes(r.metres, state.pace) : null;
  }
  if (pa.id === pb.id) return minutes(0, state.pace); // one building, rooms not on a map: a minute, said as "same building"
  let from = { at: pa.at };
  let inM = 0;
  if (ra) { const L = leaveFrom(ra, { toward: pb.at }); from = { at: L.entAt }; inM += L.inside.metres ?? 0; }
  if (rb) { const j = journeyTo(rb, from); return j.walk ? minutes(j.metres + inM, state.pace) : null; }
  const w = walkTo(pb, from);
  return w?.ok ? minutes(w.metres + inM, state.pace) : null;
}
function classesSheet() {
  const d = ui.classDraft ?? {};
  const day = planDay(state.classes, classWalk);
  const rows = day.rows.map(({ cls, next }, i) => {
    const w = classWhere(cls);
    const sub = [w.room, nameOf(w.p)].filter(Boolean).join(" · ");
    const third = [w.floor, w.inside].filter(Boolean).join(" · ");
    let between = "";
    if (next) {
      const same = cls.place === day.rows[i + 1].cls.place;
      const walk = next.walk === null ? t("clsWalkUnknown") : t(same && next.walk <= 1 ? "clsSame" : "clsWalk", { n: next.walk });
      const gap = t(next.from === "end" ? "clsGapEnd" : "clsGapStart", { n: Math.max(0, next.gap) });
      between = `<p class="cls-walk">${ic("walk", "sm")} ${h(walk)} · ${h(gap)}</p>${next.short ? `<div class="warn cls-short" role="note">${ic("alert", "sm")} ${h(t(next.from === "end" ? "clsShortEnd" : "clsShortStart", { walk: next.walk, gap: Math.max(0, next.gap) }))}</div>` : ""}`;
    }
    return `<div class="cls"><button type="button" class="row cls-row" data-act="cls-go" data-k="${h(cls.id)}" aria-label="${h(t("clsGoLabel", { name: cls.name, where: sub, time: cls.start }))}"><span class="cls-time">${h(cls.start)}${cls.end ? `<small>${h(cls.end)}</small>` : ""}</span><span class="t"><b>${h(cls.name)}</b><span>${h(sub)}</span>${third ? `<span>${h(third)}</span>` : ""}</span><span class="d" aria-hidden="true">${ic("directions")}</span></button>${roundBtn("cls-del", "trash", t("clsDel", { name: cls.name }), `data-k="${h(cls.id)}"`)}</div>${between}`;
  }).join("");
  const old = state.classesDay && state.classesDay !== todayKey() && state.classes.length ? `<p class="line quiet">${h(t("clsOld", { day: state.classesDay }))}</p>` : "";
  const list = state.classes.length ? `${old}<div class="cls-list">${rows}</div><p class="line quiet">${h(t("clsTapNote"))}</p><p class="line"><button type="button" class="linkbtn" data-act="cls-clear">${h(t("clsClear"))}</button></p>` : `<p class="line quiet">${h(t("clsNone"))}</p>`;
  const full = state.classes.length >= MAX_CLASSES;
  const form = full ? `<p class="line quiet">${h(t("clsFull", { n: MAX_CLASSES }))}</p>` : `<form class="clsform" id="clsform" autocomplete="off">
      <h3 class="sec">${h(t("clsAdd"))}</h3>
      <label>${h(t("clsName"))}<input type="text" name="name" maxlength="${CLASS_NAME_MAX}" value="${h(d.name ?? "")}" placeholder="${h(t("clsNamePh"))}"></label>
      <div class="fld"><span class="flab" id="cls-room-l">${h(t("clsRoom"))}</span><button type="button" class="btn cls-room${d.room ? " has" : ""}" data-act="cls-room" aria-describedby="cls-room-l">${ic(d.room ? "door" : "search", "sm")} <span>${h(d.room ? d.room.label : t("clsRoomPick"))}</span></button>${d.room ? `<span class="quiet">${h(nameOf(lib.get(d.room.id)))}</span>` : ""}</div>
      <div class="two"><label>${h(t("clsStart"))}<input type="time" name="start" value="${h(d.start ?? "")}"></label><label>${h(t("clsEnd"))}<input type="time" name="end" value="${h(d.end ?? "")}"></label></div>
      ${d.note ? `<p class="line lost-note" role="status">${h(d.note)}</p>` : ""}
      <button type="submit" class="btn primary">${ic("check", "sm")} ${h(t("clsAddBtn"))}</button>
    </form>`;
  return `<div class="sh-head"><span class="ico blue" aria-hidden="true">${ic("calendar")}</span><h2>${h(t("clsTitle"))}<span class="sub">${h(t("clsSub"))}</span></h2>${closeBtn()}</div>
    <div class="sh-body">${list}${form}</div>`;
}

const FIXED = { umark: "fit", lang: "big", explore: "big", origin: "tall", campus: "fit", events: "tall", arrived: "fit", dropped: "fit", classes: "big", recintro: "fit", rec: "fit", wayform: "big", wayerr: "fit" };
const SHEETS = { results: resultsSheet, place: placeSheet, dir: dirSheet, nav: navSheet, arrived: arrivedSheet, dropped: droppedSheet, origin: originSheet, lang: langSheet, explore: exploreSheet, events: eventsSheet, campus: campusSheet, lost: lostSheet, classes: classesSheet,
  way: waySheet, sit: sitSheet, safety: safetySheet, umark: umarkSheet, recintro: recIntroSheet, rec: recSheet, wayform: wayFormSheet, wayerr: wayErrSheet };
function renderSheet() {
  const el = $("#sheet");
  const s = cur();
  document.body.classList.toggle("lost-open", s?.type === "lost");
  if (!s) { el.hidden = true; for (const a of ["data-type", "data-stop", "data-room", "data-phase"]) el.removeAttribute(a); $("#cross").hidden = true; ui.coverH = 0; lift(); return; }
  // keep the keyboard where it was when the same control is drawn again
  const a = document.activeElement;
  const again = a && el.contains(a) && a.dataset?.act ? `[data-act="${a.dataset.act}"]${a.dataset.k ? `[data-k="${a.dataset.k}"]` : ""}${a.dataset.v ? `[data-v="${a.dataset.v}"]` : ""}` : null;
  // the same sheet drawn again (stars or notes arriving): what was typed into its forms, and which folded parts were open, stay
  const same = renderSheet.last === s;
  const formKey = (f) => `${f.className}|${f.dataset.id ?? ""}`;
  const typed = same ? [...el.querySelectorAll("form [name]")].filter((f) => f.value).map((f) => [formKey(f.form), f.name, f.value]) : [];
  const unfolded = same ? [...el.querySelectorAll("details[open]")].map((x) => x.className) : [];
  const typing = same && a && el.contains(a) && a.form && a.name ? [formKey(a.form), a.name] : null;
  renderSheet.last = s;
  el.hidden = false;
  el.dataset.type = s.type;
  if (s.type === "place" && s.inner) el.dataset.room = s.inner.id; else el.removeAttribute("data-room");
  if (s.type === "nav" && (ui.nav?.inner || ui.nav?.pre || ui.nav?.way)) el.dataset.phase = ui.nav.phase; else el.removeAttribute("data-phase");
  el.className = DRAG.has(s.type) ? "drag" : s.type === "nav" ? (s.steps ? "tall nav" : "fit nav") : FIXED[s.type] ?? "";
  el.innerHTML = SHEETS[s.type](s);
  el.setAttribute("aria-label", el.querySelector("h2")?.textContent ?? t(s.type === "nav" ? "navBtn" : "close"));
  if (DRAG.has(s.type)) applyStop();
  else { el.style.height = ""; el.removeAttribute("data-stop"); }
  $("#cross").hidden = s.type !== "origin";
  if (typed.length || unfolded.length || typing) {
    const formOf = (key) => [...el.querySelectorAll("form")].find((f) => formKey(f) === key);
    for (const [key, name, value] of typed) { const f = formOf(key)?.elements[name]; if (f && !f.value) f.value = value; }
    for (const c of unfolded) el.querySelector(`details[class="${c}"]`)?.setAttribute("open", "");
    if (typing) formOf(typing[0])?.elements[typing[1]]?.focus({ preventScroll: true });
  }
  if (again) el.querySelector(again)?.focus({ preventScroll: true });
  lift();
}

// ---------- the three stops, and dragging between them ----------

function stopHeights() {
  const el = $("#sheet");
  const H = window.innerHeight;
  const pad = parseFloat(getComputedStyle(el).paddingBottom) || 0;
  // a block pinned to the bottom of a sheet (the safety numbers on "I'm lost") is part of its smallest size
  const pin = el.querySelector(".sh-foot.pin")?.offsetHeight ?? 0;
  const peek = Math.min(Math.round(H * 0.6), Math.ceil((el.querySelector(".sh-top")?.offsetHeight ?? 200) + pin + pad));
  const full = H;
  const half = Math.min(full, Math.max(peek + 140, Math.round(H * 0.55)));
  return { peek, half, full };
}
function applyStop() {
  const el = $("#sheet");
  const s = cur();
  if (!s || !DRAG.has(s.type)) return;
  ui.coverH = stopHeights()[s.stop];
  el.style.height = `${ui.coverH}px`;
  el.dataset.stop = s.stop;
  el.querySelector(".grip")?.setAttribute("aria-label", t("sheetSize", { stop: t(`stop_${s.stop}`) }));
  if (s.type === "dir") {
    const b = el.querySelector('[data-act="steps"]');
    if (b) { b.setAttribute("aria-expanded", String(s.stop === "full")); b.lastChild.textContent = t(s.stop === "full" ? "stepsHide" : "stepsBtn"); }
  }
  lift();
}
function setStop(stop) {
  const s = cur();
  if (!s || !DRAG.has(s.type)) return;
  s.stop = stop;
  applyStop();
  if (s.type === "place" && stop !== "full") { const p = lib.get(s.id); const r = inRoom(s.inner); keepVisible(r ? fromIn(r.at) : p.pin ?? p.at); }
  schedSync();
}

const sheetEl = $("#sheet");
let drag = null;
sheetEl.addEventListener("pointerdown", (e) => {
  const s = cur();
  if (!s || !DRAG.has(s.type) || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
  if (!e.target.closest(".grip, .sh-drag")) return;
  drag = { id: e.pointerId, y0: e.clientY, h0: sheetEl.offsetHeight, from: s.stop, moved: false, pts: [[e.timeStamp, e.clientY]] };
});
sheetEl.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dy = e.clientY - drag.y0;
  if (!drag.moved) {
    if (Math.abs(dy) < 6) return;
    drag.moved = true;
    try { sheetEl.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    sheetEl.classList.add("dragging");
  }
  const hgt = Math.max(40, Math.min(window.innerHeight, drag.h0 - dy));
  sheetEl.style.height = `${hgt}px`;
  drag.pts.push([e.timeStamp, e.clientY]);
  if (drag.pts.length > 8) drag.pts.shift();
  lift(hgt);
  e.preventDefault();
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  sheetEl.classList.remove("dragging");
  if (!d.moved) return; // a tap: the click that follows does what it does
  ui.dragged = Date.now();
  const hs = stopHeights();
  const hgt = sheetEl.offsetHeight;
  const recent = d.pts.filter(([ts]) => e.timeStamp - ts < 140);
  const [t0, y0] = recent[0] ?? d.pts[0];
  const v = (e.clientY - y0) / Math.max(1, e.timeStamp - t0); // pixels a millisecond, down is positive
  let target;
  if (Math.abs(v) > 0.45) {
    // a flick: one stop in its direction, and down from the smallest closes the sheet
    const i = RANK[d.from] + (v < 0 ? 1 : -1);
    target = i < 0 ? "close" : STOPS[Math.min(2, i)];
  } else if (hgt < hs.peek * 0.6) target = "close";
  else target = STOPS.reduce((best, k) => (Math.abs(hs[k] - hgt) < Math.abs(hs[best] - hgt) ? k : best), "peek");
  if (target === "close") popSheet();
  else setStop(target);
}
sheetEl.addEventListener("pointerup", endDrag);
sheetEl.addEventListener("pointercancel", endDrag);
window.addEventListener("resize", () => { applyStop(); lift(); });

/** The round buttons ride on top of whatever covers the bottom of the screen, and step aside when it covers most of it. */
function lift(height = sheetCover()) {
  document.body.style.setProperty("--lift", `${height}px`);
  document.body.classList.toggle("lifted", height > 0);
  document.body.classList.toggle("covered", height > window.innerHeight * 0.6);
  placeFloors(height);
}

// ---------- what the map shows under the sheet ----------

function drawOverlays() {
  layers.hi.clearLayers();
  layers.pins.clearLayers();
  layers.route.clearLayers();
  const s = ui.sheets.findLast((x) => ["place", "results", "dir", "nav", "dropped", "lost", "way", "sit", "rec", "safety", "umark"].includes(x.type));
  drawRec();
  drawUniMarks();
  if (!s) { syncIndoor(); return; }
  if (s.type === "safety") { syncIndoor(); return; } // the marks are the picture
  if (s.type === "umark") {
    // the door the small card is about
    const at = s.what === "entrance" ? s.e.at : exits.emergency(lib.get(s.id)).find((d) => d.key === s.key)?.at;
    if (s.what !== "entrance") markPlace(lib.get(s.id), { pin: false });
    if (at) Lf.marker(ll(at), { icon: Lf.divIcon({ className: "", html: `<div class="door-n on${s.what === "entrance" ? "" : " em"}">${ic(s.what === "entrance" ? "door" : "emexit")}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), interactive: false, keyboard: false, zIndexOffset: 300 }).addTo(layers.pins);
    syncIndoor();
    return;
  }
  if ((s.type === "nav" && ui.nav?.way) || s.type === "way") {
    // a route: its whole line, and it stays drawn while it is walked, also off it
    drawWay(s.type === "way" ? s.w : ui.nav.way);
    syncIndoor();
    return;
  }
  if (s.type === "sit") { drawSit(s); syncIndoor(); return; }
  if (s.type === "rec") { syncIndoor(); return; }
  if (s.type === "lost") {
    // the building the person is in, its doors numbered as the list numbers them, and where they said they are
    const p = s.here ? lib.get(s.here.id) : null;
    if (p) {
      markPlace(p, { pin: false });
      const at = lostAt(s);
      exits.of(p, { from: at }).doors.forEach((d, i) => {
        Lf.marker(ll(d.at), { icon: Lf.divIcon({ className: "", html: `<div class="door-n${d.key === ui.doorShown ? " on" : ""}${d.mapped ? "" : " side"}">${i + 1}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), title: cap(doorTitle(d)), alt: cap(doorTitle(d)), interactive: false, keyboard: false, zIndexOffset: 300 }).addTo(layers.pins);
      });
      if (at && s.here.how !== "gps" && !(s.here.inner && inRoom(s.here.inner))) Lf.marker(ll(at), { icon: pinIcon("from"), interactive: false, keyboard: false, title: t("lostYou") }).addTo(layers.pins); // a room read: the walk-in view's own mark
    }
    syncIndoor();
    return;
  }
  if (s.type === "place" && s.inner && inRoom(s.inner)) {
    // a room: its building's outline, the walk to the door it is best entered by, and the floor drawn by the indoor view
    const p = lib.get(s.id);
    markPlace(p, { pin: false });
    const from = origin();
    const j = journeyTo(s.inner, from);
    if (j.walk?.ok && j.walk.metres) drawRoute(j.walk, from, { preview: true });
  } else if (s.type === "place") {
    const p = lib.get(s.id);
    markPlace(p);
    const from = origin();
    const w = walkTo(p, from);
    if (w?.ok && w.metres) drawRoute(w, from, { preview: true });
  } else if (s.type === "results") {
    const room = s.found.room ?? null;
    for (const r of resultRows(s)) {
      Lf.marker(ll(r.place.pin ?? r.place.at), { icon: dotIcon(r.place), title: nameOf(r.place), alt: nameOf(r.place), keyboard: true, riseOnHover: true })
        .on("click", () => openPlace(r.place.id, { room, push: true })).addTo(layers.pins);
    }
  } else if (s.type === "dropped") {
    Lf.marker(ll(s.at), { icon: pinIcon(""), interactive: false }).addTo(layers.pins);
  } else if (ui.dir) {
    const d = ui.dir;
    if (d.toEnd?.place) markPlace(d.toEnd.place, { pin: !d.toEnd.inner && !d.toEnd.door });
    if (d.toEnd?.door) Lf.marker(ll(d.toEnd.at), { icon: pinIcon(""), interactive: false }).addTo(layers.pins);
    else if (d.toEnd) Lf.marker(ll(d.toEnd.at), { icon: pinIcon(""), interactive: false }).addTo(layers.pins);
    if (s.type === "nav" && ui.nav) { if (!ui.nav.walk.none) drawRoute(ui.nav.walk, null); }
    else if (d.walk?.ok && !d.walk.none) drawRoute(d.walk, d.leave ? { at: d.leave.entAt } : d.fromEnd);
  }
  syncIndoor();
}
function fitPlace(s) {
  const p = lib.get(s.id);
  if (s.inner && inRoom(s.inner)) { const w = ui.inCtx; fitRoom(inRoom(s.inner), w?.room?.id === s.inner.id ? w.result : null); return; }
  if (inOf(p)) { const c = view?.current(); fitFloor(inOf(p), c?.building === inOf(p) ? c.level : entLevel(inOf(p))); return; }
  const w = walkTo(p);
  if (w?.ok && w.metres) fitTo([...w.pts, p.pin ?? p.at]);
  else reveal(p.pin ?? p.at);
}
function fitDir() {
  const d = ui.dir;
  if (!d) return;
  // a walk that starts or stays inside: the way inside is part of what has to be seen
  const inPts = [...(d.leave?.inside.segments ?? []), ...(d.journey?.same ? d.journey.inside.segments ?? [] : [])].flatMap((g) => g.pts.map(fromIn));
  if (inPts.length) { fitTo([...inPts, ...(d.walk?.ok && !d.walk.none ? d.walk.pts : [])], { maxZoom: 20 }); return; }
  const room = d.toEnd?.inner ? inRoom(d.toEnd.inner) : null;
  if (d.walk?.ok && room) fitTo([...d.walk.pts, ...room.pts.map(fromIn)], { maxZoom: 19 });
  else if (d.walk?.ok) fitTo([...d.walk.pts, d.toEnd.place?.pin ?? d.toEnd.at]);
  else if (d.toEnd) reveal(d.toEnd.place?.pin ?? d.toEnd.at);
}

function openPlace(id, { room = null, fromChat = false, push = false } = {}) {
  const p = lib.get(id);
  if (!p) return;
  const s = { type: "place", id, room, stop: "peek", base: "peek", fromChat };
  remember({ id });
  if (push) pushSheet(s); else resetSheets(s);
  fitPlace(s);
  signal(`open:${id}`, { every: true });
  const showing = () => cur() === s;
  const sid = startId(origin());
  loadCrowd(sid, id).then((changed) => { if (changed && showing()) renderSheet(); });
  Promise.all([loadReports(), loadWayReports(id), loadHints(id), isFood(p) ? loadStars([id]) : null, p.kind === "building" || isStudy(p) ? loadStudy([id]) : null]).then(() => { if (showing() && !drag) renderSheet(); });
}

/** Tapping Directions: the directions step, from the phone's location when the phone will say where it is. */
function openDirections(to, { from = null, ask = true } = {}) {
  const d = { type: "dir", to, from, stop: "peek", base: "peek" };
  if (ask && !from && !ui.me && navigator.geolocation && !["denied", "outside"].includes(ui.loc)) { d.from = { me: true }; locate({ quiet: true }); }
  setSheets([...ui.sheets.filter((s) => !["dir", "nav", "dropped", "origin", "arrived"].includes(s.type)), d]);
  fitDir();
}

// ---------- walking ----------

function renderNavTop() {
  const nav = ui.nav;
  const el = $("#navtop");
  if (!nav) { el.hidden = true; placeFloors(); return; }
  el.hidden = false;
  if (inPart(nav)) {
    const n = inPart(nav);
    const ctx = { b: n.b, room: n.room, from: n.from ?? null };
    const s = n.steps[n.idx];
    const next = n.steps[n.idx + 1];
    const icon = s?.key === "take" ? (s.values.kind === "elevator" ? "lift" : "stairs") : "door";
    const count = `<div class="nt-n">${h(t("inStepOf", { i: n.idx + 1, n: n.steps.length }))}</div>`;
    el.innerHTML = s ? `${demoLine()}${wayOffLine()}<div class="nt-row"><div class="nt-ico" aria-hidden="true">${ic(icon)}</div><div class="nt-tx">${count}${ntStep(inStepText(s, ctx, true), next ? inStepText(next, ctx, true) : null)}</div></div>` : "";
  } else {
    const s = nav.steps[nav.idx];
    const next = nav.steps[nav.idx + 1];
    el.innerHTML = s ? `${demoLine()}${wayOffLine()}<div class="nt-row"><div class="nt-ico" aria-hidden="true">${ic(s.turn === "arrive" ? (nav.inner || wayDoorNext(nav) ? "door" : "pin") : "start")}</div><div class="nt-tx">${ntStep(stepBits(s, nav), next ? stepBits(next, nav) : null)}</div></div>` : "";
  }
  placeFloors();
}
/** One step in the bar, as a phone map shows it: the short first clause large with its distance beside it, what is passed
 * on a smaller line under it, and the next step's first clause. */
function ntStep(b, next) {
  return `<div class="big nt-big"><span class="nt-head">${h(b.head)}</span>${b.dist ? `<span class="nt-dist">${h(b.dist)}</span>` : ""}</div>${b.rest ? `<div class="nt-rest">${h(b.rest)}</div>` : ""}${next ? `<div class="sm">${h(next.head)}</div>` : ""}`;
}
/** At the door: the walk goes on inside, on the floor the door is on. */
function goInside() {
  const nav = ui.nav;
  if (!nav?.inner || nav.phase === "in") return;
  nav.phase = "in";
  nav.inner.idx = 0;
  nav.left = 0;
  if (nav.inner.entId && !ui.demo) rememberWayIn(nav.inner.place.id, nav.inner.entId, nav.inner.entAt); // a demonstration was never at the door
  ui.askedArrived = true;
  ui.inOut = null; // walked in: the inside, whatever was chosen before
  ui.follow = true; // the walk-in view: the camera on the walker, until the person moves the map
  ui.walkKey = null;
  $("#recentre").hidden = true;
  renderNavTop();
  renderSheet();
  drawOverlays();
  const st = nav.inner.steps[0];
  if (st) speak(inStepText(st, { b: nav.inner.b, room: nav.inner.room }));
}
/** Out of the building the walk started in: the walk goes on outdoors, where the phone can follow it again. */
function goOutside() {
  const nav = ui.nav;
  if (!nav?.pre || nav.phase !== "pre") return;
  nav.phase = "out";
  nav.idx = 0;
  ui.askedArrived = false;
  ui.follow = true;
  ui.inOut = null; // walked out: the outside
  renderNavTop();
  renderSheet();
  drawOverlays();
  if (ui.me) map.setView(ll(ui.me), Math.max(map.getZoom(), NAV_ZOOM), { animate: false });
  else fitTo(nav.walk.pts);
  if (nav.steps[0]) speak(stepText(nav.steps[0], nav));
}
/** Next, or "I'm on floor 3": one step on inside. */
function stepInside() {
  const n = inPart(ui.nav);
  if (!n) return;
  n.idx = Math.min(n.steps.length - 1, n.idx + 1);
  if (ui.nav.way) wayMarks();
  renderNavTop();
  renderSheet();
  syncIndoor();
  const st = n.steps[n.idx];
  if (st) speak(inStepText(st, { b: n.b, room: n.room, from: n.from ?? null }));
}

/**
 * A floor button during a walk inside says "I'm on this floor": the walk moves on to its first step there, the same as
 * "I'm on floor 3" on the sheet. A floor the way does not pass is only looked at.
 */
function tapFloor(b, level) {
  const P = inPart(ui.nav);
  if (!P || P.b !== b) return;
  if (String(P.steps[P.idx]?.level ?? P.entLevel) === String(level)) return;
  const j = P.steps.findIndex((x, i) => i > P.idx && x.level != null && String(x.level) === String(level));
  if (j < 0) return;
  const was = P.idx;
  P.idx = j;
  if (ui.nav.way) wayMarks();
  ui.follow = true;
  $("#recentre").hidden = true;
  renderNavTop();
  renderSheet();
  syncIndoor();
  const st = P.steps[j];
  if (st) speak(inStepText(st, { b: P.b, room: P.room, from: P.from ?? null }));
  // a recorded way cannot step back; any other walk can
  ui.floorUndo = ui.nav.way ? null : { P, idx: was };
  toast(t("inFloorSaid", { n: levelLabel(b, level) }), ui.floorUndo ? { act: "floor-undo", label: t("inFloorUndo") } : null);
}

function startNav() {
  const d = ui.dir;
  if (!d) return;
  planDir(d);
  if (!d.toEnd) return;
  if (!d.fromEnd) { openSearch("from"); return; }
  const w = d.walk;
  if (!w?.ok) { toast(t("routeNone")); return; }
  const J = d.journey?.walk ? d.journey : null;
  const L = d.leave;
  const { T } = dirTotal(d);
  ui.nav = { to: d.toEnd.id, toSpec: d.to, toLabel: d.toEnd.label, toHost: d.toEnd.place?.host ?? d.toEnd.id, fromId: startId(d.fromEnd), fromLabel: d.fromEnd.label, walk: w, steps: d.steps, idx: 0, left: w.metres, t0: nowS(), gps: 0, lastFix: null,
    total: { metres: T.metres, lo: T.lo, hi: T.hi }, phase: L ? "pre" : J?.same ? "in" : "out",
    // from a room: the first part of the walk, inside, from the room to the door the walk goes out by
    pre: L ? { b: L.b, room: L.room, from: L.room, result: L.inside, steps: L.steps, idx: 0, entLevel: L.room.level } : null,
    // to a room: the last part of the walk, inside, from the door the outdoor part ends at (or, in one building, from the room)
    inner: J ? { b: J.b, room: J.room, from: J.from ?? null, result: J.inside, steps: J.steps, idx: 0, entLevel: J.inside.segments?.[0]?.level ?? J.ent?.level ?? J.from?.level ?? J.room.level, entAt: J.entAt ?? null, entId: J.ent?.id ?? null, place: d.toEnd.place, spec: d.toEnd.inner } : null };
  clearInterval(ui.timer);
  ui.timer = setInterval(() => { if (ui.nav && cur()?.type === "nav") renderSheet(); }, 20000);
  ui.strayed = 0;
  ui.near = 0;
  ui.askedArrived = false;
  ui.follow = true;
  $("#recentre").hidden = true;
  document.body.classList.add("navving");
  setSheets([...ui.sheets.filter((s) => s.type !== "nav"), { type: "nav", steps: false }]);
  const P = inPart(ui.nav);
  if (P) { ui.inOut = null; ui.walkKey = null; syncIndoor(); } // inside: the walk-in view puts the camera on the walker
  else if (ui.me) map.setView(ll(ui.me), Math.max(map.getZoom(), NAV_ZOOM), { animate: false });
  else fitTo(w.pts);
  if (d.toEnd.id && !ui.demo) signal(`way:${d.toEnd.id.slice(0, 24)}`, { every: true });
  if (P?.steps[0]) speak(inStepText(P.steps[0], { b: P.b, room: P.room, from: P.from ?? null }));
  else if (ui.nav.steps[0]) speak(stepText(ui.nav.steps[0], ui.nav));
}
/** Left the route: draw a new one from here, but it is still the same walk. The clock, the distance walked and where it began carry over. */
function reroute() {
  const nav = ui.nav;
  const to = nav.inner ? { at: nav.inner.entAt } : endOf(nav.toSpec); // to a room: back to the same door
  const w = walkTo(to, { at: ui.me, id: null });
  if (!w?.ok) return;
  nav.trail = [...(nav.trail ?? []), ...walkedOf(nav.walk.pts, ui.me)];
  Object.assign(nav, { walk: w, steps: describeRoute(w.pts, lib, { to: nav.toHost }), idx: 0, left: w.metres, total: totalOf(w, nav.inner?.result.metres ?? 0), strays: (nav.strays ?? 0) + 1 });
  toast(t("offRoute"));
  renderSheet();
  drawOverlays();
  renderNavTop();
  // Counted by destination only ("people lose the way to this building"), never by where the phone was.
  if (nav.to) signal(`where:${nav.to.slice(0, 24)}`, { every: true });
}

function stopNav() {
  clearInterval(ui.timer);
  ui.nav = null;
  ui.follow = true;
  ui.near = 0;
  if (ui.demo) { ui.demo = null; document.body.classList.remove("demo"); }
  document.body.classList.remove("navving");
  $("#navtop").hidden = true;
  $("#recentre").hidden = true;
}

/**
 * The walk is over: write down how long it really took. This is the record the page exists to collect.
 * Kept on the phone always; sent in (start, end, seconds, metres, nothing else) only if the person has said yes,
 * and only when both ends are named places: a position is never sent.
 */
function finishWalk() {
  const nav = ui.nav;
  if (!nav) return;
  if (ui.demo) { endDemo(); return; } // a demonstration is not a walk: nothing is written down or sent
  const seconds = Math.round(nowS() - nav.t0);
  const inM = (nav.inner?.result.metres ?? 0) + (nav.pre?.result.metres ?? 0); // the parts inside are counted as mapped: a phone has no position there
  const metres = (nav.gps > nav.walk.metres * 0.5 ? Math.round(nav.gps) : nav.walk.metres) + inM;
  const to = nav.to;
  let n = null;
  let ask = false;
  if (seconds >= 20) {
    state.walks.push({ from: nav.fromId ?? null, to: to ?? null, s: seconds, m: metres, t: Math.round(nowS()), gps: nav.gps > 0 });
    save();
    n = Math.max(1, Math.round(seconds / 60));
    signal("use:campus_walked", { every: true });
    const sendable = online && nav.fromId && to;
    ask = Boolean(sendable && state.shareWalks === null);
    ui.pendingWalk = ask ? { from: nav.fromId, to, seconds, metres } : null;
    if (sendable && state.shareWalks) sendWalk({ from: nav.fromId, to, seconds, metres });
  }
  ui.lastWalk = walkOfNav(nav, seconds); // only in this page's memory, until the person chooses to leave it for others
  const was = ui.sheets.findLast((x) => x.type === "place" && x.id === to); // the card the walk began from keeps its room
  // a walk outdoors that ends at a building's door: that is the way in, for "the door I came in by"
  const endP = to ? lib.get(to) : null;
  if (endP?.kind === "building" && !nav.inner && !nav.toSpec?.door && nav.phase === "out") {
    const end = nav.walk.pts.at(-1);
    const door = exits.of(endP).doors.filter((x) => x.mapped).map((x) => ({ x, m: dist(x.at, end) })).sort((a, b) => a.m - b.m)[0];
    if (door && door.m < 25) rememberWayIn(endP.id, door.x.key, door.x.at);
  }
  stopNav();
  const inner = was?.inner ?? nav.inner?.spec ?? null;
  setSheets([...(to ? [{ type: "place", id: to, room: was?.room ?? null, ...(inner ? { inner } : {}), stop: "peek", base: "peek" }] : []), { type: "arrived", to, label: nav.toLabel, n, ask, leave: Boolean(ui.lastWalk) }]);
  if (to && !inner) { const p = lib.get(to); reveal(p.pin ?? p.at); }
}
function arrivedDone() {
  const s = cur();
  if (s?.type === "arrived") popSheet();
  if (ui.tour && s && ui.tour.stops[ui.tour.i] === s.to) {
    ui.tour.i += 1;
    const next = lib.get(ui.tour.stops[ui.tour.i] ?? "");
    if (next) { state.origin = { id: s.to }; save(); openPlace(next.id); toast(t("tourNext", { name: nameOf(next) })); return; }
    ui.tour = null;
    signal("explore:done", { every: true });
    toast(t("tourDone"));
  }
}
// ---------- "I just walked in, I want to go to…", and the demonstration of walking in ----------
// Both are the ordinary walk: directions from a door of the building (journeyTo keeps to the door given as `inDoor`),
// started at once and taken inside. The demonstration is that walk with nobody there: it says so the whole time,
// writes no position and no walk, and ends back at the building's card.

/** The door most people come in by: the one the data calls main, else one on the entrance floor. */
function mainEntrance(b) {
  const es = indoor.entrances(b).filter((e) => indoor.level(b, e.level) && !indoor.level(b, e.level).empty);
  return es.find((e) => e.kind === "main") ?? es.find((e) => String(e.level) === String(entLevel(b))) ?? es[0] ?? null;
}
/** The building's doors, named so a person can pick theirs: the main entrance first. */
function doorChoices(p, b) {
  const main = mainEntrance(b);
  const doors = exits.of(p).doors;
  const es = indoor.entrances(b).filter((e) => indoor.level(b, e.level) && !indoor.level(b, e.level).empty).sort((a, c) => (a === main ? -1 : c === main ? 1 : 0));
  const list = es.map((e) => {
    const d = doors.find((x) => x.key === e.id);
    const label = state.lang === "en" && e.name ? e.name : d ? cap(doorTitle(d)) : e.name ?? e.id;
    return { id: e.id, label: String(e.level) === String(entLevel(b)) ? label : `${label} · ${t("inFloorTag", { n: levelLabel(b, e.level) })}` };
  });
  // two doors that read the same get a number each
  const seen = new Map();
  for (const x of list) seen.set(x.label, (seen.get(x.label) ?? 0) + 1);
  const k = new Map();
  for (const x of list) if (seen.get(x.label) > 1) { k.set(x.label, (k.get(x.label) ?? 0) + 1); x.label = `${x.label} (${k.get(x.label)})`; }
  return list;
}
/** One field: the room, and the door one came in by (the main entrance unless they say otherwise). */
function walkInForm(p, { door = null, inNav = false } = {}) {
  const b = inOf(p);
  if (!b) return "";
  const doors = doorChoices(p, b);
  const pick = door && doors.some((d) => d.id === door) ? door : doors[0]?.id;
  const eg = demoRoom(b)?.ref ?? "";
  const draft = ui.walkIn?.b === b ? ui.walkIn : {};
  // data-def: the door the form chose itself; a door the person picks is kept even with "Avoid steps" on
  return `<form class="walkin${inNav ? " in-nav" : ""}" id="walkinform" data-b="${h(b)}" data-def="${inNav ? "" : h(pick ?? "")}" autocomplete="off">
      <p class="walkin-q">${ic("door", "sm")} <b>${h(t("walkInTitle"))}</b></p>
      <div class="walkin-in"><label class="vh" for="wiroom">${h(t("walkInRoom"))}</label><input id="wiroom" name="room" type="text" enterkeyhint="go" autocapitalize="characters" spellcheck="false" placeholder="${h(eg ? t("walkInPh", { room: eg }) : t("walkInRoom"))}" value="${h(draft.room ?? "")}"><button type="submit" class="btn primary">${h(t("walkInGo"))}</button></div>
      <label class="walkin-door"><span>${h(t("walkInDoor"))}</span><select name="door" id="widoor">${doors.map((d) => `<option value="${h(d.id)}"${d.id === (draft.door ?? pick) ? " selected" : ""}>${h(d.label)}</option>`).join("")}</select></label>
      ${draft.note ? `<p class="line lost-note" role="status">${h(draft.note)}</p>` : ""}</form>`;
}
/**
 * With "Avoid steps" on: the door to start from for a room, and the one sentence that says which and why. The door the
 * page would choose (the main entrance) when its way has no steps; else the nearest door whose way has none; else, when
 * no door's way is free of steps, that door all the same, and the sentence says so.
 */
function stepFreeDoor(b, room, preferred = null) {
  const es = indoor.entrances(b).filter((e) => indoor.level(b, e.level) && !indoor.level(b, e.level).empty && e.wheelchair !== "no");
  const way = (e) => indoor.routeInside(b, { to: room, from: e.id, avoidStairs: true });
  const pref = es.find((e) => e.id === preferred) ?? mainEntrance(b) ?? es[0] ?? null;
  const p = placeOfIn(b);
  const label = (id) => (p ? doorChoices(p, b).find((d) => d.id === id)?.label : null) ?? cap(t("inDoor"));
  const name = roomTitle(b, room);
  // the doors the university marks accessible come first: the preferred one if it is one of them, else the nearest way among them
  const marked = uni && p ? es.filter((e) => uni.accessAt(p, e.id)) : [];
  if (marked.length && !marked.includes(pref)) {
    let mb = null;
    for (const e of marked) { const r = way(e); if (r.segments?.length && r.stepFree !== false && (!mb || r.metres < mb.r.metres)) mb = { e, r }; }
    if (mb) return { door: mb.e.id, why: t("sfAcc", { door: label(mb.e.id) }) };
  }
  const rp = pref ? way(pref) : null;
  if (rp?.segments?.length && rp.stepFree !== false) return { door: pref.id, why: t(marked.includes(pref) ? "sfAcc" : "sfOk", { door: label(pref.id) }) };
  let best = null;
  for (const e of es) {
    if (e === pref) continue;
    const r = way(e);
    if (r.segments?.length && r.stepFree !== false && (!best || r.metres < best.r.metres)) best = { e, r };
  }
  if (best) return { door: best.e.id, why: t("sfOther", { was: label(pref?.id), door: label(best.e.id) }) };
  return { door: pref?.id ?? null, why: t("sfNone", { room: name }) };
}
/** The way from one door of a building to a room, walked at once: the walk-in view at that door. False when there is none. */
function walkInFrom(inner, doorId, { demo = false, chosen = false } = {}) {
  const p = placeOfIn(inner.b);
  const room = inRoom(inner);
  if (!p || !room) return false;
  // "Avoid steps" on and no door picked by the person: a door whose way to the room has no steps, said in one sentence
  const sf = state.noSteps && !chosen ? stepFreeDoor(inner.b, room, doorId) : null;
  if (sf?.door) doorId = sf.door;
  const e = indoor.entrances(inner.b).find((x) => x.id === doorId) ?? mainEntrance(inner.b);
  if (!e) return false;
  const r = indoor.routeInside(inner.b, { to: room, from: e.id, avoidStairs: Boolean(state.noSteps) });
  if (!r.segments?.length) return false;
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  const label = doorChoices(p, inner.b).find((d) => d.id === e.id)?.label ?? cap(t("inDoor"));
  ui.walkIn = null;
  setSheets([{ type: "place", id: p.id, stop: "peek", base: "peek" }, { type: "dir", to: { id: p.id, inner }, from: { at: fromIn(e.at), label, inDoor: e.id }, stop: "peek", base: "peek" }]);
  ui.demo = demo ? { b: inner.b, place: p.id, ref: String(room.ref ?? room.name ?? room.id) } : null;
  document.body.classList.toggle("demo", Boolean(ui.demo));
  startNav();
  if (ui.nav && sf) { ui.nav.doorWhy = sf.why; renderSheet(); }
  if (ui.nav?.inner && ui.nav.phase === "out") goInside();
  return Boolean(ui.nav);
}
function walkInSubmit(form) {
  const b = form.dataset.b;
  const q = form.elements.room.value.trim();
  const door = form.elements.door.value;
  const note = (k, vars) => { ui.walkIn = { b, room: q, door, note: t(k, vars) }; renderSheet(); $("#wiroom")?.focus(); };
  if (!q) { note("walkInNeed"); return; }
  const hit = indoor.findRoom(b, q);
  if (!hit || !placeOfIn(hit.building)) { note("walkInNone", { q }); return; }
  if (!walkInFrom({ b: hit.building, level: hit.level, id: hit.room.id }, door, { demo: Boolean(ui.demo), chosen: door !== form.dataset.def })) note("walkInNoWay", { room: roomTitle(hit.building, hit.room) });
}
// The demonstration's room: University College 314 (third floor, two floors up from the main entrance); elsewhere a
// numbered room on another floor that the main entrance reaches, else the furthest one on the same floor.
const DEMO_ROOM = { UC: "314" };
const demoMemo = new Map();
function demoRoom(b, ref = null) {
  const key = `${b}|${ref ?? ""}|${state.noSteps ? 1 : 0}`;
  if (demoMemo.has(key)) return demoMemo.get(key);
  const e = mainEntrance(b);
  const reach = (r) => Boolean(e && r && indoor.routeInside(b, { to: r, from: e.id, avoidStairs: Boolean(state.noSteps) }).segments?.length);
  let pick = null;
  const want = ref ?? DEMO_ROOM[String(indoor.building(b)?.code ?? "").toUpperCase()] ?? null;
  if (want) { const hit = indoor.findRoom(b, want); if (hit && reach(hit.room)) pick = hit.room; }
  if (!pick && e && !ref) {
    const L0 = Number(e.level);
    const all = indoor.levels(b).filter((l) => !l.empty).flatMap((l) => l.rooms.filter((r) => r.kind === "room" && r.ref).map((r) => ({ r, up: Number(l.key) - L0, far: Math.hypot(r.at[0] - e.at[0], r.at[1] - e.at[1]) })));
    const other = all.filter((x) => x.up !== 0).sort((a, c) => Math.abs(Math.abs(a.up) - 2) - Math.abs(Math.abs(c.up) - 2) || c.far - a.far).slice(0, 6);
    const same = all.filter((x) => x.up === 0).sort((a, c) => c.far - a.far).slice(0, 4);
    pick = [...other, ...same].find((x) => reach(x.r))?.r ?? null;
  }
  demoMemo.set(key, pick);
  return pick;
}
/** The building the demonstration walks into on this campus: University College at St. George, else the one mapped most fully. */
function demoBuilding() {
  const bs = [...IN.values()].filter((b) => mainEntrance(b));
  return bs.find((b) => String(indoor.building(b)?.code ?? "").toUpperCase() === "UC") ?? bs.sort((a, c) => indoor.building(c).roomCount - indoor.building(a).roomCount)[0] ?? null;
}
function startDemo(b, ref = null) {
  const room = b ? demoRoom(b, ref) ?? (ref ? demoRoom(b) : null) : null;
  if (!room) { toast(t("demoNone")); return; }
  walkInFrom({ b, level: room.level, id: room.id }, mainEntrance(b)?.id, { demo: true });
}
/** Said at the top of the screen the whole time a demonstration runs. */
function demoLine() {
  if (!ui.demo) return "";
  const p = lib.get(ui.demo.place);
  return `<div class="nt-demo">${ic("info", "sm")}<span>${h(t("demoBanner", { name: p ? nameOf(p) : "" }))}</span></div>`;
}
/** The end of a demonstration: back to the building's card, nothing kept. */
function endDemo() {
  const pid = ui.demo?.place ?? null;
  setSheets(pid ? [{ type: "place", id: pid, stop: "peek", base: "peek" }] : []);
  if (pid && cur()) fitPlace(cur());
  toast(t("demoEnd"));
}
function sendWalk(walk) {
  if (!online) return;
  fetch("/api/campus/walks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(walk) }).then(() => { delete ui.crowd[`${walk.from}>${walk.to}`]; }).catch(() => {});
}

/** How close the map comes when it follows a walker outdoors: about 85 m across a phone. */
const NAV_ZOOM = 19;
function onFix(pos) {
  // any position, even one outside the campus, means the phone is answering: the quiet "still looking" line goes
  ui.fixAt = performance.now();
  clearTimeout(ui.staleTimer);
  ui.staleTimer = null;
  locWait(false);
  const p = xy(pos.coords.latitude, pos.coords.longitude);
  if (ui.rec?.on) recFix(p, pos.coords.accuracy);
  if (!onCampus(p)) {
    ui.me = null;
    ui.loc = "outside";
    drawMe();
    if (!onFix.warned) {
      onFix.warned = true;
      const other = campusAt(pos.coords.latitude, pos.coords.longitude);
      if (other && other !== campus.id && !ui.nav && cur()?.type !== "lost") pushSheet({ type: "campus", to: other }); else toast(t("locOutside"));
    }
    lostGpsFailed("lostGpsOutside");
    if (ui.dir) showSheet();
    return;
  }
  const first = !ui.me;
  ui.me = p;
  ui.loc = "on";
  drawMe();
  $("#locate").classList.add("on");
  // the blue dot inside a building with an inside map: its entrance floor (going in or out again resets "See outside")
  const inB = inBuildingAt(p);
  if (inB !== ui.meIn) {
    const was = ui.meIn;
    ui.meIn = inB;
    ui.inOut = null;
    if (inB && !ui.nav && !cur() && map.getBounds().contains(ll(p))) {
      // walked in while looking at the map: the walk-in view on the dot
      ui.selfMove = Date.now();
      map.setView(ll(p), Math.max(map.getZoom(), walkZoom(40, Math.min(map.getSize().x, map.getSize().y))), { animate: !still() });
    }
    if (inB || was) syncIndoor();
  }
  const ls = cur();
  if (ls?.type === "lost" && ls.waitGps) { lostByGps(ls); return; }
  if (first && !ui.nav) {
    if (cur()?.type === "origin") popSheet();
    const s = cur();
    if (ui.dir) { showSheet(); fitDir(); }
    else if (s?.type === "place") { showSheet(); fitPlace(s); }
    else map.setView(ll(p), Math.max(map.getZoom(), 17));
  }
  const nav = ui.nav;
  if (!nav || nav.phase === "in" || nav.phase === "pre") return; // inside, the walker says where they are; the position is not trusted there
  if (ui.follow) {
    // the first position of a walk that began without one: come in close, once; after that the map only slides
    if (!nav.zoomed && map.getZoom() < NAV_ZOOM) map.setView(ll(p), NAV_ZOOM, { animate: !still() });
    else map.panTo(ll(p), { animate: !still() });
    nav.zoomed = true;
  }
  if (nav.lastFix) { const step = dist(nav.lastFix, p); if (step > 3 && step < 80) nav.gps += step; }
  nav.lastFix = p;
  if (nav.way) { wayFix(p, pos.coords.accuracy); return; }
  const pr = progress(nav.walk.pts, p);
  if (pr.off > 40) {
    ui.strayed += 1;
    if (ui.strayed >= 2) { ui.strayed = 0; reroute(); }
    return;
  }
  ui.strayed = 0;
  nav.left = pr.left;
  let walked = 0;
  let idx = 0;
  for (let i = 0; i < nav.steps.length - 1; i += 1) { if (pr.done >= walked - 8) idx = i; walked += nav.steps[i].metres; }
  if (pr.left < 22) idx = nav.steps.length - 1;
  if (idx !== nav.idx) { nav.idx = idx; renderNavTop(); speak(stepText(nav.steps[idx], nav)); }
  if (cur()?.type === "nav") renderSheet();
  // at the door of the building the room is in: the walk goes on inside, by itself, once two positions in a row put
  // the phone within 22 m of it along the way (one stray position near a wall is not enough). "At the door" stays for
  // a phone with no position.
  ui.near = pr.left < 22 ? (ui.near ?? 0) + 1 : 0;
  if (pr.left < 22 && !ui.askedArrived && (!nav.inner || ui.near >= 2)) {
    ui.askedArrived = true;
    if (nav.inner) goInside(); // the walk is not over
    else finishWalk();
  }
}

function locate({ quiet = false } = {}) {
  if (!navigator.geolocation) { ui.loc = "denied"; toast(t("locDenied")); if (ui.dir) showSheet(); lostGpsFailed("lostGpsNo"); return; }
  if (ui.me) { map.setView(ll(ui.me), Math.max(map.getZoom(), 17)); return; }
  if (ui.watch !== null) return;
  ui.loc = "asking";
  if (!quiet) toast(t("locNote"));
  ui.watchAt = performance.now();
  ui.watch = navigator.geolocation.watchPosition(onFix, onGeoError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

// Only a refusal is a refusal. A phone that cannot get a position just now (code 2) or took too long (code 3) is
// still trying, and the watch goes on: indoors, between tall buildings, or in the first seconds, this is normal.
const STALE_MS = 30000;
function stopWatch() {
  if (ui.watch !== null) { try { navigator.geolocation.clearWatch(ui.watch); } catch { /* already gone */ } }
  ui.watch = null;
  clearTimeout(ui.staleTimer);
  ui.staleTimer = null;
  locWait(false);
}
function onGeoError(err) {
  if (err?.code === 1) {
    // PERMISSION_DENIED: the person, or the phone's settings, said no. Location ends here, and the page says so once.
    stopWatch();
    ui.loc = "denied";
    toast(t("locDenied"));
    if (ui.dir) showSheet();
    lostGpsFailed("lostGpsNo");
    return;
  }
  // POSITION_UNAVAILABLE or TIMEOUT: nothing on screen changes now. Only if no position comes for a while is it said.
  if (!ui.staleTimer) {
    const since = performance.now() - (ui.fixAt ?? ui.watchAt ?? performance.now());
    ui.staleTimer = setTimeout(stale, Math.max(0, STALE_MS - since));
  }
}
function stale() {
  ui.staleTimer = null;
  if (ui.watch === null) return;
  const since = performance.now() - (ui.fixAt ?? ui.watchAt ?? 0);
  if (since < STALE_MS - 50) { ui.staleTimer = setTimeout(stale, STALE_MS - since); return; } // a position came meanwhile
  if (!ui.nav) locWait(true); // during a walk a passing error changes nothing on screen
  if (!ui.me) {
    // never had a position: whatever was waiting for one stops waiting (the watch goes on, and a late position is still used)
    lostGpsFailed("lostGpsNo");
    if (ui.loc === "asking") { ui.loc = "slow"; if (ui.dir && !ui.nav) showSheet(); }
  }
}
/** One quiet line above the round buttons while the phone has not given a position for a while; gone with the next one. */
function locWait(on) {
  let el = document.getElementById("locwait");
  if (!on) { if (el) el.hidden = true; return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "locwait";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = t("locStill");
  el.hidden = false;
}

// ---------- ways people walked and share: preset routes, routes students left, a route in a link, my own ----------
// The format and its rules are src/seeya/campus/routes.js; routes-preset.js works a situation out on this map's own
// data. A route is drawn and walked here with the same navigation bar and walk-in view as any other walk. Nothing
// recorded or typed leaves the phone until a send button is tapped.

const PCTX = { campus: campus.id, lib, graph, base: BASE, indoor, exits };
const PURPOSE_KEY = { ride: "purpRide", food: "purpFood", shop: "purpShop", event: "purpEvent", class: "purpClass", study: "purpStudy", other: "purpOther" };
const wayMemo = new Map();
/** A route with everything worked out about it (deriveRoute), or the reason it cannot be. */
function deriveWay(route) {
  const enc = encodeRoute(route);
  const key = enc.ok ? enc.code : null;
  if (key && wayMemo.has(key)) return wayMemo.get(key);
  const d = deriveRoute(route, { indoor, lib, base: BASE });
  if (key) {
    if (wayMemo.size > 60) wayMemo.clear();
    wayMemo.set(key, d);
  }
  return d;
}
/** A way to show and walk: the route, what is worked out about it, its link code, and where it came from. */
function wayOf(route, src, extra = {}) {
  const d = deriveWay(route);
  if (!d.ok) return null;
  const enc = encodeRoute(d.route);
  return { route: d.route, d, code: enc.ok ? enc.code : null, src, ...extra };
}
const wayLink = (W) => `${location.origin}${location.pathname}${W.route.campus === "utsg" ? "" : `?campus=${W.route.campus}`}#w=${W.code}`;
/** Floors up and floors down inside, from the floors of the marks one after the other. */
function wayFloors(d) {
  let up = 0;
  let down = 0;
  for (const p of d.parts) {
    if (p.kind !== "in") continue;
    for (let j = 1; j < p.marks.length; j += 1) {
      const a = Number(p.marks[j - 1].level);
      const b = Number(p.marks[j].level);
      if (b > a) up += b - a; else down += a - b;
    }
  }
  return { up, down };
}
/** "about 4 min · 280 m · up 2 floors · has stairs": the minutes as walked when it was timed, else at the reader's pace. */
function wayFactsLine(d) {
  const min = d.seconds ? Math.max(1, Math.round(d.seconds / 60)) : minutes(d.metres, state.pace);
  const { up, down } = wayFloors(d);
  const bits = [t("wayMin", { n: min }), t("metres", { m: d.metres })];
  if (up) bits.push(t(up === 1 ? "wayUp1" : "wayUp", { n: up }));
  if (down) bits.push(t(down === 1 ? "wayDown1" : "wayDown", { n: down }));
  bits.push(t(d.stepFree === true ? "wayStepFree" : d.stepFree === false ? "wayStairs" : "wayStepsUnknown"));
  return bits.join(" · ");
}
function wayWho(W) {
  if (W.src === "preset") return t("wayByMap");
  if (W.src === "mine") return t("wayByYou");
  return W.route.by ? t("wayByName", { name: W.route.by }) : t("wayByStudent");
}
/** Each part of a route, ready to show and walk: outdoors its line and steps; inside the steps of every join, in order. */
function wayParts(W) {
  if (W.parts) return W.parts;
  const d = W.d;
  const end = d.end.label ?? (lib.get(d.route.to) ? nameOf(lib.get(d.route.to)) : W.route.title);
  W.parts = d.parts.map((p, i) => {
    if (p.kind === "out") {
      const last = i === d.parts.length - 1;
      return { kind: "out", pts: p.pts, metres: p.metres, steps: (p.legs ?? []).filter((x) => last || x.turn !== "arrive"), toLabel: end };
    }
    const steps = [];
    const legStart = [];
    let lv = p.marks[0]?.level ?? null;
    for (const leg of p.legs) {
      legStart.push(steps.length);
      for (const st of decorate(leg)) { const level = st.level ?? lv; steps.push({ ...st, level }); lv = level; }
    }
    // one mark and nothing between: the place itself is the step
    if (!steps.length) steps.push({ key: "arrive_at", values: { room: p.marks[0]?.label ?? "" }, text: p.marks[0]?.label ?? "", level: lv });
    const room = (m) => (m?.kind === "room" ? inRoom({ b: p.building, level: m.level, id: m.id }) : null);
    return { kind: "in", b: p.building, room: room(p.marks.at(-1)), from: room(p.marks[0]), steps, legStart, idx: 0, entLevel: p.marks[0]?.level ?? null, destLevel: p.marks.at(-1)?.level ?? null, marks: p.marks,
      result: { building: p.building, ok: true, segments: p.legs.flatMap((l) => l.segments ?? []) } };
  });
  return W.parts;
}
function wayEnds(W) {
  const P = W.d.parts;
  const at = (p, first) => (p.kind === "out" ? (first ? p.pts[0] : p.pts.at(-1)) : (first ? p.marks[0] : p.marks.at(-1))?.at ?? null);
  return [at(P[0], true), at(P.at(-1), false)];
}
const wayPts = (W) => W.d.parts.flatMap((p) => (p.kind === "out" ? p.pts : [...p.legs.flatMap((l) => (l.segments ?? []).flatMap((g) => g.pts)), ...p.marks.map((m) => m.at).filter(Boolean)]));
/** The whole line on the map: every part outdoors; inside, the floor view draws its part floor by floor. */
function drawWay(W) {
  let n = 0;
  for (const p of W.d.parts) {
    if (p.kind !== "out") continue;
    const line = p.pts.map(ll);
    Lf.polyline(line, { color: "#fff", weight: 10, opacity: 0.95, interactive: false }).addTo(layers.route);
    Lf.polyline(line, { color: "#1a5fd0", weight: 6, opacity: 0.95, interactive: false }).addTo(layers.route);
    n += 1;
  }
  const [a, z] = wayEnds(W);
  if (a) Lf.marker(ll(a), { icon: pinIcon("from"), interactive: false, keyboard: false }).addTo(layers.route);
  if (z) Lf.marker(ll(z), { icon: pinIcon(""), interactive: false, keyboard: false }).addTo(layers.pins);
  ui.wayDrawn = { code: W.code, outdoor: n, inside: W.d.parts.filter((p) => p.kind === "in").length };
}
function fitWay(W) { const pts = wayPts(W); if (pts.length) fitTo(pts, { maxZoom: 19 }); }
function openWay(W, { purpose = null } = {}) {
  if (!W) return;
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  const s = { type: "way", w: W, stop: "half", base: "half", purpose };
  setSheets([...ui.sheets.filter((x) => !["way", "wayerr", "wayform", "arrived"].includes(x.type)), s]);
  fitWay(W);
  if (purpose) loadStudentWays(purpose).then((ch) => { if (ch && cur() === s && !drag) renderSheet(); });
}
/** Every step of a route, numbered through; `at` marks the step on screen while walking it. */
function wayStepsList(W, at = null) {
  let n = 0;
  let lis = "";
  wayParts(W).forEach((p, i) => {
    if (p.kind === "out") {
      lis += p.steps.map((x, k) => `<li${at?.pi === i && at.idx === k ? ' class="cur" aria-current="step"' : ""}><span class="n">${n + k + 1}</span><span>${h(stepText(x, { inner: null, toLabel: p.toLabel }))}</span></li>`).join("");
      n += p.steps.length;
    } else {
      lis += inStepsLis(p.steps, { b: p.b, room: p.room, from: p.from }, n, at?.pi === i ? at.idx : -1);
      n += p.steps.length;
    }
  });
  return `<ol class="steps">${lis}</ol>`;
}
/** What a preset rests on, one tap down: the bookstore's own facts, the convocation stops, the floor plans used. */
function wayMore(W) {
  const out = [];
  if (W.kind === "bookstore") {
    const shop = lib.get(W.route.to);
    if (shop?.where) out.push(`<p class="line"><b>${h(nameOf(shop))}</b> · ${h(say(shop.where))}</p>`);
    if (shop?.facts?.length) out.push(`<ul class="facts">${shop.facts.map(factItem).join("")}</ul>`);
  }
  if (W.kind === "conv" && W.stops?.length) {
    out.push(`<ol class="steps conv-stops">${W.stops.map((x, i) => `<li><span class="n">${i + 1}</span><span><b>${h(say(x.title))}</b> · ${h(say(x.names))} · ${h(x.by ? t("convBy", { n: -x.by }) : t("convAt"))}</span></li>`).join("")}</ol>`);
    out.push(`<p class="line">${srcLine({ basis: "official", src: ["conv_map"] })}</p>`);
  }
  for (const p of wayParts(W)) if (p.kind === "in") out.push(inSources(p.b, p.result));
  return out.join("");
}
/** A route's card: the same for presets, students' routes, a route from a link and my own. */
function waySheet(s) {
  const W = s.w;
  const r = W.route;
  const acts = [`<button type="button" class="pill primary" data-act="way-walk">${ic("start", "sm")}${h(t("wayWalk"))}</button>`];
  if (W.code) acts.push(`<button type="button" class="pill" data-act="way-send">${ic("share", "sm")}${h(t("waySend"))}</button>`);
  const mineUp = W.src === "mine" && online && W.code && !state.ways.find((x) => x.code === W.code)?.sent;
  if (mineUp) acts.push(`<button type="button" class="pill" data-act="way-upload">${ic("people", "sm")}${h(t("wfUpload"))}</button>`);
  const body = [];
  if (W.doorWhy) body.push(`<p class="line quiet">${ic("stairs", "sm")} ${h(W.doorWhy)}</p>`);
  if (r.note) body.push(`<p class="line way-note" dir="auto">“${h(r.note)}”</p>`);
  body.push(`<p class="line quiet way-who">${h(wayWho(W))}${W.still ? ` · ${h(t("wayStill", { n: W.still }))}` : ""}</p>`);
  if (mineUp) body.push(`<p class="line quiet">${h(t("wfUploadNote"))}</p>`);
  else if (W.src === "mine" && state.ways.find((x) => x.code === W.code)?.sent) body.push(`<p class="line quiet">${h(t("wayUploaded"))}</p>`);
  body.push(`<details class="way-steps"><summary>${h(t("waySteps"))}</summary>${wayStepsList(W)}</details>`);
  const more = wayMore(W);
  if (more) body.push(`<details class="way-more"><summary>${h(t("wayMore"))}</summary>${more}</details>`);
  if (s.purpose) body.push(studentsBlock(s.purpose, W.id ?? null));
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><div class="sh-title"><h2 dir="auto">${h(r.title)}</h2><p class="sub one">${h(t(PURPOSE_KEY[r.purpose]))}</p><p class="peek-time way-facts">${ic("walk", "sm")} ${h(wayFactsLine(W.d))}</p></div>${closeBtn()}</div>
      <div class="actions">${acts.join("")}</div></div>
    <div class="sh-body">${body.join("")}</div>`;
}
function wayErrSheet() {
  return `<div class="sh-head"><span class="ico red" aria-hidden="true">${ic("alert")}</span><h2>${h(t("wayBadLinkTitle"))}</h2>${closeBtn()}</div>
    <div class="sh-body"><p class="line" role="status">${h(t("wayBadLink"))}</p></div>`;
}
function sendWay(W) {
  if (!W?.code) return;
  copyText(t("waySendText", { title: W.route.title, url: wayLink(W) }));
  signal("use:campus_route_send", { every: true });
}

// ---- walking a route: the navigation bar and the walk-in view, driven by createFollower

function wayEnter(i) {
  const nav = ui.nav;
  const p = nav.parts[i];
  nav.pi = i;
  nav.phase = p.kind;
  ui.follow = true;
  ui.walkKey = null;
  $("#recentre").hidden = true;
  if (p.kind === "in") { nav.cur = p; nav.cur.idx = 0; nav.steps = []; nav.walk = null; ui.inOut = null; }
  else { nav.cur = null; nav.walk = { ok: true, pts: p.pts, metres: p.metres, none: false }; nav.steps = p.steps; nav.idx = 0; }
}
function speakWay() {
  const nav = ui.nav;
  const P = nav?.cur;
  if (P?.steps[P.idx]) speak(inStepText(P.steps[P.idx], { b: P.b, room: P.room, from: P.from }));
  else if (nav?.steps?.[nav.idx]) speak(stepText(nav.steps[nav.idx], nav));
}
function startWay(W) {
  const F = W?.d?.ok ? createFollower(W.d) : null;
  if (!F) return;
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  const parts = wayParts(W).map((p) => ({ ...p, idx: 0 }));
  ui.nav = { way: W, F, parts, pi: 0, phase: parts[0].kind, cur: null, idx: 0, steps: [], walk: null, t0: nowS(), gps: 0, lastFix: null, offLine: false,
    to: lib.get(W.route.to) ? W.route.to : null, fromId: W.route.from, toLabel: W.d.end.label ?? W.route.title, fromLabel: W.d.start.label ?? "", total: { metres: W.d.metres } };
  wayEnter(0);
  clearInterval(ui.timer);
  ui.timer = setInterval(() => { if (ui.nav && cur()?.type === "nav") renderSheet(); }, 20000);
  ui.strayed = 0;
  ui.near = 0;
  ui.askedArrived = false;
  document.body.classList.add("navving");
  setSheets([...ui.sheets.filter((s) => !["nav", "arrived"].includes(s.type)), { type: "nav", steps: false }]);
  if (!ui.nav.cur) { if (ui.me) map.setView(ll(ui.me), Math.max(map.getZoom(), NAV_ZOOM), { animate: false }); else fitTo(ui.nav.walk.pts); }
  signal("use:campus_route_walk", { every: true });
  speakWay();
}
/** Outdoors: where the phone is, along the route; off the line is said and the line stays where it is. */
function wayFix(p, accuracy) {
  const nav = ui.nav;
  const fs = nav.F.fix(p, Number.isFinite(accuracy) ? accuracy : null);
  const was = nav.offLine;
  nav.offLine = fs.offLine;
  if (fs.arrived) { finishWay(); return; }
  if (fs.part !== nav.pi) { wayEnter(fs.part); renderNavTop(); renderSheet(); drawOverlays(); speakWay(); return; }
  if (fs.kind === "out" && nav.steps.length) {
    const idx = Math.min(fs.leg, nav.steps.length - 1);
    if (idx !== nav.idx) { nav.idx = idx; renderNavTop(); speakWay(); }
  }
  if (was !== nav.offLine) { renderNavTop(); if (nav.offLine) speak(t("wayOff")); }
  if (cur()?.type === "nav") renderSheet();
}
/** Inside: a step on past the start of the next join is a mark reached. */
function wayMarks() {
  const nav = ui.nav;
  const n = nav?.cur;
  if (!n) return;
  let s = nav.F.state();
  for (let g = 0; g < 50 && s.kind === "in" && s.part === nav.pi && s.mark + 1 < n.legStart.length && n.idx >= n.legStart[s.mark + 1]; g += 1) s = nav.F.next();
}
/** "At the door", "I'm outside", "I am here": the walker says this part is done. */
function wayNext() {
  const nav = ui.nav;
  if (!nav?.way) return;
  let s = nav.F.state();
  const from = s.part;
  for (let g = 0; g < 60 && !s.arrived && s.part === from; g += 1) s = nav.F.next();
  if (s.arrived) { finishWay(); return; }
  wayEnter(s.part);
  renderNavTop();
  renderSheet();
  drawOverlays();
  if (!nav.cur) { if (ui.me) map.setView(ll(ui.me), Math.max(map.getZoom(), NAV_ZOOM), { animate: false }); else fitTo(nav.walk.pts); }
  speakWay();
}
function finishWay() {
  const nav = ui.nav;
  const W = nav.way;
  const seconds = Math.round(nowS() - nav.t0);
  let n = null;
  if (seconds >= 20) {
    state.walks.push({ from: lib.get(W.route.from) ? W.route.from : null, to: lib.get(W.route.to) ? W.route.to : null, s: seconds, m: W.d.metres, t: Math.round(nowS()), gps: nav.gps > 0 });
    save();
    n = Math.max(1, Math.round(seconds / 60));
  }
  ui.lastWalk = { parts: W.route.parts.map((p) => (p.kind === "out" ? { kind: "out", pts: p.pts } : { kind: "in", building: p.building, marks: p.marks })), from: W.route.from, to: W.route.to, seconds };
  stopNav();
  setSheets([...ui.sheets.filter((x) => !["nav", "arrived"].includes(x.type)), { type: "arrived", label: W.route.title, n, ask: false, way: { id: W.id ?? null, src: W.src }, leave: true }]);
}
const wayDoorNext = (nav) => Boolean(nav?.way && nav.parts[nav.pi + 1]?.kind === "in");
const wayOffLine = () => (ui.nav?.way?.offLine ? `<div class="nt-off" role="status">${ic("alert", "sm")}<span>${h(t("wayOff"))}</span></div>` : "");
function wayNavSheet(s) {
  const nav = ui.nav;
  const fs = nav.F.state();
  const left = Math.max(0, Math.round(fs.left));
  const hi = Math.max(1, minutes(left, state.pace));
  const walked = Math.floor((nowS() - nav.t0) / 60);
  const P = nav.cur;
  const where = P ? ` · ${t("inFloorTag", { n: levelLabel(P.b, P.steps[P.idx]?.level ?? P.entLevel) })}` : "";
  const lastPart = nav.pi >= nav.parts.length - 1;
  const nextIn = wayDoorNext(nav);
  const btn = (act, icon, key, primary = true) => `<button type="button" class="pill ${primary ? "primary" : "small"}" data-act="${act}">${icon ? ic(icon, "sm") : ""}${h(t(key))}</button>`;
  let act;
  if (P) {
    const st = P.steps[P.idx];
    if (st?.key === "take" && P.idx < P.steps.length - 1) act = `<button type="button" class="pill primary" data-act="nav-floor">${ic(st.values.kind === "elevator" ? "lift" : "stairs", "sm")}${h(t("inOnFloor", { n: st.values.to }))}</button>`;
    else if (P.idx < P.steps.length - 1) act = `<button type="button" class="pill primary" data-act="nav-next">${h(t("inNext"))}${ic("next", "sm")}</button>`;
    else if (!lastPart) act = nextIn ? btn("way-next", "next", "inNext") : btn("way-next", "out", "inOutside");
    else act = btn("way-next", "check", "walkArrived");
  } else act = lastPart ? btn("way-next", "check", "walkArrived", false) : nextIn ? btn("way-next", "door", "inAtDoor", false) : btn("way-next", "next", "inNext", false);
  const off = nav.offLine ? `<p class="line way-off" role="status">${ic("alert", "sm")} ${h(t("wayOff"))}</p>` : "";
  const note = P && P.idx === 0 ? `<p class="line quiet nb-note">${h(t("inNoGps"))}</p>` : P && P.steps[P.idx]?.key === "take" ? `<p class="line quiet nb-note nb-floor">${h(t("inFloorTap", { n: P.steps[P.idx].values.to }))}</p>` : "";
  return `<div class="nb">${roundBtn("nav-end", "close", t("navExit"))}
      <div class="nb-mid"><b class="nb-min">${h(t("eta", { n: hi }))}</b><span class="nb-sub">${h(t("metres", { m: left }))}${h(where)} · ${h(t("navArrive", { time: clock(hi) }))}</span></div>
      ${navReportBtn(s)}${roundBtn("steps", "list", t(s.steps ? "stepsHide" : "stepsBtn"), `aria-expanded="${Boolean(s.steps)}"`)}</div>
    <div class="nb-row"><span class="quiet">${ic("clock", "sm")} ${h(t("walkElapsed", { n: walked }))} · <span dir="auto">${h(nav.way.route.title)}</span></span>${act}</div>${off}${note}${navReportPanel(s)}
    ${s.steps ? `<div class="sh-body">${wayStepsList(nav.way, { pi: nav.pi, idx: P ? P.idx : nav.idx })}</div>` : ""}`;
}

// ---- reporting while walking: one tap from the navigation bar, about where the walker is in the walk

const WAY_REPORTS = ["locked", "blocked", "mapwrong"];
const navReportBtn = (s) => (online && !ui.demo ? roundBtn("nav-report", "flag", t("navReport"), `aria-expanded="${Boolean(s.report)}"`) : "");
/** Where the walker is: inside, the building, floor and step; outdoors, the place the walk goes to. */
function navWhere() {
  const nav = ui.nav;
  const P = inPart(nav);
  if (P) {
    const pl = placeOfIn(P.b);
    const lv = P.steps[P.idx]?.level ?? P.entLevel;
    return { place: pl?.id ?? nav.to ?? null, building: P.b, level: lv === null || lv === undefined ? null : String(lv), step: P.idx + 1, label: [pl ? nameOf(pl) : "", lv !== null && lv !== undefined ? t("inFloorTag", { n: levelLabel(P.b, lv) }) : "", t("inStepOf", { i: P.idx + 1, n: P.steps.length })].filter(Boolean).join(" · ") };
  }
  const to = nav?.to ? lib.get(nav.to) : null;
  return { place: to?.id ?? null, building: null, level: null, step: (nav?.idx ?? 0) + 1, label: to ? nameOf(to) : "" };
}
function navReportPanel(s) {
  if (!s.report || !online || ui.demo) return "";
  const w = navWhere();
  if (!w.place) return `<p class="line quiet nav-rep">${h(t("navRepNoPlace"))}</p>`;
  const chip = (k, label) => `<button type="button" class="chip line-chip" data-act="nav-rep" data-k="${k}">${h(label)}</button>`;
  return `<div class="nav-rep" role="group" aria-label="${h(t("navReport"))}"><p class="line quiet">${h(t("navRepAbout", { where: w.label }))}</p>
    <div class="wrapchips">${WAY_REPORTS.map((k) => chip(k, t(`wrep_${k}`))).join("")}${REPORT_KINDS.map((k) => chip(k, t(`rep_${k}`))).join("")}</div></div>`;
}
async function sendNavReport(kind) {
  const w = navWhere();
  if (!online || !w.place) return;
  try {
    const way = WAY_REPORTS.includes(kind);
    const body = way ? { kind, place: w.place, building: w.building, level: w.level, step: w.step, route: ui.nav?.way?.id ?? null } : { place: w.place, kind };
    const r = await (await fetch(way ? "/api/campus/reports" : await shared("/api/reports"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    toast(t(r.ok ? "repThanks" : r.error === "slow_down" ? "rateSlow" : "repOffline"));
    if (r.ok) {
      const s = cur();
      if (s?.type === "nav") { s.report = false; renderSheet(); }
      signal(`use:walk_report_${kind}`, { every: true });
    }
  } catch { toast(t("repOffline")); }
}
async function loadWayReports(id) {
  if (!online) return;
  try { const r = await (await fetch(`/api/campus/reports?place=${encodeURIComponent(id)}`)).json(); if (r.ok) ui.wayReps[id] = r.reports; } catch { /* an older server */ }
}

// ---- the arrived sheet: was the way still right, and leave the way just walked for others

function arrivedWay(s) {
  const out = [];
  if (s.way?.src === "student" && s.way.id && online) {
    out.push(s.said ? `<p class="line way-said" role="status">${h(t("waySayThanks"))}</p>` : `<div class="way-ask"><p class="line"><b>${h(t("wayAsk"))}</b></p><p class="line"><button type="button" class="btn" data-act="way-say" data-v="yes">${ic("check", "sm")} ${h(t("waySayYes"))}</button> <button type="button" class="btn" data-act="way-say" data-v="no">${h(t("waySayNo"))}</button></p></div>`);
  }
  if (s.leave && ui.lastWalk && !ui.demo) out.push(`<button type="button" class="row" data-act="leave-walk"><span class="ico blue" aria-hidden="true">${ic("share")}</span><span class="t"><b>${h(t("leaveAsk"))}</b></span></button>`);
  return out.join("");
}
async function sayWay(s, right) {
  if (!online || !s.way?.id) return;
  try {
    const r = await (await fetch("/api/campus/routes/say", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.way.id, right }) })).json();
    if (!r.ok) { toast(t(r.error === "slow_down" ? "rateSlow" : "repOffline")); return; }
    s.said = true;
    for (const k of Object.keys(ui.stuWays)) ui.stuWays[k].at = 0;
    signal(`use:campus_route_${right ? "right" : "wrong"}`, { every: true });
    if (cur() === s) renderSheet();
  } catch { toast(t("repOffline")); }
}
/** The walk just finished, as parts a route can be made of: its outdoor line and the marks of its inside steps. */
function walkOfNav(nav, seconds) {
  if (ui.demo) return null;
  const parts = [];
  const inside = (P, first, last) => (first && last && P?.result?.segments?.length ? { kind: "in", building: P.b, marks: marksOf(P.result, first, last) } : null);
  if (nav.pre) {
    const to = nav.pre.result?.to;
    const x = inside(nav.pre, { room: nav.pre.room.id, level: String(nav.pre.room.level) }, to?.kind === "entrance" ? { entrance: to.id } : null);
    if (x) parts.push(x);
  }
  const pts = [...(nav.trail ?? []), ...(nav.walk?.none ? [] : nav.walk?.pts ?? [])];
  if (pts.length >= 2) parts.push({ kind: "out", pts });
  if (nav.inner) {
    const n = nav.inner;
    const first = n.entId ? { entrance: n.entId } : n.from ? { room: n.from.id, level: String(n.from.level) } : null;
    const x = inside(n, first, { room: n.room.id, level: String(n.room.level) });
    if (x) parts.push(x);
  }
  return parts.length ? { parts, from: nav.fromId ?? null, to: nav.to ?? null, seconds } : null;
}
/** The stretch of a line already walked: up to the point nearest where the walker left it. */
function walkedOf(pts, at) {
  if (!pts?.length || !at) return [];
  let k = 0;
  let best = Infinity;
  pts.forEach((p, i) => { const d = dist(p, at); if (d < best) { best = d; k = i; } });
  return pts.slice(0, k + 1);
}
/** A walk handed to the recorder as if it had been recorded, so it is cut, thinned and checked the same way. */
function replayWalk(walk) {
  const rec = createRecorder({ campus: campus.id, indoor });
  const outM = walk.parts.reduce((m, p) => m + (p.kind === "out" ? p.pts.reduce((x, q, i) => (i ? x + dist(p.pts[i - 1], q) : 0), 0) : 0), 0);
  const speed = outM && walk.seconds ? Math.max(0.6, Math.min(3, outM / Math.max(1, walk.seconds))) : 1.25;
  let tt = 0;
  let first = null;
  let last = null;
  const P0 = walk.parts[0];
  rec.start({ t: 0, ...(P0.kind === "in" && indoor.building(P0.building) ? { building: P0.building } : {}) });
  walk.parts.forEach((p, i) => {
    if (p.kind === "in") {
      if (!indoor.building(p.building) || (i > 0 && !rec.goInside(p.building, tt).ok)) return;
      for (const m of p.marks) { const r = rec.mark(m, tt); if (r.ok) { tt += 15; first ??= r.mark.at; last = r.mark.at ?? last; } }
      return;
    }
    if (i > 0) rec.goOutside(tt);
    p.pts.forEach((q, j) => {
      if (!j) { if (rec.fix({ x: q[0], y: q[1], accuracy: 5, t: tt }).kept) { first ??= q; last = q; } return; }
      const a = p.pts[j - 1];
      const d = dist(a, q);
      const n = Math.max(1, Math.round(d / 4));
      for (let k = 1; k <= n; k += 1) {
        tt += d / n / speed;
        const x = [a[0] + ((q[0] - a[0]) * k) / n, a[1] + ((q[1] - a[1]) * k) / n];
        if (rec.fix({ x: x[0], y: x[1], accuracy: 5, t: tt }).kept) { first ??= x; last = x; }
      }
    });
  });
  return { rec, first, last, endT: Math.round(tt) };
}

// ---- the form: what the way is for, its name, a sentence, where it starts and ends, a name; then keep, send or leave

const PURPOSE_ORDER = ["ride", "food", "shop", "event", "class", "study", "other"];
function openWayForm(x) {
  const starts = x.first ? nearbyEnds(x.first, { lib, indoor, n: 6, max: 140 }) : [];
  const ends = x.last ? nearbyEnds(x.last, { lib, indoor, n: 6, max: 140 }) : [];
  const pick = (list, id) => Math.max(0, list.findIndex((e) => e.place === id && !e.door));
  const s = { type: "wayform", x, starts, ends, draft: { purpose: null, title: "", note: x.note ?? "", by: "", from: pick(starts, x.from), to: pick(ends, x.to) }, err: null, built: null };
  setSheets([...ui.sheets.filter((y) => !["wayform", "rec", "recintro", "arrived"].includes(y.type)), s]);
  setTimeout(() => $("#sheet h2")?.focus({ preventScroll: true }), 0);
}
function wayFormSheet(s) {
  const d = s.draft;
  const opt = (list, sel) => list.map((e, i) => `<option value="${i}"${i === Number(sel) ? " selected" : ""}>${h(e.label)} · ${h(t("metres", { m: e.metres }))}</option>`).join("");
  const purp = PURPOSE_ORDER.map((k) => `<button type="button" class="chip line-chip" data-act="wf-purpose" data-v="${k}" aria-pressed="${d.purpose === k}">${h(t(PURPOSE_KEY[k]))}</button>`).join("");
  const none = !s.starts.length || !s.ends.length;
  return `<div class="sh-head"><span class="ico blue" aria-hidden="true">${ic("share")}</span><h2 tabindex="-1">${h(t("wfTitle"))}</h2>${closeBtn()}</div>
    <div class="sh-body"><form class="wayform clsform" id="wayform" autocomplete="off">
      <fieldset class="wf-purp"><legend>${h(t("wfPurpose"))}</legend><div class="wrapchips">${purp}</div></fieldset>
      <label>${h(t("wfName"))}<input type="text" name="title" maxlength="${ROUTE_LIMITS.title}" dir="auto" value="${h(d.title)}" placeholder="${h(t("wfNamePh"))}"></label>
      <label>${h(t("wfNote"))}<input type="text" name="note" maxlength="${ROUTE_LIMITS.note}" dir="auto" value="${h(d.note)}" placeholder="${h(t("wfNotePh"))}"></label>
      ${none ? `<p class="line lost-note">${h(t("wfNoEnds"))}</p>` : `<label>${h(t("wfFrom"))}<select name="from">${opt(s.starts, d.from)}</select></label>
      <label>${h(t("wfTo"))}<select name="to">${opt(s.ends, d.to)}</select></label>
      <p class="line quiet">${h(t("wfPrivacy"))}</p>`}
      <label>${h(t("wfBy"))}<input type="text" name="by" maxlength="${ROUTE_LIMITS.by}" dir="auto" value="${h(d.by)}"></label>
      ${s.err ? `<p class="line lost-note" role="status">${h(s.err)}</p>` : ""}
      <div class="wf-acts"><button type="button" class="btn" data-act="wf-keep">${ic("check", "sm")} ${h(t("wfKeep"))}</button>
        <button type="button" class="btn" data-act="wf-send">${ic("share", "sm")} ${h(t("waySend"))}</button>
        ${online ? `<button type="button" class="btn primary" data-act="wf-upload">${ic("people", "sm")} ${h(t("wfUpload"))}</button><p class="line quiet">${h(t("wfUploadNote"))}</p>` : ""}</div>
    </form></div>`;
}
const WF_WHY = { too_short: "wfShort", start_far: "wfFar", end_far: "wfFar", start_not_here: "wfFar", end_not_here: "wfFar", bad_from: "wfFar", bad_to: "wfFar", unknown_from: "wfFar", unknown_to: "wfFar", bad_title: "wfNeedTitle", long_title: "wfNeedTitle", bad_note: "wfBadNote", long_note: "wfBadNote", bad_by: "wfBadBy", long_by: "wfBadBy" };
/** The route the form describes, or null with the reason said on the form. Built once; text changed later is cleaned again. */
function wfBuild(s) {
  const d = s.draft;
  const fail = (k) => { s.err = t(k); renderSheet(); return null; };
  if (!d.purpose) return fail("wfNeedPurpose");
  if (!s.starts.length || !s.ends.length) return fail("wfNoEnds");
  const from = s.starts[Number(d.from)]?.place;
  const to = s.ends[Number(d.to)]?.place;
  const text = { title: d.title.trim(), purpose: d.purpose, note: d.note.trim(), by: d.by.trim() };
  let route;
  if (s.built) {
    const c = cleanRoute({ ...s.built, ...text, from, to });
    if (!c.ok) return fail(WF_WHY[c.reason] ?? "wfCannot");
    const dd = deriveWay(c.route);
    if (!dd.ok) return fail(WF_WHY[dd.reason] ?? "wfCannot");
    route = c.route;
  } else {
    const r = s.x.rec.stop({ from, to, ...text, t: s.x.endT }, { lib, base: BASE, indoor });
    if (!r.ok) return fail(WF_WHY[r.reason] ?? "wfCannot");
    route = r.route;
  }
  s.built = route;
  s.err = null;
  return wayOf(route, "mine");
}
function keepWay(W, patch = {}) {
  const i = state.ways.findIndex((x) => x.code === W.code);
  const rec = { ...(i >= 0 ? state.ways[i] : { t: Math.round(nowS()) }), code: W.code, ...patch };
  if (i >= 0) state.ways[i] = rec; else state.ways.push(rec);
  state.ways = state.ways.slice(-WAYS_MAX);
  save();
  W.src = "mine";
}
async function uploadWay(W) {
  if (!online || !W?.code) return false;
  try {
    const r = await (await fetch("/api/campus/routes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: W.code }) })).json();
    if (!r.ok) { toast(t(r.error === "slow_down" ? "rateSlow" : "hintOffline")); return false; }
    keepWay(W, { sent: r.id });
    toast(t("wfUploaded"));
    signal("use:campus_route_up", { every: true });
    return true;
  } catch { toast(t("hintOffline")); return false; }
}
function wfDone(s, how) {
  const W = wfBuild(s);
  if (!W) return;
  keepWay(W);
  if (how === "send") sendWay(W);
  const open = () => { setSheets(ui.sheets.filter((x) => x !== s)); openWay(W); };
  if (how === "upload") uploadWay(W).then(open);
  else { if (how === "keep") toast(t("wfKept")); open(); }
}
/** "Ways I left", in the settings sheet: open, send, delete. */
function waysSection() {
  const rows = [...state.ways].reverse().map((x) => {
    const dec = decodeRoute(x.code);
    if (!dec.ok) return "";
    const W = wayOf(dec.route, "mine");
    const sub = [t(PURPOSE_KEY[dec.route.purpose]), W ? wayFactsLine(W.d) : ""].filter(Boolean).join(" · ");
    return `<div class="cls way-mine"><button type="button" class="row" data-act="way-mine" data-k="${h(x.code)}"><span class="ico" aria-hidden="true">${ic("walk")}</span><span class="t"><b dir="auto">${h(dec.route.title)}</b><span>${h(sub)}</span>${x.sent ? `<span>${h(t("wayUploadedShort"))}</span>` : ""}</span></button>${roundBtn("way-mine-send", "share", t("waySend"), `data-k="${h(x.code)}"`)}${roundBtn("way-mine-del", "trash", t("wayDel"), `data-k="${h(x.code)}"`)}</div>`;
  }).join("");
  return `<h3 class="sec">${h(t("waysTitle"))}</h3><button type="button" class="row" data-act="sit" data-k="leave"><span class="ico blue" aria-hidden="true">${ic("share")}</span><span class="t"><b>${h(t("sit_leave"))}</b></span></button>${rows || `<p class="line quiet">${h(t("waysNone"))}</p>`}`;
}

// ---- recording a walk: outdoors the phone draws the line; inside, the walker taps what they pass

let recTimer = null;
const recLayer = Lf.layerGroup().addTo(map);
const recNow = () => (ui.rec ? Math.round(nowS() - ui.rec.t0) : 0);
function openRecorder() {
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  setSheets([...ui.sheets.filter((x) => !["rec", "recintro", "wayform"].includes(x.type)), { type: ui.rec?.on ? "rec" : "recintro" }]);
}
function recIntroSheet() {
  return `<div class="sh-head"><span class="ico red" aria-hidden="true">${ic("walk")}</span><h2>${h(t("sit_leave"))}</h2>${closeBtn()}</div>
    <div class="sh-body"><p class="line">${h(t("recHow"))}</p><p class="line quiet">${h(t("recPrivate"))}</p></div>
    <div class="sh-foot"><span class="grow"></span><button type="button" class="btn primary" data-act="rec-start">${ic("start", "sm")} ${h(t("recStart"))}</button></div>`;
}
function recStart() {
  const r = createRecorder({ campus: campus.id, indoor });
  const b = ui.me ? inBuildingAt(ui.me) : null; // standing in a building with an inside map: the walk begins inside it
  r.start({ t: 0, ...(b ? { building: b } : {}) });
  ui.rec = { r, on: true, t0: nowS(), first: null, last: null, plain: null, inText: [], note: null, pick: false, level: null };
  clearInterval(recTimer);
  recTimer = setInterval(() => { if (ui.rec?.on && cur()?.type === "rec" && !document.activeElement?.closest?.("#sheet")) renderSheet(); }, 5000);
  setSheets([...ui.sheets.filter((x) => !["rec", "recintro"].includes(x.type)), { type: "rec" }]);
  if (!ui.me && navigator.geolocation && ui.loc === "idle") locate({ quiet: true });
  signal("use:campus_route_rec", { every: true });
}
function recMarkLabel(b, m) {
  if (m.kind === "room") { const r = inRoom({ b, level: m.level, id: m.id }); return r ? roomTitle(b, r) : m.label; }
  if (m.kind === "connector") return `${t(m.label === "the elevator" ? "in_lift" : "in_stairs")} · ${t("inFloorTag", { n: m.levelLabel })}`;
  const p = placeOfIn(b);
  return (p ? doorChoices(p, b).find((d) => d.id === m.id)?.label : null) ?? m.label;
}
function recPickHtml() {
  const at = ui.me ?? ui.rec?.last ?? lib.centre;
  const list = [...IN.keys()].map((id) => lib.get(id)).filter(Boolean).map((p) => ({ p, m: Math.round(ringGap(at, p.rings)) })).sort((a, b) => a.m - b.m).slice(0, 8);
  return `<p class="line"><b>${h(t("recWhich"))}</b></p>${list.map(({ p, m }) => `<button type="button" class="row" data-act="rec-b" data-id="${h(p.id)}"><span class="ico" aria-hidden="true">${ic("building")}</span><span class="t"><b>${h(nameOf(p))}</b></span><span class="d">${h(t("metres", { m }))}</span></button>`).join("")}
    <button type="button" class="row" data-act="rec-plain"><span class="ico" aria-hidden="true">${ic("door")}</span><span class="t"><b>${h(t("recOther"))}</b><span>${h(t("recOtherSub"))}</span></span></button>`;
}
function recSheet() {
  const R = ui.rec;
  if (!R) return `<div class="sh-head"><h2>${h(t("sit_leave"))}</h2>${closeBtn()}</div>`;
  const st = R.r.state();
  let body;
  if (R.pick) body = recPickHtml();
  else if (st.mode === "in") {
    const p = placeOfIn(st.building);
    const n = st.marks.length;
    body = `<p class="line"><b>${h(t("recIn", { name: p ? nameOf(p) : "" }))}</b></p><p class="line quiet">${h(t("recInHow"))}</p>${n ? `<ol class="steps rec-marks">${st.marks.slice(-4).map((m, i) => `<li><span class="n">${n - Math.min(4, n) + i + 1}</span><span>${h(recMarkLabel(st.building, m))}</span></li>`).join("")}</ol>` : ""}`;
  } else if (R.plain) body = `<p class="line"><b>${h(t("recInPlain"))}</b></p><label class="rec-plain">${h(t("recPlainAsk"))}<input type="text" id="recplain" maxlength="120" dir="auto" value="${h(R.plain.text)}"></label>`;
  else body = `<p class="line quiet">${h(t(ui.me ? "recOutHow" : "recNoGps"))}</p>`;
  const inside = st.mode === "in" || R.plain;
  return `<div class="sh-head"><span class="ico red rec-dot" aria-hidden="true">${ic("walk")}</span><h2 class="rec-bar">${h(t("recBar", { min: Math.floor(recNow() / 60), m: st.metres }))}</h2>${roundBtn("rec-cancel", "close", t("recCancel"))}</div>
    <div class="sh-body">${body}${R.note ? `<p class="line lost-note" role="status">${h(R.note)}</p>` : ""}</div>
    <div class="sh-foot rec-acts">${inside ? `<button type="button" class="btn" data-act="rec-out">${ic("out", "sm")} ${h(t("recOut"))}</button>` : `<button type="button" class="btn" data-act="rec-in">${ic("door", "sm")} ${h(t("recInBtn"))}</button>`}
      <button type="button" class="btn" data-act="rec-undo">${h(t("recUndo"))}</button>
      <button type="button" class="btn primary" data-act="rec-stop">${ic("check", "sm")} ${h(t("recStop"))}</button></div>`;
}
function recFix(p, accuracy) {
  const R = ui.rec;
  if (!R?.on || R.plain) return;
  const r = R.r.fix({ x: p[0], y: p[1], accuracy: Number.isFinite(accuracy) ? accuracy : null, t: recNow() });
  if (r.kept) { R.first ??= p; R.last = p; drawRec(); }
}
/** Why a tap inside could not be joined to the one before, in plain words. */
function recWhy(r) {
  if (r.reason === "connector_not_on_level") return t("recWhyNotOnLevel");
  if (r.reason === "connector_not_drawn") return t("recWhyNotDrawn");
  if (r.reason === "cannot_join") return t(r.detail === "between-floors-not-mapped" ? "recWhyFloors" : "recWhyNoWay");
  if (r.reason === "too_many_marks") return t("recWhyTooMany");
  return t("recWhyUnknown");
}
function recMark(m) {
  const R = ui.rec;
  const res = R.r.mark(m, recNow());
  if (!res.ok) { R.note = recWhy(res); renderSheet(); return; }
  R.note = null;
  R.first ??= res.mark.at;
  R.last = res.mark.at ?? R.last;
  renderSheet();
  drawInMarks();
}
/** A room, stair or lift tapped on the floor shown: a stair or lift is the floor it was taken to. */
function recTapRoom(r) {
  const R = ui.rec;
  const st = R.r.state();
  const c = view?.current();
  const B = indoor.building(st.building);
  if (!B || !c || c.building !== B.id) return;
  let m = { room: r.id, level: String(c.level) };
  if (r.kind === "stairs" || r.kind === "elevator") {
    const k = B.connectors.find((x) => x.room === r.id);
    m = k ? { connector: k.id, level: String(c.level) } : null;
  }
  if (!m) { R.note = t("recWhyUnknown"); renderSheet(); return; }
  R.level = String(c.level);
  recMark(m);
}
function recInside(b) {
  const R = ui.rec;
  const r = R.r.goInside(b, recNow());
  R.pick = false;
  R.level = null;
  if (!r.ok && r.reason !== "already_inside") R.note = t("recWhyUnknown"); else R.note = null;
  ui.inOut = null;
  showSheet();
}
/** The recorded line so far, drawn as it grows. */
function drawRec() {
  recLayer.clearLayers();
  if (!ui.rec?.on) return;
  const line = ui.rec.r.line();
  if (line.length >= 2) Lf.polyline(line.map(ll), { color: "#c5221f", weight: 5, opacity: 0.85, dashArray: "6 6", interactive: false }).addTo(recLayer);
  if (ui.rec.first) Lf.circleMarker(ll(ui.rec.first), { radius: 6, color: "#fff", weight: 2, fillColor: "#c5221f", fillOpacity: 1, interactive: false }).addTo(recLayer);
}
/** Recording inside: the doors (and any stair or lift drawn only as a point) on the floor shown are buttons too. */
function drawRecMarks() {
  if (!ui.rec?.on || cur()?.type !== "rec" || ui.rec.r.state().mode !== "in") return;
  const c = view?.current();
  const B = c ? indoor.building(c.building) : null;
  if (!B || B.id !== ui.rec.r.state().building) return;
  const p = placeOfIn(B.id);
  const names = p ? doorChoices(p, B.id) : [];
  const add = (at, icon, title, m) => {
    const mk = Lf.marker(inLL(at), { icon: Lf.divIcon({ className: "in-conn-wrap", html: `<div class="in-conn tap rec-tap">${ic(icon)}</div>`, iconSize: [0, 0] }), interactive: true, keyboard: true, bubblingMouseEvents: false, title, alt: title, zIndexOffset: 400 }).addTo(inMarks);
    mk.on("click", (e) => { if (e.originalEvent) Lf.DomEvent.stop(e.originalEvent); recMark(m); });
    mk.getElement()?.setAttribute("role", "button");
    mk.getElement()?.setAttribute("data-rec", m.entrance ? `door:${m.entrance}` : `conn:${m.connector}`);
  };
  for (const e of indoor.entrances(B)) if (String(e.level) === String(c.level)) add(e.at, "door", t("recTapDoor", { name: names.find((d) => d.id === e.id)?.label ?? e.name ?? e.id }), { entrance: e.id });
  for (const k of B.connectors) if (!k.room && k.at && k.levels.includes(String(c.level))) add(k.at, k.kind === "elevator" ? "lift" : "stairs", t(k.kind === "elevator" ? "in_lift" : "in_stairs"), { connector: k.id, level: String(c.level) });
}

// ---- what students left, approved, for one purpose on this campus

async function loadStudentWays(purpose) {
  if (!online || !PURPOSE_KEY[purpose]) return false;
  const was = ui.stuWays[purpose];
  if (was && nowS() - was.at < 60) return false;
  try {
    const r = await (await fetch(`/api/campus/routes?campus=${campus.id}&purpose=${purpose}`)).json();
    if (r.ok) { ui.stuWays[purpose] = { at: nowS(), list: r.routes }; return true; }
  } catch { /* an older server */ }
  return false;
}
function studentWay(x) {
  const dec = decodeRoute(x.code);
  return dec.ok ? wayOf(dec.route, "student", { id: x.id, still: x.still }) : null;
}
/** "Ways other students walked": hidden with no server or none to show. */
function studentsBlock(purpose, skip = null) {
  if (!online) return "";
  const rows = (ui.stuWays[purpose]?.list ?? []).filter((x) => x.id !== skip).map((x) => {
    const W = studentWay(x);
    if (!W) return "";
    const who = [x.by ? t("wayByName", { name: x.by }) : t("wayByStudent"), x.still ? t("wayStill", { n: x.still }) : ""].filter(Boolean).join(" · ");
    return `<button type="button" class="row stu-way" data-act="way-student" data-p="${h(purpose)}" data-id="${Number(x.id)}"><span class="ico" aria-hidden="true">${ic("people")}</span><span class="t"><b dir="auto">${h(W.route.title)}</b><span>${h(wayFactsLine(W.d))}</span>${x.note ? `<span class="q" dir="auto">“${h(x.note)}”</span>` : ""}<span class="lab">${h(who)}</span></span></button>`;
  }).filter(Boolean);
  return rows.length ? `<h3 class="sec stu-title">${h(t("stuTitle"))}</h3>${rows.join("")}` : "";
}

// ---------- "What is happening right now?": a row of situations ----------
// In the search view (first, under the search box) and as the assistant's opening choices. Each one goes straight to
// what answers it: a building's walk-in form, the way out to a car, the food answer, the gifts, the way to the
// bookstore, convocation day, or the recorder.

const SITS = [
  { k: "room", key: "sit_room", icon: "door", purpose: "class" },
  { k: "ride", key: "sit_ride", icon: "car", purpose: "ride" },
  { k: "food", key: "sit_food", icon: "food" },
  { k: "gift", key: "sit_gift", icon: "bag", purpose: "shop" },
  { k: "books", key: "sit_books", icon: "library", purpose: "shop" },
  { k: "conv", key: "sit_conv", icon: "cap", purpose: "event" },
  { k: "leave", key: "sit_leave", icon: "share" },
];
const sitRows = () => `<h3 class="sec sit-title">${h(t("sitTitle"))}</h3>${SITS.map((x) => `<button type="button" class="row sit-row" data-act="sit" data-k="${x.k}"><span class="ico blue" aria-hidden="true">${ic(x.icon)}</span><span class="t"><b>${h(t(x.key))}</b></span></button>`).join("")}`;
/** The building a situation is about: the one whose card is open, else where the blue dot is or the nearest to it. */
function sitBuilding(k, top) {
  const fits = (p) => p?.kind === "building" && (k !== "room" || inOf(p));
  const open = top?.type === "place" ? lib.get(top.id) : null;
  const ob = open ? (open.kind === "building" ? open : lib.get(open.within ?? open.host ?? "")) : null;
  if (fits(ob)) return ob;
  if (!ui.me) return null;
  if (k === "room") {
    const b = inBuildingAt(ui.me);
    if (b) return placeOfIn(b);
    return [...IN.keys()].map((id) => lib.get(id)).filter(Boolean).map((p) => ({ p, m: ringGap(ui.me, p.rings) })).sort((a, c) => a.m - c.m)[0]?.p ?? null;
  }
  return lib.buildingAt(ui.me) ?? nearBuildings(ui.me, 1, 400)[0]?.b ?? null;
}
function setSitB(s, b, top = null) {
  Object.assign(s, { b: b.id, step: s.k === "room" ? "go" : "room", way: null, key: null, door: null, shown: null, doorAt: null });
  // a room's card open in that building: the room they came out of
  if (s.k === "ride" && top?.type === "place" && top.inner && placeOfIn(top.inner.b)?.id === b.id && inRoom(top.inner)) s.room = roomTitle(top.inner.b, inRoom(top.inner));
}
function bookWay() {
  const o = origin();
  const from = o?.id && lib.get(o.id) ? o.id : o?.gps ? namedAt(o.at) : null;
  const pr = makePreset({ kind: "bookstore", from, avoidSteps: Boolean(state.noSteps) }, PCTX);
  if (!pr.ok) return null;
  const start = lib.get(pr.route.from);
  return wayOf({ ...pr.route, title: t("wayTitleBooks", { from: start ? nameOf(start) : "" }).slice(0, ROUTE_LIMITS.title) }, "preset", { kind: "bookstore" });
}
function convWay(role) {
  const pr = makePreset({ kind: "convocation", role, from: "uoft-qp-nw" }, PCTX);
  if (!pr.ok) { toast(t("routeNone")); return; }
  openWay(wayOf({ ...pr.route, title: t(`wayTitleConv_${role}`).slice(0, ROUTE_LIMITS.title) }, "preset", { kind: "conv", stops: pr.stops }), { purpose: "event" });
}
function runSit(k) {
  const X = SITS.find((x) => x.k === k);
  if (!X) return;
  if (ui.search) closeSearch();
  if (ui.chat) { ui.chat = false; renderChat(); }
  endGuide();
  signal(`need:sit_${k}`, { every: true });
  if (k === "food") { ui.chat = true; renderChat(); say2("#taste", t("agStartHungry")); signal("ask:open"); loadAllStars(); return; }
  if (k === "leave") { openRecorder(); return; }
  if (k === "gift") {
    runSearch("gift", { chip: true, label: t("sit_gift") });
    const s = cur();
    if (s?.type === "results") { s.sit = "shop"; renderSheet(); loadStudentWays("shop").then((ch) => { if (ch && cur() === s && !drag) renderSheet(); }); }
    return;
  }
  if (k === "books") { const W = bookWay(); if (W) { openWay(W, { purpose: "shop" }); return; } }
  const top = cur();
  const s = { type: "sit", k, stop: "half", base: "half", step: k === "books" ? "none" : k === "conv" ? "conv" : "which", q: "" };
  if (k === "room" || k === "ride") { const b = sitBuilding(k, top); if (b) setSitB(s, b, top); }
  setSheets([...ui.sheets.filter((x) => x.type !== "sit"), s]);
  fitSit(s);
  if (X.purpose) loadStudentWays(X.purpose).then((ch) => { if (ch && cur() === s && !drag) renderSheet(); });
  if (s.step === "room") setTimeout(() => $("#sitroom")?.focus({ preventScroll: true }), 0);
}
function fitSit(s) {
  const p = s.b ? lib.get(s.b) : null;
  if (s.way) { fitWay(s.way); return; }
  if (p) fitTo([...p.rings.flat(), ...(s.doorAt ? [s.doorAt] : [])], { maxZoom: 18 });
}
function sitWhichHtml(s) {
  const c = map.getCenter();
  const at = ui.me ?? xy(c.lat, c.lng);
  let list;
  if (s.k === "room") list = [...IN.keys()].map((id) => lib.get(id)).filter(Boolean).map((b) => ({ b, m: Math.round(ringGap(at, b.rings)) })).sort((a, d) => a.m - d.m);
  else if (s.q?.trim()) {
    const seen = new Set();
    list = [];
    for (const r of finder.find(s.q, { limit: 12 }).results) {
      const b = r.place.kind === "building" ? r.place : lib.get(r.place.within ?? r.place.host ?? "");
      if (b?.kind === "building" && !seen.has(b.id)) { seen.add(b.id); list.push({ b, m: Math.round(ringGap(at, b.rings)) }); }
    }
  } else {
    list = nearBuildings(at, 6, 600);
    if (!list.length) list = nearBuildings(lib.centre, 6, 2000);
  }
  const rows = list.map(({ b, m }) => `<button type="button" class="row" data-act="sit-b" data-id="${h(b.id)}"><span class="ico" aria-hidden="true">${ic(iconOf(b))}</span><span class="t"><b>${h(nameOf(b))}</b><span>${h(subOf(b))}</span></span><span class="d">${h(t("metres", { m }))}</span></button>`).join("");
  const field = s.k === "ride"
    ? `<form class="lost-door" id="sitpick" autocomplete="off"><label class="lost-q" for="sitq">${h(t("sitWhich"))}</label><div class="lost-in"><input id="sitq" type="search" enterkeyhint="search" spellcheck="false" placeholder="${h(t("lostPickPh"))}" value="${h(s.q ?? "")}"></div></form>`
    : `<p class="line"><b>${h(t("sitWhich"))}</b></p><p class="line quiet">${h(t("sitWhichIn"))}</p>`;
  return `${field}<div id="sitlist">${rows || `<p class="line quiet">${h(t("resNone"))}</p>`}</div>`;
}
/** The walk-with-you number, for the top of the pick-up card after dark (as on the "I'm lost" sheet). */
function walkWithYou() {
  const tel = (x) => x.replace(/[^0-9+]/g, "");
  return `<div class="lost-safe" role="group" aria-label="${h(t("lostSafeLabel"))}"><a class="btn" href="tel:${tel(SAFETY.walkTel)}" data-act="lost-call">${ic("phone", "sm")}<span>${h(t("lostCall", { name: walkName(), tel: SAFETY.walkTel }))}</span></a><p>${h(t(`lostWalk_${campus.id}`))}</p></div>`;
}
/** Where a place the university names is: Parking Lot A from the open map's lot of that name, a lay-by at its building. */
function pickupAt(x) {
  if (x.parking) return (BASE.parking ?? []).find((q) => q.name === x.parking)?.at ?? null;
  if (x.anchor?.code) { const b = lib.byCode.get(x.anchor.code)?.place; return b ? b.pin ?? b.at : null; }
  return null;
}
/** Quiet lines under the door: what the university names, dated notices from the same page, taxi stands on the open map. */
function pickupOfficial(p) {
  const pu = campus.pickup;
  const from = p.pin ?? p.at;
  const out = [];
  if (!pu) out.push(`<p class="line quiet ride-official-line">${h(t("rideNoOfficial"))}</p>`);
  else {
    const names = pu.places.map((x) => { const at = pickupAt(x); return `${say(x.names)}${at ? ` (${t("metres", { m: Math.round(dist(at, from)) })})` : ""}`; });
    out.push(`<p class="line quiet ride-official-line">${h(t("rideOfficial", { list: listJoin(names) }))}</p>`);
    const more = pu.places.map((x) => {
      const at = pickupAt(x);
      const acts = at ? `<br><button type="button" class="linkbtn" data-act="ride-pin" data-k="${h(x.id)}">${h(t("lostShowDoor"))}</button> <button type="button" class="linkbtn" data-act="ride-pin-go" data-k="${h(x.id)}">${h(t("navBtn"))}</button>` : x.pin === false ? `<br><span class="quiet">${h(t("rideNoPin"))}</span>` : "";
      return `<p class="line"><b>${h(say(x.names))}</b>${(x.facts ?? []).map((f) => `<br>${h(say(f.t))}${srcLine(f)}`).join("")}${acts}</p>`;
    }).join("");
    out.push(`<details class="ride-official"><summary>${h(t("rideOfficialMore"))}</summary>${pu.intro ? `<p class="line">${h(say(pu.intro.t))}${srcLine(pu.intro)}</p>` : ""}${more}</details>`);
    for (const n of pu.notices ?? []) out.push(`<p class="line quiet ride-notice">${h(t("rideNoticeOn", { date: say(n.date) }))} ${h(say(n.t))}${srcLine(n)}</p>`);
  }
  const taxi = (BASE.taxi ?? []).map((x) => ({ x, m: Math.round(dist(x.at, from)) })).filter((x) => x.m <= 800).sort((a, b) => a.m - b.m)[0];
  if (taxi) out.push(`<p class="line quiet ride-taxi">${h(t("rideTaxi", { m: taxi.m }))} <button type="button" class="linkbtn" data-act="ride-taxi">${h(t("lostShowDoor"))}</button><span class="src">${h(t("basisOsm"))}</span></p>`);
  return out.join("");
}
/** The other ways out, one tap down: each door with what is outside it, and a button to go out by that one instead. */
function otherDoors(p, key) {
  const doors = exits.of(p).doors.filter((x) => x.key !== key);
  if (!doors.length) return `<p class="line quiet">${h(t("rideNoOthers"))}</p>`;
  return `<div class="exits">${doors.map((x) => `<div class="exit"><span class="ico" aria-hidden="true">${ic("door")}</span><div class="t"><b>${h(cap(doorTitle(x)))}</b>${x.name && x.name !== cap(doorTitle(x)) ? `<span class="dname">${h(x.name)}</span>` : ""}<span class="out">${h(outsideText(x))}</span><span class="acts"><button type="button" class="linkbtn" data-act="ride-door" data-k="${h(x.key)}">${h(t("rideUseDoor"))}</button></span></div></div>`).join("")}</div>`;
}
/** The number part of what was typed ("IC 130" → "130"), for the floor it suggests. */
const roomNumber = (x) => (/([A-Za-z]?\d[\w-]*)\s*$/.exec(String(x ?? "").trim()) ?? [])[1] ?? null;
/**
 * "Go out by this door": one door, the way to it from the room (when the inside is drawn), what is outside it. The other
 * ways out are one row down; what the university names for pick-ups, and its dated notice, are quiet lines under it.
 */
function rideCard(s) {
  const p = lib.get(s.b);
  const B = inOf(p);
  const typed = String(s.room ?? "").trim();
  const hit = typed && B ? indoor.findRoom(B, typed) : null;
  const key = `${p.id}|${hit ? hit.room.id : ""}|${s.door ?? ""}|${state.lang}|${state.noSteps ? 1 : 0}|${uni ? 1 : 0}`;
  if (s.key !== key) {
    s.key = key;
    s.way = null;
    s.accOut = null;
    let door = s.door;
    // "Avoid steps" on and no door chosen: out by the door the university marks accessible nearest the usual one
    if (!door && state.noSteps && uni) {
      const usual = exits.pickup(p)?.door ?? exits.of(p).doors[0] ?? null;
      const acc = accDoorNear(p, usual?.at ?? p.at);
      if (acc && acc.door.key !== usual?.key && doorOf(p, acc.door.key)) { door = acc.door.key; s.accOut = door; }
    }
    const pk = door ? null : makePreset({ kind: "pickup", building: p.id, room: hit ? typed : null }, PCTX);
    s.doorKey = door ?? pk?.door?.key ?? exits.pickup(p)?.door?.key ?? exits.of(p).doors[0]?.key ?? null;
    if (pk?.ok) s.way = wayOf({ ...pk.route, title: t("wayTitleRide", { name: nameOf(p) }).slice(0, ROUTE_LIMITS.title) }, "preset", { kind: "pickup" });
    else if (door && hit) {
      // a door the person chose (or the accessible one): the way to it inside, when the plan has one
      const d = doorOf(p, door);
      const r = d?.mapped ? indoor.routeInside(hit.building, { from: hit, to: { entrance: d.key } }) : null;
      if (r?.ok) s.way = wayOf({ format: "seeya-route/1", campus: campus.id, purpose: "ride", title: t("wayTitleRide", { name: nameOf(p) }).slice(0, ROUTE_LIMITS.title), note: "", by: "", from: p.id, to: p.id, parts: [{ kind: "in", sec: null, building: hit.building, marks: marksOf(r, { room: hit.room.id, level: hit.level }, { entrance: d.key }) }] }, "preset", { kind: "pickup" });
    }
  }
  const d = doorOf(p, s.doorKey) ?? exits.of(p).doors[0] ?? null;
  s.doorAt = d?.at ?? null;
  const out = [];
  if (!d) out.push(`<p class="line">${h(t("exitsSides"))}</p>`);
  else {
    out.push(`<div class="ride-door"><p class="ride-door-t"><b>${h(cap(doorTitle(d)))}</b>${d.name && d.name !== cap(doorTitle(d)) ? ` <span class="quiet">${h(d.name)}</span>` : ""}${accLabel(p, d.key)}</p>`);
    if (s.accOut === d.key) out.push(`<p class="line ride-acc">${h(t("rideAcc"))}</p>`);
    if (hit) out.push(`<p class="line">${ic("door", "sm")} ${h(t("rideFromRoom", { room: roomTitle(B, hit.room) }))}</p>`);
    else if (typed && B) {
      // a room the partial plan does not have: the floor its number suggests, when it suggests one, then why the way starts at the door
      const f = floorOf(roomNumber(typed) ?? "");
      const fl = f ? `${f === "B" ? t("rideFloorPartB", { room: typed }) : t("rideFloorPart", { room: typed, n: f })} ` : "";
      out.push(`<p class="line quiet ride-notonplan">${h(fl)}${h(t("rideRoomNotOnPlan"))}</p>`);
    }
    else if (!B) {
      const f = typed ? floorOf(roomNumber(typed) ?? "") : null;
      out.push(`<p class="line quiet ride-noinside">${h(t("rideNoInside"))}${f ? ` ${h(f === "B" ? t("rideFloorB", { room: typed }) : t("rideFloor", { room: typed, n: f }))}` : ""}</p>`);
    }
    if (s.way) out.push(`<p class="line way-facts">${ic("walk", "sm")} ${h(wayFactsLine(s.way.d))}</p><div class="actions ride-acts"><button type="button" class="pill primary" data-act="ride-walk">${ic("start", "sm")}${h(t("wayWalk"))}</button><button type="button" class="pill" data-act="ride-card">${ic("list", "sm")}${h(t("rideSeeWay"))}</button><button type="button" class="pill" data-act="ride-send">${ic("share", "sm")}${h(t("waySend"))}</button></div>`);
    else out.push(`<p class="line"><button type="button" class="linkbtn" data-act="ride-show">${h(t("lostShowDoor"))}</button></p>`);
    out.push(`<p class="line ride-out">${h(outsideText(d))}</p>`);
    const pk = exits.pickup(p);
    const city = CITY[campus.id] ? `, ${CITY[campus.id]}` : "";
    const addr = pk?.addr ? `${pk.addr}${city}` : pk?.near ? t("lostPickupNear", { name: nameOf(p), addr: `${pk.near.addr}${city}` }) : null;
    if (addr) out.push(`<p class="line ride-addr">${ic("pin", "sm")} <span>${h(addr)}</span> <button type="button" class="linkbtn" data-act="ride-copy" data-v="${h(addr)}">${ic("copy", "sm")} ${h(t("lostCopy"))}</button></p>`);
    out.push("</div>");
  }
  out.push(`<details class="ride-others"><summary>${h(t("rideOthers"))}</summary>${otherDoors(p, d?.key)}${emExitsHtml(p, { act: false })}</details>`);
  out.push(nearSafety(d?.at ?? p.pin ?? p.at, p));
  out.push(pickupOfficial(p));
  // a Wheel-Trans stop the university's map names, within 600 m: one quiet line
  const wt = uni ? uni.wheelTrans.map((x) => ({ x, m: Math.round(dist(x.at, d?.at ?? p.at)) })).filter((x) => x.m <= 600).sort((a, b) => a.m - b.m)[0] : null;
  if (wt) out.push(`<p class="line quiet ride-wt">${h(t("rideWheelTrans", { name: wt.x.name.replace(/^Wheel Trans Stop\s*·\s*/i, ""), m: wt.m }))}${uniSrc(wt.x.spot)}</p>`);
  return { top: evening() ? `<div class="lost-pin top">${walkWithYou()}</div>` : "", body: out.join("") };
}
/** What the university's Fall Convocation layer has that the page did not: each a place, each saying where it is from. */
function convUniRows() {
  const added = uni?.conv.added ?? [];
  if (!added.length) return "";
  return `<h3 class="sec conv-uni">${h(t("convUniTitle"))}</h3>${added.map((p) => `<button type="button" class="row conv-uni-row" data-act="open-push" data-id="${h(p.id)}"><span class="ico" aria-hidden="true">${ic("cap")}</span><span class="t"><b>${h(p.title)}</b><span class="lab">${h(t("uk_conv"))} · ${h(t("srcUni", { date: uni.fetched }))}</span></span></button>`).join("")}`;
}
function convHtml() {
  const out = [];
  if (campus.id !== "utsg") out.push(`<p class="line conv-other"><b>${h(t("convOther"))}</b><span class="src">${h(t("basisOfficial", { date: "2026-12-09" }))} · <a href="https://www.registrar.utoronto.ca/convocation/graduating-students/" target="_blank" rel="noopener noreferrer">U of T Office of Convocation · Graduating Students</a></span></p><p class="line"><button type="button" class="btn primary" data-act="sit-conv-sg">${ic("cap", "sm")} ${h(t("convSwitch"))}</button></p>`);
  out.push(`<p class="line">${h(t("agCeremony"))}</p><p class="line"><a class="btn" href="./index.html#/day">${h(t("ceremonyLink"))}</a></p>`);
  if (campus.id === "utsg") out.push(`<h3 class="sec">${h(t("convWays"))}</h3>${["grad", "guest", "view"].map((r) => `<button type="button" class="row" data-act="conv-way" data-v="${r}"><span class="ico blue" aria-hidden="true">${ic("walk")}</span><span class="t"><b>${h(t(`wayTitleConv_${r}`))}</b><span>${h(t("convFrom"))}</span></span></button>`).join("")}`);
  out.push(convUniRows());
  return out.join("");
}
function sitSheet(s) {
  const X = SITS.find((x) => x.k === s.k);
  const p = s.b ? lib.get(s.b) : null;
  let title = t(X.key);
  let icon = X.icon;
  let top = "";
  let body = "";
  const change = p ? `<p class="line"><button type="button" class="linkbtn" data-act="sit-change">${h(t("sitChange"))}</button></p>` : "";
  if (s.step === "which") body = sitWhichHtml(s);
  else if (s.step === "go") body = `${walkInForm(p)}<p class="line"><button type="button" class="linkbtn" data-act="sit-roomcard">${ic("list", "sm")} ${h(t("sitRoomCard"))}</button></p>${change}`;
  else if (s.step === "room") {
    body = `<form class="lost-door" id="sitroomform" autocomplete="off"><label class="lost-q" for="sitroom">${h(t("rideRoomAsk"))}</label>
        <div class="lost-in"><input id="sitroom" type="text" enterkeyhint="go" autocapitalize="characters" spellcheck="false" value="${h(s.room ?? "")}" placeholder="${h(t("rideRoomPh"))}"><button type="submit" class="btn primary">${h(t("walkInGo"))}</button></div></form>
      <p class="line"><button type="button" class="linkbtn" data-act="sit-noroom">${h(t("rideNoRoom"))}</button></p>${change}`;
  } else if (s.step === "out") {
    const r = rideCard(s);
    title = t("rideOutTitle");
    icon = "out";
    top = r.top;
    body = r.body + change;
  } else if (s.step === "conv") body = convHtml();
  else body = `<p class="line">${h(t("sitBooksNone"))}</p>`;
  const sub = p ? `${nameOf(p)}${s.step === "out" && s.room ? ` · ${s.room}` : ""}` : "";
  return `<div class="sh-top">${grip()}<div class="sh-head sh-drag"><span class="ico blue" aria-hidden="true">${ic(icon)}</span><h2>${h(title)}${sub ? `<span class="sub">${h(sub)}</span>` : ""}</h2>${closeBtn()}</div>${top}</div>
    <div class="sh-body">${body}${X.purpose && s.step !== "which" ? studentsBlock(X.purpose) : ""}</div>`;
}
function drawSit(s) {
  const p = s.b ? lib.get(s.b) : null;
  if (p) markPlace(p, { pin: false });
  if (s.way) drawWay(s.way);
  if (s.step === "out" && s.doorAt) Lf.marker(ll(s.doorAt), { icon: Lf.divIcon({ className: "", html: '<div class="door-n on">1</div>', iconSize: [28, 28], iconAnchor: [14, 14] }), interactive: false, keyboard: false, zIndexOffset: 300 }).addTo(layers.pins);
  if (s.shown) Lf.marker(ll(s.shown), { icon: pinIcon(""), interactive: false, keyboard: false }).addTo(layers.pins);
}
/** Row 1's way to a room as a card ("Send to a friend"): the room preset, from the door the form says. */
function sitRoomCard(s) {
  const form = $("#walkinform");
  const p = lib.get(s.b);
  const b = inOf(p);
  if (!form || !b) return;
  const q = form.elements.room.value.trim();
  const note = (k, vars) => { ui.walkIn = { b, room: q, door: form.elements.door.value, note: t(k, vars) }; renderSheet(); $("#wiroom")?.focus(); };
  if (!q) { note("walkInNeed"); return; }
  const hit = indoor.findRoom(b, q);
  if (!hit) { note("walkInNone", { q }); return; }
  const chosen = form.elements.door.value !== form.dataset.def;
  const sf = state.noSteps && !chosen ? stepFreeDoor(b, hit.room, form.elements.door.value) : null;
  const door = sf?.door ?? form.elements.door.value;
  const pr = makePreset({ kind: "room", building: p.id, room: q, entrance: door, avoidStairs: Boolean(state.noSteps) }, PCTX);
  if (!pr.ok) { note("walkInNoWay", { room: roomTitle(b, hit.room) }); return; }
  const label = doorChoices(p, b).find((x) => x.id === door)?.label ?? cap(t("inDoor"));
  const W = wayOf({ ...pr.route, title: t("wayTitleRoom", { door: label, room: roomTitle(b, hit.room) }).slice(0, ROUTE_LIMITS.title) }, "preset", { kind: "room", doorWhy: sf?.why ?? null });
  openWay(W, { purpose: "class" });
}

// ---------- the conversation ----------

const fill = (v = {}) => Object.fromEntries(Object.entries(v).map(([k, val]) => [k, typeof val === "string" && /^ag[A-Z]/.test(val) && STR.en[val] ? t(val) : val ?? ""]));

function agentMessage(out) {
  return {
    from: "ag",
    lines: out.lines.filter((l) => l.k).map((l) => t(l.k, fill(l.v))),
    facts: out.lines.filter((l) => l.fact).map((l) => ({ text: say(l.fact.t), src: srcLine(l.fact) })),
    chips: (out.chips ?? []).map((c) => ({ label: t(c.k, fill(c.v)), send: c.send })),
    cards: out.cards ?? [],
    trace: (out.trace ?? []).map((x) => t(x.k, fill(x.v))),
    safety: out.action?.type === "safety",
    link: out.link ?? null,
  };
}

function say2(text, label) {
  state.chat.push({ from: "me", lines: [label ?? text] });
  const before = state.session?.last;
  const out = agent.reply(state.session, text, { from: origin()?.at ?? null, popular: ui.popular, popularTotal: ui.popularTotal, ratings: ui.ratings });
  state.session = out.session;
  const reply = agentMessage(out);
  state.chat.push(reply);
  save();
  speak(reply.lines[0] ?? reply.facts[0]?.text);
  signal("ask:msg", { every: true });
  if (out.miss) signal("ask:none", { every: true });
  // A taste counts when it was chosen, whether typed or tapped. "Three more" and "pick a taste" are menu chips.
  if (["#more", "#taste"].includes(text)) signal(`ask:taste-${text.slice(1)}`, { every: true });
  else if (out.session?.last && (out.session.last !== before || text === `#${out.session.last}`)) signal(`ask:taste-${String(out.session.last).slice(0, 18)}`, { every: true });
  renderChat();
}

function renderChat() {
  const el = $("#chat");
  schedSync();
  if (!ui.chat) { el.hidden = true; document.body.classList.remove("chatting"); return; }
  document.body.classList.add("chatting");
  el.hidden = false;
  if (!state.chat.length) { const out = agent.reply({}, "", {}); state.session = out.session; state.chat.push(agentMessage(out)); save(); }
  const last = state.chat.length - 1;
  const log = state.chat.map((m, i) => {
    if (m.from === "me") return `<div class="msg me">${h(m.lines[0])}</div>`;
    const text = [...m.lines.map((x) => `<p>${h(x)}</p>`), ...(m.facts ?? []).map((f) => `<p>${h(f.text)}${f.src}</p>`)].join("");
    const safety = m.safety ? `<p><a class="btn danger" href="tel:${SAFETY.tel.replace(/[^0-9+]/g, "")}">${ic("phone", "sm")} ${h(t("callBtn", { tel: SAFETY.tel }))}</a></p><p><a class="btn" href="tel:${SAFETY.walkTel.replace(/[^0-9+]/g, "")}">${ic("phone", "sm")} ${h(t("callBtn", { tel: SAFETY.walkTel }))}</a></p>` : "";
    const link = m.link?.type === "ceremony" ? `<p><a class="btn primary" href="./index.html#/day">${h(t("ceremonyLink"))}</a></p>` : m.link?.type === "url" ? `<p>${extLink(m.link.url, t("openLink"), "btn")}</p>` : "";
    const trace = m.trace?.length ? `<details><summary>${h(t("traceTitle"))}</summary><ul>${m.trace.map((x) => `<li>${h(x)}</li>`).join("")}</ul></details>` : "";
    const cards = m.cards?.length ? `<div class="cards">${m.cards.map((c) => {
      const p = lib.get(c.id);
      return p ? `<button type="button" class="card" data-act="card" data-id="${h(c.id)}"><span class="ico" aria-hidden="true">${ic(iconOf(p))}</span><span class="t"><b>${h(nameOf(p))}</b><span>${h([c.metres !== null && c.metres !== undefined ? t("metres", { m: c.metres }) : "", subOf(p)].filter(Boolean).join(" · "))}</span>${starsLine(p)}</span><span class="go">${h(t("viewCard"))}</span></button>` : "";
    }).join("")}</div>` : "";
    const chips = i === last && m.chips?.length ? `<div class="quick">${m.chips.map((c) => `<button type="button" data-act="chip-send" data-send="${h(c.send)}" data-label="${h(c.label)}">${h(c.label)}</button>`).join("")}</div>` : "";
    return `<div class="msg ag">${text}${safety}${link}${trace}</div>${cards}${chips}`;
  }).join("");
  el.innerHTML = `<div class="ch-head"><span class="face" aria-hidden="true">${ic("chat")}</span><b>${h(t("agentName"))}</b>${roundBtn("chat-clear", "trash", t("clearChat"))}${roundBtn("chat-fold", "down", t("fold"))}</div>
    <div class="ch-log" id="chlog">${log}</div><div class="ch-note">${h(t("chatSaved"))}</div>
    <form class="ch-in" id="chatform"><input id="say" type="text" enterkeyhint="send" autocomplete="off" placeholder="${h(t("agentPh"))}" aria-label="${h(t("agentPh"))}"><button type="submit" aria-label="${h(t("send"))}">${ic("send")}</button></form>`;
  const logEl = $("#chlog");
  logEl.scrollTop = logEl.scrollHeight;
}

// ---------- search ----------

function runSearch(text, { chip = false, label = null } = {}) {
  const mode = ui.search?.mode ?? "find";
  if (mode === "class") {
    // the room of a class: a room the inside map has, else a timetable room ("BA 1160"), else the first place found
    const found = finder.find(text, { from: origin()?.at ?? null, limit: 8 });
    const rh = roomHit(text, found);
    closeSearch();
    if (rh) { setClassRoom({ id: placeOfIn(rh.b).id, inner: rh }); return; }
    if (found.kind === "room") { setClassRoom({ id: found.results[0].place.id, code: found.room.code, num: found.room.room }); return; }
    const first = found.results[0]?.place;
    const b = first ? (first.kind === "building" ? first : lib.get(first.within ?? first.host ?? "") ?? first) : null;
    if (b) setClassRoom({ id: b.id });
    else { ui.classDraft = { ...(ui.classDraft ?? {}), note: t("clsRoomNone", { q: text.trim() }) }; renderSheet(); }
    return;
  }
  if (mode !== "find") {
    const found = finder.find(text, { from: origin()?.at ?? null, limit: 8 });
    const rh = ui.dir || mode === "from" ? roomHit(text, found) : null;
    if (rh && mode === "to" && ui.dir) { closeSearch(); ui.dir.to = { id: placeOfIn(rh.b).id, inner: rh }; showSheet(); fitDir(); return; }
    if (rh && mode === "from") { closeSearch(); setStart({ id: placeOfIn(rh.b).id, inner: rh }); return; }
    const first = found.results[0]?.place;
    if (first) pickPlace(first.id);
    return;
  }
  const found = finder.find(text, { from: origin()?.at ?? null, limit: 20 });
  // a room the inside of a building has: straight to it, ahead of the floor a room number would usually mean
  const rh = roomHit(text, found);
  if (rh) {
    if (ui.search) closeSearch();
    if (!chip) remember({ q: text.trim() });
    signal("search:room", { every: true });
    openRoom(rh);
    return;
  }
  if (ui.search) closeSearch();
  if (found.kind === "none" && !text.trim()) return;
  if (found.kind === "name") found.results = found.results.slice(0, 8);
  if (!chip) remember({ q: text.trim() });
  const top = found.results;
  const clear = top.length === 1 || (top.length > 1 && top[0].score !== undefined && top[1].score !== undefined && top[0].score - top[1].score > 0.25);
  // One clear answer: straight to the place.
  if (top.length && (found.kind === "room" || found.kind === "code" || (found.kind === "name" && clear))) {
    signal(`search:${found.kind}`, { every: true });
    openPlace(top[0].place.id, { room: found.room ?? null });
    return;
  }
  signal(found.results.length || ["pointer", "link", "urgent"].includes(found.kind) ? `search:${found.kind}` : found.kind === "unplaced" ? "search:unplaced" : "search:none", { every: true });
  if (found.intent) signal(`need:${found.intent.id}`, { every: true });
  const s = { type: "results", found, q: label ?? text.trim(), text: text.trim(), stop: "half", base: "half", taste: null, byStars: false };
  resetSheets(s);
  fitResults();
  // with a server: the stars of the places to eat in the list, and what students said about this kind of thing
  if (online) {
    const hint = found.kind === "category" ? found.intent?.hint : null;
    Promise.all([loadStars(resultRows(s).map((r) => r.place.id).filter((id) => isFood(lib.get(id)))), hint ? loadKindHints(hint, { force: true }) : false])
      .then(([a, b]) => { if ((a || b) && cur() === s && !drag) renderSheet(); });
  }
}
function fitResults() {
  const s = cur();
  if (s?.type !== "results") return;
  const pts = resultRows(s).map((r) => r.place.pin ?? r.place.at);
  if (pts.length) fitTo(pts);
}

// ---------- events ----------

document.addEventListener("input", (e) => {
  if (e.target.id === "q") renderSuggest();
  if (e.target.id === "lostb") {
    // choosing a building: the list follows the typing; the field keeps the keyboard
    const s = cur();
    if (s?.type !== "lost") return;
    s.q = e.target.value;
    s.only = null;
    const pos = e.target.selectionStart;
    renderSheet();
    const f = $("#lostb");
    if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(pos, pos); } catch { /* a search field may refuse */ } }
  }
  if (e.target.id === "lostq") { const s = cur(); if (s?.type === "lost") s.typed = e.target.value; }
  if (e.target.id === "sitq") {
    const s = cur();
    if (s?.type !== "sit") return;
    s.q = e.target.value;
    const pos = e.target.selectionStart;
    renderSheet();
    const f = $("#sitq");
    if (f) { f.focus({ preventScroll: true }); try { f.setSelectionRange(pos, pos); } catch { /* a search field may refuse */ } }
  }
  if (e.target.id === "sitroom") { const s = cur(); if (s?.type === "sit") s.room = e.target.value; }
  if (e.target.form?.id === "wayform") { const s = cur(); if (s?.type === "wayform" && e.target.name) s.draft[e.target.name] = e.target.value; }
  if (e.target.id === "recplain" && ui.rec?.plain) ui.rec.plain.text = e.target.value;
  // "I just walked in": what was typed and chosen stays while the sheet is drawn again
  if (e.target.form?.id === "walkinform") { const f = e.target.form; ui.walkIn = { b: f.dataset.b, room: f.elements.room.value, door: f.elements.door.value, note: null }; }
  // the class being added keeps what was typed while its room is chosen in the search view
  if (e.target.form?.id === "clsform" && ["name", "start", "end"].includes(e.target.name)) ui.classDraft = { ...(ui.classDraft ?? {}), [e.target.name]: e.target.value };
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "searchform") runSearch($("#q").value);
  if (e.target.id === "chatform") { const v = $("#say").value.trim(); if (v) say2(v); }
  if (e.target.id === "lostform" && cur()?.type === "lost") lostByDoor(cur(), $("#lostq").value);
  if (e.target.id === "lostpick" && cur()?.type === "lost") $("#lostlist [data-act=\"lost-pick\"]")?.click();
  if (e.target.id === "walkinform") walkInSubmit(e.target);
  if (e.target.id === "sitroomform" && cur()?.type === "sit") { const s = cur(); s.room = $("#sitroom").value.trim(); s.step = "out"; showSheet(); fitSit(s); }
  if (e.target.id === "sitpick" && cur()?.type === "sit") $('#sitlist [data-act="sit-b"]')?.click();
  if (e.target.id === "wayform") e.target.querySelector('[data-act="wf-keep"]')?.click();
  if (e.target.classList.contains("hint")) {
    const form = e.target;
    const val = (k) => form.elements[k].value.trim();
    const body = { place: form.dataset.id, room: form.dataset.room || undefined, name: val("name") || undefined, floor: val("floor") || undefined, next: val("next") || undefined, via: val("via") || undefined, text: val("text") };
    if (body.text.length < 4 && !(body.name && (body.floor || body.next || body.via))) return; // nothing said yet
    if (!online) { toast(t("hintOffline")); return; }
    fetch("/api/campus/hints", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((r) => { toast(t(r.ok ? "hintThanks" : "hintOffline")); if (r.ok) { form.reset(); signal("use:campus_contrib", { every: true }); } }).catch(() => toast(t("hintOffline")));
  }
  if (e.target.classList.contains("tellform")) {
    // "Tell others what is here": a kind, and somewhere to find it. Held until a person has read it, like every note.
    const form = e.target;
    const val = (k) => form.elements[k].value.trim();
    const body = { place: form.dataset.id, kind: val("kind"), floor: val("floor") || undefined, next: val("next") || undefined, text: val("text") };
    if (!body.kind) { toast(t("tellNeedKind")); form.elements.kind.focus(); return; }
    if (body.text.length < 4 && !body.floor && (body.next ?? "").length < 2) { toast(t("tellNeedWhere")); form.elements.floor.focus(); return; }
    if (!online) { toast(t("hintOffline")); return; }
    fetch("/api/campus/hints", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json()).then((r) => {
        toast(t(r.ok ? "hintThanks" : r.error === "slow_down" ? "rateSlow" : "hintOffline"));
        if (r.ok) { form.reset(); form.closest("details")?.removeAttribute("open"); signal("use:campus_tell", { every: true }); }
      }).catch(() => toast(t("hintOffline")));
  }
  if (e.target.classList.contains("rate")) {
    const form = e.target;
    const id = form.dataset.id;
    const stars = ui.ratePick[id] ?? 0;
    const dish = form.elements.dish.value.trim();
    if (!stars) { toast(t("rateNeedStars")); form.querySelector(".starbtn")?.focus(); return; }
    if (!online) { toast(t("repOffline")); return; }
    rate(id, stars, dish).then(async (r) => {
      if (!r.ok) { toast(t(r.error === "slow_down" ? "rateSlow" : ["bad_dish", "long_dish"].includes(r.error) ? "rateBadDish" : "repOffline")); return; }
      state.rated[id] = stars;
      save();
      delete ui.ratePick[id];
      form.reset();
      signal("use:campus_rate", { every: true });
      toast(t(r.dish === "pending" ? "rateThanksDish" : "rateThanks"));
      await loadStars([id], { force: true });
      if (cur()?.type === "place" && cur().id === id) renderSheet();
    });
  }
  if (e.target.id === "clsform") {
    const form = e.target;
    const d = ui.classDraft ?? {};
    const name = form.elements.name.value.trim();
    const note = (k) => { ui.classDraft = { ...d, name, start: form.elements.start.value, end: form.elements.end.value, note: t(k) }; renderSheet(); };
    if (!name) { note("clsNeedName"); $('#clsform [name="name"]')?.focus(); return; }
    if (!d.room) { note("clsNeedRoom"); $('#sheet [data-act="cls-room"]')?.focus(); return; }
    if (parseTime(form.elements.start.value) === null) { note("clsNeedTime"); $('#clsform [name="start"]')?.focus(); return; }
    const c = cleanClass({ name, start: form.elements.start.value, end: form.elements.end.value, place: d.room.id, inner: d.room.inner, code: d.room.code, room: d.room.num, label: d.room.label }, { isPlace: (id) => Boolean(lib.get(id)) && isCampusPlaceId(id) });
    if (!c || state.classes.length >= MAX_CLASSES) { note("clsNeedTime"); return; }
    state.classes.push(c);
    state.classesDay = todayKey();
    save();
    ui.classDraft = null;
    renderSheet.last = null; // a fresh form
    renderSheet();
    toast(t("clsAdded", { name: c.name }));
    signal("use:classes_add", { every: true });
  }
});
document.addEventListener("keydown", (e) => {
  dropFloorHint();
  if (e.key === "Escape" && ui.guide) { e.preventDefault(); endGuide(); return; }
  if (e.key !== "Escape" || !$("#welcome").hidden) return;
  if (closeTop()) { e.preventDefault(); schedSync(); }
});
// A tap anywhere puts away the line beside the floor buttons; a tap outside the guide's card ends the guide and
// still does what it does, so the guide never stands between a person and the map.
function outsideTap(e) {
  dropFloorHint();
  if (ui.guide && !$("#guide").contains(e.target)) endGuide();
}
document.addEventListener("pointerdown", outsideTap, true);
document.addEventListener("click", outsideTap, true);
window.addEventListener("resize", () => { if (ui.guide) placeGuide(); floorHint(); });
document.addEventListener("click", (e) => {
  if (Date.now() - ui.dragged < 400 && e.target.closest("#sheet")) { e.preventDefault(); return; } // the end of a drag is not a tap
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  const s = cur();
  if (act === "pick-lang") {
    useLang(el.dataset.v).then((ok) => {
      if (!ok) { toast((WELCOME[el.dataset.v] ?? WELCOME.en).notReady); return; }
      state.welcomed = true;
      save();
      renderWelcome();
      renderTop();
      renderSearchShell();
      renderSheet();
      renderNote();
      // the first look is the whole campus; a link to the demonstration has already put it on its building
      if (ui.demo) { renderNavTop(); ui.walkKey = null; syncIndoor(); } else fitCampus();
      signal(`lang_ui:${state.lang}`);
      if (!state.guided && !ui.demo) setTimeout(() => { if (!state.guided && !ui.nav) startGuide(); }, 300);
    });
  } else if (act === "want-lang") { signal(`lang_want:${el.dataset.v}`, { every: true }); el.classList.add("sent"); toast(`${WELCOME.zh.noted} ${WELCOME.en.noted}`); }
  else if (act === "campus") switchCampus(el.dataset.v);
  else if (act === "guide") { if (s?.type === "lang") popSheet(); setTimeout(() => startGuide({ from: $('[data-act="lang"]') }), 0); }
  else if (act === "guide-next") guideStep(1);
  else if (act === "guide-back") guideStep(-1);
  else if (act === "guide-skip") endGuide();
  else if (act === "events") { if (ui.search) closeSearch(); resetSheets({ type: "events" }); signal("need:events", { every: true }); }
  else if (act === "safety") openSafety();
  else if (act === "em-show") {
    // an emergency exit on the map: the building, its outline, that door
    const p = lib.get(id);
    const d = p ? exits.emergency(p).find((x) => x.key === el.dataset.k) : null;
    if (!d) return;
    ui.emShown = d.key;
    if (s && DRAG.has(s.type) && RANK[s.stop] > RANK.half) { s.stop = "half"; s.base = "half"; applyStop(); }
    drawOverlays();
    reveal(d.at, 19);
  }
  else if (act === "explore") { if (ui.search) closeSearch(); resetSheets({ type: "explore" }); signal("explore:open", { every: true }); }
  else if (act === "tour-start") {
    const { stops } = exploreStops();
    if (!stops.length) return;
    ui.tour = { stops: stops.map((p) => p.id), i: 0 };
    signal("explore:start", { every: true });
    const known = Boolean(origin());
    openPlace(stops[0].id);
    openDirections({ id: stops[0].id }, { ask: !known });
    if (ui.dir?.fromEnd) startNav();
  }
  else if (act === "search-open") openSearch("find");
  else if (act === "search-back") closeSearch();
  else if (act === "clear") { $("#q").value = ""; renderSuggest(); $("#q").focus(); }
  else if (act === "pill-clear") resetSheets(null);
  else if (act === "q") runSearch(el.dataset.q, { chip: [...CHIPS, ...EVERYDAY].some((c) => c.q === el.dataset.q && t(c.k) === el.dataset.label), label: el.dataset.label ?? null });
  else if (act === "recent-q") { $("#q").value = el.dataset.q; runSearch(el.dataset.q); }
  else if (act === "recent-clear") { state.recent = []; save(); renderSuggest(); }
  else if (act === "pick") pickPlace(id);
  else if (act === "pick-room") {
    const inner = { b: el.dataset.b, level: el.dataset.level, id: el.dataset.room };
    const mode = ui.search?.mode ?? "find";
    if (ui.search) closeSearch();
    if (mode === "to" && ui.dir) { ui.dir.to = { id: placeOfIn(inner.b).id, inner }; showSheet(); fitDir(); }
    else if (mode === "class") setClassRoom({ id: placeOfIn(inner.b).id, inner });
    else if (mode === "from") setStart({ id: placeOfIn(inner.b).id, inner });
    else { remember({ q: roomTitle(inner.b, inRoom(inner)) }); openRoom(inner); }
  }
  else if (act === "dir-room" && s?.inner) openDirections({ id: s.id, inner: s.inner });
  else if (act === "nav-room" && s?.inner) { openDirections({ id: s.id, inner: s.inner }, { ask: false }); startNav(); }
  else if (act === "nav-inside") goInside();
  else if (act === "demo") { const b = el.dataset.b || demoBuilding(); if (ui.guide) endGuide(); startDemo(b); }
  else if (act === "walkin-other" && s?.type === "nav") { s.other = true; renderSheet(); $("#wiroom")?.focus(); }
  else if (act === "in-out") toggleInOut();
  else if (act === "in-whole" && ui.walk) {
    // the whole floor, fitted; the walker's mark stays, and Re-centre comes back to it
    ui.follow = false;
    ui.selfMove = Date.now();
    fitFloor(ui.walk.b, view?.current()?.level ?? ui.walk.level);
    $("#recentre").hidden = false;
  }
  else if (act === "nav-outside") goOutside();
  else if (act === "lost-open") openLost();
  else if (act === "lost-gps" && s?.type === "lost") {
    signal("help:lost_gps", { every: true });
    if (ui.me) lostByGps(s);
    else {
      s.waitGps = true; s.note = null; if (ui.loc === "denied" || ui.loc === "outside") ui.loc = "idle"; renderSheet(); locate({ quiet: true });
      if (ui.loc === "slow") lostGpsFailed("lostGpsNo"); // the phone has been quiet for a while already: offer the list now
    }
  }
  else if (act === "lost-unknown" && s?.type === "lost") { signal("help:lost_unknown", { every: true }); s.q = ""; s.only = null; s.note = null; setLostStep(s, "pick", "full"); }
  else if (act === "lost-pick" && s?.type === "lost") setHere(s, { id, inner: null, how: "pick" });
  else if (act === "lost-again" && s?.type === "lost") { s.here = null; s.note = null; s.waitGps = false; setLostStep(s, "ask", "full"); }
  else if (act === "lost-skip" && s?.type === "lost") { s.here = null; s.note = null; setLostStep(s, "here", "full"); }
  else if (act === "lost-jump") { const k = $("#lost-known"); k?.scrollIntoView({ block: "start", behavior: still() ? "auto" : "smooth" }); k?.focus({ preventScroll: true }); }
  else if (act === "lost-show" && s?.type === "lost" && s.here) {
    // a door on the map, for a building with no way inside drawn
    const p = lib.get(s.here.id);
    const d = doorOf(p, el.dataset.k);
    if (!d) return;
    signal("help:lost_out", { every: true });
    if (RANK[s.stop] > RANK.half) { s.stop = "half"; s.base = "half"; applyStop(); }
    ui.doorShown = d.key;
    drawOverlays();
    reveal(d.at, 19);
  }
  else if (act === "lost-out" && s?.type === "lost" && s.here) {
    signal("help:lost_out", { every: true });
    openDirections({ id: s.here.id, door: el.dataset.k }, { from: lostFrom(s), ask: false });
  }
  else if (act === "lost-go" && s?.type === "lost") {
    signal("help:lost_known", { every: true });
    const from = lostFrom(s);
    const at = lostAt(s) ?? (s.here ? lib.get(s.here.id).at : ui.me ?? lib.centre);
    const k = el.dataset.k;
    let to = null;
    if (k === "student" && exits.student) to = { id: exits.student.id };
    else if (k === "bus") { const b = exits.nearest(at, "bus"); if (b) to = { at: b.at, label: b.name || (b.routes?.length ? stopWords(b) : t(b.kind === "loop" ? "lostToLoop" : "lostToBus")) }; }
    else if (k === "subway") { const x = lib.list().filter((q) => q.kind === "transit").sort((a, b) => dist(at, a.at) - dist(at, b.at))[0]; if (x) to = { id: x.id }; }
    else if (k === "in" && s.here) { const wi = wayInOf(lib.get(s.here.id)); if (wi) to = { id: s.here.id, door: wi.door.key }; }
    if (to) openDirections(to, { from, ask: !from });
  }
  else if (act === "lost-copy") { signal("help:lost_known", { every: true }); copyText(el.dataset.v); }
  else if (act === "lost-call") signal("help:lost_call", { every: true });
  else if (act === "nav-next" || act === "nav-floor") stepInside();
  else if (act === "floor-undo") {
    const u = ui.floorUndo;
    ui.floorUndo = null;
    $("#toast").hidden = true;
    if (u && inPart(ui.nav) === u.P) { u.P.idx = u.idx; renderNavTop(); renderSheet(); syncIndoor(); }
  }
  else if (act === "hint-class") { if (ui.search) { ui.search.hint = true; renderSuggest(); $("#q").focus(); } else openSearch("find", { hint: true }); }
  else if (act === "ask-food") { ui.chat = true; renderChat(); say2("#taste", t("agStartHungry")); signal("ask:open"); loadAllStars(); }
  else if (act === "taste") { s.taste = s.taste === el.dataset.v ? null : el.dataset.v; renderSheet(); drawOverlays(); fitResults(); }
  else if (act === "lang") { if (s?.type !== "lang") pushSheet({ type: "lang" }); }
  else if (act === "set-lang") { useLang(el.dataset.v).then((ok) => { if (!ok) return; renderTop(); renderSearchShell(); renderSheet(); renderNote(); signal(`lang_ui:${state.lang}`); if (langStatus() !== "draft" && cur()?.type === "lang") popSheet(); }); }
  else if (act === "set-pace") { state.pace = el.dataset.v === "slow" ? "slow" : "usual"; save(); renderSheet(); }
  else if (act === "toggle") { const k = el.dataset.k; if (["big", "hc", "speak", "noSteps", "shareWalks"].includes(k)) { state[k] = !state[k]; save(); applyPrefs(); renderSheet(); signal(`pref:${k.toLowerCase()}_${state[k] ? "on" : "off"}`, { every: true }); } }
  else if (act === "opt") {
    if (el.dataset.k === "noSteps") { state.noSteps = !state.noSteps; signal(`pref:nosteps_${state.noSteps ? "on" : "off"}`, { every: true }); }
    else state.pace = state.pace === "slow" ? "usual" : "slow";
    save();
    showSheet();
    fitDir();
  }
  else if (act === "walks-clear") { state.walks = []; save(); renderSheet(); }
  else if (act === "arrived") finishWalk();
  else if (act === "arrived-ok") arrivedDone();
  else if (act === "share-walks") {
    state.shareWalks = el.dataset.v === "yes";
    save();
    signal(`pref:sharewalks_${state.shareWalks ? "on" : "off"}`, { every: true });
    const walk = ui.pendingWalk;
    ui.pendingWalk = null;
    if (walk && state.shareWalks) sendWalk(walk);
    arrivedDone();
  } else if (act === "report") {
    if (!online) { toast(t("repOffline")); return; }
    shared("/api/reports").then((url) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ place: id, kind: el.dataset.kind }) }))
      .then((r) => r.json()).then(async (r) => { if (!r.ok) { toast(t("repOffline")); return; } await loadReports(true); toast(t("repThanks")); if (cur()?.type === "place") renderSheet(); })
      .catch(() => toast(t("repOffline")));
  }
  else if (act === "star") pickStars(el.closest("form"), id, Number(el.dataset.v));
  else if (act === "sort-stars" && s?.type === "results") { s.byStars = !s.byStars; renderSheet(); drawOverlays(); }
  else if (act === "study-vote") {
    if (!online) return;
    if (state.studied[id]) { toast(t("studyAlready")); return; }
    fetch("/api/campus/study", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ place: id }) })
      .then((r) => r.json()).then((r) => {
        if (!r.ok) { toast(t(r.error === "slow_down" ? "rateSlow" : "repOffline")); return; }
        state.studied[id] = true;
        save();
        ui.study[id] = r.n;
        toast(t(r.already ? "studyAlready" : "studyThanks"));
        signal("use:campus_study", { every: true });
        if (cur()?.type === "place") renderSheet();
      }).catch(() => toast(t("repOffline")));
  }
  else if (act === "open-push") openPlace(id, { push: true });
  else if (act === "classes") openClasses();
  else if (act === "cls-room") openSearch("class");
  else if (act === "cls-go") {
    // directions to that room (or building) from where the person is
    const c = state.classes.find((x) => x.id === el.dataset.k);
    if (c && lib.get(c.place)) openDirections(c.inner && inRoom(c.inner) ? { id: c.place, inner: c.inner } : { id: c.place });
  }
  else if (act === "cls-del") { state.classes = state.classes.filter((x) => x.id !== el.dataset.k); save(); renderSheet(); toast(t("clsRemoved")); }
  else if (act === "cls-clear") { state.classes = []; state.classesDay = null; save(); renderSheet(); }
  // situations, routes, recording and the leave-a-way form
  else if (act === "sit") runSit(el.dataset.k);
  else if (act === "sit-b" && s?.type === "sit") { const b = lib.get(id); if (b) { setSitB(s, b); showSheet(); fitSit(s); if (s.step === "room") setTimeout(() => $("#sitroom")?.focus({ preventScroll: true }), 0); } }
  else if (act === "sit-change" && s?.type === "sit") { Object.assign(s, { step: "which", b: null, way: null, key: null, door: null, shown: null, doorAt: null, room: "" }); showSheet(); }
  else if (act === "sit-noroom" && s?.type === "sit") { s.room = ""; s.step = "out"; showSheet(); fitSit(s); }
  else if (act === "sit-roomcard" && s?.type === "sit") sitRoomCard(s);
  else if (act === "sit-conv-sg") { try { localStorage.setItem(CAMPUS_KEY, "utsg"); } catch { /* this visit only */ } state.fitNext = true; save(); location.replace(`${location.pathname}?campus=utsg#sit=conv`); }
  else if (act === "conv-way") convWay(el.dataset.v);
  else if (act === "ride-walk" && s?.way) startWay(s.way);
  else if (act === "ride-card" && s?.way) openWay(s.way, { purpose: "ride" });
  else if (act === "ride-send" && s?.way) sendWay(s.way);
  else if (act === "ride-show" && s?.doorAt) { s.shown = null; drawOverlays(); reveal(s.doorAt, 19); }
  else if (act === "ride-door" && s?.type === "sit") { s.door = el.dataset.k; showSheet(); fitSit(s); $("#sheet .sh-body")?.scrollTo?.(0, 0); }
  else if (act === "ride-copy") copyText(el.dataset.v);
  else if ((act === "ride-pin" || act === "ride-pin-go") && s?.type === "sit") {
    const x = campus.pickup?.places.find((q) => q.id === el.dataset.k);
    const at = x ? pickupAt(x) : null;
    if (!at) return;
    if (act === "ride-pin") { s.shown = at; drawOverlays(); reveal(at, 18); } else openDirections({ at, label: say(x.names) });
  }
  else if (act === "ride-taxi" && s?.type === "sit") { const p = lib.get(s.b); const x = (BASE.taxi ?? []).map((q) => ({ q, m: dist(q.at, p.pin ?? p.at) })).sort((a, b) => a.m - b.m)[0]; if (x) { s.shown = x.q.at; drawOverlays(); reveal(x.q.at, 18); } }
  else if (act === "way-walk" && s?.type === "way") startWay(s.w);
  else if (act === "way-send" && s?.type === "way") sendWay(s.w);
  else if (act === "way-upload" && s?.type === "way") uploadWay(s.w).then(() => { if (cur() === s) renderSheet(); });
  else if (act === "way-student") { const x = ui.stuWays[el.dataset.p]?.list.find((q) => q.id === Number(id)); const W = x ? studentWay(x) : null; if (W) openWay(W, { purpose: el.dataset.p }); }
  else if (act === "way-mine" || act === "way-mine-send") { const dec = decodeRoute(el.dataset.k); const W = dec.ok ? wayOf(dec.route, "mine") : null; if (!W) return; if (act === "way-mine") { if (s?.type === "lang") popSheet(); openWay(W); } else sendWay(W); }
  else if (act === "way-mine-del") { state.ways = state.ways.filter((x) => x.code !== el.dataset.k); save(); renderSheet(); toast(t("wayDeleted")); }
  else if (act === "way-say" && s?.type === "arrived") sayWay(s, el.dataset.v === "yes");
  else if (act === "way-next") wayNext();
  else if (act === "leave-walk" && ui.lastWalk) { const w = ui.lastWalk; const r = replayWalk(w); openWayForm({ ...r, from: w.from, to: w.to }); }
  else if (act === "wf-purpose" && s?.type === "wayform") { s.draft.purpose = el.dataset.v; s.err = null; renderSheet(); }
  else if (act === "wf-keep" && s?.type === "wayform") wfDone(s, "keep");
  else if (act === "wf-send" && s?.type === "wayform") wfDone(s, "send");
  else if (act === "wf-upload" && s?.type === "wayform") wfDone(s, "upload");
  else if (act === "rec-start") recStart();
  else if (act === "rec-in" && ui.rec?.on) { const b = ui.me ? inBuildingAt(ui.me) : null; if (b) recInside(b); else { ui.rec.pick = true; ui.rec.note = null; renderSheet(); } }
  else if (act === "rec-b" && ui.rec?.on) { const b = inOf(lib.get(id)); if (b) recInside(b); }
  else if (act === "rec-plain" && ui.rec?.on) { ui.rec.pick = false; ui.rec.plain = { text: "" }; renderSheet(); $("#recplain")?.focus(); }
  else if (act === "rec-out" && ui.rec?.on) {
    const R = ui.rec;
    if (R.plain) { if (R.plain.text.trim()) R.inText.push(R.plain.text.trim()); R.plain = null; R.note = null; }
    else { const r = R.r.goOutside(recNow()); R.note = r.ok ? null : t("recWhyUnknown"); }
    R.level = null;
    showSheet();
  }
  else if (act === "rec-undo" && ui.rec?.on) {
    const R = ui.rec;
    if (R.pick || R.plain) { R.pick = false; R.plain = null; } else if (!R.r.undo().undone) toast(t("recNothingUndo"));
    R.note = null;
    showSheet();
  }
  else if (act === "rec-stop" && ui.rec?.on) {
    const R = ui.rec;
    if (R.plain?.text.trim()) R.inText.push(R.plain.text.trim());
    if (!R.first) { R.note = t("recNothing"); R.plain = null; renderSheet(); return; }
    R.on = false;
    clearInterval(recTimer);
    ui.rec = null;
    openWayForm({ rec: R.r, first: R.first, last: R.last, endT: Math.round(nowS() - R.t0), note: R.inText.join(" ").slice(0, ROUTE_LIMITS.note) });
    drawRec();
  }
  else if (act === "rec-cancel") { clearInterval(recTimer); ui.rec = null; setSheets(ui.sheets.filter((x) => x.type !== "rec")); toast(t("recCancelled")); }
  else if (act === "nav-report" && s?.type === "nav") { s.report = !s.report; renderSheet(); }
  else if (act === "nav-rep") sendNavReport(el.dataset.k);
  else if (act === "sheet-close") popSheet();
  else if (act === "sheet-cycle") setStop(STOPS[(RANK[s.stop] + 1) % 3]);
  else if (act === "open") openPlace(id, { room: s?.type === "results" ? s.found.room ?? null : null, push: ["results", "explore"].includes(s?.type) });
  else if (act === "share") {
    // a room open on the card is sent as the room (#r=), with a sentence that reads on its own: "UC 266, University College, floor 2: …"
    const room = s?.type === "place" && s.id === id && s.inner && inRoom(s.inner) ? s.inner : null;
    copyText(room ? t("shareRoomText", { room: roomTitle(room.b, inRoom(room)), building: nameOf(lib.get(id)), n: levelLabel(room.b, inRoom(room).level), url: linkTo(id, room) }) : t("shareText", { name: nameOf(lib.get(id)), url: linkTo(id) }));
  } else if (act === "lost-tell" && s?.type === "lost" && s.here) {
    // where the person is, for a friend: "I am at the door of UC 266, University College, floor 2. On the map: …"
    const p = lib.get(s.here.id);
    const room = s.here.inner && inRoom(s.here.inner) ? s.here.inner : null;
    const near = s.here.how === "gps" && !s.here.onIt;
    if (p) copyText(room ? t("lostTellRoom", { room: roomTitle(room.b, inRoom(room)), building: nameOf(p), n: levelLabel(room.b, inRoom(room).level), url: linkTo(p.id, room) }) : t(near ? "lostTellNear" : "lostTellIn", { building: nameOf(p), url: linkTo(p.id) }));
  }
  else if (act === "origin") openSearch("from");
  else if (act === "origin-gps") { closeSearch(); if (ui.dir) { ui.dir.from = { me: true }; ui.loc = ui.loc === "denied" ? "idle" : ui.loc; } locate(); if (ui.dir) { showSheet(); fitDir(); } }
  else if (act === "origin-map") { closeSearch(); pushSheet({ type: "origin" }); }
  else if (act === "origin-here") {
    const c = map.getCenter();
    if (s?.type === "origin") popSheet();
    setStart({ at: xy(c.lat, c.lng).map((v) => Math.round(v * 10) / 10) });
  } else if (act === "origin-place") {
    if (s?.type === "origin") popSheet();
    setStart({ id });
  } else if (act === "locate") locate();
  else if (act === "dir") openDirections({ id });
  else if (act === "nav") { openDirections({ id }, { ask: false }); startNav(); }
  else if (act === "nav-start") startNav();
  else if (act === "nav-end" && ui.demo) endDemo();
  else if (act === "nav-end") { setSheets(ui.sheets.filter((x) => x.type !== "nav")); fitDir(); }
  else if (act === "steps") {
    if (s?.type === "nav") { s.steps = !s.steps; renderSheet(); }
    else if (s?.type === "dir") setStop(s.stop === "full" ? "peek" : "full");
  }
  else if (act === "dir-back") setSheets(ui.sheets.filter((x) => x.type !== "dir" && x.type !== "nav"));
  else if (act === "dir-from") openSearch("from");
  else if (act === "dir-to") openSearch("to");
  else if (act === "dir-swap") {
    const d = ui.dir;
    if (!d?.fromEnd) return;
    const newTo = d.fromEnd.id ? { id: d.fromEnd.id, ...(d.fromEnd.inner ? { inner: d.fromEnd.inner } : {}) } : { at: d.fromEnd.at, labelKey: d.fromEnd.gps ? "you" : d.from?.labelKey ?? "pickedPoint" };
    d.from = d.to;
    d.to = newTo;
    showSheet();
    fitDir();
  }
  else if (act === "drop-dir") openDirections({ at: s.at, labelKey: "droppedPin" }, { from: ui.dir?.from ?? null });
  else if (act === "drop-from") {
    const spec = { at: s.at, labelKey: "droppedPin" };
    const place = ui.sheets.findLast((x) => x.type === "place");
    popSheet();
    state.origin = { at: s.at };
    save();
    if (ui.dir) { ui.dir.from = spec; showSheet(); fitDir(); }
    else if (place) openDirections({ id: place.id }, { from: spec });
    else toast(t("startSet"));
  }
  else if (act === "recentre" && ui.walk) { ui.follow = true; $("#recentre").hidden = true; if (ui.inOut?.out) ui.inOut = { b: ui.inOut.b, out: false }; syncIndoor(); walkCam(ui.walk); }
  else if (act === "recentre") {
    ui.follow = true;
    $("#recentre").hidden = true;
    if (ui.me) map.setView(ll(ui.me), Math.max(map.getZoom(), NAV_ZOOM), { animate: !still() });
    else if (ui.nav?.walk?.pts) fitTo(ui.nav.walk.pts);
  }
  else if (act === "chat-open") { ui.chat = true; renderChat(); signal("ask:open"); loadPopular(); loadAllStars(); }
  else if (act === "chat-fold") { ui.chat = false; renderChat(); }
  else if (act === "chat-clear") { state.chat = []; state.session = {}; save(); renderChat(); }
  else if (act === "chip-send") { if (el.dataset.send.startsWith("#sit:")) runSit(el.dataset.send.slice(5)); else say2(el.dataset.send, el.dataset.label); }
  else if (act === "card") { ui.chat = false; renderChat(); openPlace(id, { fromChat: true }); }
  else if (act === "back-chat") { popSheet(); ui.chat = true; renderChat(); }
});

// ---------- map gestures: tap, long-press, dragging away while walking ----------

/** An everyday place drawn as an icon on the map (a café, a subway entrance, a statue) under a tap. */
function placeAt(point) {
  if (map.getZoom() < 17) return null;
  let best = null;
  for (const p of lib.list()) {
    if (!["poi", "transit", "mark"].includes(p.kind) || (p.kind === "mark" && p.mark === "green")) continue;
    const d = point.distanceTo(map.latLngToContainerPoint(ll(p.pin ?? p.at)));
    if (d < 16 && (!best || d < best.d)) best = { p, d };
  }
  return best?.p ?? null;
}
map.on("click", (e) => {
  if (Date.now() - ui.pressed < 900) return; // the end of a long press
  // a press on a control (the floor buttons) is never a tap on the map, even when the control redrew itself under the finger
  const tg = e.originalEvent?.target;
  if (tg && (!tg.isConnected || tg.closest?.(".leaflet-control, .indoor-stack"))) return;
  const s = cur();
  if (s?.type === "lost") {
    // while saying where they are, a building tapped on the map is the answer; otherwise a tap only lowers the sheet
    const b = s.step !== "here" || !s.here ? lib.buildingAt(xy(e.latlng.lat, e.latlng.lng)) : null;
    if (b) { signal("help:lost_unknown", { every: true }); setHere(s, { id: b.id, inner: null, how: "pick" }); }
    else if (RANK[s.stop] > 0) setStop("peek");
    return;
  }
  if (s && DRAG.has(s.type) && RANK[s.stop] > 0) { setStop("peek"); return; }
  if (s?.type === "dropped") { popSheet(); return; }
  if (s?.type === "origin" || s?.type === "rec" || ui.chat || ui.nav || ui.dir || ui.search) return;
  const hit = placeAt(e.containerPoint) ?? lib.buildingAt(xy(e.latlng.lat, e.latlng.lng));
  if (hit) openPlace(hit.id, { push: s?.type === "results" });
});
map.on("moveend", () => { if (cur()?.type === "origin") renderSheet(); });
map.on("move", () => { if (ui.guide && GUIDE[ui.guide.i].spot) placeGuide(); });
map.on("zoomend moveend", () => syncIndoor()); // zoomed in on a building with an inside: its floors appear
map.on("dragstart", () => {
  if ((ui.nav || ui.walk) && ui.follow) { ui.follow = false; $("#recentre").hidden = false; }
});
// a pinch or a wheel in the walk-in view is the person moving the map too (the page's own moves are marked)
map.on("zoomstart", () => {
  if (ui.walk && ui.follow && Date.now() - (ui.selfMove ?? 0) > 1200) { ui.follow = false; $("#recentre").hidden = false; }
});

function dropPin(at) {
  if (ui.nav || ui.search || ui.chat || cur()?.type === "origin" || !$("#welcome").hidden) return;
  ui.pressed = Date.now();
  setSheets([...ui.sheets.filter((x) => x.type !== "dropped"), { type: "dropped", at: at.map((v) => Math.round(v * 10) / 10) }]);
  keepVisible(at);
}
const mapEl = $("#map");
let press = null;
const unpress = () => { if (press) { clearTimeout(press.timer); press = null; } };
mapEl.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0) || e.target.closest(".leaflet-marker-icon, .leaflet-control")) return;
  unpress();
  const x = e.clientX;
  const y = e.clientY;
  press = { x, y, timer: setTimeout(() => {
    press = null;
    if (Date.now() - ui.pressed < 1000) return;
    const r = mapEl.getBoundingClientRect();
    const at = map.containerPointToLatLng([x - r.left, y - r.top]);
    dropPin(xy(at.lat, at.lng));
  }, 600) };
});
mapEl.addEventListener("pointermove", (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) unpress(); });
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) mapEl.addEventListener(ev, unpress);
map.on("dragstart zoomstart", unpress);
map.on("contextmenu", (e) => {
  unpress();
  if (Date.now() - ui.pressed < 1000) return;
  dropPin(xy(e.latlng.lat, e.latlng.lng));
});

// ---------- start ----------

const params = new URLSearchParams(location.hash.replace(/^#/, ""));
// a link may name its language after "#" or, as the other pages of this site do, after "?"
const linkLang = params.get("lang") ?? new URLSearchParams(location.search).get("lang");
if (!(await useLang(linkLang ?? state.lang))) await useLang("zh");
if (linkLang && state.lang === linkLang) { state.welcomed = true; save(); } // a link that names a language has already chosen one
applyPrefs();
renderTop();
renderSearchShell();
renderWelcome();
renderNote();
if (params.get("from") && lib.get(params.get("from"))) state.origin = { id: params.get("from") };
const linked = params.get("r") ? roomFromLink(params.get("r")) : null;
if (linked?.inner) openRoom(linked.inner);
else if (linked?.place) openPlace(linked.place.id);
else if (params.get("p") && lib.get(params.get("p"))) openPlace(params.get("p"));
else if (params.get("q")) runSearch(params.get("q"));
if (params.has("lost") && state.welcomed) openLost(); // a link that opens "I'm lost" straight away
if ((params.has("demo") || params.has("w")) && !state.welcomed) {
  // Someone was sent this link to see what walking in looks like: it begins at once, not behind a page of languages.
  // Chinese for a browser set to Chinese, English otherwise (the draft languages are for a person to choose, never a default);
  // the language button is where it always is.
  const code = /^zh\b/i.test(navigator.language ?? "") ? "zh" : "en";
  if (await useLang(code)) {
    state.welcomed = true;
    save();
    renderWelcome(); renderTop(); renderSearchShell(); renderSheet(); renderNote();
  }
}
if (params.has("demo")) {
  // a link to the demonstration of walking in: "#demo=UC" (the building's code, or its place id), "#demo=UC:314" (and a room)
  const v = params.get("demo") ?? "";
  const i = v.indexOf(":");
  const key = (i < 0 ? v : v.slice(0, i)).trim();
  const p = key ? lib.byCode.get(key.toUpperCase())?.place ?? lib.get(key) : null;
  const b = inOf(p) ?? (key ? null : demoBuilding());
  if (b) startDemo(b, i < 0 ? null : v.slice(i + 1).trim() || null);
  else if (p) openPlace(p.id);
  else toast(t("demoNone"));
}
if (params.has("w")) {
  // "#w=<code>": a route someone sent. Read on the phone, so it needs no server; a route on another campus opens there.
  const dec = decodeRoute(params.get("w") ?? "");
  if (dec.ok && dec.route.campus !== campus.id) {
    try { localStorage.setItem(CAMPUS_KEY, dec.route.campus); } catch { /* this visit only */ }
    location.replace(`${location.pathname}?campus=${dec.route.campus}${location.hash}`);
  } else {
    const W = dec.ok ? wayOf(dec.route, "link") : null;
    if (W) openWay(W);
    else setSheets([...ui.sheets, { type: "wayerr" }]);
  }
}
if (params.has("sit") && state.welcomed) runSit(params.get("sit"));
if (params.has("chat")) { ui.chat = true; renderChat(); }
schedSync();
signal("use:campus_map"); signal(`use:campus_at_${campus.id}`);
signal(`lang_ui:${state.lang}`);
loadPopular();
syncIndoor();
// after one visit the page opens with no signal; the settings sheet says, once and quietly, whether that worked here
enableOffline().then((r) => { ui.offline = r; if (cur()?.type === "lang") renderSheet(); });
// the university's own map: asked for once the browser has painted the page's first content, never before. Where the
// browser does not report paints, two frames later; and, if no paint is reported at all (a tab in the background), after 4 s
{
  let go = () => { go = () => {}; setTimeout(loadUni, 0); };
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes("paint")) {
    if (performance.getEntriesByName("first-contentful-paint").length) go();
    else {
      const po = new PerformanceObserver((list) => { if (list.getEntries().some((e) => e.name === "first-contentful-paint")) { po.disconnect(); go(); } });
      po.observe({ type: "paint" });
      setTimeout(() => go(), 4000);
    }
  } else requestAnimationFrame(() => requestAnimationFrame(() => go()));
}
window.seeyaCampus = { lib, finder, map, ui, state, indoor, toLatLng: ll, get inside() { return view; }, get uni() { return uni; } }; // for looking at the page from the console; nothing reads this
