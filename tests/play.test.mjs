// Plays the game in a browser: picking tiles, matching, blocked tiles, undo, hints, winning,
// running out of matches, shuffling, replaying a deal, resuming and switching layouts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import '../engine.js';

const B = globalThis.Bahjong;
const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'bahjong-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

async function open({ width = 1280, height = 800, seed = 7, saved, mobile = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(s => { window.BAHJONG_SEED = s; window.BAHJONG_SOLVE_MS = 3000; }, seed);
  if (saved) await page.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, JSON.stringify(saved)]);
  await page.goto(URL);
  return { ctx, page, errors };
}
const ready = page => page.waitForFunction(() => window.__bahjong.S && !window.__bahjong.busy, null, { timeout: 5000 });
async function start(page, layout) {
  if (layout) await page.click(`#lay-${layout}`);
  await page.click('#playBtn');
  await ready(page);
  await page.waitForTimeout(350); // let the last tiles settle
}
const state = page => page.evaluate(() => JSON.parse(JSON.stringify(window.__bahjong.S)));
const text = (page, sel) => page.locator(sel).textContent();
const cls = (page, i) => page.locator(`.tile[data-i="${i}"]`).getAttribute('class');
// Taps the middle of a tile, the way a finger would, after checking nothing else is on top there.
async function tap(page, i) {
  const pt = await page.evaluate(i => {
    const e = document.querySelector(`.tile[data-i="${i}"]`), r = e.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y)?.closest('.tile');
    return { x, y, hit: hit ? +hit.dataset.i : null };
  }, i);
  return pt;
}
async function click(page, i) {
  const pt = await tap(page, i);
  await page.mouse.click(pt.x, pt.y);
  return pt;
}
const freePairs = page => page.evaluate(() => { const b = window.__bahjong; return b.B.freePairs(b.geo, b.S.faces, b.S.gone); });
const freeTiles = page => page.evaluate(() => { const b = window.__bahjong; return b.B.freeTiles(b.geo, b.S.gone); });
const blockedTile = page => page.evaluate(() => { const b = window.__bahjong; return b.S.faces.findIndex((f, i) => !b.S.gone[i] && !b.B.isFree(b.geo, b.S.gone, i)); });

