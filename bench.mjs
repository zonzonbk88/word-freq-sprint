// Benchmark harness: compares counting strategies on synthetic inputs that
// mimic the hidden-test profiles described in the competition rules, plus
// the real practice example. Every variant must produce identical output.
import { readFileSync } from 'node:fs';

// ---------- deterministic RNG + dataset generation ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(1234567);
const L = 'abcdefghijklmnopqrstuvwxyz';
function randWord(minLen, maxLen) {
  const n = minLen + Math.floor(rnd() * (maxLen - minLen + 1));
  let s = '';
  for (let i = 0; i < n; i++) s += L[Math.floor(rnd() * 26)];
  return s;
}
function vocab(size, minLen, maxLen) {
  const set = new Set();
  while (set.size < size) set.add(randWord(minLen, maxLen));
  return [...set];
}
function zipfWords(voc, total, skew = 3) {
  const out = new Array(total);
  for (let i = 0; i < total; i++) {
    const rank = Math.min(voc.length - 1, Math.floor(voc.length * Math.pow(rnd(), skew)));
    out[i] = voc[rank];
  }
  return out;
}
function joinWords(words, sep = ' ') {
  return Buffer.from(words.join(sep) + '\n', 'latin1');
}

const datasets = [];
{
  const practice = readFileSync(new URL('../../kits/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636-kit/examples/input/p1-practice.in', import.meta.url));
  datasets.push(['practice(real 1.37MB)', practice]);

  // prose-like: 20k distinct, 220k words
  datasets.push(['prose 20k/220k', joinWords(zipfWords(vocab(20000, 3, 10), 220000))]);
  // many distinct: 88k distinct, 91k words
  {
    const voc = vocab(88000, 5, 10);
    const words = [...voc];
    for (let i = 0; i < 3050; i++) words.push(voc[Math.floor(rnd() * 2000)]);
    datasets.push(['manydistinct 88k/91k', joinWords(words)]);
  }
  // all tie: 38.4k distinct x3
  {
    const voc = vocab(38400, 3, 12);
    const words = [...voc, ...voc, ...voc];
    for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
    datasets.push(['alltie 38.4k x3', joinWords(words, '\n')]);
  }
  // tiny vocab: 7 words, 430k occurrences
  {
    const counts = [['a', 131074], ['be', 98304], ['cat', 65536], ['do', 65535], ['egg', 65535], ['fox', 4097], ['go', 1]];
    const words = [];
    for (const [w, c] of counts) for (let i = 0; i < c; i++) words.push(w);
    for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [words[i], words[j]] = [words[j], words[i]]; }
    datasets.push(['tinyvocab 7/430k', joinWords(words)]);
  }
  // short words: all 702 one/two-letter words, 254k occurrences skewed
  {
    const voc = [];
    for (const a of L) voc.push(a);
    for (const a of L) for (const b of L) voc.push(a + b);
    datasets.push(['short 702/254k', joinWords(zipfWords(voc, 254393, 2.2))]);
  }
  // one line: 25k distinct, 233k words
  datasets.push(['oneline 25k/233k', Buffer.from(zipfWords(vocab(25000, 3, 9), 233402).join(' '), 'latin1')]);
  // long words: families sharing long prefixes, ~4MB, 45k words, 4.4k distinct
  {
    const voc = [];
    while (voc.length < 4418) {
      const r = rnd();
      const baseLen = r < 0.9 ? 12 + Math.floor(rnd() * 110)
        : r < 0.98 ? 200 + Math.floor(rnd() * 500)
        : 1000 + Math.floor(rnd() * 2000);
      let base = '';
      for (let i = 0; i < baseLen; i++) base += L[Math.floor(rnd() * 26)];
      const fam = 1 + Math.floor(rnd() * 6);
      for (let k = 0; k < fam && voc.length < 4418; k++) {
        const pos = Math.floor(rnd() * baseLen);
        voc.push(base.slice(0, pos) + L[Math.floor(rnd() * 26)] + base.slice(pos + 1));
      }
    }
    voc.sort((a, b) => a.length - b.length); // frequent words shorter, as in prose
    const words = zipfWords(voc, 45688, 2.2);
    datasets.push(['longwords ~4MB', joinWords(words)]);
  }
}

