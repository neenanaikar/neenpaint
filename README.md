# neenapaint

I find painting relaxing, but I don't like coloring apps where most of the templates are behind a paywall. In neenapaint every page is free, and any coloring page you find online can be uploaded and turned into an interactive, app-style one, with stay in the lines.

It's a cute unicorn coloring book made for iPad. No accounts, no AI and no server: it is a static site, and everything runs in the browser.

- **Stay in the lines**, **no guardrail**, or a **blank page**
- **Upload a coloring page**: `detectLines` and `findRegions` in `js/engine.js` clean up the picture and find its shapes
- Pictures and uploads are kept in the browser (IndexedDB) on that device

Run it: `python3 -m http.server` in this folder, then open http://localhost:8000.

`js/pages.js` and `js/ocean.js` hold the drawn pages, `js/engine.js` the painting, `js/app.js` the interface.

Vintage sea drawings: Pearson Scott Foresman, public domain, via Wikimedia Commons. Unicorn logo painted by Neena.
