# Bahjong

[![CI](https://github.com/SeveralHerr/bahjong/actions/workflows/ci.yml/badge.svg)](https://github.com/SeveralHerr/bahjong/actions/workflows/ci.yml)

Mahjong solitaire with a pixel-art look, a synth soundtrack and real tile sounds. The whole game is one HTML file, built on the same base as [Bolitaire](https://github.com/SeveralHerr/bolitaire).

**[Play Bahjong in your browser](https://severalherr.github.io/bahjong/)**

<p>
  <img src="docs/desktop.jpg" width="848" alt="A game of Bahjong on the Turtle layout, part way through, with one tile picked up">
</p>
<p>
  <img src="docs/phone-portrait.jpg" width="200" alt="The Tower layout on a phone held upright">
  <img src="docs/title.jpg" width="200" alt="The title screen, with the Turtle, Tower and Quick layouts">
  <img src="docs/phone-landscape.jpg" width="430" alt="The Turtle layout on a phone held sideways, with the score on the left and the buttons on the right">
</p>

## Play

Tap two matching tiles to clear them. A tile is free when nothing sits on top of it and its left or right side is open. Any flower matches any flower, and any season matches any season. Clear the whole board to win.

- **Layouts:** Turtle (the classic 144 tiles), Tower (144 tiles, taller, made for phones held upright) and Quick (72 tiles). Pick one on the title screen.
- **Every deal can be cleared.** Deals are built backwards from an empty board, so there is always a way through.
- **Streaks:** pairs taken within six seconds of each other multiply their points, up to x10.
- **Hint** lights a pair that keeps the board winnable, worked out by a solver. If you've already played yourself into a corner, it tells you.
- **Undo** takes back as many moves as you like.
- **No matches left?** Shuffle the tiles that remain (it costs 50 points, and the shuffle can always be cleared), undo, or replay the same deal from the start.
- **Options** has volume sliders for the music and the sounds, saved between visits, and a **Full screen** button in a browser tab.

Your game is saved as you play and continues when you come back.

To install it as an app, open the link and:

- **Android (Chrome):** tap the menu, then **Install app**.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**.

**Options** also has an **Install app** button once your browser allows it, so you can install from the middle of a game. Once installed it opens full screen and works offline. You can also download the game from the latest release and open it in a browser.

## Develop

```sh
npm ci
npm run test:rules               # rules, deals, solver, sounds and build (no browser)
npx playwright install chromium
npm test                         # everything, including play and layout tests in Chromium
npm run build                    # writes dist/
npm run icons                    # regenerates the app icons in icons/
npm run screens                  # retakes the screenshots in docs/ (the Screenshots workflow does this too)
```

The rules live in `engine.js` (tile set, layouts, free tiles, solvable deals, reshuffles and the solver). `index.html` is the game screen; the build inlines `engine.js` into it.

To make a release, bump `version` in `package.json` and push to `main` (or push a tag such as `v1.0.1`).

## Credits

The tile faces are drawn in code for this game. The tile sounds come from [Casino Audio](https://kenney.nl/assets/casino-audio) and [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney ([kenney.nl](https://kenney.nl)), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/): hard chip clacks for lifting and pairing tiles, a wood knock for a blocked tile and dice rattles for washing the tiles. `scripts/sounds.mjs` trims them, saves them as mono MP3 and embeds them in `index.html`. The music and the other sound effects are synthesized in the browser.