// ---------- shared top-10 selection over [word, count] pairs ----------
function top10FromPairs(pairs) {
  const top = []; // sorted best-first: count desc, word asc
  for (const [w, c] of pairs) {
    if (top.length === 10) {
      const worst = top[9];
      if (c < worst[1] || (c === worst[1] && w >= worst[0])) continue;
    }
    let i = top.length;
    while (i > 0 && (top[i - 1][1] < c || (top[i - 1][1] === c && top[i - 1][0] > w))) i--;
    top.splice(i, 0, [w, c]);
    if (top.length > 10) top.pop();
  }
  return top.map(([w, c]) => w + ' ' + c).join('\n') + (top.length ? '\n' : '');
}

// ---------- variants ----------
function vMatchMap(buf) {
  const words = buf.toString('latin1').match(/[a-z]+/g) || [];
  const m = new Map();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    m.set(w, (m.get(w) || 0) + 1);
  }
  return top10FromPairs(m);
}
function vSplitMap(buf) {
  const words = buf.toString('latin1').split(/[^a-z]+/);
  const m = new Map();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w) m.set(w, (m.get(w) || 0) + 1);
  }
  return top10FromPairs(m);
}
function vMatchSortAll(buf) {
  const words = buf.toString('latin1').match(/[a-z]+/g) || [];
  const m = new Map();
  for (const w of words) m.set(w, (m.get(w) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 10)
    .map(([w, c]) => w + ' ' + c).join('\n') + '\n';
}

// custom open-addressing hash table over raw bytes; hashFn picks the per-byte hash
function makeByteHash(hashKind) {
  return function (buf) {
    const n = buf.length;
    let cap = 65536;
    while (cap < n / 6 && cap < 262144) cap <<= 1;
    const mask = cap - 1;
    const hashes = new Int32Array(cap);
    const starts = new Int32Array(cap);
    const lens = new Int32Array(cap);
    const counts = new Int32Array(cap);
    const slots = []; // occupied slot indices in insertion order
    let i = 0;
    while (i < n) {
      let c = buf[i];
      if (c < 97 || c > 122) { i++; continue; }
      const start = i;
      let h = hashKind === 2 ? 0x811c9dc5 | 0 : 0;
      do {
        if (hashKind === 0) h = (h * 31 + c) | 0;
        else if (hashKind === 1) h = (h * 33) ^ c;
        else h = Math.imul(h ^ c, 0x01000193);
        i++;
      } while (i < n && (c = buf[i]) >= 97 && c <= 122);
      const len = i - start;
      let x = h ^ (h >>> 16);
      x = Math.imul(x, 0x45d9f3b);
      x ^= x >>> 16;
      if (x === 0) x = 1;
      let s = x & mask;
      for (;;) {
        const sh = hashes[s];
        if (sh === 0) {
          hashes[s] = x; starts[s] = start; lens[s] = len; counts[s] = 1;
          slots.push(s);
          break;
        }
        if (sh === x && lens[s] === len) {
          const st = starts[s];
          let k = 0;
          while (k < len && buf[st + k] === buf[start + k]) k++;
          if (k === len) { counts[s]++; break; }
        }
        s = (s + 1) & mask;
      }
    }
    return top10FromSlots(buf, slots, starts, lens, counts);
  };
}

// top-10 over table slots, comparing words as bytes (no string allocation
// except for the final <=10 lines)
function cmpBytes(buf, aStart, aLen, bStart, bLen) {
  const m = aLen < bLen ? aLen : bLen;
  for (let k = 0; k < m; k++) {
    const d = buf[aStart + k] - buf[bStart + k];
    if (d !== 0) return d;
  }
  return aLen - bLen;
}
function top10FromSlots(buf, slots, starts, lens, counts) {
  const top = [];
  for (let t = 0; t < slots.length; t++) {
    const s = slots[t];
    const c = counts[s];
    if (top.length === 10) {
      const worst = top[9];
      if (c < counts[worst]) continue;
      if (c === counts[worst] && cmpBytes(buf, starts[s], lens[s], starts[worst], lens[worst]) >= 0) continue;
    }
    let i = top.length;
    while (i > 0) {
      const o = top[i - 1];
      if (counts[o] > c) break;
      if (counts[o] === c && cmpBytes(buf, starts[o], lens[o], starts[s], lens[s]) < 0) break;
      i--;
    }
    top.splice(i, 0, s);
    if (top.length > 10) top.pop();
  }
  let out = '';
  for (const s of top) out += buf.toString('latin1', starts[s], starts[s] + lens[s]) + ' ' + counts[s] + '\n';
  return out;
}

// encoded short words: base-27 code (digits 1..26) is exact in float64 up to
// length 10 and uniquely identifies the word; longer words fall back to a
// polynomial hash + byte comparison in the same table.
function vEncoded(buf) {
  const n = buf.length;
  let cap = 65536;
  while (cap < n / 6 && cap < 262144) cap <<= 1;
  const mask = cap - 1;
  const keys = new Float64Array(cap); // code (short) or hash (long); 0 = empty (codes >= 1; hash forced != 0... may collide with a code, len check disambiguates)
  const starts = new Int32Array(cap);
  const lens = new Int32Array(cap);
  const counts = new Int32Array(cap);
  const slots = [];
  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let code = 0;
    let len = 0;
    let h = 0;
    do {
      len++;
      if (len <= 10) code = code * 27 + (c - 96);
      else if (len === 11) h = ((code | 0) * 31 + c) | 0;
      else h = (h * 31 + c) | 0;
      i++;
    } while (i < n && (c = buf[i]) >= 97 && c <= 122);
    let key, x;
    if (len <= 10) {
      key = code;
      x = Math.imul(code | 0, 0x9e3779b1) ^ (code / 4294967296 | 0);
      x ^= x >>> 15;
    } else {
      key = h === 0 ? 0.5 : h;
      x = h ^ (h >>> 16);
      x = Math.imul(x, 0x45d9f3b);
      x ^= x >>> 16;
    }
    let s = x & mask;
    for (;;) {
      const k = keys[s];
      if (k === 0) {
        keys[s] = key; starts[s] = start; lens[s] = len; counts[s] = 1;
        slots.push(s);
        break;
      }
      if (k === key && lens[s] === len) {
        if (len <= 10) { counts[s]++; break; }
        const st = starts[s];
        let j = 0;
        while (j < len && buf[st + j] === buf[start + j]) j++;
        if (j === len) { counts[s]++; break; }
      }
      s = (s + 1) & mask;
    }
  }
  return top10FromSlots(buf, slots, starts, lens, counts);
}

