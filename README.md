# Family Bookshelf

A private bookshelf of homemade storybooks for family and friends. Tap a book, flip the pages.

## Status

Phase 2: Google sign-in for invited people, a personal shelf for each (drag to reorder, hide or
show books), and a shared library. Book pictures live in private Supabase storage, never in this
repository.

## How it runs

- Live: hosted as a static site; talks to Supabase (`js/config.js`) for sign-in, data and pictures.
- Demo: double-click `index.html` with a local `books/` folder present. No sign-in; changes are
  kept in that browser only.

## What is where

- `index.html`, `css/style.css`, `js/app.js` — the shelf and the reader
- `js/data.js` — people, books and shelves (live and demo versions)
- `js/deco.js` — the sky, animals and rainbow around the shelf
- `supabase/` — database setup, permission rules and their tests
- `js/sound.js` — sound effects, generated in the browser (no audio files)
- `vendor/page-flip.browser.js` — the page-turn library (StPageFlip, MIT license)
- `tools/convert.py` — turns storybook PDFs into compressed page pictures
- `books/` — the book pictures. Kept out of this repository on purpose (see `.gitignore`).

## Controls

- Swipe, drag a page corner, click a page, or use the arrow buttons
- Keyboard: left and right arrows, `F` for full screen, `Esc` to go back to the shelf
