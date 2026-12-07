// Seeya campus map: Seeya's own notes for the Scarborough campus (UTSC).
// Same rule as utsg-notes.js: facts only, each with the page it was read from and the date.
// Positions come from OpenStreetMap; codes come from scripts/build-seeya-campus-codes-utsc.py.

const VIA = "read through a web tool";
export const SOURCES_UTSC = {
  utsc_codes: { org: "University of Toronto Scarborough", title: "Campus map, June 2025 (codes and directory)", url: "https://www.utsc.utoronto.ca/home/sites/utsc.utoronto.ca.home/files/images/page/Campus%20Map-072525_FINAL_8.5x11.pdf" },
  utsc_safety: { org: "UTSC Campus Safety", title: "Campus Safety", url: "https://www.utsc.utoronto.ca/police/", via: VIA },
  utsc_travel: { org: "UTSC Campus Safety", title: "Travel Safer Service", url: "https://www.utsc.utoronto.ca/safety/travel-safer", via: VIA },
  utsc_registrar: { org: "UTSC Office of the Registrar", title: "Contact us", url: "https://www.utsc.utoronto.ca/registrar/contact-us", via: VIA },
};
const o = (zh, en, src) => ({ t: { zh, en }, basis: "official", src });

export const SERVICES_UTSC = [
  {
    id: "utsc-s-tcard", icon: "🪪", cats: ["tcard"], anchor: { code: "HL" },
    names: { zh: "TCard（在 Registrar's Office 领）", en: "TCard (picked up at the Registrar's Office)" },
    where: { zh: "Highland Hall 一楼（main floor），1265 Military Trail", en: "Highland Hall, main floor, 1265 Military Trail" },
    facts: [
      o("Scarborough 校区的 TCard 在 Highland Hall 一楼。", "On the Scarborough campus, TCards are at Highland Hall, main floor.", ["tcard_contact"]),
      o("开放时间跟 Registrar's Office 走，去之前看一眼他们的页面。", "Opening hours follow the Registrar's Office. Check their page before you go.", ["utsc_registrar"]),
    ],
  },
  {
    id: "utsc-s-registrar", icon: "🗂️", cats: ["registrar"], anchor: { code: "HL" },
    names: { zh: "Registrar's Office（教务办公室）", en: "Office of the Registrar" },
    where: { zh: "Highland Hall 一楼（ground floor）", en: "Highland Hall, ground floor" },
    facts: [
      o("九月到六月的现场时间：周一 9:30 到 16:30，周三 10:15 到 16:00 和 17:00 到 18:30，周五 9:30 到 15:00，周末和假日不开。七八月不一样。", "Drop-in hours from September to June: Monday 9:30 a.m. to 4:30 p.m.; Wednesday 10:15 a.m. to 4:00 p.m. and 5:00 to 6:30 p.m.; Friday 9:30 a.m. to 3:00 p.m.; closed on weekends and holidays. July and August differ.", ["utsc_registrar"]),
    ],
  },
  {
    id: "utsc-s-safety", icon: "🛟", cats: ["safety-office"], anchor: { code: "SW" },
    names: { zh: "Campus Safety 办公室", en: "Campus Safety office" },
    where: { zh: "Science Wing，SW 304", en: "Science Wing, room SW 304" },
    facts: [o("办公室在 Science Wing 的 SW 304。不紧急的事打 416-287-7398。", "The office is in the Science Wing, room SW 304. For anything that is not urgent, call 416-287-7398.", ["utsc_safety"])],
  },
];

export const POINTERS_UTSC = [
  {
    id: "timetable", icon: "🗓️", cats: ["timetable"],
    names: { zh: "我的课在哪间教室", en: "Which room is my class in" },
    say: o("课表在 ACORN 的 Timetable & Exams 里。上面写的是两个字母的楼代码加房间号，把它输进这里的搜索框。", "Your schedule is in ACORN under Timetable & Exams. It shows a two-letter building code and a room number: type that into the search box here.", ["askme_faq"]),
  },
];

export const SAFETY_UTSC = {
  icon: "🛟",
  names: { zh: "Campus Safety（校园安全，24 小时）", en: "Campus Safety (24 hours)" },
  tel: "416-978-2222",
  say: o("校园里的紧急电话。有生命危险先打 911。", "The campus emergency line. If a life is in danger, call 911 first.", ["utsc_safety"]),
  walk: o("不想一个人走：Travel Safer 全天都可以打，Campus Safety 的人会到你说的地方接你，陪你走到校园里要去的地方。电话 416-287-7022。", "If you would rather not walk alone: Travel Safer can be called at any hour. A Campus Safety member meets you where you are and walks with you to where you are going on campus. Call 416-287-7022.", ["utsc_travel"]),
  walkTel: "416-287-7022",
};
