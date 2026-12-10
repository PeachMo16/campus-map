// Seeya campus map: Seeya's own notes for the Scarborough campus (UTSC).
// Same rule as utsg-notes.js: facts only, each with the page it was read from and the date.
// Positions come from OpenStreetMap; codes come from scripts/build-seeya-campus-codes-utsc.py.

import { everyday } from "./utsg-notes.js";

const VIA = "read through a web tool";
const DIRECT = "fetched and read directly";
const QUOTED = "quoted from the page, 2026-12-09";
export const SOURCES_UTSC = {
  utsc_codes: { org: "University of Toronto Scarborough", title: "Campus map, June 2025 (codes and directory)", url: "https://www.utsc.utoronto.ca/home/sites/utsc.utoronto.ca.home/files/images/page/Campus%20Map-072525_FINAL_8.5x11.pdf" },
  utsc_safety: { org: "UTSC Campus Safety", title: "Campus Safety", url: "https://www.utsc.utoronto.ca/police/", via: VIA },
  utsc_travel: { org: "UTSC Campus Safety", title: "Travel Safer Service", url: "https://www.utsc.utoronto.ca/safety/travel-safer", via: VIA },
  utsc_registrar: { org: "UTSC Office of the Registrar", title: "Contact us", url: "https://www.utsc.utoronto.ca/registrar/contact-us", via: VIA },
  // everyday things: each page fetched and read on 2026-12-07
  utsc_study: { org: "UTSC Student Experience", title: "Study Space (December study break and exams, 2026)", url: "https://www.utsc.utoronto.ca/studentexperience/study-space", via: DIRECT },
  utsc_faith: { org: "UTSC Student Life", title: "Inter-Faith Engagement", url: "https://www.utsc.utoronto.ca/studentlife/inter-faith-engagement", via: DIRECT },
  utsc_itdesk: { org: "UTSC Information & Instructional Technology Services", title: "Student Printing (help desks and their hours)", url: "https://www.utsc.utoronto.ca/iits/student-printing", via: DIRECT },
  utsc_family: { org: "UTSC Graduate Education", title: "Family supports (infant feeding room)", url: "https://www.utsc.utoronto.ca/grad-edu/family-supports", via: DIRECT },
  utsc_hwc: { org: "UTSC Health & Wellness Centre", title: "Contact and location", url: "https://www.utsc.utoronto.ca/hwc/contact-and-location", via: DIRECT },
  utsc_lost: { org: "UTSC Campus Safety", title: "Lost and found", url: "https://www.utsc.utoronto.ca/police/lost-found", via: DIRECT },
  // where a car can pick someone up, and the bookstore: quoted from these pages on 2026-12-09
  utsc_status: { org: "University of Toronto Scarborough", title: "Campus status and announcements", url: "https://www.utsc.utoronto.ca/home/campus-status-and-announcements", via: QUOTED },
  utsc_bookstore: { org: "U of T Bookstore", title: "Locations", url: "https://www.uoftbookstore.com/locations", via: QUOTED },
};
const o = (zh, en, src) => ({ t: { zh, en }, basis: "official", src });
// facts quoted on 2026-12-09 say so (the page prints this date instead of the one the other notes were read on)
const q = (zh, en, src) => ({ ...o(zh, en, src), read: "2026-12-09" });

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
  {
    // The address is the Bookstore's own page; which building that is, only the open map says (its point
    // "University of Toronto Bookstore" is in the Retail and Parking Commons). The university's map table lists a
    // Bookstore (code BS) with no position.
    id: "utsc-s-bookstore", icon: "📚", cats: ["books", "gifts"], anchor: { code: "RPC" },
    names: { zh: "U of T Bookstore（学校书店）", en: "U of T Bookstore" },
    where: { zh: "40 Pan Am Drive", en: "40 Pan Am Drive" },
    facts: [
      q("书店自己的页面写着 Scarborough 店的地址是 40 Pan Am Drive，还说它“搬到了新地方”（has a NEW location!）。", "The Bookstore's page gives the Scarborough store's address as 40 Pan Am Drive, and says it \"has a NEW location!\"", ["utsc_bookstore"]),
      { t: { zh: "它在哪栋楼（Retail and Parking Commons），是开放地图上标的，不是学校说的。", en: "Which building it is in (the Retail and Parking Commons) comes from the open map, not from the university." }, basis: "osm", src: ["osm"] },
    ],
  },
  // ---- everyday things: only those whose page says which building and which room, floor or spot (read 2026-12-07)
  everyday("utsc-s-study-ac", ["studyroom"], { code: "AC" },
    { zh: "Academic Resource Centre：考试期间的自习教室", en: "Academic Resource Centre: study space during exams" },
    { zh: "AC332（25 个座位）", en: "Room AC332 (25 seats)" }, null,
    [o("学校说这些教室在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）开放给学生自习，一个人或几个人一起都可以。 AC332，25 个座位。", "The university lists these rooms as open for students to study in, alone or in groups, during the December study break and exams: December 9 to 22, 2026. Room AC332, 25 seats.", ["utsc_study"])]),
  everyday("utsc-s-study-bv", ["studyroom"], { code: "BV" },
    { zh: "Bladen Wing：考试期间的自习教室", en: "Bladen Wing: study space during exams" },
    { zh: "BV264（60 个座位）", en: "Room BV264 (60 seats)" }, null,
    [o("学校说这些教室在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）开放给学生自习，一个人或几个人一起都可以。 BV264，60 个座位。", "The university lists these rooms as open for students to study in, alone or in groups, during the December study break and exams: December 9 to 22, 2026. Room BV264, 60 seats.", ["utsc_study"])]),
  everyday("utsc-s-study-hw", ["studyroom"], { code: "HW" },
    { zh: "Humanities Wing：考试期间的自习教室", en: "Humanities Wing: study space during exams" },
    { zh: "HW402（33 个座位）", en: "Room HW402 (33 seats)" }, null,
    [o("学校说这些教室在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）开放给学生自习，一个人或几个人一起都可以。 HW402，33 个座位。", "The university lists these rooms as open for students to study in, alone or in groups, during the December study break and exams: December 9 to 22, 2026. Room HW402, 33 seats.", ["utsc_study"])]),
  everyday("utsc-s-study-ia", ["studyroom"], { code: "IA" },
    { zh: "Sam Ibrahim Building：考试期间的自习教室", en: "Sam Ibrahim Building: study space during exams" },
    { zh: "IA1160、IA2050、IA2060、IA2110、IA2170、IAB1010", en: "Rooms IA1160, IA2050, IA2060, IA2110, IA2170 and IAB1010" }, null,
    [o("学校说这些教室在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）开放给学生自习，一个人或几个人一起都可以。 IA1160（22 座）、IA2050（60）、IA2060（36）、IA2110（24）、IA2170（48）、IAB1010（36）。", "The university lists these rooms as open for students to study in, alone or in groups, during the December study break and exams: December 9 to 22, 2026. Rooms IA1160 (22 seats), IA2050 (60), IA2060 (36), IA2110 (24), IA2170 (48) and IAB1010 (36).", ["utsc_study"])]),
  everyday("utsc-s-study-ic", ["studyroom"], { code: "IC" },
    { zh: "Instructional Centre：考试期间的自习教室", en: "Instructional Centre: study space during exams" },
    { zh: "IC120、IC200、IC404", en: "Rooms IC120, IC200 and IC404" }, null,
    [o("学校说这些教室在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）开放给学生自习，一个人或几个人一起都可以。 IC120（40 座）、IC200（60，阶梯教室）、IC404（35）。", "The university lists these rooms as open for students to study in, alone or in groups, during the December study break and exams: December 9 to 22, 2026. Rooms IC120 (40 seats), IC200 (60, tiered) and IC404 (35).", ["utsc_study"])]),
  everyday("utsc-s-pray-sl", ["prayer"], { code: "SL" },
    { zh: "Student Centre：祈祷室", en: "Student Centre: prayer rooms" },
    { zh: "SL 279 和 SL 281", en: "Rooms SL 279 and SL 281" }, null,
    [o("学校列出的信仰空间：Student Centre 的 SL 279 和 SL 281。", "Spiritual and faith spaces the university lists: Student Centre, rooms SL 279 and SL 281.", ["utsc_faith"])]),
  everyday("utsc-s-pray-ev", ["prayer"], { code: "EV" },
    { zh: "Environmental Science and Chemistry Building：多用途祈祷空间", en: "Environmental Science and Chemistry Building: multipurpose prayer space" },
    { zh: "EV 150", en: "Room EV 150" }, null,
    [o("学校列出的信仰空间：Environmental Science and Chemistry Building 的 EV 150，多用途空间。", "A spiritual and faith space the university lists: Environmental Science and Chemistry Building, room EV 150, a multipurpose space.", ["utsc_faith"])]),
  everyday("utsc-s-pray-ac", ["prayer"], { code: "AC" },
    { zh: "Academic Resource Centre：考试期间的祈祷和冥想室", en: "Academic Resource Centre: prayer and meditation room during exams" },
    { zh: "AC334", en: "Room AC334" }, null,
    [o("学校说这些房间在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）用作祈祷和冥想的地方。 AC334。", "The university lists these rooms as prayer and meditation spaces during the December study break and exams: December 9 to 22, 2026. Room AC334.", ["utsc_study"])]),
  everyday("utsc-s-pray-bv", ["prayer"], { code: "BV" },
    { zh: "Bladen Wing：考试期间的祈祷和冥想室", en: "Bladen Wing: prayer and meditation room during exams" },
    { zh: "BV363", en: "Room BV363" }, null,
    [o("学校说这些房间在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）用作祈祷和冥想的地方。 BV363。", "The university lists these rooms as prayer and meditation spaces during the December study break and exams: December 9 to 22, 2026. Room BV363.", ["utsc_study"])]),
  everyday("utsc-s-pray-ic", ["prayer"], { code: "IC" },
    { zh: "Instructional Centre：考试期间的祈祷和冥想室", en: "Instructional Centre: prayer and meditation room during exams" },
    { zh: "IC328", en: "Room IC328" }, null,
    [o("学校说这些房间在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）用作祈祷和冥想的地方。 IC328。", "The university lists these rooms as prayer and meditation spaces during the December study break and exams: December 9 to 22, 2026. Room IC328.", ["utsc_study"])]),
  everyday("utsc-s-pray-hl", ["prayer"], { code: "HL" },
    { zh: "Highland Hall：考试期间的祈祷和冥想室", en: "Highland Hall: prayer and meditation room during exams" },
    { zh: "HLB108", en: "Room HLB108" }, null,
    [o("学校说这些房间在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）用作祈祷和冥想的地方。 HLB108。", "The university lists these rooms as prayer and meditation spaces during the December study break and exams: December 9 to 22, 2026. Room HLB108.", ["utsc_study"])]),
  everyday("utsc-s-pray-ia", ["prayer"], { code: "IA" },
    { zh: "Sam Ibrahim Building：考试期间的祈祷和冥想室", en: "Sam Ibrahim Building: prayer and meditation rooms during exams" },
    { zh: "IA2120 和 IA5180", en: "Rooms IA2120 and IA5180" }, null,
    [o("学校说这些房间在 2026 年 12 月 9 日到 22 日（期末复习和考试期间）用作祈祷和冥想的地方。 IA2120 和 IA5180。", "The university lists these rooms as prayer and meditation spaces during the December study break and exams: December 9 to 22, 2026. Rooms IA2120 and IA5180.", ["utsc_study"])]),
  everyday("utsc-s-help-ac", ["help", "print"], { code: "AC" },
    { zh: "服务台和取打印：AC200", en: "Help desk and print release, AC200" },
    { zh: "AC200", en: "Room AC200" }, null,
    [o("AC200 是 IT Service Desk 和 Student Help Desk。用 Mobile Print 发出去的打印，到 Student Help Desk 取。", "Room AC200 is the IT Service Desk and the Student Help Desk. Print jobs sent with Mobile Print are released at the Student Help Desk.", ["utsc_itdesk"]),
      o("AC200 的开放时间：周一到周五 8:45 到 17:00，周末不开。", "Hours at AC200: Monday to Friday, 8:45 a.m. to 5 p.m.; closed Saturday and Sunday.", ["utsc_itdesk"])]),
  everyday("utsc-s-help-ia", ["help", "print"], { code: "IA" },
    { zh: "服务台和取打印：IA 大厅", en: "Help desk and print release, IA lobby" },
    { zh: "Sam Ibrahim Building 大厅", en: "Sam Ibrahim Building lobby" }, null,
    [o("Student Help Desk 在 IA 大厅也有一处，用 Mobile Print 发出去的打印可以在这里取。", "The Student Help Desk is also in the IA Lobby; print jobs sent with Mobile Print are released there.", ["utsc_itdesk"]),
      o("IA 大厅的开放时间：周一到周五 8:45 到 16:30，周末不开。", "Hours in the IA Lobby: Monday to Friday, 8:45 a.m. to 4:30 p.m.; closed Saturday and Sunday.", ["utsc_itdesk"])]),
  everyday("utsc-s-lact-sw", ["lactation"], { code: "SW" },
    { zh: "哺乳室：SW 524", en: "Infant feeding room, SW 524" },
    { zh: "SW 524", en: "Room SW 524" }, null,
    [o("Science Wing 的 SW 524 是哺乳室：有扶手椅、微波炉、冰箱和水池，各种性别的照顾者都可以用。要先预约，门用门禁卡（fob）开。", "Room SW 524 in the Science Wing is an infant feeding room, with an armchair, a microwave, a fridge and a sink; caregivers of all genders are welcome. It has to be booked, and the door opens with a fob.", ["utsc_family"])]),
  everyday("utsc-s-health", ["health"], { code: "IA" },
    { zh: "Health & Wellness：IA5061", en: "Health & Wellness, IA5061" },
    { zh: "五楼 IA5061", en: "5th floor, room IA5061" }, "5",
    [o("UTSC 的 Health & Wellness Centre 在 Sam Ibrahim Building 五楼 IA5061。电话 416-287-7065。", "The UTSC Health & Wellness Centre is on the fifth floor of the Sam Ibrahim Building, room IA5061. Phone 416-287-7065.", ["utsc_hwc"])]),
  everyday("utsc-s-lost", ["lostfound"], { code: "SW" },
    { zh: "失物招领：SW304", en: "Lost and found, SW304" },
    { zh: "Science Wing SW304", en: "Science Wing, room SW304" }, null,
    [o("UTSC 的失物招领归 Campus Safety 管，在 Science Wing 的 SW304。", "UTSC Lost and Found is run by Campus Safety and is in the Science Wing, room SW304.", ["utsc_lost"])]),
];

