// The board fits every screen: phones upright and sideways, tablets and desktops, in each layout.
// Phone landscape puts the score boxes and buttons in columns beside the board, so the tiles get
// the full height.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const URL = pathToFileURL(resolve('index.html')).href;
const KEY = 'bahjong-v1';
let browser;

before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

const PORTRAIT = [[360, 640], [375, 667], [390, 844], [412, 915], [430, 932]];
const LANDSCAPE = [[667, 375], [740, 360], [844, 390], [915, 412], [932, 430]];
const BIG = [[768, 1024], [1024, 768], [1280, 800], [1920, 1080], [800, 600]];

async function open(width, height, layout, mobile = true) {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.BAHJONG_SEED = 5; });
  if (layout) await page.addInitScript(([k, v]) => { if (!sessionStorage.seeded) { localStorage.setItem(k, v); sessionStorage.seeded = 1; } }, [KEY, JSON.stringify({ S: null, prefs: { layout, mv: 80, sv: 80 } })]);
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__bahjong.S && !window.__bahjong.busy, null, { timeout: 5000 });
  await page.waitForTimeout(350);
  return { ctx, page, errors };
}
const rect = (page, sel) => page.locator(sel).first().evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const tiles = page => page.$$eval('.tile:not(.gone) .tf', es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height }; }));
const sideLayout = page => page.evaluate(() => matchMedia('(min-aspect-ratio:5/3) and (max-height:540px)').matches);

async function check(page, w, h, label, minTile) {
  const board = await rect(page, '#board'), header = await rect(page, 'header'), footer = await rect(page, 'footer');
  const T = await tiles(page);
  assert.ok(T.length === 72 || T.length === 144, label);
  // a little room for the raised edge of the top layers
  for (const t of T) {
    assert.ok(t.x >= board.x - 1 && t.r <= board.r + 1 && t.y >= board.y - 1 && t.b <= board.b + 1, `${label}: a tile spills off the board`);
    assert.ok(t.x >= 0 && t.y >= 0 && t.r <= w && t.b <= h, `${label}: a tile is off screen`);
  }
  const tw = T[0].w;
  assert.ok(tw >= minTile, `${label}: tiles are ${tw.toFixed(1)}px wide, want at least ${minTile}`);
  assert.ok(T[0].h / tw >= 1.2 && T[0].h / tw <= 1.45, `${label}: tile shape ${(T[0].h / tw).toFixed(2)}`);
  // the board is used well: the tiles fill most of its width or most of its height
  const minX = Math.min(...T.map(t => t.x)), maxX = Math.max(...T.map(t => t.r)), minY = Math.min(...T.map(t => t.y)), maxY = Math.max(...T.map(t => t.b));
  assert.ok((maxX - minX) / board.w > 0.85 || (maxY - minY) / board.h > 0.85, `${label}: the tiles use ${((maxX - minX) / board.w * 100) | 0}% of the width and ${((maxY - minY) / board.h * 100) | 0}% of the height`);
  // and they sit in the middle of it
  assert.ok(Math.abs((minX + maxX) / 2 - (board.x + board.r) / 2) < tw, `${label}: centred across`);
  for (const id of ['#scoreB', '#multB', '#pairs', '#time', '#newBtn', '#undoBtn', '#hintBtn', '#optBtn']) {
    const r = await rect(page, id);
    assert.ok(r.x >= 0 && r.y >= 0 && r.r <= w && r.b <= h, `${label}: ${id} is on screen`);
  }
  for (const id of ['#newBtn', '#undoBtn', '#hintBtn', '#optBtn']) {
    const r = await rect(page, id);
    assert.ok(r.w >= 60 && r.h >= 40, `${label}: ${id} is a comfortable tap target (${r.w}x${r.h})`);
    assert.ok(await page.locator(id).evaluate(e => e.scrollWidth <= e.clientWidth), `${label}: ${id} label fits`);
  }
  // nothing of the header or footer lies over a tile
  for (const bar of [header, footer]) for (const t of T)
    assert.ok(t.r <= bar.x + 1 || t.x >= bar.r - 1 || t.b <= bar.y + 1 || t.y >= bar.b - 1, `${label}: a tile runs under the score boxes or buttons`);
  // every free tile can be tapped in its middle
  const blocked = await page.evaluate(() => {
    const b = window.__bahjong, out = [];
    for (const i of b.B.freeTiles(b.geo, b.S.gone)) {
      const r = document.querySelector(`.tile[data-i="${i}"]`).getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.tile');
      if (!hit || +hit.dataset.i !== i) out.push(i);
    }
    return out;
  });
  assert.deepEqual(blocked, [], `${label}: free tiles that can't be tapped`);
}