// hybrid: words of <=4 letters counted in a direct-indexed array by their
// base-27 code (27^4 slots); longer words in the encoded table above.
function vHybrid(buf) {
  const n = buf.length;
  const direct = new Int32Array(531441); // 27^4
  const touched = [];
  let cap = 65536;
  while (cap < n / 6 && cap < 262144) cap <<= 1;
  const mask = cap - 1;
  const keys = new Float64Array(cap);
  const starts = new Int32Array(cap);
  const lens = new Int32Array(cap);
  const counts = new Int32Array(cap);
  const slots = [];
  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let code = 0;
    let len = 0;
    let h = 0;
    do {
      len++;
      if (len <= 10) code = code * 27 + (c - 96);
      else if (len === 11) h = ((code | 0) * 31 + c) | 0;
      else h = (h * 31 + c) | 0;
      i++;
    } while (i < n && (c = buf[i]) >= 97 && c <= 122);
    if (len <= 4) {
      if (direct[code] === 0) touched.push(code);
      direct[code]++;
      continue;
    }
    let key, x;
    if (len <= 10) {
      key = code;
      x = Math.imul(code | 0, 0x9e3779b1) ^ (code / 4294967296 | 0);
      x ^= x >>> 15;
    } else {
      key = h === 0 ? 0.5 : h;
      x = h ^ (h >>> 16);
      x = Math.imul(x, 0x45d9f3b);
      x ^= x >>> 16;
    }
    let s = x & mask;
    for (;;) {
      const k = keys[s];
      if (k === 0) {
        keys[s] = key; starts[s] = start; lens[s] = len; counts[s] = 1;
        slots.push(s);
        break;
      }
      if (k === key && lens[s] === len) {
        if (len <= 10) { counts[s]++; break; }
        const st = starts[s];
        let j = 0;
        while (j < len && buf[st + j] === buf[start + j]) j++;
        if (j === len) { counts[s]++; break; }
      }
      s = (s + 1) & mask;
    }
  }
  // merge candidates: top-10 from direct array (decode codes) + table top-10
  const pairs = [];
  const decode = (code) => {
    const chars = [];
    while (code > 0) { const d = code % 27; chars.push(String.fromCharCode(96 + d)); code = (code - d) / 27; }
    return chars.reverse().join('');
  };
  // cheap pre-filter: only codes whose count can matter; collect all touched
  // (<= ~17k worst) and let top10FromPairs sort it out — measure honestly.
  for (const code of touched) pairs.push([decode(code), direct[code]]);
  const tableOut = top10FromSlots(buf, slots, starts, lens, counts);
  for (const line of tableOut.split('\n')) {
    if (!line) continue;
    const sp = line.lastIndexOf(' ');
    pairs.push([line.slice(0, sp), Number(line.slice(sp + 1))]);
  }
  return top10FromPairs(pairs);
}

