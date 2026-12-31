// Xuất video: vẽ từng khung hình, chờ bản đồ tải đủ, nén H.264 ngay trong trình duyệt (WebCodecs) rồi đóng gói MP4.
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeVideo, canEncodeAudio } from 'mediabunny';
import { FRAMES } from './scene.js';

export async function exportVideo({ scene, tl, quality, fps, music, onProgress, signal }) {
  const [lw, lh] = FRAMES[scene.trip.settings.aspect], ratio = quality / Math.min(lw, lh), W = Math.round(lw * ratio / 2) * 2, H = Math.round(lh * ratio / 2) * 2;
  const bitrate = Math.round(W * H * fps * (fps > 30 ? .11 : .2));
  if (!('VideoEncoder' in window) || !(await canEncodeVideo('avc', { width: W, height: H, bitrate }))) throw new Error(`Trình duyệt này không nén được video ${W}×${H}. Mở trang bằng Google Chrome, hoặc chọn chất lượng thấp hơn.`);
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { alpha: false });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  let audio = null;
  if (music) {
    if (!(await canEncodeAudio('aac'))) throw new Error('Trình duyệt này không nén được nhạc AAC. Bỏ nhạc rồi xuất lại, hoặc dùng Google Chrome.');
    audio = new AudioBufferSource({ codec: 'aac', bitrate: 192000 }); output.addAudioTrack(audio);
  }
  const frames = Math.round(tl.duration * fps), began = performance.now(); let late = 0;
  try {
    scene.setFrame(scene.trip.settings.aspect, ratio);
    await scene.flagsReady();
    await output.start();
    if (audio) { await audio.add(await fitMusic(music, tl.duration)); audio.close(); }
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Đã huỷ', 'AbortError');
      if (!(await scene.renderSettled(i / fps, signal))) late++;
      scene.compose(ctx, W, H);
      await video.add(i / fps, 1 / fps);
      const spent = (performance.now() - began) / 1000;
      onProgress((i + 1) / frames, i > 20 ? spent / (i + 1) * (frames - i - 1) : null);
    }
    video.close();
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), W, H, late, seconds: (performance.now() - began) / 1000 };
  } catch (e) { if (output.state !== 'finalized') await output.cancel().catch(() => {}); throw e; }
}
// Cắt nhạc vừa độ dài phim (ngắn quá thì lặp lại), nhỏ dần ở cuối
async function fitMusic(buffer, seconds) {
  const rate = 48000, off = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), src = off.createBufferSource(), g = off.createGain();
  src.buffer = buffer; src.loop = true; g.gain.setValueAtTime(1, 0); g.gain.setValueAtTime(1, Math.max(0, seconds - 2.2)); g.gain.linearRampToValueAtTime(0, seconds);
  src.connect(g).connect(off.destination); src.start(); return off.startRendering();
}
