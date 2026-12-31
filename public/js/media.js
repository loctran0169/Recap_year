// Ảnh và video của từng điểm: cất trong IndexedDB của trình duyệt, giải mã để xem thử và để xuất.
import { Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink } from 'mediabunny';
import { footage } from './timeline.js';

const PREVIEW = 1600;
let db;
const store = async (mode, fn) => {
  db ||= new Promise((ok, no) => { const r = indexedDB.open('travel-recap', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = (await db).transaction('files', mode), req = fn(tx.objectStore('files'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req?.result); tx.onerror = tx.onabort = () => no(tx.error || req?.error); });
};
const canvasOf = (src, w, h, edge) => {
  const k = Math.min(1, edge / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c;
};
async function decodeImage(blob, edge) { const b = await createImageBitmap(blob); try { return { c: canvasOf(b, b.width, b.height, edge), w: b.width, h: b.height }; } finally { b.close(); } }
const readable = async b => { try { return !!b && (await b.slice(0, 1).arrayBuffer()).byteLength === 1; } catch { return false; } };
const openVideo = blob => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });

export class Media {
  files = new Map(); alone = new Set(); pics = new Map(); thumbs = new Map(); els = new Map(); out = null;

  async add(file) {
    const id = Math.random().toString(36).slice(2, 12), ext = file.name.split('.').pop().toLowerCase();
    const isVideo = file.type.startsWith('video/') || ['mov', 'mp4', 'm4v', 'webm', 'mkv'].includes(ext);
    let m;
    if (isVideo) {
      const input = openVideo(file);
      try {
        const v = await input.getPrimaryVideoTrack().catch(() => null);
        if (!v || !(await v.canDecode())) throw new Error(`Trình duyệt không đọc được video ${file.name}. Thử file MP4 (H.264).`);
        const dur = await v.computeDuration();
        m = { id, type: 'video', name: file.name, dur, start: 0, len: Math.min(5, dur), rate: 1, sound: false, hasSound: !!(await input.getPrimaryAudioTrack().catch(() => null)) };
      } finally { input.dispose(); }
    } else m = { id, type: 'image', name: file.name };
    this.files.set(id, file);
    try { await this.decode(m); } catch (e) {
      this.files.delete(id);
      throw new Error(/^hei[cf]$/.test(ext) ? `Chrome không mở được ảnh HEIC (${file.name}). Xuất ảnh đó sang JPEG rồi thêm lại.` : `Không đọc được ${file.name}. Thử ảnh JPG, PNG, WebP hoặc video MP4.`, { cause: e });
    }
    navigator.storage?.persist?.().catch(() => {});
    if (!(await this.put(id, file))) m.unsaved = true;
    this.ease(m); return m;
  }
  // Cất nội dung file (từng byte), không cất chính File: Safari cất File vẫn đọc theo file gốc, gốc bị xoá hay chuyển chỗ là hỏng
  async put(id, file) {
    const b = await file.arrayBuffer(), type = file.type; this.files.set(id, new Blob([b], { type }));
    try { await store('readwrite', s => s.put({ b, type }, id)); this.alone.delete(id); return true; } catch (e) { console.warn(e); this.alone.add(id); return false; }
  }
  // Ảnh đã cất rồi thì khỏi giữ file trong bộ nhớ, cần lại lấy ra
  ease(m) { if (m.type === 'image' && !this.alone.has(m.id)) this.files.delete(m.id); }
  async stored(id) { const r = await store('readonly', s => s.get(id)); return r?.b ? new Blob([r.b], { type: r.type }) : r; }
  // File của một ảnh/video, chắc chắn đọc được; bản đang cầm hỏng thì lấy lại từ chỗ cất
  async blob(id) {
    let b = this.files.get(id); if (await readable(b)) return b;
    b = await this.stored(id); if (await readable(b)) { this.files.set(id, b); return b; }
    throw new Error('Không đọc được file ảnh, video đã cất');
  }
  // Bỏ hẳn một ảnh do người dùng bấm
  forget(id) { this.files.delete(id); this.pics.delete(id); this.thumbs.delete(id); this.els.get(id)?.pause(); this.els.delete(id); return store('readwrite', s => s.delete(id)).catch(e => console.warn(e)); }

  // Nạp lại khi mở trang; trả về false nếu file không còn
  async load(m) {
    if (this.pics.has(m.id)) return true;
    try {
      await this.decode(m);
      // Bản cất theo cách cũ (chính File): đọc đủ thì cất lại theo cách mới. Ghi hỏng giữa chừng thì bản cũ vẫn còn nguyên
      const old = await store('readonly', s => s.get(m.id)); if (old instanceof Blob) await this.put(m.id, old).catch(e => console.warn(e));
      this.ease(m); return true;
    } catch (e) { console.warn(m.name, e); return false; }
  }
  async decode(m) {
    const blob = await this.blob(m.id); let c;
    if (m.type === 'image') { const r = await decodeImage(blob, PREVIEW); c = r.c; } else {
      const input = openVideo(blob);
      try {
        const v = await input.getPrimaryVideoTrack(), at = await v.getFirstTimestamp(), s = await new CanvasSink(v).getCanvas(Math.max(at, m.start + .1)) || await new CanvasSink(v).getCanvas(at);
        c = canvasOf(s.canvas, s.canvas.width, s.canvas.height, 960);
      } finally { input.dispose(); }
    }
    this.pics.set(m.id, c); this.thumbs.set(m.id, canvasOf(c, c.width, c.height, 160).toDataURL('image/jpeg', .8));
  }
  // Hình của một ảnh/video để vẽ ngay bây giờ
  frame(m) {
    const o = this.out?.frames.get(m.id); if (o) return { src: o, w: o.width, h: o.height };
    const v = this.els.get(m.id); if (v && !this.out && v.readyState >= 2 && v.videoWidth) return { src: v, w: v.videoWidth, h: v.videoHeight };
    const c = this.pics.get(m.id); return c ? { src: c, w: c.width, h: c.height } : null;
  }

  // ---------- Xem thử: các thẻ <video> chạy bám theo đồng hồ của phim ----------
  sync(want, redraw) {
    for (const [id, v] of this.els) if (!want.has(id)) v.pause();
    for (const [id, { time, run, sound, rate }] of want) {
      let v = this.els.get(id);
      if (!v) { if (!this.files.has(id)) continue; v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(this.files.get(id)); v.onseeked = v.onloadeddata = () => { if (v.paused) redraw(); }; this.els.set(id, v); }
      v.muted = !sound; v.preservesPitch = false; if (v.playbackRate !== rate) v.playbackRate = rate; // tiếng nhanh/chậm giống bản xuất
      if (run) { if (Math.abs(v.currentTime - time) > .3 * Math.max(1, rate) && !v.seeking) v.currentTime = time; if (v.paused) v.play().catch(() => {}); v.asked = null; }
      else { if (!v.paused) v.pause(); if (v.asked !== time && !v.seeking && Math.abs(v.currentTime - time) > .02) { v.asked = time; v.currentTime = time; } }
    }
  }

  // ---------- Xuất: từng khung hình lấy đúng thời điểm, ảnh ở độ nét đủ cho khung xuất ----------
  begin(tl, fps, edge) { this.out = { tl, fps, edge, frames: new Map(), clips: new Map(), low: new Set() }; }
  async step(t) {
    const o = this.out;
    for (const sh of o.tl.shows) {
      const on = t >= sh.t0 && t <= sh.t1;
      for (const it of sh.items) {
        const id = it.m.id;
        if (o.low.has(it.m)) continue; // file hỏng: frame() tự dùng bản xem thử
        if (!on) { if (t > sh.t1 && o.frames.has(id)) { o.frames.delete(id); await this.closeClip(id); } continue; }
        if (t < it.s) continue;
        try {
        if (it.m.type === 'image') { if (!o.frames.has(id)) { o.frames.set(id, (await decodeImage(await this.blob(id), o.edge)).c); this.ease(it.m); } continue; }
        if (!o.clips.has(id)) {
          const input = openVideo(await this.blob(id)), v = await input.getPrimaryVideoTrack(), first = await v.getFirstTimestamp(), k = Math.min(1, o.edge / Math.max(v.displayWidth, v.displayHeight)), times = [];
          for (let j = Math.floor(it.s * o.fps) - 1; j / o.fps <= sh.t1; j++) if (j / o.fps >= it.s) times.push(Math.max(first, footage(it, j / o.fps)));
          const sink = new CanvasSink(v, { width: Math.round(v.displayWidth * k), height: Math.round(v.displayHeight * k), fit: 'fill', poolSize: 2 });
          o.clips.set(id, { input, it: sink.canvasesAtTimestamps(times) });
        }
        const r = await o.clips.get(id).it.next();
        if (r.value) { let c = o.frames.get(id); const s = r.value.canvas; if (!c) { c = document.createElement('canvas'); c.width = s.width; c.height = s.height; o.frames.set(id, c); } c.getContext('2d').drawImage(s, 0, 0); }
        } catch (e) { console.warn(it.m.name, e); o.low.add(it.m); await this.closeClip(id); }
      }
    }
  }
  async closeClip(id) { const c = this.out?.clips.get(id); if (!c) return; this.out.clips.delete(id); await c.it.return?.().catch(() => {}); c.input.dispose(); }
  async end() { if (!this.out) return; for (const id of [...this.out.clips.keys()]) await this.closeClip(id); this.out = null; }

  // Tiếng gốc của một đoạn video, đặt vào dải tiếng chung
  async sound(it, ctx, to) {
    let input;
    try {
      input = openVideo(await this.blob(it.m.id));
      const a = await input.getPrimaryAudioTrack(); if (!a || !(await a.canDecode())) return;
      const g = ctx.createGain(), end = it.s + it.len, soft = Math.min(.3, it.len / 3); g.connect(to);
      g.gain.setValueAtTime(0, it.s); g.gain.linearRampToValueAtTime(1, it.s + soft); g.gain.setValueAtTime(1, end - soft); g.gain.linearRampToValueAtTime(0, end);
      // Ghép các mẩu tiếng thành một dải liền rồi mới đổi tốc độ, để không lách tách ở chỗ nối
      const { start, len, rate = 1 } = it.m; let all = null;
      for await (const { buffer, timestamp } of new AudioBufferSink(a).buffers(start, start + len)) {
        const sr = buffer.sampleRate; all ||= ctx.createBuffer(buffer.numberOfChannels, Math.ceil(len * sr), sr);
        const at = Math.round((timestamp - start) * sr), from = Math.max(0, -at), to = Math.min(buffer.length, all.length - at);
        if (to > from) for (let ch = 0; ch < all.numberOfChannels; ch++) all.copyToChannel(buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)).subarray(from, to), ch, Math.max(0, at));
      }
      if (all) { const n = ctx.createBufferSource(); n.buffer = all; n.playbackRate.value = rate; n.connect(g); n.start(it.s); }
    } catch (e) { console.warn(it.m.name, e); this.out?.low.add(it.m); } finally { input?.dispose(); }
  }
}