// numeric-code Map for len<=10, string Map for longer
function vCodeMap(buf) {
  const n = buf.length;
  const m = new Map();
  const long = new Map();
  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let code = 0;
    let len = 0;
    do {
      len++;
      if (len <= 10) code = code * 27 + (c - 96);
      i++;
    } while (i < n && (c = buf[i]) >= 97 && c <= 122);
    if (len <= 10) m.set(code, (m.get(code) || 0) + 1);
    else {
      const w = buf.toString('latin1', start, i);
      long.set(w, (long.get(w) || 0) + 1);
    }
  }
  const pairs = [];
  for (const [code0, c] of m) {
    let code = code0;
    const chars = [];
    while (code > 0) { const d = code % 27; chars.push(String.fromCharCode(96 + d)); code = (code - d) / 27; }
    pairs.push([chars.reverse().join(''), c]);
  }
  for (const p of long) pairs.push(p);
  return top10FromPairs(pairs);
}

// ---- round 2: refinements ----
// encoded2: Fibonacci index from low 32 bits of code (no division), cap by n/4
function makeEncoded(capDiv, directMax) {
  return function (buf) {
    const n = buf.length;
    let cap = 16384;
    while (cap < n / capDiv && cap < 524288) cap <<= 1;
    const mask = cap - 1;
    const shift = 32 - Math.log2(cap);
    const keys = new Float64Array(cap);
    const starts = new Int32Array(cap);
    const lens = new Int32Array(cap);
    const counts = new Int32Array(cap);
    const slots = [];
    const direct = directMax ? new Int32Array(directMax === 4 ? 531441 : 19683) : null;
    const touched = [];
    let i = 0;
    while (i < n) {
      let c = buf[i];
      if (c < 97 || c > 122) { i++; continue; }
      const start = i;
      let code = 0;
      let len = 0;
      let h = 0;
      do {
        len++;
        if (len <= 10) code = code * 27 + (c - 96);
        else if (len === 11) h = ((code | 0) * 31 + c) | 0;
        else h = (h * 31 + c) | 0;
        i++;
      } while (i < n && (c = buf[i]) >= 97 && c <= 122);
      if (direct && len <= directMax) {
        if (direct[code] === 0) touched.push(code);
        direct[code]++;
        continue;
      }
      let key, x;
      if (len <= 10) {
        key = code;
        x = Math.imul(code | 0, 0x9e3779b1);
      } else {
        key = h === 0 ? 0.5 : h;
        x = Math.imul(h ^ (h >>> 16), 0x9e3779b1);
      }
      let s = (x >>> shift) & mask;
      for (;;) {
        const k = keys[s];
        if (k === 0) {
          keys[s] = key; starts[s] = start; lens[s] = len; counts[s] = 1;
          slots.push(s);
          break;
        }
        if (k === key && lens[s] === len) {
          if (len <= 10) { counts[s]++; break; }
          const st = starts[s];
          let j = 0;
          while (j < len && buf[st + j] === buf[start + j]) j++;
          if (j === len) { counts[s]++; break; }
        }
        s = (s + 1) & mask;
      }
    }
    if (!direct) return top10FromSlots(buf, slots, starts, lens, counts);
    // proper merge: select top-10 codes by count, decoding only candidates
    // that reach the current threshold; then merge with table top-10.
    const decode = (code) => {
      const chars = [];
      while (code > 0) { const d = code % 27; chars.push(String.fromCharCode(96 + d)); code = (code - d) / 27; }
      return chars.reverse().join('');
    };
    const topD = []; // [word, count] sorted best-first
    for (const code of touched) {
      const c = direct[code];
      if (topD.length === 10 && c < topD[9][1]) continue;
      const w = decode(code);
      if (topD.length === 10 && c === topD[9][1] && w >= topD[9][0]) continue;
      let i2 = topD.length;
      while (i2 > 0 && (topD[i2 - 1][1] < c || (topD[i2 - 1][1] === c && topD[i2 - 1][0] > w))) i2--;
      topD.splice(i2, 0, [w, c]);
      if (topD.length > 10) topD.pop();
    }
    const pairs = [...topD];
    const tableOut = top10FromSlots(buf, slots, starts, lens, counts);
    for (const line of tableOut.split('\n')) {
      if (!line) continue;
      const sp = line.lastIndexOf(' ');
      pairs.push([line.slice(0, sp), Number(line.slice(sp + 1))]);
    }
    return top10FromPairs(pairs);
  };
}

