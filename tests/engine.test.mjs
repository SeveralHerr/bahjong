// The rules, without a browser: tiles, matching, layouts, free tiles, deals, reshuffles and the solver.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../engine.js';

const B = globalThis.Bahjong;
const fresh = n => Array(n).fill(false);
const count = list => list.reduce((m, f) => m.set(f, (m.get(f) || 0) + 1), new Map());

// Plays the pairs in order, checking each one is free and matching when it's taken.
function replay(g, faces, gone0, order) {
  const gone = gone0.slice();
  for (const [a, b] of order) {
    assert.ok(a !== b, 'a pair is two different tiles');
    assert.ok(B.isFree(g, gone, a) && B.isFree(g, gone, b), `tiles ${a} and ${b} are free when taken`);
    assert.ok(B.matches(faces[a], faces[b]), `tiles ${a} and ${b} match`);
    gone[a] = gone[b] = true;
  }
  return gone;
}
// Takes random matching pairs until none is left; returns where it stopped.
function randomPlay(g, faces, rnd, maxPairs = Infinity) {
  const gone = fresh(g.n);
  for (let k = 0; k < maxPairs; k++) {
    const ps = B.freePairs(g, faces, gone);
    if (!ps.length) break;
    const [a, b] = ps[rnd() * ps.length | 0]; gone[a] = gone[b] = true;
  }
  return gone;
}
// A small hand-made board from a list of [x, y, z].
const board = list => B.geometry(list.map(([x, y, z]) => ({ x, y, z })));

/* ---------- tiles and matching ---------- */

test('the full set is 144 tiles in 72 matching pairs', () => {
  const pairs = B.allPairs(B.seeded(1));
  assert.equal(pairs.length, 72);
  const faces = pairs.flat(), c = count(faces);
  assert.equal(faces.length, 144);
  for (let f = 0; f < 34; f++) assert.equal(c.get(f), 4, `four of face ${f}`);
  for (let f = 34; f < 42; f++) assert.equal(c.get(f), 1, `one of bonus face ${f}`);
  for (const [a, b] of pairs) assert.ok(B.matches(a, b));
});

test('tiles match their own face; flowers match flowers and seasons match seasons', () => {
  assert.ok(B.matches(0, 0));
  assert.ok(!B.matches(0, 9), 'one of dots is not one of bamboo');
  assert.ok(!B.matches(26, 27), 'nine of characters is not the east wind');
  assert.ok(!B.matches(31, 32), 'dragons only match their own colour');
  for (let a = 34; a < 38; a++) for (let b = 34; b < 38; b++) assert.ok(B.matches(a, b), `flower ${a} with ${b}`);
  for (let a = 38; a < 42; a++) for (let b = 38; b < 42; b++) assert.ok(B.matches(a, b), `season ${a} with ${b}`);
  for (let a = 34; a < 38; a++) for (let b = 38; b < 42; b++) assert.ok(!B.matches(a, b), 'a flower is not a season');
  assert.ok(!B.matches(33, 34), 'the white dragon is not a flower');
});

test('every face has a name', () => {
  const names = new Set();
  for (let f = 0; f < B.FACES; f++) { const n = B.faceName(f); assert.ok(n && !n.includes('undefined'), `face ${f}: ${n}`); names.add(n); }
  assert.equal(names.size, B.FACES, 'names are all different');
  assert.equal(B.faceName(0), '1 of dots');
  assert.equal(B.faceName(17), '9 of bamboo');
  assert.equal(B.faceName(31), 'red dragon');
});

/* ---------- layouts ---------- */

test('each layout has the right number of tiles in valid places', () => {
  const want = { turtle: 144, tower: 144, quick: 72 };
  assert.deepEqual(Object.keys(B.LAYOUTS).sort(), Object.keys(want).sort());
  for (const [k, L] of Object.entries(B.LAYOUTS)) {
    const P = L.tiles;
    assert.equal(P.length, want[k], k);
    assert.ok(L.name, `${k} has a name`);
    assert.equal(new Set(P.map(p => `${p.x},${p.y},${p.z}`)).size, P.length, `${k}: no two tiles in one place`);
    for (const p of P) assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y) && Number.isInteger(p.z) && p.x >= 0 && p.y >= 0 && p.z >= 0, `${k}: ${JSON.stringify(p)}`);
  }
});

test('tiles on one layer never overlap', () => {
  for (const [k, L] of Object.entries(B.LAYOUTS)) {
    const P = L.tiles;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a.z === b.z) assert.ok(Math.abs(a.x - b.x) >= 2 || Math.abs(a.y - b.y) >= 2, `${k}: tiles ${i} and ${j} overlap`);
    }
  }
});

