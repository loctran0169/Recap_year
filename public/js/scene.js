// Vẽ một khung hình của phim tại thời điểm t: bản đồ (MapLibre) + lớp phủ 2D + phương tiện 3D (three.js).
// Mọi thứ chỉ phụ thuộc vào t nên bản xem thử và bản xuất giống hệt nhau.
import * as maplibregl from 'maplibre-gl';
import * as THREE from 'three';
import { toVec, dot, cross, add, mul, norm, len, clamp, lerp, smooth, polygonsOf } from './geo.js';
import { MODES } from './timeline.js';
import { BUILDERS } from './vehicles.js';
import { drawShow, showAlpha, covers } from './gallery.js';

const FONT = '"Be Vietnam Pro", system-ui, sans-serif';
export const FRAMES = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960], '4:5': [864, 1080] };
export const MAPS = {
  satellite: { vi: 'Vệ tinh', credit: 'Esri, Maxar, Earthstar Geographics', ink: '#fff', halo: '0,0,0', bg: '#17191e' },
  dark: { vi: 'Tối', credit: 'OpenFreeMap © OpenMapTiles, dữ liệu OpenStreetMap', ink: '#fff', halo: '0,0,0', bg: '#1d2027', border: 'rgba(255,255,255,.2)', url: 'https://tiles.openfreemap.org/styles/dark' },
  light: { vi: 'Sáng', credit: 'OpenFreeMap © OpenMapTiles, dữ liệu OpenStreetMap', ink: '#14223a', halo: '255,255,255', bg: '#e6eaf0', border: 'rgba(40,60,90,.3)', url: 'https://tiles.openfreemap.org/styles/positron' },
};

function satelliteStyle() {
  const sources = {}, layers = [{ id: 'nen', type: 'background', paint: { 'background-color': '#0b2350' } }];
  // Mỗi mức ảnh vệ tinh là một lớp riêng, tự mờ dần theo độ phóng. Nhờ vậy ảnh đổi mức êm và không phụ thuộc thời gian thật.
  for (let k = 2; k <= 16; k++) {
    sources['ve-tinh-' + k] = { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 64, minzoom: k, maxzoom: k };
    const base = k === 2, layer = { id: 've-tinh-' + k, type: 'raster', source: 've-tinh-' + k, paint: { 'raster-fade-duration': 0, 'raster-saturation': .18, 'raster-contrast': .04, 'raster-opacity': base ? 1 : ['interpolate', ['linear'], ['zoom'], k - 2.6, 0, k - 1.9, 1] } };
    if (!base) layer.minzoom = k - 2.6;
    if (!base && k < 15) layer.maxzoom = k + .1;
    layers.push(layer);
  }
  return { version: 8, sources, layers };
}
async function vectorStyle(url) {
  const st = await (await fetch(url)).json();
  st.layers = st.layers.filter(l => l.type !== 'symbol' && l['source-layer'] !== 'boundary'); // ranh giới dùng dữ liệu riêng, xem onStyle
  delete st.sprite; delete st.glyphs; delete st.terrain;
  st.transition = { duration: 0, delay: 0 };
  return st;
}

const flags = new Map();
const loadFlag = cc => {
  if (!flags.has(cc)) {
    const img = new Image(); img.src = `/vendor/flag-icons/flags/4x3/${cc.toLowerCase()}.svg`;
    flags.set(cc, img.decode().then(() => { img.ready = true; }, () => {}).then(() => img)); flags.get(cc).img = img;
  }
  return flags.get(cc);
};
const flagOf = cc => { if (!cc) return null; const p = loadFlag(cc); return p.img.ready ? p.img : null; };

export class Scene {
  constructor(root) {
    this.root = root;
    this.mapEl = root.querySelector('.map'); this.canvas = root.querySelector('.overlay'); this.ctx = this.canvas.getContext('2d');
    this.ratio = 1; this.size = FRAMES['16:9']; this.M = null; this.shown = new Map(); this.rings = new Map(); this.trip = null; this.tl = null; this.media = null;
    this.initVehicles();
  }

