// Seeya campus page: the ids of its places, and nothing else.
//
// seeya-server.js imports this one small file to decide whether a place id in
// a family room or a report belongs to the campus edition. Every campus id
// starts with "uoft-", so it can never collide with a place of another site on the same server.
// The places themselves (names, sources, positions) are in convocation-uoft.js.

export const CAMPUS_PLACE_IDS = Object.freeze([
  "uoft-qp-nw",
  "uoft-qp-ne",
  "uoft-qp-se",
  "uoft-msb",
  "uoft-naylor-commons",
  "uoft-conhall",
  "uoft-conhall-seat",
  "uoft-sf",
  "uoft-sf-acc",
  "uoft-alumni-plaza",
  "uoft-toronto-time",
  "uoft-helix",
  "uoft-front-campus",
  "uoft-simcoe",
  "uoft-naylor-building",
]);

const KNOWN = new Set(CAMPUS_PLACE_IDS);

// The campus map (src/seeya/campus/utsg.js) makes its ids from building codes and
// OpenStreetMap ids, a thousand of them. Their shapes are listed here instead of
// the ids themselves; a well-formed id that names nothing is simply never shown.
// The Scarborough campus uses the same shapes with "utsc-" in front, so its codes never collide with St. George's;
// the Mississauga campus uses "utm-".
//   uoft-b-ba        a building, by its timetable code
//   uoft-o-w123      a named building without a code
//   uoft-p-n123      an everyday place (shop, cafe, library)
//   uoft-m-…         a landmark
//   uoft-t-n123      a subway entrance or station
//   uoft-s-tcard     a service
//   uoft-c-3         a place the university lists for convocation days
//   uoft-u-494935    a place on the university's own campus map (map.utoronto.ca), by its id there;
//   uoft-u-n123      an emergency phone or defibrillator from the open map (src/seeya/campus/uni.js)
const MAP_ID = /^(?:uoft-b-[a-z]{2}|utsc-b-[a-z]{2,3}|utm-b-[a-z]{2}|(?:uoft|utsc|utm)-(?:o-w\d{1,12}|p-[nw]\d{1,12}|m-[a-z0-9-]{1,30}|t-n\d{1,12}|s-[a-z-]{2,20}|c-\d{1,2}|u-(?:\d{1,9}|[nw]\d{1,12})))$/;

export const isCampusPlaceId = (id) => typeof id === "string" && id.length <= 40 && (KNOWN.has(id) || MAP_ID.test(id));