test('every tile above the bottom layer rests fully on tiles below it', () => {
  for (const [k, L] of Object.entries(B.LAYOUTS)) {
    const P = L.tiles;
    for (const p of P) {
      if (!p.z) continue;
      for (const [cx, cy] of [[p.x, p.y], [p.x + 1, p.y], [p.x, p.y + 1], [p.x + 1, p.y + 1]])
        assert.ok(P.some(q => q.z === p.z - 1 && cx >= q.x && cx < q.x + 2 && cy >= q.y && cy < q.y + 2), `${k}: ${JSON.stringify(p)} hangs over nothing at ${cx},${cy}`);
    }
  }
});

/* ---------- free tiles ---------- */

test('in a row, only the end tiles are free until a neighbour goes', () => {
  const g = board([[0, 0, 0], [2, 0, 0], [4, 0, 0]]);
  assert.deepEqual(B.freeTiles(g, fresh(3)), [0, 2]);
  const gone = [true, false, false];
  assert.ok(B.isFree(g, gone, 1), 'the middle tile is free once its left side opens');
  assert.ok(!B.isFree(g, gone, 0), 'a taken tile is not free');
});

test('a tile with anything on top of it is not free, even half covered', () => {
  const g = board([[0, 0, 0], [2, 0, 0], [1, 0, 1]]);
  assert.deepEqual(B.freeTiles(g, fresh(3)), [2]);
  assert.deepEqual(B.freeTiles(g, [false, false, true]), [0, 1], 'both open up once the top tile goes');
  const g2 = board([[0, 0, 0], [1, 1, 1]]);
  assert.ok(!B.isFree(g2, fresh(2), 0), 'a quarter of a tile on top still blocks it');
});

test('a neighbour half a row up or down still blocks a side; a full row away does not', () => {
  const g = board([[0, 1, 0], [2, 0, 0], [2, 2, 0], [4, 1, 0]]);
  assert.deepEqual(B.freeTiles(g, fresh(4)), [0, 3], 'the middle two are closed on both sides');
  const g2 = board([[0, 0, 0], [2, 2, 0], [4, 0, 0]]);
  assert.deepEqual(B.freeTiles(g2, fresh(3)), [0, 1, 2], 'tiles a full row apart do not touch');
  const g3 = board([[0, 0, 0], [3, 0, 0]]);
  assert.deepEqual(B.freeTiles(g3, fresh(2)), [0, 1], 'a gap between two tiles leaves both sides open');
});

test('the turtle starts with its 35 open tiles free', () => {
  const P = B.LAYOUTS.turtle.tiles, g = B.geometry(P);
  const at = (x, y, z) => P.findIndex(p => p.x === x && p.y === y && p.z === z);
  assert.equal(B.freeTiles(g, fresh(144)).length, 35);
  assert.ok(B.isFree(g, fresh(144), at(0, 7, 0)), 'the left end tile');
  assert.ok(B.isFree(g, fresh(144), at(28, 7, 0)), 'the far right end tile');
  assert.ok(!B.isFree(g, fresh(144), at(26, 7, 0)), 'the tile beside it');
  assert.ok(!B.isFree(g, fresh(144), at(2, 6, 0)), 'the row next to the left end is closed on both sides');
  assert.ok(B.isFree(g, fresh(144), at(13, 7, 4)), 'the top tile');
  assert.ok(!B.isFree(g, fresh(144), at(12, 6, 3)), 'the four under the top tile');
  const gone = fresh(144); gone[at(0, 7, 0)] = true;
  assert.ok(B.isFree(g, gone, at(2, 6, 0)) && B.isFree(g, gone, at(2, 8, 0)), 'the left end going opens the two rows beside it');
});

/* ---------- deals ---------- */

test('every deal has the whole tile set and a way to clear it', () => {
  for (const k of Object.keys(B.LAYOUTS)) {
    const P = B.LAYOUTS[k].tiles, g = B.geometry(P);
    for (let seed = 1; seed <= 60; seed++) {
      const d = B.deal(k, B.seeded(seed));
      assert.equal(d.faces.length, P.length);
      assert.ok(d.faces.every(f => Number.isInteger(f) && f >= 0 && f < B.FACES), `${k} seed ${seed}: every place has a face`);
      const c = count(d.faces);
      if (P.length === 144) {
        for (let f = 0; f < 34; f++) assert.equal(c.get(f), 4, `${k} seed ${seed}: four of face ${f}`);
        for (let f = 34; f < 42; f++) assert.equal(c.get(f), 1);
      } else {
        for (const v of c.values()) assert.ok(v <= 4);
        const groups = count(d.faces.map(B.group));
        for (const v of groups.values()) assert.equal(v % 2, 0, `${k} seed ${seed}: every kind pairs up`);
      }
      assert.equal(d.order.length, P.length / 2);
      const gone = replay(g, d.faces, fresh(P.length), d.order);
      assert.ok(B.isCleared(gone), `${k} seed ${seed}: the deal's own order clears the board`);
    }
  }
});

