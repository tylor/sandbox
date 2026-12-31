# Which cars came from which

Family trees for 121 cars in 21 families, drawn as a road map. Live at https://tylor.ca/sandbox/car-family-tree/

Plain HTML with no build step: edit a file and reload. It uses modules, so open it through a local server (`python3 -m http.server`), not as a file.

- `cars.js`: every car, its dates, links and note. This is the file to edit.
- `app.js`: draws the roads, and the card you get when you tap a car. `style.css`: the look.
- `photos.js`, `photos/` and `credits.html` are made by `tools/photos.py`. Don't edit them by hand.

## Adding a car

Add a line to its family in `cars.js`:

    ["id", "Name", first year, last year (0 = still made), lane, "Wikipedia_page", ["kind:parent"], "A note."]

The kinds of link, and the test for each:

- `built`: it uses the older car's platform or parts.
- `next`: it replaced the older car, or carries on its line.
- `idea`: it follows the older car's idea but isn't made from it.

`lane` picks the row. Two cars in one lane need about 7.5 years between them or their photos overlap.

For the photo, add `id|File:Name on Commons.jpg` to `tools/photos.txt`, then:

    python3 tools/get-photos.py work             # downloads from Wikimedia Commons, slowly on purpose
    python3 tools/photos.py work/photos.json work    # crops them; needs Pillow

Run the first one for every car, not just the new one: the second rewrites the whole list of credits. Photos already in the folder aren't downloaded again.
Check that each photo shows the outside of the right car. File names often don't say when it's an interior or a later generation.
Only use files with a free licence. Many need the photographer credited, so `credits.html` has to stay.

## Checking it

    node tools/check.mjs out 1300 1000 name "card=pick('forester')"     # pictures from headless Chrome
    TOUCH=1 SCALE=2 node tools/check.mjs out 390 800 phone

## How sure the links are

It's a rough draft. Most links were checked against Wikipedia. Not confirmed there:

- Enzo to LaFerrari
- the details for the K5 Blazer and the Escalade
- which Audi Q7 the Bentayga and Urus are related to

Dates are when a car was first built or shown, so they can be a year before the model year. Some photos show a later year or generation than the date beside them (the Odyssey, for one).
