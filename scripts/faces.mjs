// Art review shots: a desktop turtle and a phone tower part way through (one tile picked up, one
// pair mid-match), plus contact sheets of all 42 faces at a big size and at the real phone size.
//   node scripts/faces.mjs [outDir] [tag]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const OUT = resolve(process.argv[2] || 'shots');
const TAG = process.argv[3] || 'r0';
const URL = pathToFileURL(resolve('index.html')).href;
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

async function open(width, height, scale, layout, seed) {
  const mobile = width < 1000;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: mobile, isMobile: mobile });
  const page = await ctx.newPage();
  await page.addInitScript(([seed, layout]) => {
    window.BAHJONG_SEED = seed;
    if (!sessionStorage.seeded) { localStorage.setItem('bahjong-v1', JSON.stringify({ S: null, prefs: { layout, mv: 0, sv: 0 } })); sessionStorage.seeded = 1; }
  }, [seed, layout]);
  await page.goto(URL);
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}

async function board(file, width, height, scale, layout, seed, pairs) {
  const { ctx, page } = await open(width, height, scale, layout, seed);
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__bahjong.S && !window.__bahjong.busy);
  const path = await page.evaluate(() => { const b = window.__bahjong; return b.B.solve(b.geo, b.S.faces, b.S.gone, { ms: 5000 }).path; });
  const tap = async i => {
    const p = await page.evaluate(i => { const r = document.querySelector(`.tile[data-i="${i}"]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
    await page.mouse.click(p.x, p.y);
  };
  for (const [a, b] of path.slice(0, pairs)) { await tap(a); await tap(b); await page.waitForTimeout(90); }
  await page.waitForTimeout(1200);
  await tap(path[pairs + 1][0]);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${TAG}-${file}.png` });
  // the match, frame by frame: every animation is paused and stepped, and nothing is removed meanwhile
  await page.evaluate(() => { const rm = Element.prototype.remove; Element.prototype.remove = function () { if (!/spark|beam/.test(this.className)) rm.call(this); }; });
  const box = await page.evaluate(([a, b]) => {
    const r = [a, b].map(i => document.querySelector(`.tile[data-i="${i}"]`).getBoundingClientRect());
    const x = Math.min(r[0].x, r[1].x) - 50, y = Math.min(r[0].y, r[1].y) - 70;
    return { x: Math.max(0, x), y: Math.max(0, y), width: Math.max(r[0].right, r[1].right) + 50 - Math.max(0, x), height: Math.max(r[0].bottom, r[1].bottom) + 40 - Math.max(0, y) };
  }, path[pairs]);
  await tap(path[pairs][0]); await tap(path[pairs][1]);
  for (const t of [30, 120, 250, 400]) {
    await page.evaluate(t => document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }), t);
    await page.screenshot({ path: `${OUT}/${TAG}-${file}-match-${t}.png`, clip: box });
  }
  // a hint, half way through its glow
  await page.click('#hintBtn');
  await page.evaluate(() => document.getAnimations().forEach(a => { a.pause(); a.currentTime = 700; }));
  await page.screenshot({ path: `${OUT}/${TAG}-${file}-hint.png` });
  const tw = await page.evaluate(() => window.__bahjong.G.tw);
  await ctx.close();
  return tw;
}

async function sheet(file, tw, scale) {
  const { ctx, page } = await open(tw > 60 ? 1440 : 390, tw > 60 ? 800 : 844, scale, 'tower', 1);
  await page.evaluate(tw => {
    document.getElementById('title').hidden = true;
    const s = document.createElement('div');
    const th = tw * 1.3, e = tw * .1;
    s.id = 'sheet';
    s.style.cssText = `position:fixed;left:0;top:0;width:max-content;z-index:50;display:grid;grid-template-columns:repeat(${tw > 60 ? 11 : 7},${tw}px);gap:${e * 2 + 4}px;padding:12px;align-content:start;--tw:${tw}px;--th:${th}px;--e:${e}px;background:#17302a`;
    window.__bahjong.faces.forEach((svg, f) => {
      const t = document.createElement('div');
      t.className = 'tile free' + (f === 5 ? ' sel' : f === 6 ? '' : '');
      t.style.cssText = `position:relative;transform:none;width:${tw}px;height:${th}px`;
      if (f === 6) t.className = 'tile';
      t.innerHTML = `<div class="tf">${svg}</div>`;
      s.appendChild(t);
    });
    document.body.appendChild(s);
  }, tw);
  await page.waitForTimeout(300);
  await page.locator('#sheet').screenshot({ path: `${OUT}/${TAG}-${file}.png` });
  await ctx.close();
}

const desk = await board('desktop', 1280, 800, 1, 'turtle', 12, 14);
const phone = await board('phone', 390, 844, 2, 'tower', 4, 10);
console.log('tile width desktop', desk.toFixed(1), 'phone', phone.toFixed(1));
await sheet('faces-big', 96, 1);
await sheet('faces-phone', 24, 2); // turtle on a 390 px phone held upright: the smallest real tiles
await browser.close();
