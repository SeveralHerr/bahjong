// Bahjong's rules: the tile set, the layouts, which tiles are free, matching, deals that can
// always be cleared, reshuffles and a solver. No page code here, so the tests can run it in Node.
// It is a plain script: the page loads it with <script src>, the build inlines it, the tests import it.
(function (root) {
'use strict';

/* ---------- tiles ----------
   Face numbers: 0-8 dots 1-9, 9-17 bamboo 1-9, 18-26 characters 1-9, 27-30 winds (east, south,
   west, north), 31-33 dragons (red, green, white), 34-37 flowers, 38-41 seasons. Four of each of
   faces 0-33 and one of each flower and season: 144 tiles. Any flower matches any flower, and any
   season any season; every other tile matches only its own face. */
const FACES = 42, FLOWER = 34, SEASON = 38;
const group = f => f < FLOWER ? f : f < SEASON ? FLOWER : SEASON;
const matches = (a, b) => group(a) === group(b);
const SUITS = ['dots', 'bamboo', 'characters'];
const HONORS = ['east wind', 'south wind', 'west wind', 'north wind', 'red dragon', 'green dragon', 'white dragon'];
const BONUS = ['plum', 'orchid', 'lotus', 'bamboo flower', 'spring', 'summer', 'autumn', 'winter'];
function faceName(f) {
  if (f < 27) return `${f % 9 + 1} of ${SUITS[f / 9 | 0]}`;
  if (f < FLOWER) return HONORS[f - 27];
  return BONUS[f - FLOWER];
}

// The full set as 72 matching pairs. A smaller layout takes some of these pairs at random.
function allPairs(rnd) {
  const out = [];
  for (let f = 0; f < FLOWER; f++) out.push([f, f], [f, f]);
  for (const base of [FLOWER, SEASON]) {
    const g = shuffle([base, base + 1, base + 2, base + 3], rnd);
    out.push([g[0], g[1]], [g[2], g[3]]);
  }
  return out;
}

/* ---------- layouts ----------
   Positions are on a half-tile grid: a tile at (x, y) covers x..x+2 and y..y+2, and z is its
   layer. Tiles on one layer never overlap; a tile on a higher layer sits on the ones below it. */
function rect(out, z, x0, x1, y0, y1) { for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) out.push({ x, y, z }); return out; }
function turtle() {
  const t = [];
  const row = (y, x0, x1) => rect(t, 0, x0, x1, y, y);
  row(0, 2, 24); row(2, 6, 20); row(4, 4, 22); row(6, 2, 24); row(8, 2, 24); row(10, 4, 22); row(12, 6, 20); row(14, 2, 24);
  t.push({ x: 0, y: 7, z: 0 }, { x: 26, y: 7, z: 0 }, { x: 28, y: 7, z: 0 });
  rect(t, 1, 8, 18, 2, 12); rect(t, 2, 10, 16, 4, 10); rect(t, 3, 12, 14, 6, 8);
  t.push({ x: 13, y: 7, z: 4 });
  return t;
}
// Taller than wide, for phones held upright.
function tower() {
  const t = [];
  rect(t, 0, 0, 14, 0, 18); rect(t, 1, 2, 12, 2, 16); rect(t, 2, 4, 10, 6, 10); rect(t, 3, 6, 8, 7, 9);
  return t;
}
// Half the tiles, for a short game.
function quick() {
  const t = [];
  rect(t, 0, 0, 10, 0, 14); rect(t, 1, 2, 8, 2, 10); rect(t, 2, 4, 6, 5, 7);
  return t;
}
const LAYOUTS = {
  turtle: { name: 'Turtle', tiles: turtle() },
  tower: { name: 'Tower', tiles: tower() },
  quick: { name: 'Quick', tiles: quick() },
};

/* ---------- free tiles ----------
   A tile is free when no tile on a higher layer overlaps it and nothing sits right against its
   left side, or nothing right against its right side. */
function geometry(pos) {
  const n = pos.length, above = [], left = [], right = [];
  for (let i = 0; i < n; i++) { above.push([]); left.push([]); right.push([]); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j) continue;
    const a = pos[i], b = pos[j];
    if (Math.abs(a.y - b.y) >= 2) continue;
    if (b.z > a.z && Math.abs(a.x - b.x) < 2) above[i].push(j);
    else if (b.z === a.z) { if (b.x === a.x - 2) left[i].push(j); else if (b.x === a.x + 2) right[i].push(j); }
  }
  return { n, pos, above, left, right };
}
const allGone = (list, gone) => { for (const j of list) if (!gone[j]) return false; return true; };
function isFree(g, gone, i) {
  return !gone[i] && allGone(g.above[i], gone) && (allGone(g.left[i], gone) || allGone(g.right[i], gone));
}
function freeTiles(g, gone) { const out = []; for (let i = 0; i < g.n; i++) if (isFree(g, gone, i)) out.push(i); return out; }
// Every pair of free tiles that match, each pair once.
function freePairs(g, faces, gone) {
  const free = freeTiles(g, gone), out = [];
  for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++)
    if (matches(faces[free[a]], faces[free[b]])) out.push([free[a], free[b]]);
  return out;
}
const tilesLeft = gone => gone.reduce((n, x) => n + (x ? 0 : 1), 0);
// No matching pair can be taken but tiles are left.
const isStuck = (g, faces, gone) => tilesLeft(gone) > 0 && freePairs(g, faces, gone).length === 0;
const isCleared = gone => gone.every(Boolean);

