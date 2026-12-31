import { Scene, FRAMES, MAPS } from './scene.js';
import { buildTimeline, MODES, COLORS } from './timeline.js';
import { search, searchVi, nameAt, countryAt, roadRoute } from './places.js';
import { exportVideo } from './exporter.js';
import { kmBetween, clamp } from './geo.js';

const $ = id => document.getElementById(id), KEY = 'travel-recap';
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const uid = () => Math.random().toString(36).slice(2, 9);
const DEFAULTS = { title: 'Recap 2026', aspect: '16:9', map: 'satellite', lang: 'vi', speed: 1, vehicleSize: 1, quality: '1080', fps: '30' };

// Chuyến mẫu cho người mở lần đầu
const sample = () => [['TP. Hồ Chí Minh', 'VN', 106.7009, 10.7769, 'plane'], ['Đà Lạt', 'VN', 108.4376, 11.9402, 'motorbike'], ['Hà Nội', 'VN', 105.8542, 21.0285, 'plane'], ['Bangkok', 'TH', 100.5018, 13.7563, 'plane'], ['TP. Hồ Chí Minh', 'VN', 106.7009, 10.7769, 'plane']].map(([name, cc, lng, lat, mode]) => ({ id: uid(), name, cc, lnglat: [lng, lat], mode }));
// Bản chạy trên máy có server.js nên lưu được vào thư mục videos; bản trên mạng thì chỉ tải về
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

function clean(raw) {
  const ok = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && Math.abs(v[1]) <= 90;
  if (!raw || !Array.isArray(raw.stops)) throw new Error('File này không phải hành trình đã lưu từ trang này.');
  const settings = { ...DEFAULTS, ...raw.settings };
  if (!FRAMES[settings.aspect]) settings.aspect = DEFAULTS.aspect;
  if (!MAPS[settings.map]) settings.map = DEFAULTS.map;
  return { settings, stops: raw.stops.filter(s => ok(s.lnglat)).map(s => ({ id: s.id || uid(), name: String(s.name || 'Điểm'), cc: /^[A-Z]{2}$/.test(s.cc) ? s.cc : null, lnglat: s.lnglat, mode: MODES[s.mode] ? s.mode : 'plane', straight: !!s.straight, road: Array.isArray(s.road?.coords) ? s.road : undefined })) };
}
let trip; try { trip = clean(JSON.parse(localStorage.getItem(KEY))); } catch { trip = { settings: { ...DEFAULTS }, stops: sample() }; }

const scene = new Scene($('stage'));
let tl = null, now = 0, playing = false, picking = false, busy = false, last = 0, track = null, player = null;
const note = (text = '') => { $('note').textContent = text; };

// ---------- Cập nhật ----------
function save() { try { localStorage.setItem(KEY, JSON.stringify(trip)); } catch { note('Trình duyệt hết chỗ lưu. Dùng Khác → Lưu hành trình ra file.'); } }
function rebuild({ list = true, keep = true } = {}) {
  tl = buildTimeline(trip, s => s.cc);
  $('empty').hidden = !!tl; $('export').disabled = !tl || trip.stops.length < 2;
  if (tl) { scene.setTrip(trip, tl); now = keep ? Math.min(now, tl.duration) : 0; }
  else { playing = false; scene.setTrip(trip, null); scene.ctx.clearRect(0, 0, 1e4, 1e4); }
  if (list) drawStops();
  drawMarks(); save(); draw(); syncPlayer();
}
function draw() { if (picking) { drawPick(); } else if (tl && scene.map) scene.render(now); updateClock(); }
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function updateClock() { const d = tl?.duration || 0; $('clock').textContent = `${mmss(now)} / ${mmss(d)}`; $('seek').max = d || 1; $('seek').value = now; }
function drawMarks() { $('marks').replaceChildren(...(tl?.legs || []).map(l => { const i = el('i'); i.style.cssText = `left:${l.t0 / tl.duration * 100}%;width:${(l.t1 - l.t0) / tl.duration * 100}%;background:${l.color}`; i.title = `${trip.stops[l.i - 1].name} → ${trip.stops[l.i].name}`; return i; })); }

