// Re-encodes the tile sounds from Kenney's CC0 packs and writes them into the SND block of
// index.html: silence trimmed off both ends, a 4 ms fade-out, mono 64 kbps MP3, no tags.
// A name ending in _1, _2... is one take of a sound the game picks at random (smp('pick')).
//   KENNEY_AUDIO=D:/sound-mcp/sounds/kenney/Audio FFMPEG=path/to/ffmpeg node scripts/sounds.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = process.env.KENNEY_AUDIO ?? 'D:/sound-mcp/sounds/kenney/Audio';
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const CASINO = 'Casino Audio/Audio', IMPACT = 'Impact Sounds/Audio';
// name -> [pack folder, file]: what each sound is for is in the comment index.html keeps above SND.
export const SOURCES = {
  pick_1: [CASINO, 'chip-lay-1.ogg'], pick_2: [CASINO, 'chip-lay-2.ogg'], pick_3: [CASINO, 'chip-lay-3.ogg'],
  clack_1: [CASINO, 'chips-collide-1.ogg'], clack_2: [CASINO, 'chips-collide-2.ogg'],
  clack_3: [CASINO, 'chips-collide-3.ogg'], clack_4: [CASINO, 'chips-collide-4.ogg'],
  knock: [IMPACT, 'impactWood_light_003.ogg'],
  wash: [CASINO, 'dice-shake-1.ogg'],
  gather: [CASINO, 'dice-grab-1.ogg'],
  payout: [CASINO, 'chips-handle-5.ogg'],
};
const TRIM = 'silenceremove=start_periods=1:start_threshold=-48dB,areverse,silenceremove=start_periods=1:start_threshold=-60dB,afade=t=in:d=0.004,areverse';

const encode = file => execFileSync(FFMPEG, ['-v', 'error', '-i', file, '-af', TRIM, '-ac', '1', '-ar', '44100', '-b:a', '64k',
  '-map_metadata', '-1', '-id3v2_version', '0', '-write_id3v1', '0', '-write_xing', '0', '-f', 'mp3', 'pipe:1'], { maxBuffer: 1 << 24 });

const lines = Object.entries(SOURCES).map(([k, [dir, f]]) => `  ${k}:'${encode(join(ROOT, dir, f)).toString('base64')}',`);
const html = readFileSync('index.html', 'utf8');
const re = /const SND=\{\r?\n[\s\S]*?\r?\n\};/;
if (!re.test(html)) throw new Error('index.html has no SND block');
const eol = html.includes('\r\n') ? '\r\n' : '\n'; // keep the checkout's line endings
writeFileSync('index.html', html.replace(re, () => `const SND={${eol}${lines.join(eol)}${eol}};`));
for (const l of lines) console.log(l.slice(0, 12).trim(), Math.round(l.length * 0.75 / 1024 * 10) / 10, 'KB');
