# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/zonzonbk88/word-freq-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/zonzonbk88/word-freq-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

`main.ts` (plain JavaScript, Node 22 standard library only) reads the single
`/input/<id>.in` file — lowercase a-z words separated by whitespace — and
writes the 10 most frequent words to `/output/<id>.out`, one `<word> <count>`
line each, count descending and ties lexicographically ascending (all words
when fewer than 10 distinct exist).

## Approach

No string is allocated per word occurrence and no `Map` is touched. A single
pass over the raw file bytes accumulates, per word, a base-27 code (digits
1..26):

- **Words of up to 3 letters** are counted in a direct-indexed `Int32Array`
  by their code — no hashing, no probing. This covers the most frequent
  words in prose-like text and whole tests built from short words.
- **Words of 4–10 letters** go into a custom open-addressing hash table over
  typed arrays (`Float64Array` keys, `Int32Array` starts/counts). The
  base-27 code is exact in a float64 up to length 10 (27^10 < 2^53) and
  uniquely identifies the word, so identity is one float comparison — no
  byte comparison, and words like `constructor` are just codes.
- **Words over 10 letters** continue the scan as a polynomial hash seeded by
  the code, stored as key = hash − 2^32. That is always negative, so it can
  never be mistaken for a short word's positive code or an empty slot: a key
  match on a short word needs no length check, and the table keeps no
  per-slot length array at all. Table hits on long words are verified
  byte-for-byte against the stored first occurrence, terminator included
  (native `Buffer.compare` past 64 letters), so engineered hash collisions
  can never merge distinct words, however long they are or however much
  prefix they share.

The table is sized from the file size (next power of two above `bytes/6`,
capped at 131072 slots — the rules disclose at most 88,000 distinct words
in any hidden test, so a larger table would only cost zeroing time;
Fibonacci-hashed indices) and grows by rehashing if the load would pass
0.8, so distinct counts far beyond the hidden tests still work. Top-10
selection runs a count-threshold pre-pass (the 10th-highest count) so that
word comparisons only happen for candidates that can actually place; ties
are compared in place inside the input buffer without allocating strings
or lengths — the whitespace (or end of file) after a word sorts before any
letter, which is exactly "a word that begins another comes first". The two
counters' top-10 lists are merged at the end (their word sets are disjoint
by length). `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override `/input`
and `/output` when set, as the kit's grade-local process driver requires.

## Benchmarks

`bench.mjs` compares strategies in-process (excluding Node startup and file
I/O) on the real practice example plus synthetic inputs mimicking each
hidden-test profile from the rules: prose-like frequencies, 88k distinct
mostly-once words, 38.4k words all tied at count 3, a 7-word vocabulary with
430k occurrences, all 702 one/two-letter words, a single-line text, and
~3.6 MB of long words sharing prefixes. Best of 15 runs, milliseconds, on
this machine (Node 24; the grader runs Node 22):

| dataset | this entry | regex match + Map |
| --- | ---: | ---: |
| practice (real, 1.37 MB) | 11.7 | 44.2 |
| prose 20k distinct / 220k words | 10.9 | 49.2 |
| many-distinct 88k / 91k | 7.6 | 28.8 |
| all-tie 38.4k × 3 | 10.0 | 32.9 |
| tiny vocab 7 / 430k | 10.1 | 50.2 |
| short words 702 / 254k | 4.0 | 31.7 |
| one line 25k / 233k | 11.6 | 53.5 |
| long words ~3.6 MB | 13.4 | 23.2 |
| **total** | **79.4** | **314.7** |

An editor revision (negative long-word keys, no length array, terminator
tie-compare, table capped at 131072 slots) was A/B-measured in-process
against the previous version with interleaved runs on the eight
hidden-profile datasets above: median-sum 80.1 ms → 75.5 ms; on 4 MB
synthetic inputs, skewed 33.4 ms → 32.2 ms and many-distinct (420k distinct,
forcing repeated growth) ~201 ms → ~155 ms. A 65536-slot cap was rejected
(the 88k-distinct test then grows and loses ~3 ms), as were a
single-ArrayBuffer table, a `Uint8Array` view of the input, and packing
count+length into one `Int32Array` (all within noise or worse).

Alternatives measured and rejected: `split` + Map and match + Map +
sort-everything (slower than match + Map), a byte-hash table with per-byte
FNV/multiplier-31/djb2 hashing and byte comparison on every hit (~15–25%
slower than the encoded table), a numeric-code `Map` (Map overhead dominates,
~3x slower), direct counters up to 4 letters (the 531k-slot array's zeroing
costs more than it saves outside short-word tests), an oversized table
(zeroing cost), and a small table relying on growth (rehashing the
many-distinct case costs more than the zeroing it saves).

## Verification

`test.mjs` runs `main.ts` exactly as the grader does (only file in `/input`,
answer in `/output`): all 4 kit examples byte-exact, 15 hand-picked edges
(empty/whitespace-only input, `constructor`, prefix ties `ab`/`aba`/`abb`/`b`,
3,000-letter words sharing a 2,999-letter prefix, CRLF/CR/tab runs, no
trailing whitespace), 240 fuzz cases against a naive regex + Map + sort
reference (prose-like, many-distinct tie boundaries, long shared prefixes,
tiny-vocabulary ties), a 300k-distinct case that forces table growth, and
counts past 131,074. An independent editor stress pass added 143 further
subprocess cases against a naive reference, all passing before and after
the revision: 16 distinct 42-letter words engineered to share this entry's
own long-word hash exactly (built from two multiplier-31-colliding blocks),
FNV-1a and Java-31 collision pairs, 8 pairs of 10-letter words colliding
in the code's low 32 bits, ties at 10th place across the direct/hash split,
600k distinct words forcing multiple table growths with repeats after
growth, empty/whitespace-only/CRLF inputs, counts past 200,000,
million-letter words, and length boundaries 3/4/10/11 including at EOF.