  async init(countries, theme) {
    this.countries = countries;
    this.theme = theme;
    this.map = new maplibregl.Map({
      container: this.mapEl, style: await this.style(theme), interactive: true, attributionControl: false, fadeDuration: 0, center: [106, 12], zoom: 1,
      maxPitch: 60, pixelRatio: this.ratio, canvasContextAttributes: { antialias: true, preserveDrawingBuffer: false }, trackResize: false, maxCanvasSize: [8192, 8192], renderWorldCopies: false,
    });
    this.map.on('error', e => console.warn('Bản đồ:', e.error?.message || e));
    this.map.on('style.load', () => this.onStyle());
    this.setInteractive(false);
    await new Promise(r => this.map.once('style.load', r));
    await Promise.all([400, 500, 600, 700, 800].map(w => document.fonts.load(`${w} 20px "Be Vietnam Pro"`, 'Đà Lạt ệ')));
  }
  style(theme) { return theme === 'satellite' ? satelliteStyle() : vectorStyle(MAPS[theme].url); }
  async setTheme(theme) {
    if (theme === this.theme) return;
    const st = await this.style(theme);
    this.theme = theme;
    const done = new Promise(r => this.map.once('style.load', r));
    this.map.setStyle(st, { diff: false });
    await done;
  }
  onStyle() {
    const m = this.map, self = this;
    this.shown.clear();
    m.setProjection({ type: 'vertical-perspective' });
    m.addSource('nuoc', { type: 'geojson', data: this.countries, promoteId: 'iso', tolerance: .3, maxzoom: 10 });
    const o = ['coalesce', ['feature-state', 'o'], 0], light = this.theme === 'light';
    if (MAPS[this.theme].border) m.addLayer({ id: 'bien-gioi', type: 'line', source: 'nuoc', paint: { 'line-color': MAPS[this.theme].border, 'line-width': .8 } });
    this.root.style.background = MAPS[this.theme].bg;
    m.addLayer({ id: 'nuoc-to', type: 'fill', source: 'nuoc', paint: { 'fill-color': light ? '#1a7bff' : '#7fb6ee', 'fill-opacity': ['*', o, light ? .2 : .3], 'fill-antialias': false } });
    m.addLayer({ id: 'nuoc-vien', type: 'line', source: 'nuoc', layout: { 'line-join': 'round' }, paint: { 'line-color': '#3b9bff', 'line-width': 1.7, 'line-opacity': o } });
    m.addLayer({ id: 'may-anh', type: 'custom', renderingMode: '3d', render(gl, args) { self.M = Float64Array.from(args.defaultProjectionData.mainMatrix); } });
  }
  setInteractive(on) { for (const h of ['dragPan', 'scrollZoom', 'doubleClickZoom', 'touchZoomRotate', 'dragRotate', 'keyboard']) this.map[h][on ? 'enable' : 'disable'](); this.map.boxZoom.disable(); }

  setFrame(aspect, ratio) {
    const [w, h] = FRAMES[aspect];
    this.size = [w, h]; this.ratio = ratio;
    this.root.style.width = w + 'px'; this.root.style.height = h + 'px';
    this.canvas.width = Math.round(w * ratio); this.canvas.height = Math.round(h * ratio);
    if (this.map) { this.map.setPixelRatio(ratio); this.map.resize(); }
  }
  setTrip(trip, tl) { this.trip = trip; this.tl = tl; for (const s of trip.stops) if (s.cc) loadFlag(s.cc); }
  flagsReady() { return Promise.all([...flags.values()]); }

  // ---------- Camera ----------
  look(cam) {
    const k = Math.min(...this.size), lat = clamp(cam.center[1], -84, 84);
    const zoom = Math.log2(2 ** cam.s * k * 2 * Math.PI * Math.cos(lat * Math.PI / 180) / 512);
    this.map.jumpTo({ center: [cam.center[0], lat], zoom, bearing: cam.bearing, pitch: cam.pitch });
  }
  countryAlpha(c, t) { return smooth(c.t0, c.t0 + .55, t) * (1 - smooth(c.t1 - .05, c.t1 + .5, t)); }
  render(t) {
    if (!this.tl) return;
    this.t = t;
    this.look(this.tl.camera(t));
    const want = new Map();
    for (const c of this.tl.countries) { const a = Math.round(this.countryAlpha(c, t) * 100) / 100; if (a > (want.get(c.cc) || 0)) want.set(c.cc, a); }
    for (const id of new Set([...this.shown.keys(), ...want.keys()])) {
      const a = want.get(id) || 0;
      if ((this.shown.get(id) || 0) !== a) { this.map.setFeatureState({ source: 'nuoc', id }, { o: a }); this.shown.set(id, a); }
    }
    this.map.redraw();
    this.overlay(t);
  }

