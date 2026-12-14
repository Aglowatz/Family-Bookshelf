# Family Bookshelf

A private bookshelf of homemade storybooks for family and friends. Tap a book, flip the pages.

## Status

Phase 1: the shelf and the page-flip reader. No sign-in yet, so this phase is for use on your own
computer and home Wi-Fi only.

## How to open it

1. Put the converted books in the `books/` folder (it must contain `books.js` and one folder per book).
2. Double-click `index.html`.

To open it on a tablet or phone on the same Wi-Fi, run `python -m http.server 8080` in this folder
and visit `http://<your computer's address>:8080` on the device.

## What is where

- `index.html`, `css/style.css`, `js/app.js` — the shelf and the reader
- `js/sound.js` — sound effects, generated in the browser (no audio files)
- `vendor/page-flip.browser.js` — the page-turn library (StPageFlip, MIT license)
- `tools/convert.py` — turns storybook PDFs into compressed page pictures
- `books/` — the book pictures. Kept out of this repository on purpose (see `.gitignore`).

## Controls

- Swipe, drag a page corner, click a page, or use the arrow buttons
- Keyboard: left and right arrows, `F` for full screen, `Esc` to go back to the shelf