// ---- round 3: small initial cap + grow, threshold pre-pass, restructured scan ----
function top10Threshold(buf, slots, starts, lens, counts) {
  // pass 1: 10th-highest count value T (integers only)
  const topCounts = [];
  for (let t = 0; t < slots.length; t++) {
    const c = counts[slots[t]];
    if (topCounts.length === 10 && c <= topCounts[9]) continue;
    let i = topCounts.length;
    while (i > 0 && topCounts[i - 1] < c) i--;
    topCounts.splice(i, 0, c);
    if (topCounts.length > 10) topCounts.pop();
  }
  const T = topCounts.length === 10 ? topCounts[9] : 0;
  // pass 2: only candidates with count >= T enter word comparison
  const top = [];
  for (let t = 0; t < slots.length; t++) {
    const s = slots[t];
    const c = counts[s];
    if (c < T) continue;
    if (top.length === 10) {
      const worst = top[9];
      if (c < counts[worst]) continue;
      if (c === counts[worst] && cmpBytes(buf, starts[s], lens[s], starts[worst], lens[worst]) >= 0) continue;
    }
    let i = top.length;
    while (i > 0) {
      const o = top[i - 1];
      if (counts[o] > c) break;
      if (counts[o] === c && cmpBytes(buf, starts[o], lens[o], starts[s], lens[s]) < 0) break;
      i--;
    }
    top.splice(i, 0, s);
    if (top.length > 10) top.pop();
  }
  let out = '';
  for (const s of top) out += buf.toString('latin1', starts[s], starts[s] + lens[s]) + ' ' + counts[s] + '\n';
  return out;
}

