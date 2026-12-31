// Vẽ đoạn chiếu ảnh/video khi tới một điểm. Chỉ phụ thuộc t, giống mọi thứ khác trong scene.js.
import { clamp, lerp, smooth } from './geo.js';
import { CUT } from './timeline.js';

const FONT = '"Be Vietnam Pro", system-ui, sans-serif';
const outCubic = u => 1 - (1 - clamp(u)) ** 3, inCubic = u => clamp(u) ** 3;
const inOut = u => { u = clamp(u); return u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2; };
const outBack = u => { u = clamp(u) - 1; return 1 + 2.2 * u ** 3 + 1.2 * u ** 2; };
const TILT = [-4, 5, -6, 3, -3, 6], SIDE = [[1, .15], [-1, .1], [.15, 1], [1, -.2], [-1, -.15]];

// Lấp đầy ô x,y,w,h, phần thừa cắt bớt, phóng thêm z và lệch nhẹ theo px, py (-1..1)
function cover(c, f, x, y, w, h, z = 1, px = 0, py = 0) {
  const k = Math.max(w / f.w, h / f.h) * z, sw = w / k, sh = h / k, sx = (f.w - sw) / 2 * (1 + px), sy = (f.h - sh) / 2 * (1 + py);
  c.drawImage(f.src, clamp(sx, 0, f.w - sw), clamp(sy, 0, f.h - sh), sw, sh, x, y, w, h);
}
// Ảnh trôi chậm cho đỡ tĩnh; video chỉ nhích rất nhẹ
function drift(it, i, t) { const u = clamp((t - it.s) / (it.len + CUT)), amp = it.m.type === 'video' ? .03 : .12, d = i % 2 ? 1 - u : u; return [1.02 + amp * d, [.5, -.5, 0][i % 3] * (u * 2 - 1), [0, .4, -.4][i % 3] * (u * 2 - 1)]; }

const small = [document.createElement('canvas'), document.createElement('canvas')];
function soft(f, W, H) { // nền nhoè: thu thật nhỏ rồi phóng lên hai lần
  let s = f; for (const [i, n] of [[0, 28], [1, 120]]) { const a = small[i], w = W > H ? n : Math.round(n * W / H), h = W > H ? Math.round(n * H / W) : n; if (a.width !== w || a.height !== h) { a.width = w; a.height = h; } const x = a.getContext('2d'); x.imageSmoothingQuality = 'high'; cover(x, s, 0, 0, w, h); s = { src: a, w, h }; }
  return s;
}

export function drawShow(sc, sh, t) {
  const st = sc.trip.settings, pin = sc.pinOf(sh.vec);
  if (st.photoStyle === 'full') full(sc, sh, t, pin); else cards(sc, sh, t, pin);
}
// Độ rõ của đoạn chiếu, để làm mờ nhãn trên bản đồ bên dưới
export const showAlpha = (sh, t) => smooth(sh.t0 - .1, sh.t0 + .3, t) * (1 - smooth(sh.t1 - .3, sh.t1 + .15, t));
export const covers = (sh, t) => t > sh.t0 + CUT + .05 && t < sh.t1 - CUT - .05;