test('phones held upright open on the tall Tower layout, with tiles big enough to tap', async () => {
  for (const [w, h] of PORTRAIT) {
    const { ctx, page, errors } = await open(w, h);
    assert.equal(await page.evaluate(() => window.__bahjong.S.layout), 'tower');
    assert.ok(!(await sideLayout(page)));
    await check(page, w, h, `${w}x${h} tower`, 36);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('phones held sideways open on the Turtle, with score boxes left and buttons right', async () => {
  for (const [w, h] of LANDSCAPE) {
    const { ctx, page, errors } = await open(w, h);
    assert.equal(await page.evaluate(() => window.__bahjong.S.layout), 'turtle');
    assert.ok(await sideLayout(page));
    const board = await rect(page, '#board'), header = await rect(page, 'header'), footer = await rect(page, 'footer');
    assert.ok(header.r <= board.x + 1 && footer.x >= board.r - 1, 'header and footer sit beside the board');
    assert.ok(board.h >= h * 0.85, `the board gets nearly the full height (${board.h} of ${h})`);
    await check(page, w, h, `${w}x${h} turtle`, 0.075 * h);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('every layout fits every screen', async () => {
  for (const layout of ['turtle', 'tower', 'quick']) {
    for (const [w, h] of [...PORTRAIT.slice(0, 3), ...LANDSCAPE.slice(0, 3), ...BIG]) {
      const big = w >= 768 && h >= 600;
      const { ctx, page, errors } = await open(w, h, layout, !big);
      assert.equal(await page.evaluate(() => window.__bahjong.S.layout), layout);
      // the turtle is wide, so it's small on a phone held upright; everything else gets bigger tiles
      // the tower is tall, so it's smaller on a screen held sideways
      const min = layout === 'turtle' && h > w ? 20 : layout === 'tower' && w > h ? (big ? 32 : 24) : big ? 36 : 28;
      await check(page, w, h, `${w}x${h} ${layout}`, min);
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  }
});

test('tiles are never larger than they need to be on a big desktop', async () => {
  const { ctx, page } = await open(2560, 1440, 'quick', false);
  const [t] = await tiles(page);
  assert.ok(t.w <= 96.5, `tile width ${t.w}`);
  await ctx.close();
});

test('the board follows the screen when it turns', async () => {
  const { ctx, page, errors } = await open(390, 844, 'turtle');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  assert.ok(await sideLayout(page));
  await check(page, 844, 390, 'turned to landscape', 30);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await check(page, 390, 844, 'turned back', 20);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('the title, win, stuck and options panels fit on phones held either way', async () => {
  for (const [w, h] of [[360, 640], [390, 844], [667, 375], [740, 360], [844, 390]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(URL);
    await page.evaluate(() => document.fonts.ready);
    for (const sel of ['#title .panel', '#playBtn', '#lay-turtle', '#lay-quick']) {
      const r = await page.locator(sel).boundingBox();
      assert.ok(r && r.y >= 0 && r.y + r.height <= h + 1 && r.x >= 0 && r.x + r.width <= w + 1, `${sel} at ${w}x${h}`);
    }
    for (const ov of ['winOv', 'stuckOv']) {
      await page.evaluate(id => { for (const o of document.querySelectorAll('.ov')) o.hidden = true; document.getElementById(id).hidden = false; }, ov);
      const r = await page.locator(`#${ov} .panel`).boundingBox();
      assert.ok(r.y >= 0 && r.y + r.height <= h + 1 && r.x >= 0 && r.x + r.width <= w + 1, `${ov} at ${w}x${h}`);
      for (const b of await page.locator(`#${ov} button`).all()) {
        const br = await b.boundingBox();
        if (br) assert.ok(br.height >= 40 && br.y + br.height <= h + 1, `${ov} button at ${w}x${h}`);
      }
    }
    await ctx.close();
  }
});
