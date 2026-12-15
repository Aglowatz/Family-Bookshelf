# Family Bookshelf

A private bookshelf of homemade storybooks for family and friends. Tap a book, flip the pages.

## Status

Phase 3: members add books by choosing a PDF (converted to pictures in their own browser), keep
them private or put them in the shared library, send them to chosen members (marked NEW), and
create share links that open one book without signing in. The admin can invite and remove people.

## How it runs

- Live: hosted as a static site; talks to Supabase (`js/config.js`) for sign-in, data and pictures.
- Demo: double-click `index.html` with a local `books/` folder present. No sign-in; changes are
  kept in that browser only.

## What is where

- `index.html`, `css/style.css`, `js/app.js` — the shelf and the reader
- `js/data.js` — people, books and shelves (live and demo versions)
- `js/manage.js`, `js/pdfconvert.js` — adding, editing and deleting books; PDF conversion; invites
- `js/deco.js` — the sky, animals and rainbow around the shelf
- `supabase/` — database setup, permission rules and their tests
- `supabase/functions/bookshelf/` — the server function behind share links and member removal
- `js/sound.js` — sound effects, generated in the browser (no audio files)
- `vendor/page-flip.browser.js` — the page-turn library (StPageFlip, MIT license)
- `tools/convert.py` — turns storybook PDFs into compressed page pictures
- `books/` — the book pictures. Kept out of this repository on purpose (see `.gitignore`).

## Controls

- Swipe, drag a page corner, click a page, or use the arrow buttons
- Keyboard: left and right arrows, `F` for full screen, `Esc` to go back to the shelf