// ---------- Danh sách điểm ----------
const flagImg = cc => cc ? el('img', { className: 'flag', src: `/vendor/flag-icons/flags/4x3/${cc.toLowerCase()}.svg`, alt: cc }) : el('span', { className: 'flag' });
let openPop = null;
const closePops = () => { openPop?.remove(); openPop = null; $('moreMenu').hidden = true; $('more').setAttribute('aria-expanded', 'false'); };
document.addEventListener('click', e => { if (!e.target.closest('.pop, .modebtn, #more')) closePops(); if (!e.target.closest('.find')) $('results').hidden = true; });

let dragId = null;
function drawStops() {
  openPop = null;
  $('stops').replaceChildren(...trip.stops.map((s, i) => {
    const li = el('li'); li.dataset.id = s.id;
    if (i) li.append(legRow(s, i));
    const name = el('input', { value: s.name, ariaLabel: 'Tên hiện trong video' });
    name.onchange = () => { s.name = name.value.trim() || s.name; name.value = s.name; rebuild({ list: false }); };
    name.onkeydown = e => { if (e.key === 'Enter') name.blur(); if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(i, i + (e.key === 'ArrowUp' ? -1 : 1)); $('stops').querySelector(`[data-id="${s.id}"] input`)?.focus(); } };
    const grip = el('button', { className: 'grip', textContent: '⠿', title: 'Kéo để đổi thứ tự (hoặc Alt + mũi tên khi đang ở ô tên)', tabIndex: -1, draggable: true });
    grip.ondragstart = e => { dragId = s.id; li.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.name); e.dataTransfer.setDragImage(li, 10, 10); };
    grip.ondragend = () => { dragId = null; li.classList.remove('drag'); for (const o of $('stops').children) o.classList.remove('over'); };
    li.ondragover = e => { if (dragId) { e.preventDefault(); for (const o of $('stops').children) o.classList.toggle('over', o === li); } };
    li.ondrop = e => { e.preventDefault(); const from = trip.stops.findIndex(x => x.id === dragId); if (from >= 0) move(from, from < i ? i - 1 : i); };
    const del = el('button', { textContent: '✕', title: `Bỏ ${s.name}`, ariaLabel: `Bỏ ${s.name}`, onclick: () => { trip.stops.splice(i, 1); fixRoads(); rebuild(); } });
    li.append(el('div', { className: 'stop' }, flagImg(s.cc), name, grip, del));
    return li;
  }));
}
function move(from, to) { to = clamp(to, 0, trip.stops.length - 1); if (from === to) { drawStops(); return; } const [s] = trip.stops.splice(from, 1); trip.stops.splice(to, 0, s); fixRoads(); rebuild(); }
function legRow(s, i) {
  const M = MODES[s.mode], row = el('div', { className: 'leg' }); row.style.setProperty('--c', COLORS[(i - 1) % COLORS.length]);
  const km = Math.round(s.road && !s.straight && M.road ? s.road.km : kmBetween(trip.stops[i - 1].lnglat, s.lnglat));
  const b = el('button', { className: 'modebtn', title: 'Đổi phương tiện' }, el('span', { className: 'emo', textContent: M.icon }), M.vi);
  b.onclick = () => {
    const was = openPop?.parentElement === row; closePops(); if (was) return;
    openPop = el('div', { className: 'pop' }, ...Object.entries(MODES).map(([k, m]) => { const o = el('button', { onclick: () => { s.mode = k; fixRoads(); rebuild(); seekLeg(i); } }, el('span', { className: 'emo', textContent: m.icon }), m.vi); o.setAttribute('role', 'menuitemradio'); o.setAttribute('aria-checked', String(k === s.mode)); return o; }));
    row.append(openPop); openPop.scrollIntoView({ block: 'nearest' });
  };
  row.append(b, el('button', { className: 'way', textContent: `${km.toLocaleString('vi-VN')} km`, title: 'Xem chặng này', onclick: () => seekLeg(i) }));
  if (M.road) row.append(el('button', { className: 'way', textContent: s.loading ? 'đang tìm đường…' : s.straight ? 'đường thẳng' : s.road ? 'theo đường bộ' : 'không có đường bộ', title: 'Bấm để đổi giữa đường bộ thật và đường thẳng', onclick: () => { s.straight = !s.straight; fixRoads(); rebuild(); } }));
  return row;
}
const seekLeg = i => { const l = tl?.legs[i - 1]; if (l) { stopPicking(); now = Math.max(0, l.t0 - .3); draw(); syncPlayer(); } };