export const POINTERS_UTSC = [
  {
    id: "timetable", icon: "🗓️", cats: ["timetable"],
    names: { zh: "我的课在哪间教室", en: "Which room is my class in" },
    say: o("课表在 ACORN 的 Timetable & Exams 里。上面写的是两个字母的楼代码加房间号，把它输进这里的搜索框。", "Your schedule is in ACORN under Timetable & Exams. It shows a two-letter building code and a room number: type that into the search box here.", ["askme_faq"]),
  },
];

// Where a car can pick someone up: the places the university names, as it names them. The loop at the main entrance has
// no name on the open map, so it is said in words and never given a point. Parking Lot A is the open map's lot of
// that name (base.parking).
export const PICKUP_UTSC = {
  intro: q("学校说：“we have established designated drop-off areas on campus”（校园里设了指定的上下车点）。", "The university says: \"we have established designated drop-off areas on campus\".", ["utsc_status"]),
  places: [
    {
      id: "loop", pin: false,
      names: { zh: "正门的上下车环道（Main Entrance Drop-Off Loop）", en: "Main Entrance Drop-Off Loop" },
      facts: [q("学校的原话：“Please follow the center lane and continue around the curve for drop-off or pick-up.”（走中间那条道，顺着弯道往前开，在那里上下车。）", "In the university's words: \"Please follow the center lane and continue around the curve for drop-off or pick-up.\"", ["utsc_status"])],
    },
    {
      id: "lot-a", parking: "Parking Lot A",
      names: { zh: "Parking Lot A（A 停车场）", en: "Parking Lot A" },
      facts: [q("学校的原话：等人要“parking in a designated spot”（停在划好的车位里）；“Parking along the curbside of the parking lot while waiting is not permitted.”（不能停在停车场的路边等。）", "In the university's words: wait by \"parking in a designated spot\". \"Parking along the curbside of the parking lot while waiting is not permitted.\"", ["utsc_status"])],
    },
  ],
  // an item with a date, on the same page: shown with its date and its link, as it is
  notices: [
    {
      date: { zh: "2026 年 1 月 30 日，星期五", en: "Friday January 30, 2026" },
      t: { zh: "“…there have been several reports of a taxi-related debit scam at the main loop on campus over the past week.”（过去一周，校园主环道那里有好几起和出租车有关的借记卡诈骗的报告。）", en: "\"…there have been several reports of a taxi-related debit scam at the main loop on campus over the past week.\"" },
      basis: "official", src: ["utsc_status"], read: "2026-12-09",
    },
  ],
};

export const SAFETY_UTSC = {
  icon: "🛟",
  names: { zh: "Campus Safety（校园安全，24 小时）", en: "Campus Safety (24 hours)" },
  tel: "416-978-2222",
  say: o("校园里的紧急电话。有生命危险先打 911。", "The campus emergency line. If a life is in danger, call 911 first.", ["utsc_safety"]),
  walk: o("不想一个人走：Travel Safer 全天都可以打，Campus Safety 的人会到你说的地方接你，陪你走到校园里要去的地方。电话 416-287-7022。", "If you would rather not walk alone: Travel Safer can be called at any hour. A Campus Safety member meets you where you are and walks with you to where you are going on campus. Call 416-287-7022.", ["utsc_travel"]),
  walkTel: "416-287-7022",
};
