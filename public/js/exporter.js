// Xuất video: vẽ từng khung hình, chờ bản đồ tải đủ, nén H.264 ngay trong trình duyệt (WebCodecs) rồi đóng gói MP4.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeVideo, canEncodeAudio } from 'mediabunny';
import { FRAMES } from './scene.js';

export async function exportVideo({ scene, tl, media, quality, fps, music, onProgress, signal }) {
  const [lw, lh] = FRAMES[scene.trip.settings.aspect], ratio = quality / Math.min(lw, lh), W = Math.round(lw * ratio / 2) * 2, H = Math.round(lh * ratio / 2) * 2;
  const bitrate = Math.round(W * H * fps * (fps > 30 ? .11 : .2));
  if (!('VideoEncoder' in window) || !(await canEncodeVideo('avc', { width: W, height: H, bitrate }))) throw new Error(`Trình duyệt này không nén được video ${W}×${H}. Mở trang bằng Google Chrome, hoặc chọn chất lượng thấp hơn.`);
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { alpha: false });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  let audio = null;
  const voices = tl.shows.flatMap(s => s.items).filter(it => it.m.sound);
  if (music || voices.length) {
    if (!(await canEncodeAudio('aac'))) throw new Error('Trình duyệt này không nén được tiếng AAC. Bỏ nhạc và tắt tiếng các video rồi xuất lại, hoặc dùng Google Chrome.');
    audio = new AudioBufferSource({ codec: 'aac', bitrate: 192000 }); output.addAudioTrack(audio);
  }
  const frames = Math.round(tl.duration * fps), began = performance.now(); let late = 0;
  try {
    scene.setFrame(scene.trip.settings.aspect, ratio);
    await scene.flagsReady();
    media.begin(tl, fps, Math.max(W, H) * 1.1);
    await output.start();
    if (audio) { await audio.add(await mixAudio(music, voices, media, tl.duration)); audio.close(); }
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Đã huỷ', 'AbortError');
      await media.step(i / fps);
      if (!(await scene.renderSettled(i / fps, signal))) late++;
      scene.compose(ctx, W, H);
      await video.add(i / fps, 1 / fps);
      const spent = (performance.now() - began) / 1000;
      onProgress((i + 1) / frames, i > 20 ? spent / (i + 1) * (frames - i - 1) : null);
    }
    video.close();
    await output.finalize();
    return { low: [...media.out.low].map(m => m.name), blob: new Blob([output.target.buffer], { type: 'video/mp4' }), W, H, late, seconds: (performance.now() - began) / 1000 };
  } catch (e) { if (output.state !== 'finalized') await output.cancel().catch(() => {}); throw e; }
  finally { await media.end(); }
}
export const DUCK = .25; // nhạc nhỏ lại còn chừng này khi video có tiếng đang chạy
// Trộn nhạc nền (cắt vừa độ dài phim, ngắn quá thì lặp lại, nhỏ dần ở cuối) với tiếng gốc của các video
async function mixAudio(music, voices, media, seconds) {
  const rate = 48000, off = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  if (music) {
    const src = off.createBufferSource(), duck = off.createGain(), fade = off.createGain();
    src.buffer = music; src.loop = true;
    const quiet = []; // các khoảng nhạc phải nhỏ lại, khoảng sát nhau thì gộp
    for (const it of voices) { const a = Math.max(0, it.s - .3), b = it.s + it.len, l = quiet.at(-1); if (l && a - l[1] < .5) l[1] = Math.max(l[1], b); else quiet.push([a, b]); }
    duck.gain.setValueAtTime(1, 0);
    for (const [a, b] of quiet) { duck.gain.setValueAtTime(1, a); duck.gain.linearRampToValueAtTime(DUCK, a + .3); duck.gain.setValueAtTime(DUCK, b - .1); duck.gain.linearRampToValueAtTime(1, b + .2); }
    fade.gain.setValueAtTime(1, 0); fade.gain.setValueAtTime(1, Math.max(0, seconds - 2.2)); fade.gain.linearRampToValueAtTime(0, seconds);
    src.connect(duck).connect(fade).connect(off.destination); src.start();
  }
  for (const it of voices) await media.sound(it, off, off.destination);
  return off.startRendering();
}
