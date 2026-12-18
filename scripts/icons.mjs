// Renders the app icons in icons/ from HTML, in the same style as Bolitaire's:
// a tilted tile with a corner B and a big red 中 over soft circles and scan lines.
// Needs Playwright's Chromium. Run: node scripts/icons.mjs
import { chromium } from 'playwright';

// 中 as rounded strokes, so it needs no CJK font.
const zhong = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <g fill="none" stroke="#e8423f" stroke-width="12" stroke-linecap="round" stroke-linejoin="round">
    <rect x="16" y="30" width="68" height="34" rx="2"/><path d="M50 8V94"/>
  </g></svg>`;

const html = (size, tile) => {
  const w = size * tile / 100;
  return `<!DOCTYPE html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Silkscreen&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden}
body{display:grid;place-items:center;
  background:
    radial-gradient(circle at 28% 30%,#e0a12c 0 22%,transparent 23%),
    radial-gradient(circle at 75% 78%,#1f9a68 0 26%,transparent 27%),
    conic-gradient(from 40deg at 50% 50%,#c4831d,#123b33,#1f9a68,#0e1c1b,#c4831d);}
body::after{content:"";position:fixed;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.12) 0 ${size/128}px,transparent ${size/128}px ${size/64}px)}
.t{width:${tile}%;aspect-ratio:3/4;background:#f4ecd9;border:${size/64}px solid #cdbf9f;border-radius:${size/24}px;
  box-shadow:0 ${size/64}px 0 #d8c9a2,0 ${size/32}px 0 #1f8a5e,0 ${size/32 + size/60}px 0 rgba(0,0,0,.45);
  transform:rotate(-8deg);position:relative;color:#e8423f;font-family:Silkscreen,monospace}
.r{position:absolute;left:9%;top:5%;font-size:${w * 0.28}px;line-height:1}
.s{position:absolute;left:50%;top:56%;width:68%;transform:translate(-50%,-50%);line-height:0}
.s svg{width:100%;height:auto}
</style></head><body><div class="t"><span class="r">B</span><span class="s">${zhong}</span></div></body></html>`;
};

const out = [
  ['icons/icon-192.png', 192, 50],
  ['icons/icon-512.png', 512, 50],
  ['icons/icon-maskable-512.png', 512, 40], // fits the maskable safe zone
  ['icons/apple-touch-icon.png', 180, 50],
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
for (const [path, size, tile] of out) {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.setContent(html(size, tile), { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path });
  await p.close();
  console.log(path);
}
await browser.close();
