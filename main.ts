// Fastest Top-10 Word Frequency Sprint (Node 22, standard library only).
//
// Reads the single /input/<id>.in file (lowercase a-z words separated by
// whitespace) and writes the 10 most frequent words to /output/<id>.out as
// "<word> <count>" lines, count descending, ties lexicographically ascending.
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the directories when set
// (the kit's grade-local process driver hands the entry its dirs that way).
//
// Why this is fast: no string is allocated per word occurrence and no Map is
// touched. One pass over the raw bytes accumulates, per word, a base-27 code
// (digits 1..26). For words of up to 10 letters that code is exact in a
// float64 (27^10 < 2^53) and uniquely identifies the word, so identity in
// the hash table is a single float comparison. Words of up to 3 letters go
// to a direct-indexed counter array by code (no hashing at all); longer
// words go to a custom open-addressing table over typed arrays. Words over
// 10 letters switch to a polynomial hash stored as key = hash - 2^32, which
// is always negative and so can never be mistaken for a short word's
// positive code (or for an empty slot, 0): a key match on a short word
// needs no length check, and no per-slot length array is kept at all. Long
// words are verified byte-for-byte against the stored first occurrence,
// terminator included, so hash collisions (including the engineered ones)
// can never merge distinct words, however long they are. The top 10 are
// selected with a count-threshold pre-pass so word comparisons only happen
// for candidates that can actually place; ties compare the words in place,
// where the whitespace (or end of file) after a word sorts before any
// letter, which is exactly "a word that begins another comes first".

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inName = readdirSync(inDir).find((f) => f.endsWith('.in'));
const buf = readFileSync(inDir + '/' + inName);
const n = buf.length;

// ---- hash table for words of 4+ letters (open addressing, linear probe) ----
// Sized from the file size but capped at 131072 slots: the rules disclose
// at most 88,000 distinct words in any hidden test, so a larger table would
// only cost zeroing time; grow() below still handles far more.
let cap = 16384;
while (cap < n / 6 && cap < 131072) cap <<= 1;
let mask = cap - 1;
let shift = 32 - Math.log2(cap);
let growLimit = cap * 0.8;
let keys = new Float64Array(cap); // base-27 code (>0) or hash - 2^32 (<0); 0 = empty
let starts = new Int32Array(cap); // offset of first occurrence in buf
let counts = new Int32Array(cap);
let slots = new Int32Array(cap); // occupied slots, insertion order
let slotCount = 0;

function grow() {
  const oldKeys = keys, oldStarts = starts, oldCounts = counts, oldSlots = slots;
  cap <<= 1;
  mask = cap - 1;
  shift = 32 - Math.log2(cap);
  growLimit = cap * 0.8;
  keys = new Float64Array(cap);
  starts = new Int32Array(cap);
  counts = new Int32Array(cap);
  slots = new Int32Array(cap);
  for (let t = 0; t < slotCount; t++) {
    const os = oldSlots[t];
    const key = oldKeys[os];
    // key|0 recovers the code's low bits, or the long word's hash itself
    // (subtracting 2^32 does not change the low 32 bits).
    const x = key > 0
      ? Math.imul(key | 0, 0x9e3779b1)
      : Math.imul((key | 0) ^ ((key | 0) >>> 16), 0x9e3779b1);
    let s = x >>> shift;
    while (keys[s] !== 0) s = (s + 1) & mask;
    keys[s] = key;
    starts[s] = oldStarts[os];
    counts[s] = oldCounts[os];
    slots[t] = s;
  }
}

// ---- direct counters for words of up to 3 letters, indexed by base-27 code ----
const direct = new Int32Array(19683); // 27^3, codes are < 19683
const touched = []; // codes with a nonzero count, first-seen order

