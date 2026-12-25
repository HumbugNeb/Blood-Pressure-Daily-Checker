// Reads the Omron M2 Basic screen. Every digit is made of 7 bars; we check which bars are dark.
// Positions are in "screen units": the monitor's screen is 400 wide and 540 tall.
export const SCREEN_W = 400, SCREEN_H = 540, PAD = 60;          // PAD = extra picture kept around the screen
export const PIC_W = SCREEN_W + PAD * 2, PIC_H = SCREEN_H + PAD * 2;

// Which bars are on for each digit: top, upper left, upper right, middle, lower left, lower right, bottom
const DIGITS = [['0', '1110111'], ['1', '0010010'], ['2', '1011101'], ['3', '1011011'], ['4', '0111010'], ['5', '1101011'],
  ['6', '1101111'], ['7', '1110010'], ['7', '1010010'], ['8', '1111111'], ['9', '1111011'], ['', '0000000']]
  .map(([text, bars]) => ({ text, bars: [...bars].map(b => (b === '1' ? 1 : -1)) }));
// The first digit of a row can only be blank, 1 or 2 (SYS) or blank or 1 (DIA and pulse). The others are never blank.
const allowed = (digit, text) => (digit % 3 ? text !== '' : text === '' || text === '1' || (digit === 0 && text === '2'));

// SYS, DIA and PULSE rows: top, bottom, digit width, bar thickness, left edge of each digit
const ROWS = [
  { top: 38, bottom: 208, width: 108, bar: 27, lefts: [13, 141, 268] },
  { top: 230, bottom: 409, width: 108, bar: 27, lefts: [13, 141, 268] },
  { top: 430, bottom: 524, width: 56, bar: 14, lefts: [170, 246, 320] },
];

// For each of the 9 digits, 15 small patches as [x, y, half width, half height]:
// 0-6 the bars, 7-8 the two holes (never dark), 9-14 just outside bars a, b, c, d, e, f (also never dark)
const PATCHES = [];
for (const r of ROWS) for (const x of r.lefts) {
  const mid = (r.top + r.bottom) / 2, a = r.top + r.bar / 2, d = r.bottom - r.bar / 2, t = r.bar;
  const l = x + t / 2, right = x + r.width - t / 2, c = x + r.width / 2, up = (a + mid) / 2, low = (mid + d) / 2;
  const long = t * 0.85, thin = t * 0.24, out = t * 0.86;
  for (const [px, py, w, h] of [[c, a, long, thin], [l, up, thin, long], [right, up, thin, long], [c, mid, long, thin], [l, low, thin, long],
    [right, low, thin, long], [c, d, long, thin], [c, up, t * 0.5, t * 0.6], [c, low, t * 0.5, t * 0.6],
    [c, a - out, long, 2], [l - out, up, 2, long], [right + out, up, 2, long], [l - out, low, 2, long], [right + out, low, 2, long], [c, d + out, long, 2]])
    PATCHES.push(px - 0.1 * (py - mid), py, w, h);               // the digits lean slightly to the right
}
const N = PATCHES.length / 4, PER = 15;
// The two sides each bar is compared with. A side that would fall on the monitor's frame is left out.
const SIDES = [];
for (let digit = 0; digit < 9; digit++) {
  const left = digit % 3 === 0 && digit < 6;
  SIDES.push([[7, digit < 3 ? 7 : 9], [7, left ? 7 : 10], [7, 11], [7, 8], [8, left ? 8 : 12], [8, 13], [8, 14]]);
}

export function possible(sys, dia, pulse) {
  return sys >= 70 && sys <= 260 && dia >= 40 && dia <= 160 && pulse >= 35 && pulse <= 200 && sys - dia >= 10;
}

const UNEVEN = 4;        // how patchy the light can be around a bar before "it looks off" stops counting
const MIN_SCORE = 20;    // how well the digit pattern must fit the picture
const BLANK = 0.8;       // how clearly the first digit must be empty, so a faint 1 is never lost
const GLOW = 5.5;        // how bright a nearby hot spot can be before "it looks off" stops counting
const LEAD = 2.2;        // how clearly a digit must beat every other digit
const MEMORY = 30;       // how many recent pictures are combined, about 4 seconds

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

const HW = PIC_W / 2, HH = PIC_H / 2, W1 = HW + 1;

