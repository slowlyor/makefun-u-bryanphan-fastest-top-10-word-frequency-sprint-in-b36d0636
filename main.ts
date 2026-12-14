// Top-10 word frequency, fastest: single byte scan, custom open-addressing
// hash table over the raw buffer (no per-word string allocation), then a
// bounded top-10 selection. Words are [a-z]+ runs; ties break by ascending
// byte order. Hash collisions are always resolved by comparing the bytes.
const fs = require('node:fs');

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir)[0];
const buf = fs.readFileSync(inDir + '/' + name);
const b = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
const n = b.length;
const imul = Math.imul;

// Table capacity: power of two sized from the input length (distinct words
// are at most a small fraction of the bytes), clamped so a file of very
// long words does not pay to zero a huge table. It still grows if the load
// factor ever passes 0.7, so correctness never depends on the estimate.
let cap = 1024;
while (cap < n / 8 && cap < 262144) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap); // start offset + 1 (0 = empty slot)
let lens = new Int32Array(cap);
let hashes = new Int32Array(cap);
let counts = new Int32Array(cap);
const occupied = [];
let distinct = 0;

let i = 0;
while (i < n) {
  let c = b[i];
  if (c < 97 || c > 122) { i++; continue; }
  const start = i;
  let h = 2166136261 | 0;
  do {
    h = imul(h ^ c, 16777619);
    i++;
    if (i >= n) break;
    c = b[i];
  } while (c >= 97 && c <= 122);
  const len = i - start;
  // Mix the length in so prefix-words land in different slots.
  h ^= imul(len, 2654435761);
  let slot = h & mask;
  for (;;) {
    const s = starts[slot];
    if (s === 0) {
      starts[slot] = start + 1;
      lens[slot] = len;
      hashes[slot] = h;
      counts[slot] = 1;
      occupied.push(slot);
      if (++distinct > cap * 0.7) {
        const os = starts, ol = lens, oh = hashes, oc = counts;
        cap <<= 1;
        mask = cap - 1;
        starts = new Int32Array(cap);
        lens = new Int32Array(cap);
        hashes = new Int32Array(cap);
        counts = new Int32Array(cap);
        for (let j = 0; j < occupied.length; j++) {
          const o = occupied[j];
          let ns = oh[o] & mask;
          while (starts[ns] !== 0) ns = (ns + 1) & mask;
          starts[ns] = os[o];
          lens[ns] = ol[o];
          hashes[ns] = oh[o];
          counts[ns] = oc[o];
          occupied[j] = ns;
        }
      }
      break;
    }
    if (hashes[slot] === h && lens[slot] === len) {
      const o = s - 1;
      let eq;
      if (len > 24) {
        // Native memcmp for long words; a JS loop for the usual short ones.
        eq = buf.compare(buf, start, start + len, o, o + len) === 0;
      } else {
        let k = 0;
        while (k < len && b[o + k] === b[start + k]) k++;
        eq = k === len;
      }
      if (eq) { counts[slot]++; break; }
    }
    slot = (slot + 1) & mask;
  }
}

// Byte-order compare of the words in slots a and b: negative if a < b.
function lexCmp(x, y) {
  const sa = starts[x] - 1, sb = starts[y] - 1;
  const la = lens[x], lb = lens[y];
  const m = la < lb ? la : lb;
  for (let k = 0; k < m; k++) {
    const d = b[sa + k] - b[sb + k];
    if (d !== 0) return d;
  }
  return la - lb;
}

// Keep the best ten slots, best first (count desc, then word asc).
const top = [];
for (let j = 0; j < occupied.length; j++) {
  const slot = occupied[j];
  const cnt = counts[slot];
  if (top.length === 10) {
    const worst = top[9];
    if (cnt < counts[worst]) continue;
    if (cnt === counts[worst] && lexCmp(slot, worst) > 0) continue;
  }
  let pos = top.length;
  while (pos > 0) {
    const other = top[pos - 1];
    if (counts[other] > cnt) break;
    if (counts[other] === cnt && lexCmp(other, slot) < 0) break;
    pos--;
  }
  top.splice(pos, 0, slot);
  if (top.length > 10) top.length = 10;
}

let out = '';
for (let t = 0; t < top.length; t++) {
  const slot = top[t];
  const s = starts[slot] - 1;
  out += buf.toString('latin1', s, s + lens[slot]) + ' ' + counts[slot] + '\n';
}
fs.writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out);