// ---------- Kiểu ảnh in xếp chồng ----------
function cards(sc, sh, t, pin) {
  const c = sc.ctx, { W, H } = sc, tall = H > W, a = smooth(sh.t0, sh.t0 + .4, t) * (1 - smooth(sh.t1 - .5, sh.t1, t));
  const g = c.createRadialGradient(W / 2, H * .43, 0, W / 2, H * .43, Math.hypot(W, H) * .6);
  g.addColorStop(0, `rgba(6,12,24,${.34 * a})`); g.addColorStop(1, `rgba(6,12,24,${.68 * a})`); c.fillStyle = g; c.fillRect(0, 0, W, H);
  const enter = sh.items.map(it => (t - it.s) / (it.cut * 1.15)), q = inCubic((t - (sh.t1 - .55)) / .55), square = W === H;
  const bw = W * (tall ? .78 : square ? .7 : .58), bh = H * (tall ? .47 : square ? .52 : .56), cx = W / 2, cy = H * (tall ? .42 : .425);
  sh.items.forEach((it, i) => {
    const u = enter[i]; if (u <= 0) return;
    const f = sc.media.frame(it.m); if (!f) return;
    let depth = 0; for (let k = i + 1; k < enter.length; k++) depth += outCubic(enter[k]);
    if (depth >= 3) return;
    const r = clamp(f.w / f.h, .66, 1.9), w = Math.min(bw, bh * r), h = w / r, rim = 13, foot = 46, turn = TILT[i % 6] * Math.PI / 180, sg = i % 2 ? 1 : -1;
    let x = cx + sg * 30 * Math.min(depth, 2), y = cy - 8 * depth + Math.sin(t * 1.4 + i) * 2.5, s = 1 - .045 * depth, rot = turn + sg * .03 * depth, al = 1 - clamp(depth - 2);
    if (i === 0) { const p = outBack(u), k = outCubic(u); x = lerp(pin[0], x, k); y = lerp(pin[1], y, k); s *= Math.max(.02, p); rot += (1 - k) * -.9; al *= clamp(u * 5); }
    else { const p = outBack(u), [dx, dy] = SIDE[(i - 1) % SIDE.length]; x += dx * (1 - p) * (W / 2 + w * .75); y += dy * (1 - p) * (H / 2 + h * .75); rot += (1 - p) * (dx >= 0 ? .5 : -.5); s *= lerp(1.18, 1, outCubic(u)); }
    if (q > 0) { x = lerp(x, pin[0], q); y = lerp(y, pin[1], q); s *= 1 - .97 * q; rot += q * .7 * sg; al *= 1 - smooth(.8, 1, q); }
    c.save(); c.globalAlpha = al; c.translate(x, y); c.rotate(rot); c.scale(s, s);
    const L = -w / 2 - rim, T = -(h + foot + rim) / 2, Wc = w + rim * 2, Hc = h + rim + foot;
    c.save(); c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 34 * sc.ratio; c.shadowOffsetY = 14 * sc.ratio; c.fillStyle = '#fbfaf7'; c.beginPath(); c.roundRect(L, T, Wc, Hc, 7); c.fill(); c.restore();
    c.save(); c.beginPath(); c.roundRect(-w / 2, T + rim, w, h, 3); c.clip(); cover(c, f, -w / 2, T + rim, w, h, ...drift(it, i, t));
    const flash = it.m.type === 'image' && it.len >= 1 ? .6 * (1 - clamp((t - it.s - .25) / .35)) * clamp(u * 3) : 0; if (flash > 0) { c.fillStyle = `rgba(255,255,255,${flash})`; c.fillRect(-w / 2, T + rim, w, h); }
    c.restore();
    name(sc, sh, 0, T + rim + h + foot / 2 + 1, Math.min(22, w / 11), w, '#1d2536');
    if (depth > 0) { c.fillStyle = `rgba(8,14,26,${.13 * depth})`; c.beginPath(); c.roundRect(L, T, Wc, Hc, 7); c.fill(); }
    c.restore();
  });
}
function name(sc, sh, x, y, fs, max, ink) {
  const c = sc.ctx, flag = sc.flag(sh.cc), fw = flag ? fs * 1.2 : 0, gap = flag ? fs * .4 : 0;
  c.font = `700 ${fs}px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'left'; const tw = Math.min(c.measureText(sh.name).width, max - fw - gap), L = x - (tw + fw + gap) / 2;
  if (flag) { c.save(); c.beginPath(); c.roundRect(L, y - fw * .375, fw, fw * .75, 2.5); c.clip(); c.drawImage(flag, L, y - fw * .375, fw, fw * .75); c.restore(); }
  c.fillStyle = ink; c.fillText(sh.name, L + fw + gap, y + 1, max - fw - gap);
}

// ---------- Kiểu toàn màn hình ----------
function fill(sc, it, i, t) {
  const f = sc.media.frame(it.m), c = sc.ctx, { W, H } = sc; if (!f) { c.fillStyle = '#0d1220'; c.fillRect(0, 0, W, H); return; }
  const a = f.w / f.h, b = W / H, [z, px, py] = drift(it, i, t);
  if (Math.min(a, b) / Math.max(a, b) > .58) { cover(c, f, 0, 0, W, H, z, px, py); return; }
  cover(c, soft(f, W, H), 0, 0, W, H, 1.1); c.fillStyle = 'rgba(6,10,20,.38)'; c.fillRect(0, 0, W, H);
  const k = Math.min(W / f.w, H / f.h) * .93 * (1 + (z - 1.02) * .35), w = f.w * k, h = f.h * k;
  c.save(); c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 40 * sc.ratio; c.fillStyle = '#000'; c.fillRect((W - w) / 2, (H - h) / 2, w, h); c.restore(); c.drawImage(f.src, (W - w) / 2, (H - h) / 2, w, h);
}
function full(sc, sh, t, pin) {
  const c = sc.ctx, { W, H } = sc, far = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - pin[0], y - pin[1])));
  let i = 0; while (sh.items[i + 1] && t >= sh.items[i + 1].s) i++;
  const B = sh.items[i], A = sh.items[i - 1], u = (t - B.s) / B.cut, out = (t - (sh.t1 - CUT)) / CUT;
  const hole = (x, y, r) => { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 7); };
  const zoomed = (k, draw) => { c.save(); c.translate(W / 2, H / 2); c.scale(k, k); c.translate(-W / 2, -H / 2); draw(); c.restore(); };
  c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
  // Mở ra từ chấm trên bản đồ, đóng lại về đúng chỗ đó
  const rim = i === 0 && u < 1 ? inOut(u) * far * 1.02 : out > 0 ? (1 - inOut(out)) * far * 1.02 : 0;
  if (rim) { hole(...pin, rim); c.clip(); zoomed(1 + .25 * (1 - rim / far / 1.02), () => fill(sc, B, i, t)); }
  else if (!A || u >= 1) fill(sc, B, i, t);
  else {
    const p = inOut(u), kind = (i - 1) % 4, dir = i % 8 < 4 ? 1 : -1;
    if (kind === 0) { zoomed(1 + .55 * p, () => fill(sc, A, i - 1, t)); c.globalAlpha = smooth(.15, .7, u); zoomed(1.35 - .35 * outCubic(u), () => fill(sc, B, i, t)); c.globalAlpha = 1; }
    else if (kind === 1) { c.save(); c.translate(-dir * p * W, 0); fill(sc, A, i - 1, t); c.restore(); c.save(); c.translate(dir * (1 - p) * W, 0); fill(sc, B, i, t); c.restore(); }
    else if (kind === 2) { fill(sc, A, i - 1, t); const r = p * Math.hypot(W, H) * .52; c.save(); hole(W / 2, H / 2, r); c.clip(); zoomed(1.2 - .2 * p, () => fill(sc, B, i, t)); c.restore(); hole(W / 2, H / 2, r); c.strokeStyle = `rgba(255,255,255,${.9 * (1 - p)})`; c.lineWidth = 7; c.stroke(); }
    else { fill(sc, A, i - 1, t); const n = 6, across = W >= H; for (let k = 0; k < n; k++) { const v = inOut(clamp(u * 1.6 - k * .12)); if (v <= 0) continue; c.save(); c.beginPath(); if (across) c.rect(W * k / n - .5, k % 2 ? H * (1 - v) : 0, W / n + 1, H * v); else c.rect(k % 2 ? W * (1 - v) : 0, H * k / n - .5, W * v, H / n + 1); c.clip(); fill(sc, B, i, t); c.restore(); } }
  }
  // Tên địa điểm ở góc dưới
  const n = smooth(sh.t0 + .4, sh.t0 + .9, t), g = c.createLinearGradient(0, H * .68, 0, H); g.addColorStop(0, 'rgba(4,8,18,0)'); g.addColorStop(1, `rgba(4,8,18,${.62 * n})`); c.fillStyle = g; c.fillRect(0, H * .68, W, H * .32);
  const fs = 38, m = W * .045 + 6, flag = sc.flag(sh.cc), y = H - (H > W ? 120 : 58), fw = flag ? 44 : 0; c.globalAlpha = n; const x = m - (1 - outCubic((t - sh.t0 - .4) / .6)) * 40;
  if (flag) { c.save(); c.beginPath(); c.roundRect(x, y - 16.5, fw, 33, 5); c.clip(); c.drawImage(flag, x, y - 16.5, fw, 33); c.restore(); }
  c.font = `700 ${fs}px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 12 * sc.ratio; c.fillText(sh.name, x + (fw ? fw + 14 : 0), y + 2, W - m * 2 - fw);
  c.restore();
  if (rim && rim < far) { c.save(); hole(...pin, rim); c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 5; c.stroke(); c.restore(); }
}
