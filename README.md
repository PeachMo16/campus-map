# Seeya campus map

An unofficial, student-built prototype of a campus map for the University of Toronto: the inside of the buildings that have a floor map (each floor, each numbered room, the way to it and the way out), a classroom from a timetable code, somewhere to eat or study, and the way there on foot. It is not a University of Toronto page.

- What it is, where every fact comes from, and what it does not do: `ui/seeya-campus/about.html`
- The map itself (best on a phone): `ui/seeya-campus/map.html`
- Which buildings have an inside map, and which do not yet: `ui/seeya-campus/inside.html`
- Convocation day: `ui/seeya-campus/index.html`

This copy is plain files with no server behind it. Everything runs in the browser; nothing a visitor does is sent anywhere by this page. Map images are requested from OpenStreetMap's tile servers.

## Credits

- Map data © OpenStreetMap contributors, Open Database Licence (https://www.openstreetmap.org/copyright).
- Building codes from the University of Toronto's public campus maps; classroom numbers from Learning Space Management (https://lsm.utoronto.ca/). Facts about services were read from the university's public pages and link to them.
- Places inside buildings, accessible entrances, AEDs, emergency phones and shelter points from the public layers of the university's campus map (https://map.utoronto.ca/), each shown with a link back to it.
- Building photographs from Wikimedia Commons, each credited with its author and licence where it is shown (`ui/seeya-campus/photos.js`).
- Leaflet (https://leafletjs.com/), BSD 2-Clause; its licence is in `ui/seeya-campus/vendor/leaflet/`.
