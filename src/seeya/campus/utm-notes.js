// Seeya campus map: Seeya's own notes for the Mississauga campus (UTM).
// Same rule as utsg-notes.js: facts only, each with the page it was read from (all read on 2026-12-07).
// Positions come from OpenStreetMap; codes come from scripts/build-seeya-campus-codes-utm.py.

const VIA = "read through a web tool";
export const SOURCES_UTM = {
  utm_codes: { org: "University of Toronto Mississauga", title: "Campus map, version 052926 (building codes)", url: "https://www.utm.utoronto.ca/media/12281/download?inline" },
  utm_buildings: { org: "UTM Facilities Management & Planning", title: "Buildings (names, codes, addresses)", url: "https://www.utm.utoronto.ca/facilities/buildings", via: VIA },
  utm_safety: { org: "UTM Campus Safety", title: "Campus Safety", url: "https://www.utm.utoronto.ca/campus-police/", via: VIA },
  utm_walk: { org: "UTM Campus Safety", title: "Walk Safe and Work Alone Programs", url: "https://www.utm.utoronto.ca/campus-police/walk-safe-and-work-alone-programs", via: VIA },
  utm_registrar: { org: "UTM Office of the Registrar", title: "Office of the Registrar", url: "https://www.utm.utoronto.ca/registrar/", via: VIA },
  utm_essentials: { org: "University of Toronto Mississauga", title: "Campus Essentials (new students)", url: "https://www.utm.utoronto.ca/new-students/campus-essentials", via: VIA },
};
const o = (zh, en, src) => ({ t: { zh, en }, basis: "official", src });

export const SERVICES_UTM = [
  {
    id: "utm-s-tcard", icon: "🪪", cats: ["tcard"], anchor: { code: "CC" },
    names: { zh: "TCard（在 CCT Atrium 的 IT Desk 领）", en: "TCard (picked up at the IT Desk, CCT Atrium)" },
    where: { zh: "CCT 楼（Communication, Culture & Technology Building）的 Atrium", en: "CCT Atrium (Communication, Culture & Technology Building)" },
    facts: [
      o("Mississauga 校区的 TCard 在 CCT Atrium 的 IT Desk 领。电话 905-828-5344。", "On the Mississauga campus, pick up your TCard at the IT Desk in the CCT Atrium. Phone 905-828-5344.", ["utm_essentials"]),
    ],
  },
  {
    id: "utm-s-registrar", icon: "🗂️", cats: ["registrar"], anchor: { osm: "w1127939664" },
    names: { zh: "Registrar's Office（教务办公室）", en: "Office of the Registrar" },
    where: { zh: "Innovation Complex，1235 室", en: "Innovation Complex, Room 1235" },
    facts: [
      o("办公时间周一到周五 10:00 到 16:00。电话 905-828-5399。", "Business hours: Monday to Friday, 10 a.m. to 4 p.m. Phone 905-828-5399.", ["utm_registrar"]),
    ],
  },
];

export const POINTERS_UTM = [
  {
    id: "timetable", icon: "🗓️", cats: ["timetable"],
    names: { zh: "我的课在哪间教室", en: "Which room is my class in" },
    say: o("Registrar 的页面链接了 Timetable Builder，课的时间地点在那里查。校园地图上每栋教学楼有两个字母的代码（比如 IB 是 Instructional Centre），把代码和房间号输进这里的搜索框。", "The Registrar's page links to the Timetable Builder, where course times and places are listed. The campus map gives each academic building a two-letter code (IB is the Instructional Centre): type the code and the room number into the search box here.", ["utm_registrar", "utm_codes"]),
    link: "https://ttb.utoronto.ca",
  },
];

export const SAFETY_UTM = {
  icon: "🛟",
  names: { zh: "Campus Safety（校园安全，24 小时）", en: "Campus Safety (24 hours)" },
  tel: "416-978-2222",
  say: o("Campus Safety 全天 24 小时值班。紧急情况先打 911，再打这个电话。", "Campus Safety is on duty 24 hours a day. In an emergency, call 911 first, then this line.", ["utm_safety"]),
  walk: o("不想一个人走：叫 Walk Safe escort，白天晚上都可以，全年 24 小时。穿制服的人会到你所在的地方，陪你走到校园里要去的地方，也可以陪你在公交站等车。电话 905-828-5200。", "If you would rather not walk alone, day or night: call a Walk Safe escort, available 24/7/365. A uniformed officer comes to where you are and walks you to your on-campus destination, including waiting at the bus stop. Call 905-828-5200.", ["utm_walk"]),
  walkTel: "905-828-5200",
};
