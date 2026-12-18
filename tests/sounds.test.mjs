// Checks the tile sounds embedded in index.html without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const block = html.match(/const SND=\{([\s\S]*?)\r?\n\};/);
const SND = Object.fromEntries([...(block?.[1] ?? '').matchAll(/(\w+):'([A-Za-z0-9+/=]+)'/g)].map(m => [m[1], m[2]]));
const group = k => k.replace(/_\d+$/, ''); // pick_2 is a take of pick
const GROUPS = [...new Set(Object.keys(SND).map(group))].sort();

test('every sound is embedded, with several takes of the ones heard most', () => {
  assert.deepEqual(GROUPS, ['clack', 'gather', 'knock', 'payout', 'pick', 'wash']);
  assert.ok(Object.keys(SND).filter(k => group(k) === 'pick').length >= 3, 'pick needs 3 takes');
  assert.ok(Object.keys(SND).filter(k => group(k) === 'clack').length >= 3, 'clack needs 3 takes');
});

test('the embedded sounds are the ones scripts/sounds.mjs builds', () => {
  const src = readFileSync('scripts/sounds.mjs', 'utf8').match(/export const SOURCES = \{([\s\S]*?)\};/)[1];
  assert.deepEqual([...src.matchAll(/(\w+): \[/g)].map(m => m[1]).sort(), Object.keys(SND).sort());
});

test('each sound is a small MP3', () => {
  for (const [k, b64] of Object.entries(SND)) {
    const buf = Buffer.from(b64, 'base64');
    const mp3 = buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    assert.ok(mp3, `${k} is not an MP3`);
    assert.ok(buf.length > 600 && buf.length < 30000, `${k} is ${buf.length} bytes`);
  }
});

test('every sound the game plays has a volume', () => {
  const vol = html.match(/const SVOL=\{([^}]*)\}/)[1];
  for (const k of GROUPS) assert.match(vol, new RegExp(`\\b${k}:\\.?\\d`), `${k} has no volume`);
  for (const k of html.matchAll(/smp\('(\w+)'/g)) assert.ok(GROUPS.includes(k[1]), `smp('${k[1]}') has no sound`);
});