let i = 0;
while (i < n) {
  let c = buf[i];
  if (c < 97 || c > 122) { i++; continue; } // whitespace between words
  const start = i;
  let code = 0;
  // First up-to-10 letters into the exact base-27 code.
  let k = 0;
  while (k < 10) {
    code = code * 27 + (c - 96);
    k++;
    i++;
    if (i >= n) { c = 0; break; }
    c = buf[i];
    if (c < 97 || c > 122) break;
  }
  let h = 0;
  if (k === 10 && c >= 97 && c <= 122) {
    // Longer than 10 letters: continue as a polynomial hash of the whole
    // word (seeded by the code); identity is checked byte-for-byte below.
    h = code | 0;
    do {
      h = (h * 31 + c) | 0;
      i++;
    } while (i < n && (c = buf[i]) >= 97 && c <= 122);
  }
  const len = i - start;

  if (len <= 3) {
    if (direct[code] === 0) touched.push(code);
    direct[code]++;
    continue;
  }

  let key, x;
  if (len <= 10) {
    key = code;
    x = Math.imul(code | 0, 0x9e3779b1);
  } else {
    key = h - 4294967296; // negative: disjoint from every short word's code
    x = Math.imul(h ^ (h >>> 16), 0x9e3779b1);
  }
  let s = x >>> shift; // Fibonacci hashing: take the high bits
  for (;;) {
    const slotKey = keys[s];
    if (slotKey === 0) {
      if (slotCount + 1 > growLimit) {
        grow();
        s = x >>> shift;
        while (keys[s] !== 0) s = (s + 1) & mask;
      }
      keys[s] = key;
      starts[s] = start;
      counts[s] = 1;
      slots[slotCount++] = s;
      break;
    }
    if (slotKey === key) {
      if (len <= 10) { counts[s]++; break; } // equal code <=> equal word
      const st = starts[s];
      let eq;
      if (len > 64) {
        eq = buf.compare(buf, start, start + len, st, st + len) === 0;
      } else {
        let j = 0;
        while (j < len && buf[st + j] === buf[start + j]) j++;
        eq = j === len;
      }
      // The stored word must end where this one does: a stored word that
      // merely begins with this one (same hash) is a different word. A
      // stored word shorter than this one already mismatched above, at
      // its terminator byte.
      if (eq) {
        const after = buf[st + len];
        if (!(after >= 97 && after <= 122)) { counts[s]++; break; }
      }
    }
    s = (s + 1) & mask;
  }
}

// ---- top-10 selection ----
// Byte-wise lexicographic compare of two words inside buf. No lengths are
// needed: the byte after a word is whitespace or past the end of file
// (buf[...] is undefined there, |0 makes it 0), and both sort before any
// letter, so a word that begins another comes first.
function cmpWord(aStart, bStart) {
  for (let j = 0; ; j++) {
    const ca = buf[aStart + j] | 0;
    const cb = buf[bStart + j] | 0;
    if (ca !== cb) return (ca < 97 ? 0 : ca) - (cb < 97 ? 0 : cb);
    if (ca < 97) return 0; // both ended together: the same word
  }
}

// The 10th-highest count among `items` (countOf(item) -> count), or 0 when
// there are fewer than 10. Candidates below it can be skipped with a plain
// integer compare, no word comparison.
function threshold(items, countOf) {
  const top = [];
  for (let t = 0; t < items.length; t++) {
    const c = countOf(items[t]);
    if (top.length === 10 && c <= top[9]) continue;
    let j = top.length;
    while (j > 0 && top[j - 1] < c) j--;
    top.splice(j, 0, c);
    if (top.length > 10) top.pop();
  }
  return top.length === 10 ? top[9] : 0;
}

const pairs = []; // [word, count] candidates from both counters

// From the hash table.
{
  const slotList = slots.subarray(0, slotCount);
  const T = threshold(slotList, (s) => counts[s]);
  const top = []; // slot indices, best first
  for (let t = 0; t < slotCount; t++) {
    const s = slotList[t];
    const c = counts[s];
    if (c < T) continue;
    if (top.length === 10) {
      const worst = top[9];
      if (c < counts[worst]) continue;
      if (c === counts[worst] && cmpWord(starts[s], starts[worst]) >= 0) continue;
    }
    let j = top.length;
    while (j > 0) {
      const o = top[j - 1];
      if (counts[o] > c) break;
      if (counts[o] === c && cmpWord(starts[o], starts[s]) < 0) break;
      j--;
    }
    top.splice(j, 0, s);
    if (top.length > 10) top.pop();
  }
  for (const s of top) {
    let e = starts[s];
    while (e < n) {
      const c = buf[e];
      if (c < 97 || c > 122) break;
      e++;
    }
    pairs.push([buf.toString('latin1', starts[s], e), counts[s]]);
  }
}

// From the direct counters (words of up to 3 letters, decoded from code).
{
  const T = threshold(touched, (code) => direct[code]);
  const top = []; // [word, count], best first
  for (const code of touched) {
    const c = direct[code];
    if (c < T) continue;
    let rest = code;
    const chars = [];
    while (rest > 0) {
      const d = rest % 27;
      chars.push(String.fromCharCode(96 + d));
      rest = (rest - d) / 27;
    }
    const w = chars.reverse().join('');
    if (top.length === 10 && c === top[9][1] && w >= top[9][0]) continue;
    let j = top.length;
    while (j > 0 && (top[j - 1][1] < c || (top[j - 1][1] === c && top[j - 1][0] > w))) j--;
    top.splice(j, 0, [w, c]);
    if (top.length > 10) top.pop();
  }
  for (const p of top) pairs.push(p);
}

pairs.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
let out = '';
for (let j = 0; j < pairs.length && j < 10; j++) out += pairs[j][0] + ' ' + pairs[j][1] + '\n';
writeFileSync(outDir + '/' + inName.slice(0, -3) + '.out', out);
