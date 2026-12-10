// Seeya campus map: "where is each of my classes today". The list itself, with no map in it: what a
// class is, the order of the day, and whether there is time to walk from one to the next. The page
// works out the walks (it has the map) and passes them in. Nothing here is sent anywhere; the page
// keeps the list on the phone.
//
//   const day = planDay(list, (a, b) => walkMinutes(a, b));
//   day.rows  → [{ cls, next: { walk, gap, from: "end" | "start", short } | null }]

export const NAME_MAX = 40;
export const MAX_CLASSES = 12;

/** "9:05", "09:05", "21:30" → minutes after midnight; anything else → null. */
export function parseTime(s) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s ?? ""));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}
/** Minutes after midnight → "09:05". */
export const timeText = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * One class as the page keeps it, or null when it cannot be one. A class needs a name, a start time
 * and a place on this campus (a building id; with a room inside it when the room is known).
 * An end time is optional; an end that is not after the start is dropped.
 */
export function cleanClass(raw, { isPlace = () => true } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  const start = parseTime(raw.start);
  if (!name || start === null || typeof raw.place !== "string" || !isPlace(raw.place)) return null;
  const end = parseTime(raw.end);
  const inner = raw.inner && typeof raw.inner === "object" && typeof raw.inner.b === "string" && raw.inner.id !== undefined ? { b: raw.inner.b, level: String(raw.inner.level ?? ""), id: raw.inner.id } : null;
  const code = /^[A-Z]{2,3}$/.test(String(raw.code ?? "")) ? raw.code : null;
  const room = /^[A-Z]?\d{2,5}[A-Z]?$/.test(String(raw.room ?? "")) ? raw.room : null;
  return {
    id: /^[a-z0-9]{4,12}$/.test(String(raw.id ?? "")) ? raw.id : Math.random().toString(36).slice(2, 10).padEnd(4, "0"),
    name, place: raw.place, inner, code, room: code ? room : null, label: String(raw.label ?? "").slice(0, 60),
    start: timeText(start), end: end !== null && end > start ? timeText(end) : null,
  };
}

/** Earliest first; two at the same time keep the order they were added in. */
export function sortClasses(list) {
  return list.map((c, i) => ({ c, i })).sort((a, b) => parseTime(a.c.start) - parseTime(b.c.start) || a.i - b.i).map((x) => x.c);
}

/**
 * The day in order, and between each class and the next: the walk (minutes, from `walk(a, b)`, or null
 * when it cannot be worked out), the time between them (from the end of the first when it has one, else
 * from its start) and whether that time is shorter than the walk.
 */
export function planDay(list, walk) {
  const sorted = sortClasses(list);
  return {
    rows: sorted.map((cls, i) => {
      const nxt = sorted[i + 1];
      if (!nxt) return { cls, next: null };
      const w = walk(cls, nxt);
      const from = cls.end ? "end" : "start";
      const gap = parseTime(nxt.start) - parseTime(cls.end ?? cls.start);
      return { cls, next: { walk: Number.isFinite(w) ? w : null, gap, from, short: Number.isFinite(w) && gap < w } };
    }),
  };
}
