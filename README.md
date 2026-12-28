<div align="center">

<img src="art/icon-512.png" width="112" alt="neenpaint logo">

# neenpaint

**upload any coloring page. it extracts the line art, masks every region, and you color it in the browser.**

most coloring apps put the good pages behind a paywall. neenpaint lets you bring your own.

![ipad + apple pencil](https://img.shields.io/badge/ipad-apple_pencil-2a2550)
![vanilla js](https://img.shields.io/badge/vanilla_js-no_build_step-f7df1e)
![canvas 2d](https://img.shields.io/badge/canvas_2d-no_ai_models-ff8fb8)
![vercel](https://img.shields.io/badge/vercel-functions_+_blob-000000)
![neon](https://img.shields.io/badge/neon-postgres-00e599)

[**open neenpaint →**](https://neena.dev/neenpaint)

</div>

---

## the idea

i find painting relaxing, but in most coloring apps the good templates cost money. there are plenty of coloring pages online already. what's missing is a way to make one of those images behave like a page in a coloring app, where your color stays inside the shape you're filling.

neenpaint does that conversion on your device with classical image processing: **line art extraction**, then **region segmentation**, then a **per-stroke mask**.

## what it does

- **line art extraction.** turns a photo, scan or screenshot into black lines on a transparent layer. corrects uneven lighting, separates ink from paper, removes specks.
- **auto-mask.** every enclosed region gets its own label. a stroke is clipped to the region it starts in, so it can't cross a line.
- **freehand.** the same brushes with the mask off.
- **blank page.** a canvas with no line art.
- **quiet mode.** the interface fades out when a stroke starts, so only the page is left.
- **brushes.** marker, crayon, pencil, watercolor, airbrush, eraser, fill and an eyedropper, with adjustable size and opacity. apple pencil pressure sets the stroke width.
- **saved gallery.** private to your account and synced across devices. saves on the device first, so a lost connection doesn't lose work.
- **shared gallery.** public, and readable without an account. a picture appears there only when its owner posts it, and deleting the picture deletes the post. likes need an account, one per person per picture.
- **names.** each picture has one name. renaming it also renames anything posted from it.
- **find templates.** posting a picture can share its uncolored template too. anyone can color their own copy, and the owner is told. it stops being offered when the post is deleted.
- **notifications.** the bell lists friend requests, likes, people who joined from your link and people who used your template.
- **friends.** find someone by username and send a request. it only counts once they accept, or right away if they made their account from your invite link. the shared gallery has explore (everyone) and friends.
- **profiles.** a picture, a username and everything that person has posted, with a link to share.

## how it works

```mermaid
flowchart LR
    Upload["photo, scan or<br/>screenshot"] --> Extract["line art extraction<br/>(detectLines)"]
    Extract --> Segment["region segmentation<br/>(findRegions)"]
    Segment --> Mask["mask for the region<br/>the stroke starts in"]
    Mask --> Paint["paint layer"]
    Extract --> Lines["line layer,<br/>drawn on top"]
    Paint --> Picture["finished picture"]
    Lines --> Picture
```

**line art extraction** (`detectLines` in [`js/engine.js`](js/engine.js))

1. convert to grayscale and estimate the paper brightness in a coarse grid of blocks.
2. divide each pixel by the local paper brightness, which cancels shadows and paper color.
3. pick the ink/paper cutoff with **otsu's method**. the line darkness slider shifts it.
4. drop connected components too small to be a line.

**region segmentation** (`findRegions` in [`js/engine.js`](js/engine.js))

1. thicken the lines by a few pixels so small breaks close. the close gaps slider sets how many.
2. **flood fill** every enclosed area and give it a label.
3. grow the labels back to the original lines, then under them, so color meets the line with no white fringe.

both sliders update a preview that tints each region, so you can see a leak before you start coloring.

## architecture

| layer | what it does | built with |
| --- | --- | --- |
| engine | extraction, segmentation, masking, brushes, undo | canvas 2d, [`js/engine.js`](js/engine.js) |
| interface | galleries, profiles, editor, touch and pencil input | plain html, css, js: [`index.html`](index.html), [`js/app.js`](js/app.js) |
| local storage | keeps pictures and uploaded pages on the device | indexeddb |
| sync | copies changes to and from the account, keeps both versions on a conflict | [`js/cloud.js`](js/cloud.js) |
| api | accounts, saved gallery, shared gallery, likes, profiles, friends, reports | one vercel function, [`api/index.js`](api/index.js) |
| database | users, sessions, picture records, posts, likes | neon postgres, [`schema.sql`](schema.sql) |
| image files | full-size pictures | private vercel blob store |

## privacy and limits

| rule | how it's enforced |
| --- | --- |
| saved pictures are visible only to their owner | the blob store is private, and every read checks the session's user id |
| passwords are never stored | salted `scrypt` hashes, compared in constant time |
| a stolen database doesn't expose sessions | only the sha-256 of each session token is stored |
| password guessing is limited | 10 tries per username every 15 minutes |
| other sites can't act as you | `SameSite=Lax`, `HttpOnly` cookies plus a required request header |
| a reported post is hidden at once | it stays hidden until an admin reviews it. a post the admin has already approved stays up |
| space per account | 100 mb and 200 items |

## status

| feature | status |
| --- | --- |
| upload, extraction, auto-mask, freehand | ✅ live |
| accounts, saved gallery, sync | ✅ live |
| shared gallery, likes, reports, profiles, friends | ✅ live |
| google login | ✅ live |
| password reset | ❌ not built. an email is optional and isn't used for login |
| pdf upload | ❌ not built. use a screenshot of the page |

## run it locally

needs node 22, a postgres database and a vercel blob store.

```bash
npm install
psql "$DATABASE_URL" -f schema.sql   # once, to create the tables
npm run dev                          # http://localhost:8741
```

`.env.local`:

| variable | needed for |
| --- | --- |
| `DATABASE_URL` | postgres |
| `BLOB_READ_WRITE_TOKEN` | image files |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | google login (optional) |
| `APP_URL` | the address google sends people back to (optional) |

## credits

made by [neena](https://neena.dev). neena painted the logo too.
