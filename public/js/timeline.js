// Biến hành trình (danh sách điểm + phương tiện) thành kịch bản theo thời gian: lúc nào đi, lúc nào tới, camera ở đâu.
import { toVec, toLngLat, slerp, norm, angle, add, mul, clamp, lerp, smooth, makePath, EARTH_KM, kmBetween } from './geo.js';

export const MODES = {
  plane: { icon: '✈️', vi: 'Máy bay', trips: ['chuyến bay', 'flights'], size: 92, lift: .13 },
  motorbike: { icon: '🛵', vi: 'Xe máy', trips: ['chặng xe máy', 'motorbike rides'], size: 82, road: true },
  car: { icon: '🚗', vi: 'Ô tô', trips: ['chặng ô tô', 'drives'], size: 80, road: true },
  bus: { icon: '🚌', vi: 'Xe khách', trips: ['chặng xe khách', 'bus rides'], size: 88, road: true },
  train: { icon: '🚆', vi: 'Tàu hoả', trips: ['chặng tàu hoả', 'train rides'], size: 104 },
  ship: { icon: '🛥️', vi: 'Tàu thuyền', trips: ['chặng tàu thuyền', 'boat rides'], size: 78 },
  bicycle: { icon: '🚲', vi: 'Xe đạp', trips: ['chặng xe đạp', 'bike rides'], size: 78, road: true },
  walk: { icon: '🚶', vi: 'Đi bộ', trips: ['chặng đi bộ', 'walks'], size: 66, road: true },
};
export const COLORS = ['#4aa8ff', '#ff8a3c', '#a86bff', '#ff6f91', '#35d3c3', '#ffd03a', '#79dd62', '#ff7ad9'];
const INTRO = 2.4, HOLD = 3, FPS = 60;
export const CUT = .65; // độ dài một lần chuyển ảnh, giây
// Đang ở giây thứ mấy của file video tại thời điểm t của phim (hết đoạn thì đứng ở hình cuối)
export const footage = (it, t) => Math.min(it.m.start + clamp(t - it.s, 0, it.len + CUT) * (it.m.rate || 1), Math.max(it.m.start, it.m.dur - .05));

const ease = u => { const s = u * u * (3 - 2 * u); return lerp(s, .5 - Math.cos(Math.PI * u) / 2, .5); };

function gaussian(src, sigma, dims) {
  const s = sigma * FPS, r = Math.ceil(s * 3), k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-i * i / (2 * s * s)));
  const sum = k.reduce((a, b) => a + b), n = src.length, out = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = dims === 1 ? 0 : new Array(dims).fill(0); let acc = v;
    for (let j = -r; j <= r; j++) {
      const x = src[clamp(i + j, 0, n - 1)], w = k[j + r] / sum;
      if (dims === 1) acc += x * w; else for (let d = 0; d < dims; d++) acc[d] += x[d] * w;
    }
    out[i] = acc;
  }
  return out;
}
const slidingMin = (src, win) => { const r = Math.round(win * FPS); return src.map((_, i) => { let m = Infinity; for (let j = Math.max(0, i - r); j <= Math.min(src.length - 1, i + r); j++) m = Math.min(m, src[j]); return m; }); };

// Mức phóng: log2(số px của một bán kính Trái Đất / cạnh ngắn khung hình) để vừa khung một vùng có bán kính góc r
const fit = (r, share = .36) => clamp(Math.log2(share / Math.max(r, 1e-6)), -1.35, 12.2);