function makeFinal({ directMax = 0, capDiv = 12, restructured = false, nativeCmp = false, growAt = 0.65, singleBuffer = false, rawDigit = false, scan2 = false } = {}) {
  return function (buf) {
    const n = buf.length;
    let cap = 16384;
    while (cap < n / capDiv && cap < 262144) cap <<= 1;
    let mask = cap - 1;
    let shift = 32 - Math.log2(cap);
    let keys, starts, lens, counts, slots;
    const alloc = () => {
      if (singleBuffer) {
        const ab = new ArrayBuffer(cap * 24);
        keys = new Float64Array(ab, 0, cap);
        starts = new Int32Array(ab, cap * 8, cap);
        lens = new Int32Array(ab, cap * 12, cap);
        counts = new Int32Array(ab, cap * 16, cap);
        slots = new Int32Array(ab, cap * 20, cap);
      } else {
        keys = new Float64Array(cap);
        starts = new Int32Array(cap);
        lens = new Int32Array(cap);
        counts = new Int32Array(cap);
        slots = new Int32Array(cap);
      }
    };
    alloc();
    let slotCount = 0;
    const direct = directMax ? new Int32Array(rawDigit ? 92355 : directMax === 4 ? 531441 : 19683) : null;
    const touched = [];
    const grow = () => {
      const oldKeys = keys, oldStarts = starts, oldLens = lens, oldCounts = counts, oldSlots = slots;
      cap <<= 1; mask = cap - 1; shift = 32 - Math.log2(cap);
      alloc();
      for (let t = 0; t < slotCount; t++) {
        const os = oldSlots[t];
        const key = oldKeys[os];
        const x = oldLens[os] <= 10
          ? Math.imul(key | 0, 0x9e3779b1)
          : Math.imul((key | 0) ^ ((key | 0) >>> 16), 0x9e3779b1);
        let s = (x >>> shift) & mask;
        while (keys[s] !== 0) s = (s + 1) & mask;
        keys[s] = key; starts[s] = oldStarts[os]; lens[s] = oldLens[os]; counts[s] = oldCounts[os];
        slots[t] = s;
      }
    };
    let i = 0;
    while (i < n) {
      let c = buf[i];
      if (c < 97 || c > 122) { i++; continue; }
      const start = i;
      let code = 0;
      let len = 0;
      let h = 0;
      if (scan2) {
        // first up-to-10 letters into code; tail (if any) into polynomial hash
        let k = 0;
        while (k < 10) {
          code = code * 27 + (rawDigit ? c : c - 96);
          k++; i++;
          if (i >= n) { c = 0; break; }
          c = buf[i];
          if (c < 97 || c > 122) break;
        }
        if (k === 10 && c >= 97 && c <= 122) {
          h = code | 0;
          do {
            h = (h * 31 + c) | 0;
            i++;
          } while (i < n && (c = buf[i]) >= 97 && c <= 122);
        }
        len = i - start;
      } else if (restructured) {
        while (len < 10) {
          code = code * 27 + (c - 96);
          len++; i++;
          if (i >= n) { c = 0; break; }
          c = buf[i];
          if (c < 97 || c > 122) break;
        }
        if (len === 10 && c >= 97 && c <= 122) {
          h = code | 0;
          do {
            h = (h * 31 + c) | 0;
            len++; i++;
          } while (i < n && (c = buf[i]) >= 97 && c <= 122);
        }
      } else {
        do {
          len++;
          if (len <= 10) code = code * 27 + (rawDigit ? c : c - 96);
          else if (len === 11) h = ((code | 0) * 31 + c) | 0;
          else h = (h * 31 + c) | 0;
          i++;
        } while (i < n && (c = buf[i]) >= 97 && c <= 122);
      }
      if (direct && len <= directMax) {
        if (direct[code] === 0) touched.push(code);
        direct[code]++;
        continue;
      }
      let key, x;
      if (len <= 10) {
        key = code;
        x = Math.imul(code | 0, 0x9e3779b1);
      } else {
        key = h === 0 ? 0.5 : h;
        x = Math.imul(h ^ (h >>> 16), 0x9e3779b1);
      }
      let s = (x >>> shift) & mask;
      for (;;) {
        const k = keys[s];
        if (k === 0) {
          if (slotCount + 1 > cap * growAt) {
            grow();
            s = (x >>> shift) & mask;
            while (keys[s] !== 0) s = (s + 1) & mask;
          }
          keys[s] = key; starts[s] = start; lens[s] = len; counts[s] = 1;
          slots[slotCount++] = s;
          break;
        }
        if (k === key && lens[s] === len) {
          if (len <= 10) { counts[s]++; break; }
          const st = starts[s];
          let eq;
          if (nativeCmp && len > 64) eq = buf.compare(buf, start, start + len, st, st + len) === 0;
          else {
            let j = 0;
            while (j < len && buf[st + j] === buf[start + j]) j++;
            eq = j === len;
          }
          if (eq) { counts[s]++; break; }
        }
        s = (s + 1) & mask;
      }
    }
    const slotList = slots.subarray(0, slotCount);
    if (!direct) return top10Threshold(buf, slotList, starts, lens, counts);
    const decode = rawDigit
      ? (code) => {
          const chars = [];
          while (code > 0) { const prev = Math.floor((code - 97) / 27); chars.push(String.fromCharCode(code - prev * 27)); code = prev; }
          return chars.reverse().join('');
        }
      : (code) => {
          const chars = [];
          while (code > 0) { const d = code % 27; chars.push(String.fromCharCode(96 + d)); code = (code - d) / 27; }
          return chars.reverse().join('');
        };
    // threshold pre-pass over touched codes
    const topCounts = [];
    for (const code of touched) {
      const c = direct[code];
      if (topCounts.length === 10 && c <= topCounts[9]) continue;
      let i2 = topCounts.length;
      while (i2 > 0 && topCounts[i2 - 1] < c) i2--;
      topCounts.splice(i2, 0, c);
      if (topCounts.length > 10) topCounts.pop();
    }
    const T = topCounts.length === 10 ? topCounts[9] : 0;
    const topD = [];
    for (const code of touched) {
      const c = direct[code];
      if (c < T) continue;
      const w = decode(code);
      if (topD.length === 10 && c === topD[9][1] && w >= topD[9][0]) continue;
      let i2 = topD.length;
      while (i2 > 0 && (topD[i2 - 1][1] < c || (topD[i2 - 1][1] === c && topD[i2 - 1][0] > w))) i2--;
      topD.splice(i2, 0, [w, c]);
      if (topD.length > 10) topD.pop();
    }
    const pairs = [...topD];
    const tableOut = top10Threshold(buf, slotList, starts, lens, counts);
    for (const line of tableOut.split('\n')) {
      if (!line) continue;
      const sp = line.lastIndexOf(' ');
      pairs.push([line.slice(0, sp), Number(line.slice(sp + 1))]);
    }
    return top10FromPairs(pairs);
  };
}

