// Toán trên quả cầu đơn vị. Trục giống MapLibre: x về kinh độ 90°Đ, y về cực Bắc, z về kinh độ 0.
export const EARTH_KM = 6371.0088;
const D = Math.PI / 180;
export const toVec = ([lng, lat]) => { const c = Math.cos(lat * D); return [Math.sin(lng * D) * c, Math.sin(lat * D), Math.cos(lng * D) * c]; };
export const toLngLat = v => { const n = norm(v); return [Math.atan2(n[0], n[2]) / D, Math.asin(clamp(n[1], -1, 1)) / D]; };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const angle = (a, b) => Math.atan2(len(cross(a, b)), dot(a, b));
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export function slerp(a, b, t) {
  const w = angle(a, b);
  if (w < 1e-9) return a;
  // Hai điểm gần đối cực: đi vòng qua một điểm phụ để không chia cho 0
  if (Math.PI - w < 1e-4) { const m = norm(cross(a, Math.abs(a[1]) < .9 ? [0, 1, 0] : [1, 0, 0])); return t < .5 ? slerp(a, m, t * 2) : slerp(m, b, t * 2 - 1); }
  const s = Math.sin(w), x = Math.sin((1 - t) * w) / s, y = Math.sin(t * w) / s;
  return [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
}
export const kmBetween = (a, b) => angle(toVec(a), toVec(b)) * EARTH_KM;

const inRing = (x, y, r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  }
  return c;
};
export const polygonsOf = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
export const contains = (g, [x, y]) => polygonsOf(g).some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));

// Một chặng đường: dãy điểm trên mặt cầu, có độ cao (theo bán kính Trái Đất) nếu là máy bay.
export function makePath({ from, to, road, bow = 0, lift = 0 }) {
  let pts;
  if (road?.length > 1) {
    const step = Math.max(1, Math.floor(road.length / 900));
    pts = road.filter((_, i) => i % step === 0 || i === road.length - 1).map(toVec);
    pts[0] = toVec(from); pts[pts.length - 1] = toVec(to);
  } else {
    const a = toVec(from), b = toVec(to), w = angle(a, b), side = w > 1e-9 ? norm(cross(a, b)) : [0, 1, 0], n = 96;
    pts = Array.from({ length: n + 1 }, (_, i) => norm(add(slerp(a, b, i / n), side, Math.sin(Math.PI * i / n) * bow * w)));
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + angle(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1] || 1e-9;
  const peak = lift * Math.min(total, 1.4);
  const mid = norm(slerp(pts[0], pts[pts.length - 1], .5));
  let radius = 0;
  for (const p of pts) radius = Math.max(radius, angle(mid, p));
  const ground = u => {
    const s = clamp(u) * total;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const d = cum[hi] - cum[lo];
    return norm(add(pts[lo], add(pts[hi], pts[lo], -1), d ? (s - cum[lo]) / d : 0));
  };
  const alt = u => peak * Math.sin(Math.PI * clamp(u));
  return { pts, us: cum.map(c => c / total), total, mid, radius, ground, alt, at: u => mul(ground(u), 1 + alt(u)) };
}