// Lấy đường bộ thật cho các chặng xe cộ
const roadKey = (s, prev) => `${s.mode}|${prev.lnglat}|${s.lnglat}`, failed = new Set(), waiting = new Map();
function fixRoads() {
  trip.stops.forEach((s, i) => {
    const prev = trip.stops[i - 1];
    if (!prev || !MODES[s.mode].road || s.straight) { delete s.road; delete s.loading; return; }
    const key = roadKey(s, prev);
    if (s.road?.key === key) return;
    delete s.road; if (failed.has(key)) return;
    s.loading = true;
    if (!waiting.has(key)) waiting.set(key, roadRoute(s.mode, prev.lnglat, s.lnglat).then(r => ({ ...r, key })).catch(e => { console.warn(e); failed.add(key); return null; }).finally(() => waiting.delete(key)));
    waiting.get(key).then(r => {
      const at = trip.stops.indexOf(s), p = trip.stops[at - 1];
      if (!p || roadKey(s, p) !== key || s.straight) return;
      delete s.loading; if (r) s.road = r; else note(`Không tìm được đường bộ ${p.name} → ${s.name}, tạm vẽ đường thẳng.`);
      if (!busy) rebuild({ list: !$('stops').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT' });
    });
  });
}

function addStop({ name, cc, lnglat }) {
  const prev = trip.stops.at(-1), km = prev ? kmBetween(prev.lnglat, lnglat) : 0;
  trip.stops.push({ id: uid(), name, cc: cc || countryAt(scene.countries, lnglat), lnglat: lnglat.map(x => +x.toFixed(5)), mode: !prev ? 'plane' : km > 700 ? 'plane' : trip.stops.length > 1 && prev.mode !== 'plane' ? prev.mode : 'motorbike' });
  fixRoads(); rebuild(); $('stops').scrollTop = 1e6;
  if (trip.stops.length > 1 && !picking) seekLeg(trip.stops.length - 1);
}

// ---------- Tìm địa điểm ----------
let timer, ctl, found = [], cursor = 0;
function showResults(items, msg) {
  found = items; cursor = 0; const R = $('results'); R.hidden = false;
  R.replaceChildren(...items.map((r, i) => el('button', { className: i ? '' : 'on', onclick: () => choose(r) }, flagImg(r.cc), el('span', { textContent: r.name }), r.where ? el('small', { textContent: r.where }) : null)), msg ? el('p', { textContent: msg }) : '');
}
async function choose(r) { $('q').value = ''; $('results').hidden = true; found = []; $('q').focus(); if (r.where === 'Toạ độ') { const at = await nameAt(r.lnglat); r = { ...r, name: at.name || r.name, cc: at.cc }; } addStop(r); }
async function find(fn, hint) {
  ctl?.abort(); ctl = new AbortController(); const { signal } = ctl, q = $('q').value.trim(); if (q.length < 2) { $('results').hidden = true; found = []; return; }
  try { const r = await fn(q, signal); if (!signal.aborted) showResults(r, r.length ? hint : hint || 'Không thấy địa điểm nào. Thử tên khác, hoặc bấm Chọn trên bản đồ.'); }
  catch (e) { if (!signal.aborted) showResults([], 'Không gọi được máy chủ tìm kiếm. Kiểm tra mạng rồi thử lại, hoặc bấm Chọn trên bản đồ.'); }
}
$('q').oninput = () => { clearTimeout(timer); found = []; timer = setTimeout(() => find(search, 'Chưa đúng chỗ? Nhấn Enter để tìm theo tên tiếng Việt.'), 280); };
$('q').onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!found.length) return; moved = true; cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length; [...$('results').querySelectorAll('button')].forEach((b, i) => b.classList.toggle('on', i === cursor)); }
  else if (e.key === 'Escape') $('results').hidden = true;
  else if (e.key === 'Enter' && !e.isComposing) { clearTimeout(timer); const same = s => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase(); const top = found[cursor]; if (top && (moved || viDone || same(top.name).includes(same($('q').value.trim())))) choose(top); else { viDone = true; find(searchVi); } }
};
let moved = false, viDone = false; $('q').addEventListener('input', () => { moved = viDone = false; });