/* ---------- deals that can be cleared ----------
   Works backwards: take two tiles that are free on the empty layout, give them a matching pair,
   take them away, and repeat until none are left. Playing those pairs in the same order clears
   the board, so every deal has at least one way through. A choice that leaves a lone free tile
   (say one tile stacked on another) is a dead end; that try is dropped and another is made. */
function removalOrder(g, gone0, rnd, tries = 400) {
  for (let t = 0; t < tries; t++) {
    const gone = gone0.slice(), order = [];
    let left = tilesLeft(gone);
    while (left > 0) {
      const free = freeTiles(g, gone);
      if (free.length < 2) break;
      // Taller stacks first, now and then, so a lone tile isn't left on top at the end.
      const pick = () => {
        let best = free[rnd() * free.length | 0];
        if (rnd() < 0.5) for (let k = 0; k < 2; k++) { const c = free[rnd() * free.length | 0]; if (g.pos[c].z > g.pos[best].z) best = c; }
        return best;
      };
      const a = pick(); let b = a;
      while (b === a) b = free[rnd() * free.length | 0];
      gone[a] = gone[b] = true; order.push([a, b]); left -= 2;
    }
    if (left === 0) return order;
  }
  return null;
}
// Pairs the given faces into matching pairs, in a random order. Returns null if they don't pair up.
function pairUp(faces, rnd) {
  const by = new Map();
  for (const f of shuffle(faces.slice(), rnd)) { const k = group(f); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  const out = [];
  for (const list of by.values()) { if (list.length % 2) return null; for (let k = 0; k < list.length; k += 2) out.push([list[k], list[k + 1]]); }
  return shuffle(out, rnd);
}
function deal(layout, rnd = Math.random) {
  const pos = LAYOUTS[layout].tiles, g = geometry(pos), n = pos.length;
  const order = removalOrder(g, Array(n).fill(false), rnd);
  if (!order) throw new Error('no way to deal ' + layout);
  const pairs = shuffle(allPairs(rnd), rnd).slice(0, n / 2), faces = Array(n);
  order.forEach(([a, b], k) => { faces[a] = pairs[k][0]; faces[b] = pairs[k][1]; });
  return { faces, order };
}
// New places for the tiles that are left, again so the board can be cleared. The same faces stay
// on the board and the empty places stay empty. Null if no arrangement of these places can be cleared.
function reshuffle(g, faces, gone, rnd = Math.random) {
  const order = removalOrder(g, gone, rnd);
  if (!order) return null;
  const pairs = pairUp(faces.filter((f, i) => !gone[i]), rnd);
  if (!pairs || pairs.length !== order.length) return null;
  const out = faces.slice();
  order.forEach(([a, b], k) => { out[a] = pairs[k][0]; out[b] = pairs[k][1]; });
  return { faces: out, order };
}

/* ---------- solver ----------
   Looks for a way to clear the board from here, seeing every face. "win" comes with the pairs to
   take in order; "lose" means every reachable position was searched; "unknown" means it ran out
   of time or room first. Taking tiles only ever frees others, so when every tile left of a kind
   is free, taking them all is always safe and needs no search. */
function solve(g, faces, gone0, o = {}) {
  const maxMs = o.ms == null ? 1000 : o.ms, maxNodes = o.nodes || 300000, t0 = Date.now();
  const n = g.n, gone = gone0.slice(), path = [];
  const remain = new Map();
  for (let i = 0; i < n; i++) if (!gone[i]) { const k = group(faces[i]); remain.set(k, (remain.get(k) || 0) + 1); }
  for (const c of remain.values()) if (c % 2) return { result: 'lose', nodes: 0, ms: 0, path: null };
  // tiles each tile blocks, to rank moves by how much they open up
  const covers = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (const j of [...g.above[i], ...g.left[i], ...g.right[i]]) covers[j].push(i);
  let left = tilesLeft(gone), nodes = 0, out = null;
  const key = () => { let s = ''; for (let i = 0; i < n; i += 16) { let v = 0; for (let k = 0; k < 16 && i + k < n; k++) if (gone[i + k]) v |= 1 << k; s += String.fromCharCode(v + 1); } return s; };
  const take = (a, b) => { gone[a] = gone[b] = true; left -= 2; const k = group(faces[a]); remain.set(k, remain.get(k) - 2); path.push([a, b]); };
  const put = (a, b) => { gone[a] = gone[b] = false; left += 2; const k = group(faces[a]); remain.set(k, remain.get(k) + 2); path.pop(); };
  // tiles under each tile: a tile on a tall stack is worth taking early
  const under = Array.from({ length: n }, () => 0);
  for (let i = 0; i < n; i++) for (const j of g.above[i]) under[j]++;
  const opens = i => { let c = 0; for (const j of covers[i]) if (!gone[j]) c++; return c + under[i]; };
  // Every tile resting on a tile, directly or higher up the stack. A tile whose remaining
  // partners all rest on it can never be taken: its partner would have to go first.
  const topOf = Array.from({ length: n }, () => new Set());
  const byZ = [...Array(n).keys()].sort((a, b) => g.pos[b].z - g.pos[a].z);
  for (const i of byZ) for (const j of g.above[i]) { topOf[i].add(j); for (const k of topOf[j]) topOf[i].add(k); }
  const mates = new Map();
  for (let i = 0; i < n; i++) if (!gone[i]) { const q = group(faces[i]); if (!mates.has(q)) mates.set(q, []); mates.get(q).push(i); }
  function dead() {
    for (const list of mates.values()) for (const t of list) {
      if (gone[t] || !topOf[t].size) continue;
      let ok = false;
      for (const m of list) if (m !== t && !gone[m] && !topOf[t].has(m)) { ok = true; break; }
      if (!ok) return true;
    }
    return false;
  }
  // Searches in rounds, each with a node budget twice the last and the moves in a slightly
  // different order, so one bad early choice can't eat all the time. Positions proven lost are
  // kept between rounds.
  const lost = new Set();
  let budget = 0, noise = 0, jig = seeded(7);
  function dfs() {
    if (left === 0) return true;
    if (++nodes > maxNodes || ((nodes & 63) === 0 && Date.now() - t0 > maxMs)) throw 'stop';
    if (--budget < 0) throw 'round';
    const k = key(); if (lost.has(k)) return false;
    if (dead()) { lost.add(k); return false; }
    const by = new Map();
    for (let i = 0; i < n; i++) if (isFree(g, gone, i)) { const q = group(faces[i]); if (!by.has(q)) by.set(q, []); by.get(q).push(i); }
    // safe: all of a kind are free
    for (const [q, list] of by) if (list.length >= 2 && list.length === remain.get(q)) {
      const done = [];
      for (let m = 0; m + 1 < list.length; m += 2) { take(list[m], list[m + 1]); done.push([list[m], list[m + 1]]); }
      const won = dfs();
      if (won) return true;
      for (let m = done.length - 1; m >= 0; m--) put(...done[m]);
      lost.add(k); return false;
    }
    const moves = [];
    for (const list of by.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const x = list[a], y = list[b];
      moves.push({ x, y, s: opens(x) + opens(y) + (g.pos[x].z + g.pos[y].z) * 0.5 + jig() * noise });
    }
    moves.sort((p, q) => q.s - p.s);
    for (const m of moves) { take(m.x, m.y); if (dfs()) return true; put(m.x, m.y); }
    lost.add(k); return false;
  }
  try {
    for (let r = 0; ; r++) {
      budget = 2000 * 2 ** r; noise = r ? 3 : 0;
      try { out = dfs() ? 'win' : 'lose'; break; }
      catch (e) { if (e !== 'round') throw e; while (path.length) put(...path[path.length - 1]); }
    }
  } catch (e) { if (e !== 'stop') throw e; out = 'unknown'; }
  return { result: out, nodes, ms: Date.now() - t0, path: out === 'win' ? path.slice() : null };
}

/* ---------- helpers ---------- */
function shuffle(a, rnd = Math.random) { for (let i = a.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
// A small seeded random number generator (mulberry32), for repeatable deals in tests.
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

root.Bahjong = { FACES, FLOWER, SEASON, group, matches, faceName, allPairs, LAYOUTS, geometry, isFree, freeTiles, freePairs, tilesLeft, isStuck, isCleared, removalOrder, pairUp, deal, reshuffle, solve, shuffle, seeded };
})(typeof globalThis !== 'undefined' ? globalThis : this);
