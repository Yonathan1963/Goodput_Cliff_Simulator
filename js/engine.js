/* Goodput Cliff Simulator: the serving model.
   Same model and same random numbers as goodput.py in Appendix D of Part 20,
   so the default settings reproduce the tables of the article.
   Runs in the browser and in Node.js. No dependencies. */
"use strict";
(function (root) {

const DEFAULTS = {
  load: 8,            /* offered requests per second */
  batch: 64,          /* most requests the engine works on at once */
  queue: 0,           /* most requests that may wait, 0 = no limit */
  prompt: 1000,       /* average prompt, tokens */
  output: 250,        /* average answer, tokens */
  tail: 1,            /* 1 = realistic long tail, 0 = every request the same length */
  cache: 0,           /* percent of the prompt work saved by a prefix cache */
  ttft: 1.0,          /* target: seconds to the first token */
  tpot: 40,           /* target: milliseconds per output token */
  quality: 95,        /* percent of the answers that pass the quality check */
  price: 24,          /* dollars per replica hour */
  fixed: 12,          /* ms per step, whatever the batch */
  perSeq: 0.15,       /* ms per step for every request in the batch */
  prefill: 0.02,      /* ms per prompt token */
  seed: 7
};
const SECONDS = 1800;   /* simulated time per run */
const SAMPLE = 2;       /* one picture of the replica every two seconds */

/* Mersenne Twister, seeded like Python's random.Random(seed) for small integers */
function Random(seed) {
  const N = 624, mt = new Uint32Array(N);
  let idx = N;
  const init = s => { mt[0] = s; for (let i = 1; i < N; i++) mt[i] = Math.imul(1812433253, mt[i - 1] ^ (mt[i - 1] >>> 30)) + i; };
  init(19650218);
  let i = 1;
  for (let k = N; k; k--) {
    mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1664525)) + seed;
    if (++i >= N) { mt[0] = mt[N - 1]; i = 1; }
  }
  for (let k = N - 1; k; k--) {
    mt[i] = (mt[i] ^ Math.imul(mt[i - 1] ^ (mt[i - 1] >>> 30), 1566083941)) - i;
    if (++i >= N) { mt[0] = mt[N - 1]; i = 1; }
  }
  mt[0] = 0x80000000;
  function int32() {
    if (idx >= N) {
      for (let k = 0; k < N; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % N] & 0x7fffffff);
        mt[k] = mt[(k + 397) % N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      idx = 0;
    }
    let y = mt[idx++];
    y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18;
    return y >>> 0;
  }
  const random = () => ((int32() >>> 5) * 67108864 + (int32() >>> 6)) / 9007199254740992;
  const MAGIC = 4 * Math.exp(-0.5) / Math.sqrt(2);
  return {
    random,
    exponential: rate => -Math.log(1 - random()) / rate,
    lognormal(mu, sigma) {
      for (;;) {
        const u1 = random(), u2 = 1 - random(), z = MAGIC * (u1 - 0.5) / u2;
        if (z * z / 4 <= -Math.log(u2)) return Math.exp(mu + z * sigma);
      }
    }
  };
}

const percentile = (sorted, q) => sorted.length ? sorted[Math.floor(q * sorted.length)] : NaN;

/* One replica with continuous batching under open arrivals.
   Every step gives one token to each request in the batch. */
