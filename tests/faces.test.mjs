// The tile art: every face draws, the corner index never touches the marks, every face stays
// distinct at the smallest real tile size (in grey, for colour-blind players), and the match
// effect cleans up after itself and stays off for players who ask for less motion.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import '../engine.js';

const B = globalThis.Bahjong;
const URL = pathToFileURL(resolve('index.html')).href;
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); });
after(async () => { await browser.close(); });

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.BAHJONG_SEED = 7; });
  await page.goto(URL);
  return { ctx, page };
}

test('every face draws, and its corner index keeps clear of the marks', async () => {
  const { ctx, page } = await open();
  const bad = await page.evaluate(() => {
    const out = [];
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:390px;z-index:99';
    document.body.appendChild(host);
    window.__bahjong.faces.forEach((svg, f) => {
      host.innerHTML = svg;
      const marks = [...host.querySelectorAll('svg > *')];
      if (marks.length < 2) out.push(`${f}: nearly empty`);
      const ix = host.querySelector('.ix');
      if (!ix) return;
      const a = ix.getBoundingClientRect();
      for (const m of marks) {
        if (m === ix) continue;
        const b = m.getBoundingClientRect();
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`${f}: index overlaps ${m.outerHTML.slice(0, 60)}`);
      }
    });
    host.remove();
    return out;
  });
  assert.equal(await page.evaluate(() => window.__bahjong.faces.length), B.FACES);
  assert.deepEqual(bad, []);
  await ctx.close();
});

// Drawn by the page itself (so with the game's pixel font when it has loaded), shot, then compared
// pixel by pixel in grey. 48 by 62 css px at 1x is the 24 px turtle tile of an upright phone at 2x.
test('every pair of faces differs in grey at the smallest phone tile (24 px, 2x)', async () => {
  const { ctx, page } = await open();
  const W = 48, H = 62;
  await page.evaluate(([W, H]) => {
    const g = document.createElement('div');
    g.id = 'grid';
    g.style.cssText = `position:fixed;left:0;top:0;z-index:99;display:grid;grid-template-columns:repeat(7,${W}px);grid-auto-rows:${H}px;background:#f4ecd9`;
    g.innerHTML = window.__bahjong.faces.map(s => `<div style="position:relative">${s.replace('<svg ', '<svg style="position:absolute;inset:0;width:100%;height:100%" ')}</div>`).join('');
    document.body.appendChild(g);
    return document.fonts.ready;
  }, [W, H]);
  const png = (await page.locator('#grid').screenshot({ animations: 'disabled' })).toString('base64');
  const worst = await page.evaluate(async ([png, W, H]) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + png;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const grey = window.__bahjong.faces.map((_, f) => {
      const d = g.getImageData((f % 7) * W, (f / 7 | 0) * H, W, H).data, l = new Float32Array(W * H);
      for (let p = 0; p < l.length; p++) l[p] = .299 * d[p * 4] + .587 * d[p * 4 + 1] + .114 * d[p * 4 + 2];
      return l;
    });
    let min = { n: 1e9 };
    for (let a = 0; a < grey.length; a++) for (let b = a + 1; b < grey.length; b++) {
      let n = 0;
      for (let p = 0; p < grey[a].length; p++) if (Math.abs(grey[a][p] - grey[b][p]) > 40) n++;
      if (n < min.n) min = { a, b, n };
    }
    return min;
  }, [png, W, H]);
  console.log(`closest pair: faces ${worst.a} and ${worst.b}, ${worst.n} pixels apart`);
  assert.ok(worst.n >= 30, `faces ${worst.a} and ${worst.b} differ in only ${worst.n} pixels`);
  await ctx.close();
});

async function matchOnce(page) {
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__bahjong.S && !window.__bahjong.busy);
  await page.waitForTimeout(350);
  const [a, b] = await page.evaluate(() => { const z = window.__bahjong; return z.B.freePairs(z.geo, z.S.faces, z.S.gone)[0]; });
  for (const i of [a, b]) {
    const r = await page.locator(`.tile[data-i="${i}"]`).boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  }
  await page.waitForFunction(([a, b]) => window.__bahjong.S.gone[a] && window.__bahjong.S.gone[b], [a, b]);
}

test('a match throws sparks and a bolt that clean up, and none with reduced motion', async () => {
  let { ctx, page } = await open();
  await matchOnce(page);
  assert.equal(await page.locator('.spark').count(), 2);
  assert.equal(await page.locator('.beam').count(), 1);
  await page.waitForTimeout(800);
  assert.equal(await page.locator('.spark, .beam').count(), 0);
  await ctx.close();
  ({ ctx, page } = await open({ reducedMotion: 'reduce' }));
  await matchOnce(page);
  assert.equal(await page.locator('.spark, .beam, .tile.freed').count(), 0);
  await ctx.close();
});