// ---------- Chọn trên bản đồ ----------
function startPicking() { playing = false; syncPlayer(); picking = true; $('pick').setAttribute('aria-pressed', 'true'); $('pick').textContent = 'Xong'; $('stage').classList.add('picking'); scene.setInteractive(true); note('Kéo và lăn chuột để tìm chỗ, bấm vào bản đồ để thêm điểm.'); if (!tl) scene.map.jumpTo({ center: [106, 14], zoom: 3.4, pitch: 0, bearing: 0 }); else scene.map.jumpTo({ pitch: 0, bearing: 0 }); draw(); }
function stopPicking() { if (!picking) return; picking = false; $('pick').setAttribute('aria-pressed', 'false'); $('pick').textContent = 'Chọn trên bản đồ'; $('stage').classList.remove('picking'); scene.setInteractive(false); note(); if (tl) draw(); else scene.ctx.clearRect(0, 0, 1e4, 1e4); }
$('pick').onclick = () => picking ? stopPicking() : startPicking();
function drawPick() {
  if (!scene.M) return; const c = scene.ctx, [W, H] = scene.size;
  c.setTransform(scene.ratio, 0, 0, scene.ratio, 0, 0); c.clearRect(0, 0, W, H); scene.begin(); if (!tl) return;
  c.lineJoin = c.lineCap = 'round'; for (const l of tl.legs) scene.route({ l, u: 1, old: true }, false);
  for (const p of tl.places) if (scene.visible(p.vec.map(x => x * 1.00001))) { const q = scene.project(p.vec); if (!q) continue; c.beginPath(); c.arc(q[0], q[1], 4, 0, 7); c.fillStyle = '#fff'; c.fill(); scene.pill(q[0], q[1] - 12, p.name, p.cc, p.color, 1, .8); }
}

// ---------- Phát ----------
function setPlaying(on) { if (on && (!tl || busy)) return; stopPicking(); playing = on; if (on && now >= tl.duration - .05) now = 0; last = performance.now(); syncPlayer(); if (on) requestAnimationFrame(tick); }
function tick(ts) { if (!playing || busy) return; now += clamp((ts - last) / 1000, 0, .1); last = ts; if (now >= tl.duration) { now = tl.duration; playing = false; syncPlayer(); } draw(); if (playing) requestAnimationFrame(tick); }
function syncPlayer() {
  $('play').textContent = playing ? '❚❚' : '▶'; $('play').ariaLabel = playing ? 'Dừng' : 'Phát';
  if (player) { if (playing) { player.currentTime = track ? now % track.duration : 0; player.play().catch(() => {}); } else player.pause(); }
}
$('play').onclick = () => setPlaying(!playing);
$('seek').oninput = () => { stopPicking(); now = +$('seek').value; draw(); if (playing) syncPlayer(); };
document.addEventListener('keydown', e => { if (e.code === 'Space' && !e.target.closest('input:not([type=range]), select, button, a, dialog')) { e.preventDefault(); setPlaying(!playing); } if (e.key === 'Escape') { closePops(); stopPicking(); } });