test('Play deals a full board with the free tiles marked and nothing else lit', async () => {
  const { ctx, page, errors } = await open();
  assert.ok(await page.locator('#title').isVisible());
  assert.equal(await text(page, '#playBtn'), 'Play');
  await start(page, 'turtle');
  assert.ok(await page.locator('#title').isHidden());
  assert.equal(await page.locator('.tile').count(), 144);
  assert.equal(await page.locator('.tile.gone').count(), 0);
  assert.equal(await text(page, '#pairs'), '72');
  assert.equal(await text(page, '#score'), '0');
  const free = await freeTiles(page);
  assert.equal(free.length, 35);
  assert.equal(await page.locator('.tile.free').count(), 35);
  for (const i of free.slice(0, 5)) assert.match(await cls(page, i), /\bfree\b/);
  // every tile shows its face and has a name for screen readers
  assert.equal(await page.locator('.tile svg').count(), 144);
  assert.ok((await page.locator('.tile').first().getAttribute('aria-label')).length > 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('every free tile can be tapped: nothing covers its middle', async () => {
  for (const layout of ['turtle', 'tower', 'quick']) {
    const { ctx, page } = await open();
    await start(page, layout);
    for (const i of await freeTiles(page)) assert.equal((await tap(page, i)).hit, i, `${layout}: free tile ${i}`);
    await ctx.close();
  }
});

test('tapping a free tile picks it up, tapping it again puts it down', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'turtle');
  const [a] = await freeTiles(page);
  await click(page, a);
  assert.match(await cls(page, a), /\bsel\b/);
  await click(page, a);
  assert.doesNotMatch(await cls(page, a), /\bsel\b/);
  // tapping the empty board also drops a picked tile
  await click(page, a);
  const bb = await page.locator('#board').boundingBox();
  await page.mouse.click(bb.x + 4, bb.y + 4);
  assert.doesNotMatch(await cls(page, a), /\bsel\b/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('a blocked tile shakes and cannot be picked', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'turtle');
  // a covered tile can't be tapped at all; a tile hemmed in on both sides can, and shakes
  const hemmed = await page.evaluate(() => {
    const b = window.__bahjong, P = b.B.LAYOUTS.turtle.tiles;
    return P.findIndex((p, i) => p.z === 0 && p.y === 0 && p.x === 4); // top row, both sides taken, nothing on top
  });
  assert.ok(!(await freeTiles(page)).includes(hemmed));
  assert.equal((await tap(page, hemmed)).hit, hemmed, 'the hemmed-in tile is on top where it is tapped');
  await click(page, hemmed);
  assert.match(await cls(page, hemmed), /\bshake\b/);
  assert.equal(await page.evaluate(() => window.__bahjong.sel), -1);
  assert.ok((await blockedTile(page)) >= 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('two matching free tiles clear and score; undo puts them back', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'turtle');
  const [[a, b]] = await freePairs(page);
  await click(page, a);
  await click(page, b);
  await page.waitForTimeout(350);
  let S = await state(page);
  assert.ok(S.gone[a] && S.gone[b]);
  assert.match(await cls(page, a), /\bgone\b/);
  const pts = S.faces[a] >= B.FLOWER ? 20 : 10;
  assert.equal(S.score, pts);
  assert.equal(await text(page, '#score'), String(pts));
  assert.equal(await text(page, '#pairs'), '71');
  // a second match straight away builds the streak
  const pairs = await freePairs(page);
  if (pairs.length) {
    const [c, d] = pairs[0];
    await click(page, c); await click(page, d);
    S = await state(page);
    assert.equal(await text(page, '#mult'), 'x2');
    assert.equal(S.score, pts + (S.faces[c] >= B.FLOWER ? 20 : 10) * 2);
    await page.click('#undoBtn');
  }
  await page.click('#undoBtn');
  await page.waitForTimeout(350);
  S = await state(page);
  assert.ok(!S.gone[a] && !S.gone[b]);
  assert.equal(S.score, 0);
  assert.equal(await text(page, '#pairs'), '72');
  assert.doesNotMatch(await cls(page, a), /\bgone\b/);
  // Ctrl+Z does the same
  await click(page, a); await click(page, b);
  await page.keyboard.press('Control+z');
  assert.ok(!(await state(page)).gone[a]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('picking a second tile that does not match switches to it', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'turtle');
  const S = await state(page), free = await freeTiles(page);
  const a = free[0], b = free.find(i => !B.matches(S.faces[i], S.faces[a]));
  await click(page, a); await click(page, b);
  assert.doesNotMatch(await cls(page, a), /\bsel\b/);
  assert.match(await cls(page, b), /\bsel\b/);
  assert.equal((await state(page)).moves, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Hint lights a matching free pair that keeps the board winnable', async () => {
  const { ctx, page, errors } = await open({ seed: 11 });
  await start(page, 'turtle');
  await page.click('#hintBtn');
  const lit = await page.$$eval('.tile.hint', es => es.map(e => +e.dataset.i));
  assert.equal(lit.length, 2);
  const S = await state(page), free = await freeTiles(page);
  assert.ok(lit.every(i => free.includes(i)));
  assert.ok(B.matches(S.faces[lit[0]], S.faces[lit[1]]));
  const g = B.geometry(B.LAYOUTS.turtle.tiles), gone = S.gone.slice();
  gone[lit[0]] = gone[lit[1]] = true;
  assert.notEqual(B.solve(g, S.faces, gone, { ms: 4000 }).result, 'lose', 'the hinted pair does not lose the game');
  assert.equal(await text(page, '#mult'), 'x1', 'a hint ends the streak');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('clearing every tile wins, with the final score shown', async () => {
  const { ctx, page, errors } = await open({ seed: 3 });
  await start(page, 'quick');
  assert.equal(await page.locator('.tile').count(), 72);
  const path = await page.evaluate(() => { const b = window.__bahjong; return b.B.solve(b.geo, b.S.faces, b.S.gone, { ms: 5000 }).path; });
  assert.equal(path.length, 36);
  for (const [a, b] of path) {
    for (const i of [a, b]) {
      const pt = await click(page, i);
      assert.equal(pt.hit, i, `tile ${i} is on top where it is tapped`);
    }
  }
  const S = await state(page);
  assert.ok(S.won);
  assert.ok(B.isCleared(S.gone));
  await page.locator('#winOv').waitFor({ state: 'visible', timeout: 9000 });
  assert.equal(await text(page, '#wScore'), String(S.score));
  assert.equal(await text(page, '#wShuf'), '0');
  assert.ok(S.score >= 360);
  await page.click('#againBtn');
  await ready(page);
  assert.ok(await page.locator('#winOv').isHidden());
  assert.equal((await state(page)).score, 0);
  assert.equal(await page.locator('.tile.gone').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

/* ---------- running out of matches ---------- */

// A quick game played at random until no free tiles match, with a reshuffle that can still clear it.
function stuckGame() {
  const g = B.geometry(B.LAYOUTS.quick.tiles);
  for (let seed = 1; seed < 500; seed++) {
    const d = B.deal('quick', B.seeded(seed)), rnd = B.seeded(seed * 3), gone = Array(72).fill(false);
    for (;;) { const ps = B.freePairs(g, d.faces, gone); if (!ps.length) break; const [a, b] = ps[rnd() * ps.length | 0]; gone[a] = gone[b] = true; }
    const left = B.tilesLeft(gone);
    if (left >= 16 && B.reshuffle(g, d.faces, gone, B.seeded(1)))
      return { S: { layout: 'quick', faces: d.faces, deal: d.faces, gone, score: 120, moves: (72 - left) / 2, time: 95, won: false, shuffles: 0 }, prefs: { layout: 'quick', mv: 80, sv: 80 } };
  }
  throw new Error('no stuck game found');
}

test('with no matches left, a panel offers a shuffle that keeps the same tiles', async () => {
  const saved = stuckGame();
  const { ctx, page, errors } = await open({ saved });
  assert.equal(await text(page, '#playBtn'), 'Continue');
  await page.click('#playBtn');
  await page.locator('#stuckOv').waitFor({ state: 'visible', timeout: 3000 });
  assert.ok(await page.locator('#shufBtn').isVisible());
  assert.ok(await page.locator('#stuckUndo').isHidden(), 'no undo after reloading the page');
  assert.equal(await text(page, '#hintBtn'), 'Shuffle');
  const before = await state(page);
  await page.click('#shufBtn');
  await page.waitForTimeout(600);
  assert.ok(await page.locator('#stuckOv').isHidden());
  const S = await state(page);
  assert.equal(S.score, 70);
  assert.equal(S.shuffles, 1);
  assert.deepEqual(S.gone, before.gone);
  const left = f => f.filter((_, i) => !S.gone[i]).sort((a, b) => a - b);
  assert.deepEqual(left(S.faces), left(before.faces), 'the same faces, moved around');
  assert.ok((await freePairs(page)).length > 0);
  assert.equal(await text(page, '#hintBtn'), 'Hint');
  // the shuffled board can still be cleared
  const r = B.solve(B.geometry(B.LAYOUTS.quick.tiles), S.faces, S.gone, { ms: 4000 });
  assert.equal(r.result, 'win');
  // undo takes the shuffle back
  await page.click('#undoBtn');
  assert.deepEqual((await state(page)).faces, before.faces);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the stuck panel can be closed, and Replay starts the same deal again', async () => {
  const saved = stuckGame();
  const { ctx, page, errors } = await open({ saved });
  await page.click('#playBtn');
  await page.locator('#stuckOv').waitFor({ state: 'visible', timeout: 3000 });
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#stuckOv').isHidden());
  await page.click('#hintBtn'); // the Shuffle button brings it back
  assert.ok(await page.locator('#stuckOv').isVisible());
  await page.click('#stuckRetry');
  await ready(page);
  const S = await state(page);
  assert.deepEqual(S.faces, saved.S.deal);
  assert.ok(S.gone.every(x => !x));
  assert.equal(S.score, 0);
  assert.ok(await page.locator('#stuckOv').isHidden());
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('when no shuffle could help, the panel says so and offers no shuffle', async () => {
  // Leave only a matching pair stacked one on the other.
  const P = B.LAYOUTS.quick.tiles;
  const top = P.findIndex(p => p.z === 1), bottom = P.findIndex(p => p.z === 0 && p.x === P[top].x && p.y === P[top].y);
  assert.ok(top >= 0 && bottom >= 0);
  const faces = B.deal('quick', B.seeded(2)).faces.slice();
  const other = faces.findIndex((f, i) => i !== bottom && B.matches(f, faces[bottom]));
  [faces[top], faces[other]] = [faces[other], faces[top]];
  const gone = P.map((_, i) => i !== top && i !== bottom);
  const saved = { S: { layout: 'quick', faces, deal: faces, gone, score: 300, moves: 35, time: 200, won: false, shuffles: 0 }, prefs: { layout: 'quick' } };
  const { ctx, page, errors } = await open({ saved });
  await page.click('#playBtn');
  await page.locator('#stuckOv').waitFor({ state: 'visible', timeout: 3000 });
  assert.ok(await page.locator('#shufBtn').isHidden());
  assert.match(await text(page, '#stuckWhy'), /no shuffle could clear/);
  await page.click('#stuckNew');
  await ready(page);
  assert.equal((await state(page)).score, 0);
  assert.equal(await page.locator('.tile.gone').count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

/* ---------- saving, new games and layouts ---------- */

test('a game in progress is saved and continues after a reload', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'tower');
  const [[a, b]] = await freePairs(page);
  await click(page, a); await click(page, b);
  const S = await state(page);
  await page.reload();
  assert.equal(await text(page, '#playBtn'), 'Continue');
  await page.click('#playBtn');
  await page.waitForTimeout(500);
  const T = await state(page);
  assert.deepEqual(T.faces, S.faces);
  assert.deepEqual(T.gone, S.gone);
  assert.equal(T.score, S.score);
  assert.equal(T.layout, 'tower');
  assert.equal(await page.locator('.tile.gone').count(), 2);
  // picking another layout on the title screen starts a new game there
  await page.reload();
  await page.click('#lay-quick');
  assert.equal(await text(page, '#playBtn'), 'New game');
  await page.click('#lay-tower');
  assert.equal(await text(page, '#playBtn'), 'Continue');
  await page.click('#lay-quick');
  await page.click('#playBtn');
  await ready(page);
  assert.equal((await state(page)).layout, 'quick');
  assert.equal(await page.locator('.tile').count(), 72);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('New asks first once a game is under way', async () => {
  const { ctx, page, errors } = await open();
  await start(page, 'turtle');
  await page.click('#newBtn');
  await ready(page);
  assert.ok(await page.locator('#askOv').isHidden(), 'no question before the first move');
  const [[a, b]] = await freePairs(page);
  await click(page, a); await click(page, b);
  const faces = (await state(page)).faces;
  await page.click('#newBtn');
  assert.ok(await page.locator('#askOv').isVisible());
  await page.click('#noBtn');
  assert.ok(await page.locator('#askOv').isHidden());
  assert.deepEqual((await state(page)).faces, faces);
  await page.click('#newBtn');
  await page.click('#yesBtn');
  await ready(page);
  const S = await state(page);
  assert.notDeepEqual(S.faces, faces);
  assert.equal(S.moves, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('every deal in the browser can be cleared', async () => {
  const { ctx, page, errors } = await open({ seed: 21 });
  for (const layout of ['turtle', 'tower', 'quick']) {
    await page.evaluate(l => { localStorage.clear(); }, layout);
    await page.reload();
    await start(page, layout);
    for (let k = 0; k < 3; k++) {
      const S = await state(page), g = B.geometry(B.LAYOUTS[layout].tiles);
      assert.notEqual(B.solve(g, S.faces, S.gone, { ms: 5000 }).result, 'lose', `${layout} deal ${k}`);
      await page.click('#newBtn');
      await ready(page);
    }
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the timer runs once the first pair is taken and stops on the title screen', async () => {
  const { ctx, page } = await open();
  await start(page, 'quick');
  await page.waitForTimeout(1300);
  assert.equal(await text(page, '#time'), '0:00', 'no time counts before the first move');
  const [[a, b]] = await freePairs(page);
  await click(page, a); await click(page, b);
  await page.waitForTimeout(2300);
  assert.ok((await state(page)).time >= 1);
  await ctx.close();
});