  // ---------- Chiếu điểm 3D xuống màn hình ----------
  begin() {
    const m = this.M, [W, H] = this.size;
    // Vị trí camera trong toạ độ quả cầu đơn vị: nghiệm của x = y = w = 0 trong không gian cắt
    const r = i => [m[i], m[i + 4], m[i + 8]], a = r(0), b = r(1), c = r(3), d = [-m[12], -m[13], -m[15]];
    const bc = cross(b, c), det = dot(a, bc);
    this.eye = mul(add(add(mul(bc, d[0]), cross(c, a), d[1]), cross(a, b), d[2]), 1 / det);
    this.W = W; this.H = H;
  }
  project(p) {
    const m = this.M, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0) return null;
    return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * .5 + .5) * this.W, (.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * .5) * this.H];
  }
  visible(p) {
    const e = this.eye, d = add(p, e, -1), L = len(d), u = mul(d, 1 / L), tca = -dot(e, u);
    if (tca <= 0) return true;
    const h2 = dot(e, e) - tca * tca;
    return h2 >= 1 || tca - Math.sqrt(1 - h2) > L - 1e-4;
  }
  polyline(points) {
    const c = this.ctx; let pen = false; c.beginPath();
    for (const p of points) { const q = this.visible(p) ? this.project(p) : null; if (!q || Math.abs(q[0]) > 2e4 || Math.abs(q[1]) > 2e4) { pen = false; continue; } if (pen) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); pen = true; }
  }

  // ---------- Lớp phủ ----------
  overlay(t) {
    if (!this.M) return;
    const c = this.ctx, tl = this.tl, [W, H] = this.size;
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); c.clearRect(0, 0, W, H); c.lineJoin = c.lineCap = 'round';
    this.begin();
    for (const k of tl.countries) this.trace(k, t);
    const k = tl.legAt(t), cur = tl.legs[k], moving = cur && t <= cur.t1 + .2;
    const parts = tl.legs.slice(0, k + 1).map((l, i) => ({ l, u: i < k ? 1 : tl.progress(l, t), old: i < k }));
    for (const p of parts) if (MODES[p.l.mode].lift) this.route(p, true);
    for (const p of parts) this.route(p, false);
    this.dots(t);
    if (moving) this.vehicle(cur, t);
    this.labels(t);
    this.texts(t);
    const sh = this.showAt(t); if (sh) drawShow(this, sh, t);
  }
  showAt(t) { return this.tl.shows.find(s => t >= s.t0 && t <= s.t1); }
  pinOf(vec) { return (this.visible(mul(vec, 1.00001)) && this.project(vec)) || [this.W / 2, this.H / 2]; }
  flag(cc) { return flagOf(cc); }
  route({ l, u, old }, shadow) {
    if (u <= 0) return;
    const c = this.ctx, pts = [];
    for (let i = 0; i < l.path.pts.length && l.path.us[i] < u; i++) pts.push(shadow ? l.path.pts[i] : l.path.at(l.path.us[i]));
    pts.push(shadow ? l.path.ground(u) : l.path.at(u));
    this.polyline(pts);
    if (shadow) { c.strokeStyle = 'rgba(4,14,32,.34)'; c.lineWidth = 1.6; c.stroke(); return; }
    c.globalAlpha = old ? .92 : 1;
    c.strokeStyle = 'rgba(6,14,28,.6)'; c.lineWidth = old ? 4.6 : 5.8; c.stroke();
    c.strokeStyle = l.color; c.lineWidth = old ? 2.6 : 3.6; c.stroke();
    if (!old) { c.globalAlpha = .5; c.strokeStyle = '#fff'; c.lineWidth = 1; c.stroke(); }
    c.globalAlpha = 1;
  }
  ringsOf(cc) {
    if (!this.rings.has(cc)) {
      const f = this.countries.features.find(f => f.properties.iso === cc);
      const rs = f ? polygonsOf(f.geometry).map(p => p[0]).sort((a, b) => b.length - a.length).slice(0, 5).filter((r, i, all) => i === 0 || r.length > all[0].length * .12) : [];
      this.rings.set(cc, rs.map(r => { const s = Math.max(1, Math.floor(r.length / 420)); return r.filter((_, i) => i % s === 0).map(toVec); }));
    }
    return this.rings.get(cc);
  }
  // Nét trắng chạy dọc biên giới khi vừa sang nước mới
  trace(k, t) {
    const u = (t - k.t0) / 1.25; if (u <= 0 || u >= 1) return;
    const c = this.ctx, a = Math.sin(Math.PI * u);
    for (const r of this.ringsOf(k.cc)) {
      const n = r.length, from = Math.floor(smooth(0, 1, u) * n * 1.1), m = Math.max(3, Math.floor(n * .16 * a)), seg = [];
      for (let i = 0; i <= m; i++) seg.push(r[(from + i) % n]);
      this.polyline(seg); c.strokeStyle = this.theme === 'light' ? `rgba(26,123,255,${Math.min(1, a * 2)})` : `rgba(255,255,255,${.95 * Math.min(1, a * 2)})`; c.lineWidth = 2.2; c.stroke();
    }
  }
  dots(t) {
    const c = this.ctx;
    for (const p of this.tl.places) {
      const on = Math.min(...p.windows.map(w => w[0])), a = smooth(on, on + .3, t); if (a <= 0 || !this.visible(mul(p.vec, 1.00001))) continue;
      const q = this.project(p.vec); if (!q) continue;
      for (const h of p.hits) for (const lag of [0, .22]) { const u = (t - h - lag) / .95; if (u > 0 && u < 1) { c.beginPath(); c.arc(q[0], q[1], 4 + 24 * (1 - (1 - u) ** 2.4), 0, 7); c.strokeStyle = this.theme === 'light' ? `rgba(20,34,58,${(1 - u) * .8})` : `rgba(255,255,255,${(1 - u) * .95})`; c.lineWidth = 3.2 * (1 - u) + .6; c.stroke(); } }
      c.globalAlpha = a; c.beginPath(); c.arc(q[0], q[1], 4.6, 0, 7); c.fillStyle = 'rgba(8,18,36,.65)'; c.fill(); c.beginPath(); c.arc(q[0], q[1], 3.1, 0, 7); c.fillStyle = '#fff'; c.fill(); c.globalAlpha = 1;
    }
  }

  // ---------- Phương tiện ----------
  initVehicles() {
    const R = this.R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    R.setClearColor(0, 0);
    this.box3 = 300; this.stage = new THREE.Scene(); this.cam3 = new THREE.Camera(); this.cam3.matrixAutoUpdate = false;
    this.sun = new THREE.DirectionalLight('#fff', 1.9); this.hemi = new THREE.HemisphereLight('#ffffff', '#9fb0c8', 2.1);
    this.holder = new THREE.Group(); this.holder.matrixAutoUpdate = false;
    this.stage.add(this.sun, this.sun.target, this.hemi, this.holder);
    this.models = {}; this.black = new THREE.MeshBasicMaterial({ color: '#04101f', side: THREE.DoubleSide });
  }
  model(mode) {
    if (!this.models[mode]) { this.models[mode] = BUILDERS[mode](); }
    return this.models[mode];
  }
  vehicle(l, t) {
    const M = MODES[l.mode], path = l.path, u = this.tl.progress(l, t), size = M.size * (this.trip.settings.vehicleSize || 1);
    const life = smooth(l.t0 - .02, l.t0 + (M.lift ? .4 : .22), t) * (1 - smooth(l.t1 - (M.lift ? .3 : .06), l.t1 + .16, t));
    if (life <= .01) return;
    const g0 = path.ground(u), alt = path.alt(u), pos = mul(g0, 1 + alt), up0 = norm(g0);
    if (!this.visible(mul(pos, 1.0002))) return;
    // Hướng đi lấy trên một đoạn dài vừa phải để đường ngoằn ngoèo không làm xe giật
    const h = M.lift ? .012 : .03, a = path.at(clamp(u - h)), b = path.at(clamp(u + h));
    let fwd = norm(add(b, a, -1)), right = norm(cross(fwd, up0)), up = cross(right, fwd);
    const view = norm(add(this.eye, pos, -1));
    if (!M.lift) { // Xe mặt đất nghiêng nhẹ về phía người xem cho dễ nhìn
      const k = clamp(.55 - dot(up, view), 0, .5) + .12; up = norm(add(up, view, k)); right = norm(cross(fwd, up)); up = cross(right, fwd);
    }
    // Đổi kích thước px sang đơn vị thế giới ở đúng độ sâu của xe
    const camUp = norm(add([0, 1, 0], view, -view[1])), side = norm(cross(camUp, view)), e = 1e-4;
    const p0 = this.project(pos), p1 = this.project(add(pos, side, e)); if (!p0 || !p1) return;
    const unit = e / Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), scale = unit * size * lerp(.3, 1, life);
    const c = this.ctx, B = this.box3, model = this.model(l.mode);
    model.userData.step?.((t - l.t0) * 11);
    if (this.R.getPixelRatio() !== this.ratio || !this.sized) { this.R.setPixelRatio(this.ratio); this.R.setSize(B, B, false); this.sized = true; }
    this.holder.clear(); this.holder.add(model);
    this.sun.position.set(...add(add(mul(up0, 1.3), camUp, .5), side, -.9)); this.hemi.position.set(...up0);
    // Bóng đổ: chính mô hình ép dẹt xuống mặt đất
    const gp = this.project(g0);
    if (gp) {
      this.stage.overrideMaterial = this.black;
      this.shot(gp, g0, mul(fwd, scale), mul(up0, scale * .02), mul(right, scale), scale);
      this.stage.overrideMaterial = null;
      c.save(); c.globalAlpha = .34 * life; c.filter = `blur(${(M.lift ? 2.2 : 1.4) * this.ratio}px)`;
      c.drawImage(this.R.domElement, gp[0] - B / 2 + (M.lift ? 5 : 2.5), gp[1] - B / 2 + (M.lift ? 9 : 2.5), B, B); c.restore();
    }
    this.shot(p0, pos, mul(fwd, scale), mul(up, scale), mul(right, scale), scale);
    c.save(); c.globalAlpha = smooth(0, .35, life); c.drawImage(this.R.domElement, p0[0] - B / 2, p0[1] - B / 2, B, B); c.restore();
  }
  shot(center, pos, X, Y, Z, scale) {
    const m = this.M, B = this.box3, W = this.W, H = this.H;
    // Cắt khung chiếu còn đúng ô vuông B quanh xe, và trải độ sâu quanh xe để không bị chồng mặt
    const sx = W / B, sy = H / B, ox = -(center[0] / W * 2 - 1), oy = -(1 - center[1] / H * 2);
    const row = i => [m[i], m[i + 4], m[i + 8], m[i + 12]], x = row(0), y = row(1), w = row(3);
    const d = w[0] * pos[0] + w[1] * pos[1] + w[2] * pos[2] + w[3], half = Math.hypot(w[0], w[1], w[2]) * scale * 1.2, n = d - half, f = d + half;
    const A = (f + n) / (f - n), C = -2 * f * n / (f - n);
    // Gốc toạ độ dời về vị trí xe: số nhỏ, không rung khi phóng to
    const at = r => r[0] * pos[0] + r[1] * pos[1] + r[2] * pos[2] + r[3];
    const X0 = i => (i < 3 ? x[i] : at(x)) * sx + (i < 3 ? w[i] : d) * ox * sx, Y0 = i => (i < 3 ? y[i] : at(y)) * sy + (i < 3 ? w[i] : d) * oy * sy, w0 = i => i < 3 ? w[i] : d;
    const P = this.cam3.projectionMatrix;
    P.set(X0(0), X0(1), X0(2), X0(3), Y0(0), Y0(1), Y0(2), Y0(3), A * w0(0), A * w0(1), A * w0(2), A * w0(3) + C, w0(0), w0(1), w0(2), w0(3));
    this.cam3.projectionMatrixInverse.copy(P).invert();
    this.holder.matrix.set(X[0], Y[0], Z[0], 0, X[1], Y[1], Z[1], 0, X[2], Y[2], Z[2], 0, 0, 0, 0, 1); this.holder.matrixWorldNeedsUpdate = true;
    this.holder.traverse(o => { o.frustumCulled = false; });
    this.R.render(this.stage, this.cam3);
  }

  // ---------- Chữ ----------
  pill(x, y, name, cc, color, alpha, k = 1) {
    const c = this.ctx, fs = 19 * k, flag = flagOf(cc), fw = flag ? 21 * k : 0, gap = flag ? 7 * k : 0, padX = 10 * k, h = 31 * k;
    c.font = `600 ${fs}px ${FONT}`; const tw = c.measureText(name).width, w = padX * 2 + fw + gap + tw, L = x - w / 2, T = y - h;
    c.save(); c.globalAlpha = alpha;
    c.beginPath(); c.roundRect(L, T, w, h, 9 * k); c.fillStyle = `rgba(12,22,40,${this.theme === 'light' ? .66 : .36})`; c.fill(); c.globalAlpha = alpha * .3; c.fillStyle = color; c.fill(); c.globalAlpha = alpha;
    if (flag) { const fh = fw * .74, fy = T + (h - fh) / 2; c.save(); c.beginPath(); c.roundRect(L + padX, fy, fw, fh, 2.5 * k); c.clip(); c.drawImage(flag, L + padX, fy, fw, fh); c.restore(); }
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 5 * this.ratio; c.shadowOffsetY = 1 * this.ratio; c.fillStyle = '#fff'; c.fillText(name, L + padX + fw + gap, T + h / 2 + 1 * k);
    c.restore();
    return [L, T, L + w, y];
  }
  labels(t) {
    const tl = this.tl, taken = [], end = smooth(tl.tEnd + tl.pull * .45, tl.tEnd + tl.pull * .9, t), list = [];
    tl.places.forEach((p, i) => {
      let a = 0, name = p.name;
      for (const [on, off, nm] of p.windows) { const v = smooth(on, on + .3, t) * (1 - smooth(off, off + .35, t)); if (v > a) { a = v; name = nm; } }
      for (const s of tl.shows) if (s.place === i) a *= 1 - showAlpha(s, t);
      list.push({ p, a: tl.legs.length ? Math.max(a * (1 - end), 0) : a, name, i });
    });
    const hide = r => taken.some(q => r[0] < q[2] + 4 && r[2] > q[0] - 4 && r[1] < q[3] + 3 && r[3] > q[1] - 3);
    for (const { p, a, name } of list) { if (a < .01 || !this.visible(mul(p.vec, 1.00001))) continue; const q = this.project(p.vec); if (q) this.pill(q[0], q[1] - 15, name, p.cc, p.color, a); }
    if (end > 0) { // Đoạn kết: hiện mọi địa điểm, nhãn nào đè lên nhau thì bỏ bớt. Tính chỗ theo khung hình cuối để nhãn không nhấp nháy.
      const order = [...tl.places].sort((a, b) => b.hits.length - a.hits.length), c = this.ctx;
      const dots = tl.places.map(p => this.visible(mul(p.vec, 1.00001)) && this.project(p.vec)), title = (this.trip.settings.title || '').trim() ? (this.H > this.W ? 140 : 84) : 0;
      for (const p of order) {
        if (!this.visible(mul(p.vec, 1.00001))) continue;
        const q = this.project(p.vec); if (!q) continue;
        c.font = `600 15px ${FONT}`; const w = 44 + c.measureText(p.name).width;
        const spots = [[q[0], q[1] - 12], [q[0] + w / 2 + 10, q[1] + 12], [q[0] - w / 2 - 10, q[1] + 12], [q[0], q[1] + 36]];
        const covers = ([x, y]) => p !== order[0] && dots.some((d, i) => d && tl.places[i] !== p && d[0] > x - w / 2 - 3 && d[0] < x + w / 2 + 3 && d[1] > y - 27 && d[1] < y + 3);
        const s = spots.find(([x, y]) => x - w / 2 > 6 && x + w / 2 < this.W - 6 && y - 24 > title && !covers([x, y]) && !hide([x - w / 2, y - 24, x + w / 2, y]));
        if (s) taken.push(this.pill(s[0], s[1], p.name, p.cc, p.color, end, .78));
      }
    }
  }
  get ink() { return MAPS[this.theme].ink; }
  halo(a) { return `rgba(${MAPS[this.theme].halo},${a})`; }
  typed(text, y, t, t0, t1, size, cc) {
    const c = this.ctx, chars = [...text], step = .032, a0 = clamp((t - t0) / .25), out = clamp((t - t1) / .28); if (a0 <= 0 || out >= 1) return;
    c.save(); c.font = `600 ${size}px ${FONT}`; c.textBaseline = 'middle'; c.textAlign = 'left'; c.shadowColor = this.halo(.6); c.shadowBlur = 12 * this.ratio; c.fillStyle = this.ink;
    const flag = flagOf(cc), fw = flag ? size * 1.05 : 0, gap = flag ? size * .36 : 0, w = c.measureText(text).width + fw + gap; let x = this.W / 2 - w / 2;
    if (flag) { c.globalAlpha = a0 * (1 - out); c.save(); c.shadowBlur = 0; c.beginPath(); c.roundRect(x, y - fw * .37, fw, fw * .74, 4); c.clip(); c.drawImage(flag, x, y - fw * .37, fw, fw * .74); c.restore(); x += fw + gap; }
    chars.forEach((_, i) => { const pre = c.measureText(chars.slice(0, i).join('')).width, a = clamp((t - t0 - i * step) / .16) * (1 - clamp((t - t1 - i * step * .5) / .16)); if (a > 0) { c.globalAlpha = a; c.fillText(chars[i], x + pre, y); } });
    c.restore();
  }
  texts(t) {
    const c = this.ctx, tl = this.tl, { W, H } = this, S = this.trip.settings, en = S.lang === 'en', tall = H > W;
    const names = new Intl.DisplayNames([en ? 'en' : 'vi'], { type: 'region' }), nameOf = cc => { try { return names.of(cc); } catch { return cc; } };
    const base = H * (tall ? .8 : .845);
    for (const k of tl.countries) if (/^[A-Z]{2}$/.test(k.cc)) this.typed(nameOf(k.cc), base, t, k.t0, k.t1, 34, k.cc);
    // Tiêu đề mở đầu
    const title = (S.title || '').trim();
    if (title) {
      const a = smooth(.1, .5, t) * (1 - smooth(1.15, 1.6, t));
      if (a > 0) { c.save(); c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; let fs = tall ? 74 : 92; c.font = `800 ${fs}px ${FONT}`; const w = c.measureText(title).width; if (w > W * .86) { fs *= W * .86 / w; c.font = `800 ${fs}px ${FONT}`; } c.shadowColor = this.halo(.65); c.shadowBlur = 26 * this.ratio; c.fillStyle = this.ink; c.fillText(title, W / 2, H / 2 + (1 - smooth(.1, .7, t)) * 16); c.restore(); }
    }
    // Số km vừa đi
    for (const l of tl.legs) {
      const a = smooth(l.t1 - .35, l.t1 - .1, t) * (1 - smooth(l.t1 + .5, l.t1 + .8, t)); if (a <= 0) continue;
      const n = '+' + fmt(Math.max(1, Math.round(l.km * smooth(l.t1 - .4, l.t1 + .05, t))), en), y = base - (tall ? 76 : 66);
      c.save(); c.globalAlpha = a; c.textBaseline = 'alphabetic'; c.shadowColor = this.halo(.6); c.shadowBlur = 8 * this.ratio; c.fillStyle = this.ink; c.font = `600 22px ${FONT}`; const w = c.measureText(n).width; c.textAlign = 'left'; c.fillText(n, W / 2 - (w + 24) / 2, y); c.font = `500 12px ${FONT}`; c.fillText('km', W / 2 - (w + 24) / 2 + w + 4, y); c.restore();
    }
    this.summary(t, title, en, tall);
    c.save(); c.font = `400 9.5px ${FONT}`; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.globalAlpha = .55; c.shadowColor = this.halo(.9); c.shadowBlur = 3 * this.ratio; c.fillStyle = this.ink; c.fillText(MAPS[this.theme].credit, W - 10, H - 9); c.restore();
  }
  summary(t, title, en, tall) {
    const c = this.ctx, tl = this.tl, { W, H } = this, st = tl.stats, light = this.theme === 'light'; if (!tl.legs.length) return;
    const t0 = tl.tEnd + tl.pull * .35, a = smooth(t0, t0 + .5, t); if (a <= 0) return;
    const u = 1 - (1 - clamp((t - t0) / 1.25)) ** 3, modes = Object.entries(st.byMode), only = modes.length === 1 ? MODES[modes[0][0]].trips[en ? 1 : 0] : (en ? 'trips' : 'chặng');
    const items = [[st.places, en ? 'places' : 'địa điểm'], [st.legs, only], [st.countries, en ? (st.countries === 1 ? 'country' : 'countries') : 'quốc gia'], [st.km, 'km']];
    c.save(); c.globalAlpha = a;
    const band = tall ? 430 : 250, g = c.createLinearGradient(0, H - band, 0, H); g.addColorStop(0, light ? 'rgba(230,234,240,0)' : 'rgba(6,14,28,0)'); g.addColorStop(1, light ? 'rgba(230,234,240,.9)' : 'rgba(6,14,28,.78)'); c.fillStyle = g; c.fillRect(0, H - band, W, band);
    c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = this.ink; c.shadowColor = this.halo(.5); c.shadowBlur = 10 * this.ratio;
    const cols = W < 900 ? 2 : 4, cw = Math.min(W * .86 / cols, 270), rows = Math.ceil(items.length / cols), y0 = H - (modes.length > 1 ? 92 : 66) - (rows - 1) * 112;
    items.forEach(([n, label], i) => {
      const x = W / 2 + (i % cols - (cols - 1) / 2) * cw, y = y0 + Math.floor(i / cols) * 112;
      c.font = `700 58px ${FONT}`; c.fillText(fmt(Math.round(n * u), en), x, y); c.font = `600 14px ${FONT}`; c.globalAlpha = a * .86; c.fillText(label.toLocaleUpperCase('vi'), x, y + 26); c.globalAlpha = a;
    });
    if (modes.length > 1) { c.font = `500 15px ${FONT}`; c.globalAlpha = a * .8; c.fillText(modes.sort((p, q) => q[1] - p[1]).map(([m, n]) => `${n} ${MODES[m].trips[en ? 1 : 0]}`).join('   ·   '), W / 2, H - 28, W * .92); }
    if (title) { c.globalAlpha = a; c.font = `700 ${tall ? 40 : 34}px ${FONT}`; c.fillText(title, W / 2, tall ? 110 : 62, W * .9); }
    c.restore();
  }

  // Ghép bản đồ và lớp phủ vào một canvas (dùng khi xuất). Phải gọi ngay sau render(), cùng một lượt.
  compose(ctx, w, h) { ctx.fillStyle = MAPS[this.theme].bg; ctx.fillRect(0, 0, w, h); ctx.drawImage(this.map.getCanvas(), 0, 0, w, h); ctx.drawImage(this.canvas, 0, 0, w, h); }
  // Vẽ lại tới khi mọi mảnh bản đồ của khung hình này đã tải xong
  async renderSettled(t, signal, timeout = 20000) {
    const stop = performance.now() + timeout;
    for (;;) {
      this.render(t);
      const sh = this.trip.settings.photoStyle === 'full' && this.showAt(t);
      if ((sh && covers(sh, t)) || this.map.areTilesLoaded()) return true;
      if (signal?.aborted) throw new DOMException('Đã huỷ', 'AbortError');
      if (performance.now() > stop) return false;
      await new Promise(r => { let done = false; const f = () => { if (!done) { done = true; clearTimeout(id); r(); } }; const id = setTimeout(f, 60); this.map.once('data', f); });
      await new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(0); });
    }
  }
}
export const fmt = (n, en) => n.toLocaleString(en ? 'en-US' : 'vi-VN');
