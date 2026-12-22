// Reads the Omron M2 Basic screen. Every digit is made of 7 bars; we check which bars are dark.
// Positions are in "screen units": the monitor's screen is 400 wide and 540 tall.
export const SCREEN_W = 400, SCREEN_H = 540, PAD = 60;          // PAD = extra picture kept around the screen
export const PIC_W = SCREEN_W + PAD * 2, PIC_H = SCREEN_H + PAD * 2;

const DIGITS = { '1110111': 0, '0010010': 1, '1011101': 2, '1011011': 3, '0111010': 4, '1101011': 5,
  '1101111': 6, '1110010': 7, '1010010': 7, '1111111': 8, '1111011': 9, '0000000': '' };

// SYS, DIA and PULSE rows: top, bottom, digit width, bar thickness, left edge of each digit
const ROWS = [
  { top: 38, bottom: 208, width: 108, bar: 27, lefts: [13, 141, 268] },
  { top: 230, bottom: 409, width: 108, bar: 27, lefts: [13, 141, 268] },
  { top: 430, bottom: 524, width: 56, bar: 14, lefts: [170, 246, 320] },
];

// 9 digits x 9 points: the middle of each of the 7 bars, then the 2 holes (which are never dark)
const POINTS = [];
for (const r of ROWS) for (const x of r.lefts) {
  const mid = (r.top + r.bottom) / 2, a = r.top + r.bar / 2, d = r.bottom - r.bar / 2;
  const l = x + r.bar / 2, right = x + r.width - r.bar / 2, c = x + r.width / 2, up = (a + mid) / 2, low = (mid + d) / 2;
  for (const [px, py] of [[c, a], [l, up], [right, up], [c, mid], [l, low], [right, low], [c, d], [c, up], [c, low]])
    POINTS.push(px - 0.1 * (py - mid), py);                     // the digits lean slightly to the right
}

function blur(src, w, h, r) {
  const sum = new Float64Array((w + 1) * (h + 1)), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) {
    line += src[y * w + x];
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + line;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    out[y * w + x] = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  }
  return out;
}

const fit = v => 0.5 - Math.min(Math.abs(v), Math.abs(v - 1));   // high when a bar is clearly on or clearly off

export function possible(sys, dia, pulse) {
  return sys >= 70 && sys <= 260 && dia >= 40 && dia <= 160 && pulse >= 35 && pulse <= 200 && sys - dia >= 10;
}

// gray: PIC_W x PIC_H brightness values. Returns {sys, dia, pulse} or {problem}.
export function readScreen(gray) {
  const pic = blur(gray, PIC_W, PIC_H, 4), pts = new Float32Array(162), v = new Float32Array(81), dark = new Float32Array(63);
  const at = (x, y) => pic[Math.min(PIC_H - 1, Math.max(0, Math.round(y + PAD))) * PIC_W + Math.min(PIC_W - 1, Math.max(0, Math.round(x + PAD)))];

  function place(scale, angle) {
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
    for (let i = 0; i < 162; i += 2) {
      const x = POINTS[i] - 200, y = POINTS[i + 1] - 270;
      pts[i] = 200 + c * x - s * y; pts[i + 1] = 270 + s * x + c * y;
    }
  }
  function sample(dx, dy) {                                     // fills dark[] and returns how dark a lit bar is
    for (let i = 0; i < 81; i++) v[i] = at(pts[i * 2] + dx, pts[i * 2 + 1] + dy);
    for (let d = 0; d < 9; d++) {
      const back = (v[d * 9 + 7] + v[d * 9 + 8]) / 2;
      for (let b = 0; b < 7; b++) dark[d * 7 + b] = back - v[d * 9 + b];
    }
    return Float32Array.from(dark).sort()[56];
  }

  // 1. Slide, resize and turn the digit pattern until it fits the picture best
  let best = null;
  const attempt = (scale, angle, dx, dy) => {
    const full = sample(dx, dy);
    if (full < 10) return;
    let score = 0;
    for (let i = 0; i < 63; i++) score += Math.max(-0.5, fit(dark[i] / full));
    if (!best || score > best.score) best = { score, scale, angle, dx, dy, full };
  };
  for (const scale of [0.82, 0.88, 0.94, 1, 1.07, 1.14]) for (const angle of [-0.08, 0, 0.08]) {
    place(scale, angle);
    for (let dx = -42; dx <= 42; dx += 6) for (let dy = -42; dy <= 42; dy += 6) attempt(scale, angle, dx, dy);
  }
  if (!best) return { problem: 'nothing' };
  const rough = best;
  for (const ds of [-0.03, 0, 0.03]) for (const da of [-0.04, 0, 0.04]) {
    place(rough.scale + ds, rough.angle + da);
    for (let dx = -6; dx <= 6; dx += 3) for (let dy = -6; dy <= 6; dy += 3) attempt(rough.scale + ds, rough.angle + da, rough.dx + dx, rough.dy + dy);
  }

  // 2. Let each digit shift a little on its own, then decide which bars are on
  place(best.scale, best.angle);
  const digits = [], backs = [];
  for (let d = 0; d < 9; d++) {
    let pick = null;
    for (let ox = -12; ox <= 12; ox += 3) for (let oy = -12; oy <= 12; oy += 3) {
      const p = i => at(pts[(d * 9 + i) * 2] + best.dx + ox, pts[(d * 9 + i) * 2 + 1] + best.dy + oy);
      const h1 = p(7), h2 = p(8), bars = [];
      let score = -0.004 * (Math.abs(ox) + Math.abs(oy));
      for (let b = 0; b < 7; b++) {
        const n = ((h1 + h2) / 2 - p(b)) / best.full;
        bars.push(n); score += Math.max(-0.5, fit(n)) + (n > 0.5 ? 0.35 : 0);
      }
      if (!pick || score > pick.score) pick = { score, bars, h1, h2 };
    }
    backs.push(pick.h1, pick.h2);
    digits.push(pick.bars);
  }
  const middle = [...backs].sort((a, b) => a - b)[9];
  if (Math.max(...backs) > middle * 1.6 + 15) return { problem: 'glare' };
  if (digits.some(bars => bars.some(n => Math.abs(n - 0.5) < 0.12 || n < -0.45))) return { problem: 'unclear' };

  const text = digits.map(bars => DIGITS[bars.map(n => (n > 0.5 ? 1 : 0)).join('')]);
  if (text.includes(undefined)) return { problem: 'unclear' };
  const numbers = [0, 3, 6].map(i => text.slice(i, i + 3));
  if (numbers.some(n => n[1] === '' && n[0] !== '')) return { problem: 'unclear' };   // a gap inside a number
  const [sys, dia, pulse] = numbers.map(n => Number(n.join('')));
  return possible(sys, dia, pulse) ? { sys, dia, pulse } : { problem: 'unclear' };
}
