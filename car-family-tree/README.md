# Which cars came from which

A road map of car family trees. Plain HTML, no build step.

- `cars.js` has every car, its dates, its links and a note. A link is `built` (shares the older car's platform or parts), `next` (took over from it) or `idea` (only inspired by it). Most links were checked against Wikipedia. Not confirmed there: Enzo to LaFerrari, the K5 Blazer and Escalade details, and which Q7 the Bentayga and Urus share with.
- `app.js` draws the roads. `lane` in `cars.js` picks the row. Two cars in one lane need about 7.5 years between them.
- `tools/photos.py photos.json folder` crops the Wikimedia Commons photos and writes `photos.js` and `credits.html`.
- `node tools/check.mjs out 1300 1000 name` takes pictures in headless Chrome.