test('a seed always gives the same deal, and different seeds give different deals', () => {
  const a = B.deal('turtle', B.seeded(42)).faces, b = B.deal('turtle', B.seeded(42)).faces, c = B.deal('turtle', B.seeded(43)).faces;
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('deals are well mixed: matching tiles are not all dealt side by side', () => {
  const P = B.LAYOUTS.turtle.tiles, g = B.geometry(P);
  let open = 0;
  for (let seed = 1; seed <= 20; seed++) open += B.freePairs(g, B.deal('turtle', B.seeded(seed)).faces, fresh(144)).length;
  // A fully random (maybe unwinnable) shuffle of the turtle averages about 12 matching free pairs.
  // A winnable deal has a few more, but nowhere near every free tile having its partner free.
  let rand = 0;
  for (let seed = 1; seed <= 20; seed++) rand += B.freePairs(g, B.shuffle(B.allPairs(B.seeded(seed)).flat(), B.seeded(seed + 50)), fresh(144)).length;
  assert.ok(open / 20 > 2 && open / 20 < 30, `average free pairs at the start: ${open / 20}`);
  assert.ok(open / 20 < rand / 20 * 2.5, `winnable deals (${open / 20}) stay close to random ones (${rand / 20})`);
});

/* ---------- running out of matches ---------- */

test('a matching pair stacked on each other is stuck', () => {
  const g = board([[0, 0, 0], [0, 0, 1]]);
  assert.deepEqual(B.freePairs(g, [5, 5], fresh(2)), []);
  assert.ok(B.isStuck(g, [5, 5], fresh(2)));
  assert.ok(!B.isStuck(g, [5, 5], [true, true]), 'a cleared board is not stuck');
  assert.ok(B.isCleared([true, true]));
});

test('free pairs lists each matching free pair once', () => {
  const g = board([[0, 0, 0], [4, 0, 0], [8, 0, 0], [12, 0, 0]]);
  assert.deepEqual(B.freePairs(g, [3, 3, 3, 9], fresh(4)), [[0, 1], [0, 2], [1, 2]]);
  assert.deepEqual(B.freePairs(g, [34, 37, 38, 41], fresh(4)), [[0, 1], [2, 3]], 'flower with flower, season with season');
  assert.equal(B.tilesLeft([true, false, false, true]), 2);
});

test('random play often runs out of matches before the board is clear', () => {
  const g = B.geometry(B.LAYOUTS.turtle.tiles);
  let stuck = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const d = B.deal('turtle', B.seeded(seed)), gone = randomPlay(g, d.faces, B.seeded(seed * 7));
    if (!B.isCleared(gone)) { stuck++; assert.ok(B.isStuck(g, d.faces, gone)); }
  }
  assert.ok(stuck > 0, 'the game can be lost, so the shuffle and undo matter');
});

/* ---------- reshuffles ---------- */

test('a reshuffle keeps the same tiles in the same places and can always be cleared', () => {
  for (const k of Object.keys(B.LAYOUTS)) {
    const g = B.geometry(B.LAYOUTS[k].tiles);
    for (let seed = 1; seed <= 25; seed++) {
      const d = B.deal(k, B.seeded(seed)), gone = randomPlay(g, d.faces, B.seeded(seed + 100), 20);
      const r = B.reshuffle(g, d.faces, gone, B.seeded(seed + 200));
      assert.ok(r, `${k} seed ${seed}: a reshuffle was found`);
      const before = d.faces.filter((f, i) => !gone[i]).sort((a, b) => a - b), after = r.faces.filter((f, i) => !gone[i]).sort((a, b) => a - b);
      assert.deepEqual(after, before, 'the same faces stay on the board');
      r.faces.forEach((f, i) => { if (gone[i]) assert.equal(f, d.faces[i], 'taken tiles are left alone'); });
      assert.ok(B.isCleared(replay(g, r.faces, gone, r.order)), `${k} seed ${seed}: the reshuffled board clears`);
    }
  }
});

test('a reshuffle that could never be cleared is refused', () => {
  // three stacked tiles and one beside them: the bottom two can never both be free
  const g = board([[0, 0, 0], [0, 0, 1], [0, 0, 2], [4, 0, 0]]);
  assert.equal(B.reshuffle(g, [1, 1, 2, 2], fresh(4), B.seeded(1)), null);
  // two stacks of two can: top with top, then bottom with bottom
  const g2 = board([[0, 0, 0], [0, 0, 1], [4, 0, 0], [4, 0, 1]]);
  const r = B.reshuffle(g2, [1, 2, 1, 2], fresh(4), B.seeded(1));
  assert.ok(r);
  assert.ok(B.isCleared(replay(g2, r.faces, fresh(4), r.order)));
});

test('pairing faces refuses an odd one out', () => {
  assert.equal(B.pairUp([1, 1, 2], B.seeded(1)), null);
  const p = B.pairUp([34, 36, 7, 7], B.seeded(1));
  assert.equal(p.length, 2);
  for (const [a, b] of p) assert.ok(B.matches(a, b));
});

/* ---------- solver ---------- */

test('the solver clears every quick deal with a line of play that works', () => {
  const g = B.geometry(B.LAYOUTS.quick.tiles);
  for (let seed = 1; seed <= 40; seed++) {
    const d = B.deal('quick', B.seeded(seed)), r = B.solve(g, d.faces, fresh(72), { ms: 5000 });
    assert.equal(r.result, 'win', `seed ${seed}`);
    assert.ok(B.isCleared(replay(g, d.faces, fresh(72), r.path)));
  }
});

test('the solver clears nearly every full-size deal quickly', () => {
  for (const k of ['turtle', 'tower']) {
    const g = B.geometry(B.LAYOUTS[k].tiles);
    let wins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const d = B.deal(k, B.seeded(seed)), r = B.solve(g, d.faces, fresh(144), { ms: 2000 });
      assert.notEqual(r.result, 'lose', `${k} seed ${seed}: a deal that can be cleared is never called lost`);
      if (r.result === 'win') { wins++; assert.ok(B.isCleared(replay(g, d.faces, fresh(144), r.path))); }
    }
    assert.ok(wins >= 17, `${k}: ${wins} of 20 solved`);
  }
});