// Running totals, so the average of any patch takes four lookups
function totals(src) {
  const sum = new Float64Array(W1 * (HH + 1));
  for (let y = 0; y < HH; y++) for (let x = 0, line = 0; x < HW; x++) {
    line += src[y * HW + x];
    sum[(y + 1) * W1 + x + 1] = sum[y * W1 + x + 1] + line;
  }
  return sum;
}

function average(src, rx, ry) {
  const sum = totals(src), out = new Float32Array(HW * HH);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const x0 = Math.max(0, x - rx), x1 = Math.min(HW, x + rx + 1), y0 = Math.max(0, y - ry), y1 = Math.min(HH, y + ry + 1);
    out[y * HW + x] = (sum[y1 * W1 + x1] - sum[y0 * W1 + x1] - sum[y1 * W1 + x0] + sum[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
  }
  return out;
}

// Spreads the brightest (sign 1) or darkest (sign -1) value within r of every point, across then down
function stretch(src, r, sign) {
  const pass = (from, count, length, step, jump) => {
    const to = new Float32Array(from.length), queue = new Int32Array(length);
    for (let c = 0; c < count; c++) {
      const base = c * jump, at = i => from[base + i * step] * sign;
      let head = 0, tail = 0;
      for (let i = 0; i < length + r; i++) {
        if (i < length) { while (tail > head && at(queue[tail - 1]) <= at(i)) tail--; queue[tail++] = i; }
        if (i >= r) { while (queue[head] < i - 2 * r) head++; to[base + (i - r) * step] = at(queue[head]) * sign; }
      }
    }
    return to;
  };
  return pass(pass(src, HH, HW, 1, HW), HW, HH, HW, 1);
}

// Finds the digits in one picture. Returns how dark each of the 63 bars looks (0 = off, 1 = on) and how far to trust it.
export function measure(gray) {
  // Work at half size, which also evens out the grain of a dark picture
  const soft = new Float32Array(HW * HH);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const i = y * 2 * PIC_W + x * 2;
    soft[y * HW + x] = (gray[i] + gray[i + 1] + gray[i + PIC_W] + gray[i + PIC_W + 1]) / 4;
  }
  const smooth = average(average(soft, 1, 1), 1, 1), strokes = new Float32Array(HW * HH);
  // Remove glare and shadow: fill in every thin dark stroke, then see what was filled. Broad light and dark patches cancel out.
  const filled = stretch(stretch(smooth, 9, 1), 9, -1);
  for (let i = 0; i < strokes.length; i++) strokes[i] = smooth[i] - filled[i];
  const sum = totals(strokes), light = totals(soft);
  const mean = (x, y, w, h, from = sum) => {
    const x0 = clamp(Math.round((x - w + PAD) / 2), 0, HW - 2), x1 = clamp(Math.round((x + w + PAD) / 2), x0 + 1, HW);
    const y0 = clamp(Math.round((y - h + PAD) / 2), 0, HH - 2), y1 = clamp(Math.round((y + h + PAD) / 2), y0 + 1, HH);
    return (from[y1 * W1 + x1] - from[y0 * W1 + x1] - from[y1 * W1 + x0] + from[y0 * W1 + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const pts = new Float32Array(N * 4), dark = new Float32Array(63);
  function place(scale, angle) {
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    for (let i = 0; i < N * 4; i += 4) {
      const x = PATCHES[i] - 200, y = PATCHES[i + 1] - 270;
      pts[i] = 200 + c * x - s * y; pts[i + 1] = 270 + s * x + c * y; pts[i + 2] = PATCHES[i + 2] * scale; pts[i + 3] = PATCHES[i + 3] * scale;
    }
  }
  const patch = (digit, i, dx, dy) => { const k = (digit * PER + i) * 4; return mean(pts[k] + dx, pts[k + 1] + dy, pts[k + 2], pts[k + 3]); };

  // How dark each bar is next to its two sides, and how far to trust that. Uneven light affects the two sides differently.
  const val = new Float32Array(N), one = new Float32Array(63), two = new Float32Array(63), strong = new Float32Array(9);
  function compare(dx, dy) {
    for (let k = 0; k < N; k++) val[k] = mean(pts[k * 4] + dx, pts[k * 4 + 1] + dy, pts[k * 4 + 2], pts[k * 4 + 3]);
    for (let d = 0; d < 9; d++) {
      let first = -999, second = -999;
      for (let b = 0; b < 7; b++) {
        const i = d * 7 + b, k = d * PER, s = SIDES[d][b];
        one[i] = val[k + s[0]] - val[k + b]; two[i] = val[k + s[1]] - val[k + b];
        const n = Math.min(one[i], two[i]);
        if (n > first) { second = first; first = n; } else if (n > second) second = n;
      }
      strong[d] = (first + second) / 2;
    }
    const six = [strong[1], strong[2], strong[4], strong[5], strong[7], strong[8]].sort((a, b) => a - b);
    return (six[2] + six[3]) / 2;                               // typical contrast of the six digits that are never blank
  }

  // 1. Slide, resize and turn the digit pattern until it fits the picture best
  let best = null;
  const attempt = (scale, angle, dx, dy) => {
    const full = compare(dx, dy);
    if (full < 1.2) return;
    let score = 0;
    for (let d = 0; d < 9; d++) {
      const own = clamp(strong[d], full * 0.4, full * 1.6);
      for (let b = 0; b < 7; b++) {
        const i = d * 7 + b, n = (one[i] + two[i]) / 2 / own, w = clamp(1.3 - Math.abs(one[i] - two[i]) / own, 0, 1);
        score += w * (Math.max(-0.5, 0.5 - Math.min(Math.abs(n), Math.abs(n - 1))) + (n > 0.5 ? 0.12 : 0));
      }
    }
    if (!best || score > best.score) best = { score, scale, angle, dx, dy };
  };
  for (const scale of [0.82, 0.88, 0.94, 1, 1.07, 1.14]) for (const angle of [-0.08, 0, 0.08]) {
    place(scale, angle);
    for (let dx = -42; dx <= 42; dx += 7) for (let dy = -42; dy <= 42; dy += 7) attempt(scale, angle, dx, dy);
  }
  if (!best) return null;
  for (const [ds, da, move] of [[0.03, 0.04, 4], [0.015, 0.02, 2]]) {
    const from = best;
    for (const s of [-ds, 0, ds]) for (const a of [-da, 0, da]) {
      place(from.scale + s, from.angle + a);
      for (let dx = -move; dx <= move; dx += move) for (let dy = -move; dy <= move; dy += move) attempt(from.scale + s, from.angle + a, from.dx + dx, from.dy + dy);
    }
  }

  // 2. Weigh up each bar: above 0 means on, below 0 means off, near 0 means can't tell
  place(best.scale, best.angle);
  const full = compare(best.dx, best.dy), votes = new Float32Array(63);
  const hidden = [], clear = [], pale = new Uint8Array(9);
  // In shadow everything is fainter, so compare how bright the background is behind each digit
  const behind = Array.from({ length: 9 }, (_, d) => {
    const k = (d * PER + 3) * 4;
    return filled[clamp(Math.round((pts[k + 1] + best.dy + PAD) / 2), 0, HH - 1) * HW + clamp(Math.round((pts[k] + best.dx + PAD) / 2), 0, HW - 1)];
  });
  const usual = [1, 2, 4, 5, 7, 8].map(d => behind[d]).sort((a, b) => a - b)[3];
  let shine = 0;
  for (let d = 0; d < 9; d++) {
    const own = clamp(strong[d], full * (d % 3 ? 0.35 : 0.7 * clamp(behind[d] / usual, 0.3, 1)), full * 1.5);
    let seeThrough = false;                                      // bars show clearly inside a washed-out patch: flat window light, not a hot spot
    for (let b = 0; b < 7; b++) {
      const i = d * 7 + b, k = d * PER, s = SIDES[d][b], n = (one[i] + two[i]) / 2 / own, gap = Math.abs(one[i] - two[i]) / own;
      let trust = clamp(1.35 - gap, 0, 1);                       // the two sides disagree: the edge of some glare or shadow
      // A bar can vanish in a bright spot. How uneven is the light around it, compared with how dark a bar should be?
      const p = (k + b) * 4, cx = pts[p] + best.dx, cy = pts[p + 1] + best.dy, rw = pts[p + 2] + 10, rh = pts[p + 3] + 10;
      let low = 999, high = -999, washed = 0, gone = 0;
      for (let u = -1; u <= 1; u += 0.5) for (let t = -1; t <= 1; t += 0.5) {
        const at = clamp(Math.round((cy + t * rh + PAD) / 2), 0, HH - 1) * HW + clamp(Math.round((cx + u * rw + PAD) / 2), 0, HW - 1);
        low = Math.min(low, filled[at]); high = Math.max(high, filled[at]);
        if (smooth[at] > 238) { washed++; if (Math.abs(b === 0 || b === 3 || b === 6 ? t : u) < 0.4) gone++; }
      }
      const uneven = (high - low) / own, off = n < 0.38;
      trust *= off ? clamp((UNEVEN - uneven) / 0.8, 0, 1) : clamp((UNEVEN * 3 - uneven) / 2, 0.15, 1);
      // The glow around a hot spot can wipe a bar out without turning it white, so stay clear of anything much brighter
      let peak = 0;
      if (off) for (let u = -1; u <= 1; u += 0.5) for (let t = -1; t <= 1; t += 0.5) peak = Math.max(peak, filled[clamp(Math.round((cy + t * (rh + 25) + PAD) / 2), 0, HH - 1) * HW + clamp(Math.round((cx + u * (rw + 25) + PAD) / 2), 0, HW - 1)]);
      if (peak - low > own * GLOW) trust = 0;
      if (washed) shine++;
      if (gone && off) hidden.push(i);
      if (washed >= 12 && n > 0.6 && gap < 0.6) seeThrough = true;
      if (washed >= 5 && n > 0.6 && gap < 0.6) pale[d]++;
      votes[i] = trust * clamp((n - 0.38) / 0.3, -1, 1);
    }
    clear.push(seeThrough);
  }
  const evenly = [1, 2, 4, 5, 7, 8].filter(d => pale[d] > 0).length >= 4 && pale.reduce((t, n) => t + n, 0) >= 8;     // the whole screen is pale but readable
  for (const i of hidden) votes[i] *= evenly || clear[Math.floor(i / 7)] ? 0.7 : 0;
  return { score: best.score, votes, shine };
}

// Combines several pictures, so a bar hidden by shine in one can be read from another
export function createReader() {
  let frames = [], last = '';
  return {
    add(gray) {
      const m = measure(gray);
      frames = [...frames, m].slice(-MEMORY);
      if (!m) return { problem: 'nothing' };
      const top = Math.max(...frames.map(f => f?.score ?? 0));
      const good = frames.filter(f => f && f.score > Math.max(MIN_SCORE, top - 3.5));     // leave out pictures that weren't lined up
      const glare = m.shine > 3;
      if (good.length < 4) return { problem: glare ? 'glare' : 'nothing' };
      // Add the votes up, then pick the digit whose bars fit best. It must clearly beat every other digit.
      let text = '', unsure = 0;
      const rows = [];
      for (let d = 0; d < 9; d++) {
        const sum = new Float32Array(7), size = new Float32Array(7);
        for (const f of good) for (let b = 0; b < 7; b++) { const vote = f.votes[d * 7 + b]; sum[b] += vote; size[b] += Math.abs(vote); }
        const options = DIGITS.filter(g => allowed(d, g.text)).map(g => ({ ...g, fits: g.bars.reduce((t, on, b) => t + on * sum[b], 0) })).sort((a, b) => b.fits - a.fits);
        const win = options[0];
        const sure = options.every(g => {
          if (g.text === win.text) return true;
          let lead = 0, seen = 0;                                // only the bars that tell these two digits apart
          for (let b = 0; b < 7; b++) if (g.bars[b] !== win.bars[b]) { lead += win.bars[b] * sum[b]; seen += size[b]; }
          if (win.text === '' && lead < good.length * BLANK) return false;   // a faint first digit must never be mistaken for a blank
          return lead >= LEAD && lead >= seen * 0.6;
        });
        const against = win.bars.reduce((t, on, b) => t + Math.max(0, -on * sum[b]), 0);
        if (!sure || against > 1.5 + win.fits * 0.12) unsure++;
        text += win.text;
        if (d % 3 === 2) { rows.push(Number(text)); text = ''; }
      }
      if (unsure) { last = ''; return { problem: glare ? 'glare' : 'unclear', near: unsure <= 2 }; }
      const again = last === rows.join();                       // the same answer twice running
      last = rows.join();
      if (!again) return { problem: 'unclear', near: true };
      const [sys, dia, pulse] = rows;
      return possible(sys, dia, pulse) ? { sys, dia, pulse } : { problem: 'unclear' };
    },
  };
}