const base = { capDiv: 6, growAt: 0.8, nativeCmp: true, directMax: 3 };
const variants = [
  ['match+Map', vMatchMap],
  ['hybrid3 cap/6', makeFinal({ ...base })],
  ['hybrid3 rawDigit', makeFinal({ ...base, rawDigit: true })],
  ['hybrid3 scan2', makeFinal({ ...base, scan2: true })],
  ['hybrid3 raw+scan2', makeFinal({ ...base, rawDigit: true, scan2: true })],
];

for (const [name, buf] of datasets) {
  console.log(`\n== ${name} (${(buf.length / 1048576).toFixed(2)} MB) ==`);
  const expected = variants[0][1](buf);
  const rows = [];
  for (const [vname, fn] of variants) {
    const got = fn(buf);
    if (got !== expected) {
      console.log(`${vname}: MISMATCH\n--- expected\n${expected}--- got\n${got}`);
      continue;
    }
    fn(buf); fn(buf); // warmup
    const reps = 15;
    const times = [];
    for (let r = 0; r < reps; r++) {
      const t0 = performance.now();
      fn(buf);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    rows.push([vname, times[Math.floor(reps / 2)], times[0]]);
  }
  rows.sort((a, b) => a[1] - b[1]);
  for (const [vname, med, min] of rows) {
    console.log(`${vname.padEnd(20)} median ${med.toFixed(2).padStart(7)} ms   min ${min.toFixed(2).padStart(7)} ms`);
  }
}
