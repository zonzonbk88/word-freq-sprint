// Verification for main.ts: runs it exactly as the grader does (the only
// file in /input is <id>.in, answer expected in /output/<id>.out), checks
// the 4 kit examples byte-for-byte, then fuzzes against a naive reference.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const kit = join(here, '../../kits/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636-kit/examples');
mkdirSync('/input', { recursive: true });
mkdirSync('/output', { recursive: true });

function runEntry(id, inputBuf) {
  for (const f of readdirSync('/input')) rmSync(join('/input', f));
  for (const f of readdirSync('/output')) rmSync(join('/output', f));
  writeFileSync(join('/input', id + '.in'), inputBuf);
  execFileSync(process.execPath, [join(here, 'main.ts')], { stdio: ['ignore', 'pipe', 'pipe'] });
  return readFileSync(join('/output', id + '.out'));
}

function naive(buf) {
  const words = buf.toString('latin1').match(/[a-z]+/g) || [];
  const m = new Map();
  for (const w of words) m.set(w, (m.get(w) || 0) + 1);
  return [...m]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 10)
    .map(([w, c]) => w + ' ' + c)
    .join('\n') + (m.size ? '\n' : '');
}

let failures = 0;

// 1) kit examples, byte-exact
for (const id of ['ex1-brief', 'ex2-edges', 'ex3-few', 'p1-practice']) {
  const input = readFileSync(join(kit, 'input', id + '.in'));
  const expected = readFileSync(join(kit, 'reference', id + '.out'));
  const got = runEntry(id, input);
  const ok = got.equals(expected);
  console.log(`example ${id}: ${ok ? 'byte-exact OK' : 'MISMATCH'}`);
  if (!ok) { failures++; console.log('expected:\n' + expected + 'got:\n' + got); }
}

// 2) hand-picked edges
const edges = [
  '', ' ', '\t\r\n  \r', 'solo', 'solo ', ' solo', 'a', 'z z z',
  'constructor constructor constructor',
  'ab aba abab abb abc b ba c zz', // prefix ordering, all tied
  'ten '.repeat(10) + 'nine '.repeat(9),
  'x'.repeat(3000) + ' ' + 'x'.repeat(2999) + 'y ' + 'x'.repeat(3000),
  'word\r\nword\rword\tword  word\n\n\nword',
  'a b c d e f g h i j k l m', // 13 tied, take first 10
  'k j i h g f e d c b a l m', // same tie, reverse arrival
];
for (let idx = 0; idx < edges.length; idx++) {
  const buf = Buffer.from(edges[idx], 'latin1');
  const got = runEntry('edge', buf).toString('latin1');
  const want = naive(buf);
  if (got !== want) { failures++; console.log(`edge ${idx} MISMATCH: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`); }
}
console.log(`edges: ${edges.length} cases checked`);

// 3) fuzz vs naive
let seed = 987654321;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const seps = [' ', '  ', '\t', '\n', '\r\n', '\r', ' \t ', '\n\n', ' \r\n '];
const baseVocab = ['a', 'b', 'ab', 'aba', 'abab', 'abb', 'abc', 'ba', 'zz', 'constructor',
  'ten', 'nine', 'the', 'of', 'and', 'abcdefghij', 'abcdefghijk', 'zzzzzzzzzz', 'aaaaaaaaaaa'];
function fuzzCase(kind) {
  let vocab = baseVocab;
  if (kind === 1) { // many distinct, mostly once -> ties at the boundary
    vocab = [];
    for (let v = 0; v < 300; v++) {
      let w = '';
      const len = 1 + Math.floor(rnd() * 12);
      for (let j = 0; j < len; j++) w += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(rnd() * 26)];
      vocab.push(w);
    }
  } else if (kind === 2) { // long words sharing prefixes
    const p = 'q'.repeat(500);
    vocab = [p + 'a', p + 'b', p, p + 'aa', 'r'.repeat(3000), 'r'.repeat(2999) + 's', 'short'];
  } else if (kind === 3) { // tiny vocab, big counts, exact ties
    vocab = ['aa', 'ab', 'b', 'constructor', 'x'];
  }
  const total = kind === 3 ? 4000 : 1 + Math.floor(rnd() * 800);
  const parts = [];
  if (rnd() < 0.4) parts.push(seps[Math.floor(rnd() * seps.length)]);
  for (let w = 0; w < total; w++) {
    // skewed pick so counts differ; kind 3 picks uniformly for ties
    const idx = kind === 3
      ? Math.floor(rnd() * vocab.length)
      : Math.min(vocab.length - 1, Math.floor(vocab.length * Math.pow(rnd(), 2)));
    parts.push(vocab[idx]);
    if (w < total - 1 || rnd() < 0.5) parts.push(seps[Math.floor(rnd() * seps.length)]);
  }
  return Buffer.from(parts.join(''), 'latin1');
}
const FUZZ = 240;
for (let t = 0; t < FUZZ; t++) {
  const buf = fuzzCase(t % 4);
  const got = runEntry('fuzz', buf).toString('latin1');
  const want = naive(buf);
  if (got !== want) {
    failures++;
    console.log(`fuzz ${t} (kind ${t % 4}) MISMATCH\nwant:\n${want}got:\n${got}`);
    if (failures > 3) break;
  }
}
console.log(`fuzz: ${FUZZ} cases checked`);

// 4) table growth (distinct count past the initial capacity) + huge counts
{
  const words = [];
  for (let v = 0; v < 300000; v++) { // 300k distinct 5-letter words
    let x = v, w = '';
    for (let j = 0; j < 5; j++) { w = 'abcdefghijklmnopqrstuvwxyz'[x % 26] + w; x = Math.floor(x / 26); }
    words.push(w);
  }
  words.push(words[123456], words[123456], words[42]);
  const buf = Buffer.from(words.join(' '), 'latin1');
  const got = runEntry('grow', buf).toString('latin1');
  const want = naive(buf);
  console.log(`grow/rehash 300k distinct: ${got === want ? 'OK' : 'MISMATCH'}`);
  if (got !== want) failures++;

  const big = Buffer.from('a '.repeat(200000) + 'constructor '.repeat(131074) + 'zz '.repeat(65537), 'latin1');
  const got2 = runEntry('bigcount', big).toString('latin1');
  const want2 = naive(big);
  console.log(`counts past 131074: ${got2 === want2 ? 'OK' : 'MISMATCH'}`);
  if (got2 !== want2) failures++;
}

// 5) end-to-end timing on the practice input (includes Node startup)
{
  const input = readFileSync(join(kit, 'input', 'p1-practice.in'));
  const times = [];
  for (let r = 0; r < 9; r++) {
    const t0 = performance.now();
    runEntry('p1-practice', input);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  console.log(`practice end-to-end wall: median ${times[4].toFixed(1)} ms, min ${times[0].toFixed(1)} ms (incl. Node startup + file IO)`);
}

console.log(failures === 0 ? 'ALL OK' : `${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