export function buildTimeline(trip, countryOf = () => null) {
  const stops = trip.stops, speed = trip.settings.speed || 1;
  if (!stops.length) return null;
  // Gộp các điểm trùng nhau (đi rồi quay lại) thành một địa điểm
  const places = [];
  const placeOf = stops.map(s => {
    let i = places.findIndex(p => p.name === s.name && kmBetween(p.lnglat, s.lnglat) < 60 || kmBetween(p.lnglat, s.lnglat) < 2.5);
    if (i < 0) { i = places.length; places.push({ lnglat: s.lnglat, vec: toVec(s.lnglat), name: s.name, cc: s.cc, windows: [], hits: [], color: COLORS[(i + 2) % COLORS.length] }); }
    return i;
  });
  const legs = [], pairs = new Map(), shows = [];
  let t = INTRO;
  // Dừng lại chiếu ảnh, video của một điểm
  const show = i => {
    const list = (stops[i].media || []).filter(m => !m.lost); if (!list.length) return;
    const t0 = t + .15; let s = t0;
    const items = list.map(m => { const len = m.type === 'video' ? m.len / (m.rate || 1) : trip.settings.photoTime, it = { m, s, len, cut: Math.min(CUT, len * .7) }; s += len; // ảnh hiện ngắn thì hiệu ứng vào cũng phải ngắn theo
      return it; });
    shows.push({ i, t0, t1: s + CUT, items, name: stops[i].name, cc: stops[i].cc, place: placeOf[i], vec: places[placeOf[i]].vec });
    t = s + CUT + .1;
  };
  show(0);
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i], mode = MODES[b.mode] ? b.mode : 'plane', M = MODES[mode];
    const pa = placeOf[i - 1], pb = placeOf[i], key = [Math.min(pa, pb), Math.max(pa, pb)].join();
    const rep = pairs.get(key) || 0; pairs.set(key, rep + 1);
    const road = M.road && b.road?.coords?.length > 1 ? b.road.coords : null;
    // Đi lại cùng một tuyến thì uốn nhẹ sang hai bên để các đường không đè lên nhau
    const bow = road ? 0 : (rep === 0 ? .03 : (rep % 2 ? 1 : -1) * Math.ceil((rep + 1) / 2) * .05 + .03) * (pa <= pb ? 1 : -1);
    const path = makePath({ from: a.lnglat, to: b.lnglat, road, bow, lift: M.lift || 0 });
    const km = road ? b.road.km : kmBetween(a.lnglat, b.lnglat);
    const dur = (.75 + .33 * Math.log2(1 + km / 250)) * (M.lift ? 1 : 1.45) / speed;
    legs.push({ i, mode, path, km, t0: t, t1: t + dur, color: COLORS[(i - 1) % COLORS.length], from: pa, to: pb });
    t += dur + .22 / speed;
    show(i);
  }
  const tEnd = t + .25, pull = legs.length ? 1.7 : 0, duration = tEnd + pull + HOLD;
  const legAt = x => { let k = -1; for (let i = 0; i < legs.length; i++) if (x >= legs[i].t0) k = i; return k; };
  const progress = (l, x) => ease(clamp((x - l.t0) / (l.t1 - l.t0)));

  // Khung hình bao cả hành trình cho đoạn kết
  let all = places[0].vec;
  for (const p of places) all = add(all, p.vec);
  all = norm(all);
  // Tâm vòng tròn nhỏ nhất chứa mọi điểm (lặp Badoiu–Clarkson)
  for (let k = 1; k < 200; k++) { const far = places.reduce((m, p) => angle(all, p.vec) > angle(all, m.vec) ? p : m); all = norm(slerp(all, far.vec, 1 / (k + 1))); }
  const allR = Math.max(...places.map(p => angle(all, p.vec)), .004);
  // Chỗ trống giữa tiêu đề và hàng số liệu tuỳ theo khung hình: [bán kính vùng hành trình, độ dời lên], theo cạnh ngắn
  const [room, shift] = { '16:9': [.25, .055], '1:1': [.31, .045], '4:5': [.33, .09], '9:16': [.36, .14] }[trip.settings.aspect] || [.25, .055];
  const sAll = fit(allR, room);
  // Dời tâm xuống phía Nam một chút để chừa chỗ cho hàng số liệu bên dưới
  const south = () => { const [lng, lat] = toLngLat(all); return toVec([lng, clamp(lat - shift / 2 ** sAll * 180 / Math.PI, -85, 85)]); };
  const endCenter = south();

  const legS = legs.map(l => fit(l.path.radius));
  const n = Math.ceil(duration * FPS) + 1, C = new Array(n), S = new Array(n), B = new Array(n);
  const first = places[placeOf[0]].vec, [fLng, fLat] = toLngLat(first);
  const start = toVec([fLng - 38, clamp(fLat * .4, -40, 40)]);
  for (let i = 0; i < n; i++) {
    const x = i / FPS, stay = shows.find(s => x >= s.t0 && x < s.t1 - .3);
    if (x < INTRO - .35) {
      const u = smooth(.35, INTRO - .9, x);
      C[i] = slerp(start, first, u); S[i] = x < 1.15 ? -1.42 : (legs.length ? legS[0] : fit(.004)); B[i] = 0;
    } else if (stay) { // đang chiếu ảnh: nhích lại gần chỗ đó
      const k = Math.max(0, legAt(x));
      C[i] = stay.vec; S[i] = Math.min(12.2, (legs.length ? legS[k] : fit(.004)) + .5); B[i] = legs.length ? (k % 2 ? 1 : -1) * (6 + (k * 5) % 7) : 0;
    } else if (x >= tEnd - .2 && legs.length) {
      C[i] = endCenter; S[i] = sAll - .06 * clamp((x - tEnd) / (pull + HOLD)); B[i] = 0;
    } else if (legs.length) {
      const k = Math.max(0, legAt(x + .22 / speed)), l = legs[k], v = l.path.ground(progress(l, x + .1));
      C[i] = slerp(l.path.mid, v, clamp(.35 + l.path.radius * .6, .35, .9)); S[i] = legS[k]; B[i] = (k % 2 ? 1 : -1) * (6 + (k * 5) % 7);
    } else { C[i] = first; S[i] = fit(.004); B[i] = 0; }
  }
  const soft = 1 / Math.sqrt(speed);
  const Cs = gaussian(C, .3 * soft, 3).map(norm), Ss = gaussian(slidingMin(S, .22 * soft), .36 * soft, 1), Bs = gaussian(B, .8, 1);

  // Nhãn địa điểm: hiện khi sắp tới, tắt khi đã đi xa
  const lead = l => l.t0 + (l.t1 - l.t0) * .12, leave = l => l.t0 + (l.t1 - l.t0) * .5;
  stops.forEach((s, i) => {
    const p = places[placeOf[i]], on = i ? lead(legs[i - 1]) : 1.25, off = i < legs.length ? leave(legs[i]) : duration + 9;
    p.windows.push([on, off, s.name]);
    p.hits.push(i ? legs[i - 1].t1 : INTRO - .5);
  });
  // Tên nước: hiện mỗi lần sang nước khác
  const countries = [];
  stops.forEach((s, i) => {
    const cc = countryOf(s);
    if (!cc || (countries.length && countries.at(-1).cc === cc)) return;
    const l = legs[i - 1], next = legs[i];
    const t0 = l ? l.t0 + (l.t1 - l.t0) * .35 : .75;
    countries.push({ cc, t0, t1: Math.max(t0 + 1.3, next ? next.t0 + .1 : tEnd) });
  });
  countries.forEach((c, i) => { if (countries[i + 1]) c.t1 = Math.min(c.t1, countries[i + 1].t0 - .28); });

  const byMode = {};
  for (const l of legs) byMode[l.mode] = (byMode[l.mode] || 0) + 1;
  const stats = { places: places.length, legs: legs.length, countries: new Set(stops.map(countryOf).filter(Boolean)).size, km: Math.round(legs.reduce((a, l) => a + l.km, 0)), byMode };

  return {
    duration, legs, shows, places, countries, stats, tEnd, intro: INTRO, pull, legAt, progress,
    camera(x) {
      const f = clamp(x * FPS, 0, n - 1), i = Math.floor(f), j = Math.min(n - 1, i + 1), u = f - i;
      const s = lerp(Ss[i], Ss[j], u);
      return { center: toLngLat(slerp(Cs[i], Cs[j], u)), s, bearing: lerp(Bs[i], Bs[j], u) * smooth(.2, 2, s), pitch: 44 * smooth(-.6, 2.4, s) };
    },
  };
}
