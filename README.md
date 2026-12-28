# neenpaint

I find painting relaxing, but I don't like coloring apps where most of the templates are behind a paywall. In neenpaint you upload any coloring page you find, and it becomes an interactive one that keeps your color inside the lines.

It's a cute unicorn coloring book made for iPad and Apple Pencil: https://neena.dev/neenpaint

## What it does

- **Line art extraction.** Upload a photo, scan or screenshot of a coloring page. The app evens out shadows and paper color, separates ink from paper with an automatic (Otsu) threshold, and removes specks. `detectLines` in `js/engine.js`.
- **Auto-mask** (automatic region masking). A flood fill labels every closed shape and bridges small gaps in the lines. Each stroke is then masked to the shape it starts in, so it can't spill into the next one. `findRegions` in `js/engine.js`.
- **Freehand** paints with no mask, and a **blank page** starts with no line art.
- **Saved gallery.** Pictures save on the device and to your account (Google, or a username and password), so they show up on your other devices. Only you can see them.
- **Shared gallery.** Anyone can look, no account needed. Pictures are private until you choose to post one. Tap a username to see that person's profile. A reported picture is hidden until it is reviewed.

Extraction and masking run in the browser with ordinary image processing, no AI models. Coloring needs a free account.

## How it's built

Plain HTML, CSS and JavaScript with no build step, plus one Vercel Function.

| File | What it does |
| --- | --- |
| `js/engine.js` | line art extraction, region masking, brushes, undo |
| `js/app.js` | the interface |
| `js/cloud.js` | accounts and syncing between devices |
| `js/pages.js` | retired built-in pages, kept so older pictures still open |
| `api/index.js` | accounts, private saves, shared gallery |
| `schema.sql` | the Postgres tables (Neon); image files are in a private Vercel Blob store |

## Run it

Needs `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` in `.env.local`. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` turn on Google sign-in.

```bash
npm install
npm run dev
```

Unicorn logo painted by Neena.