function run(params, wantSamples) {
  const p = Object.assign({}, DEFAULTS, params);
  const rnd = Random(p.seed), FIXED = p.fixed / 1000, PER_SEQ = p.perSeq / 1000;
  const PREFILL = p.prefill / 1000 * (1 - p.cache / 100), tpotMax = p.tpot / 1000;
  const muP = 6.41 + Math.log(p.prompt / 1000), muO = 5.2 + Math.log(p.output / 250);
  const limit = p.queue > 0 ? p.queue : Infinity;

  const at = [], prompts = [], outputs = [];
  for (let t = 0; t < SECONDS;) {
    t += rnd.exponential(p.load);
    const a = rnd.lognormal(muP, 1.0), b = rnd.lognormal(muO, 0.8);
    at.push(t);
    prompts.push(p.tail ? Math.min(16000, Math.trunc(a)) : p.prompt);
    outputs.push(p.tail ? Math.max(2, Math.min(4000, Math.trunc(b))) : Math.max(2, p.output));
  }

  const wait = []; let head = 0;              /* requests in front of the batch */
  const ends = new Map();                     /* step number -> requests that finish there */
  const first = new Float64Array(at.length);
  let joined = -1, now = 0, next = 0, step = 0, size = 0, tokens = 0, good = 0, rejected = 0;
  let lateFirst = 0, lateRhythm = 0, held = 0, peakHeld = 0, sampleAt = 0;
  const ttft = [], tpot = [], e2e = [], samples = [];

  while (now < SECONDS) {
    if (!size && head === wait.length && at[next] > now) now = at[next];
    while (at[next] <= now) {                 /* new arrivals join the queue or are refused */
      if (wait.length - head < limit) wait.push(next); else rejected++;
      next++;
    }
    let extra = 0;
    if (head < wait.length && size < p.batch) {   /* one new prompt may join each step */
      const r = wait[head++];
      extra = prompts[r] * PREFILL;
      size++;
      held += prompts[r] + outputs[r]; if (held > peakHeld) peakHeld = held;
      first[r] = -1;
      const e = step + outputs[r] - 1;
      if (ends.has(e)) ends.get(e).push(r); else ends.set(e, [r]);
      joined = r;
    } else joined = -1;
    const length = extra + FIXED + PER_SEQ * size;
    now += length;
    tokens += size;
    if (joined >= 0) first[joined] = now;
    const done = ends.get(step);
    if (done) {
      for (const r of done) {
        const f = first[r] - at[r], g = (now - first[r]) / (outputs[r] - 1);
        ttft.push(f); tpot.push(g); e2e.push(now - at[r]);
        if (f > p.ttft) lateFirst++;
        if (g > tpotMax) lateRhythm++;
        if (f <= p.ttft && g <= tpotMax) good++;
        held -= prompts[r] + outputs[r];
      }
      size -= done.length;
      ends.delete(step);
    }
    step++;
    if (wantSamples && now >= sampleAt) {
      let over = 0;                           /* already waiting longer than the target allows */
      for (let i = head; i < wait.length && now - at[wait[i]] > p.ttft; i++) over++;
      samples.push({ t: now, waiting: wait.length - head, over, batch: size, ms: (FIXED + PER_SEQ * size) * 1000, good, late: ttft.length - good, rejected });
      sampleAt += SAMPLE;
    }
  }
  const cmp = (a, b) => a - b;
  ttft.sort(cmp); tpot.sort(cmp); e2e.sort(cmp);
  const n = ttft.length;
  const goodput = good / SECONDS, results = goodput * p.quality / 100, done = n / SECONDS;
  return {
    p, tokens: tokens / SECONDS, done, goodput, results,
    share: n ? good / n : 0,
    rejected: rejected / SECONDS, rejectedShare: next ? rejected / next : 0,
    lateFirst: n ? lateFirst / n : 0, lateRhythm: n ? lateRhythm / n : 0,
    ttft99: percentile(ttft, 0.99), ttft50: percentile(ttft, 0.5),
    tpot99: 1000 * percentile(tpot, 0.99), tpot50: 1000 * percentile(tpot, 0.5),
    e2e99: percentile(e2e, 0.99),
    costDone: p.price / (done * 3.6), costGood: p.price / (results * 3.6),
    waitingAtEnd: wait.length - head, peakHeld, samples
  };
}

/* Rough upper limit in requests per second, only used to choose the chart range */
function capacity(params) {
  const p = Object.assign({}, DEFAULTS, params);
  const perReq = p.prompt * p.prefill * (1 - p.cache / 100) + p.output * (p.fixed + p.perSeq * p.batch) / p.batch;
  return 1000 / perReq;
}

const api = { DEFAULTS, SECONDS, SAMPLE, Random, run, capacity };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ENGINE = api;
})(typeof window !== "undefined" ? window : globalThis);