// ---------- Tuỳ chỉnh ----------
const speedName = v => v < .8 ? 'chậm' : v > 1.25 ? 'nhanh' : 'vừa';
function fillSettings() { const s = trip.settings; $('title').value = s.title; for (const k of ['aspect', 'map', 'lang', 'quality', 'fps']) $(k).value = s[k]; $('speed').value = s.speed; $('vsize').value = s.vehicleSize; $('speedOut').value = speedName(s.speed); $('vsizeOut').value = Math.round(s.vehicleSize * 100) + '%'; }
$('title').oninput = e => { trip.settings.title = e.target.value; if (now > 1.2 && !playing) now = .8; save(); draw(); };
$('lang').onchange = e => { trip.settings.lang = e.target.value; save(); draw(); };
$('quality').onchange = e => { trip.settings.quality = e.target.value; save(); };
$('fps').onchange = e => { trip.settings.fps = e.target.value; save(); };
$('aspect').onchange = e => { trip.settings.aspect = e.target.value; fitStage(); rebuild({ list: false }); };
$('map').onchange = async e => { const v = e.target.value; note('Đang đổi bản đồ…'); try { await scene.setTheme(v); trip.settings.map = v; note(); } catch { e.target.value = trip.settings.map; note('Không tải được bản đồ này. Kiểm tra mạng rồi thử lại.'); } save(); draw(); };
$('speed').oninput = e => { const part = tl ? now / tl.duration : 0; trip.settings.speed = +e.target.value; $('speedOut').value = speedName(trip.settings.speed); rebuild({ list: false }); if (tl) { now = part * tl.duration; draw(); } };
$('vsize').oninput = e => { trip.settings.vehicleSize = +e.target.value; $('vsizeOut').value = Math.round(e.target.value * 100) + '%'; save(); draw(); };
$('music').onclick = () => { if (track) { track = null; player.pause(); player = null; $('music').textContent = 'Chọn file nhạc'; } else $('musicIn').click(); };
$('musicIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const ac = new AudioContext(); track = await ac.decodeAudioData(await f.arrayBuffer()); ac.close(); player = new Audio(URL.createObjectURL(f)); player.loop = true; $('music').textContent = '✕ ' + f.name; $('music').title = 'Bấm để bỏ nhạc'; syncPlayer(); }
  catch { track = null; note('Không đọc được file nhạc này. Thử file MP3, M4A hoặc WAV.'); }
};
$('more').onclick = () => { const show = $('moreMenu').hidden; closePops(); $('moreMenu').hidden = !show; $('more').setAttribute('aria-expanded', String(show)); };
$('saveFile').onclick = () => { closePops(); const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(trip, null, 1)], { type: 'application/json' })), download: `${trip.settings.title || 'hanh-trinh'}.json` }); a.click(); };
$('openFile').onclick = () => { closePops(); $('fileIn').click(); };
$('fileIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { trip = clean(JSON.parse(await f.text())); fillSettings(); await scene.setTheme(trip.settings.map); fitStage(); fixRoads(); rebuild({ keep: false }); note(); } catch (err) { note(err instanceof SyntaxError ? 'File này không phải hành trình đã lưu từ trang này.' : err.message); } };
$('clearAll').onclick = () => { closePops(); if (trip.stops.length && confirm(`Xoá cả ${trip.stops.length} điểm? Muốn giữ lại thì lưu ra file trước.`)) { trip.stops = []; rebuild({ keep: false }); } };

// ---------- Xuất video ----------
let abort = null, fileName = '', blobUrl = null, awake = null;
const panel = name => { for (const k of ['working', 'done', 'failed']) $(k).hidden = k !== name; if (!$('dlg').open) $('dlg').showModal(); };
const left = s => s < 60 ? `${Math.ceil(s)} giây` : `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây`;
$('export').onclick = async () => {
  stopPicking(); playing = false; syncPlayer(); await Promise.all([...waiting.values()]); await new Promise(r => setTimeout(r));
  busy = true; abort = new AbortController(); $('prog').value = 0; $('progText').textContent = 'Đang chuẩn bị…'; panel('working');
  const S = trip.settings;
  try {
    awake = await navigator.wakeLock?.request('screen').catch(() => null);
    const r = await exportVideo({ scene, tl, quality: +S.quality, fps: +S.fps, music: track, signal: abort.signal, onProgress: (p, eta) => { $('prog').value = p; $('progText').textContent = `${Math.floor(p * 100)}%` + (eta == null ? '' : `, còn khoảng ${left(eta)}`); } });
    const d = new Date(), two = n => String(n).padStart(2, '0');
    fileName = `${(S.title || 'Hành trình').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Hành trình'} ${S.aspect.replace(':', 'x')} ${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.mp4`;
    if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = URL.createObjectURL(r.blob);
    $('vid').src = blobUrl; $('dl').href = blobUrl; $('dl').download = fileName;
    const up = LOCAL && await fetch(`/api/video?name=${encodeURIComponent(fileName)}`, { method: 'PUT', body: r.blob }).then(x => x.ok).catch(() => false);
    $('reveal').hidden = !up; $('dl').classList.toggle('primary', !up); $('close').classList.toggle('primary', up);
    $('doneText').textContent = `${r.W}×${r.H}, ${mmss(tl.duration)}, ${(r.blob.size / 1e6).toFixed(0)} MB. ` + (up ? `Đã lưu vào thư mục videos: ${fileName}.` : LOCAL ? 'Chưa lưu được vào thư mục videos, bấm Tải về để giữ lại.' : 'Bấm Tải về để lưu video vào máy.') + (r.late ? ` Có ${r.late} khung hình bản đồ tải chưa kịp, nên kiểm tra mạng rồi xuất lại nếu thấy chỗ mờ.` : '');
    panel('done'); window.lastExport = { fileName, late: r.late, seconds: r.seconds };
  } catch (e) {
    if (e.name === 'AbortError') $('dlg').close(); else { console.error(e); $('failText').textContent = e.message; panel('failed'); }
  } finally { awake?.release?.(); busy = false; fitStage(); draw(); }
};
$('cancel').onclick = () => abort?.abort();
$('dlg').oncancel = e => { if (busy) { e.preventDefault(); abort?.abort(); } };
$('close').onclick = $('closeFail').onclick = () => { $('vid').pause(); $('dlg').close(); };
$('reveal').onclick = () => fetch(`/api/reveal?name=${encodeURIComponent(fileName)}`, { method: 'POST' });

// ---------- Khung xem thử ----------
function fitStage() {
  if (busy) return;
  const [w, h] = FRAMES[trip.settings.aspect], b = $('stagebox').getBoundingClientRect(), k = Math.min(b.width / w, b.height / h);
  if (!(k > 0)) return;
  scene.setFrame(trip.settings.aspect, clamp(k * devicePixelRatio, .5, 2));
  $('stage').style.transform = `scale(${k}) translate(-50%, -50%)`;
}
fillSettings(); drawStops(); document.querySelector('.settings').open = innerHeight > 980;
try {
  const countries = await (await fetch('data/countries.json')).json();
  fitStage();
  await scene.init(countries, trip.settings.map).catch(async e => { if (trip.settings.map === 'satellite') throw e; trip.settings.map = 'satellite'; fillSettings(); await scene.init(countries, 'satellite'); });
  scene.map.on('render', () => { if (picking) drawPick(); });
  scene.map.on('click', async e => { if (!picking) return; const p = [e.lngLat.lng, e.lngLat.lat]; note('Đang tìm tên chỗ này…'); const { name, cc } = await nameAt(p); addStop({ name: name || 'Điểm mới', cc, lnglat: p }); note(`Đã thêm ${name || 'Điểm mới'}. Bấm tiếp để thêm nữa, bấm Xong khi đủ.`); });
  new ResizeObserver(() => { if (!busy) { fitStage(); draw(); } }).observe($('stagebox'));
  fixRoads(); rebuild();
  scene.flagsReady().then(draw);
  Object.assign(window, { scene, app: { get tl() { return tl; }, get trip() { return trip; }, seek(t) { now = t; draw(); }, rebuild, fixRoads } });
} catch (e) { console.error(e); note('Không mở được bản đồ: ' + e.message + '. Cần trình duyệt có WebGL (nên dùng Google Chrome).'); }