test('the solver proves a lost position lost and does not change what it is given', () => {
  // a pair stacked on itself, with another pair free beside it
  const g = board([[0, 0, 0], [0, 0, 1], [4, 0, 0], [8, 0, 0]]);
  const faces = [5, 5, 6, 6], gone = fresh(4);
  const r = B.solve(g, faces, gone);
  assert.equal(r.result, 'lose');
  assert.equal(r.path, null);
  assert.deepEqual(faces, [5, 5, 6, 6]);
  assert.deepEqual(gone, fresh(4));
  // the same tiles with the faces crossed over can be cleared
  const w = B.solve(g, [5, 6, 5, 6], fresh(4));
  assert.equal(w.result, 'win');
  assert.deepEqual(w.path.map(p => p.slice().sort()), [[1, 3], [0, 2]]);
});

test('the solver finds the good choice when some choices lose', () => {
  // four of a kind: tile 0 is under tile 1, and tiles 2 and 3 are free beside it.
  // Taking 2 with 3 first leaves 0 under its only partner, so 1 must pair with 2 or 3.
  const g = board([[0, 0, 0], [0, 0, 1], [4, 0, 0], [8, 0, 0]]);
  const r = B.solve(g, [1, 1, 1, 1], fresh(4));
  assert.equal(r.result, 'win');
  assert.ok(B.isCleared(replay(g, [1, 1, 1, 1], fresh(4), r.path)));
  assert.ok(r.path[0].includes(1), 'it takes the covering tile first');
});

test('the solver says unknown when it runs out of room', () => {
  const g = B.geometry(B.LAYOUTS.turtle.tiles), d = B.deal('turtle', B.seeded(3));
  const r = B.solve(g, d.faces, fresh(144), { nodes: 3 });
  assert.equal(r.result, 'unknown');
  assert.equal(r.path, null);
});

test('the solver picks up from part way through a game', () => {
  const g = B.geometry(B.LAYOUTS.tower.tiles), d = B.deal('tower', B.seeded(9));
  const gone = replay(g, d.faces, fresh(144), d.order.slice(0, 30));
  const r = B.solve(g, d.faces, gone, { ms: 3000 });
  assert.equal(r.result, 'win');
  assert.equal(r.path.length, 42);
  assert.ok(B.isCleared(replay(g, d.faces, gone, r.path)));
});
