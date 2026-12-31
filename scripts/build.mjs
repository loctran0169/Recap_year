// Dựng bản tĩnh vào dist/ để đưa lên Netlify: public/ + đúng những file thư viện mà trang dùng.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..'), out = path.join(root, 'dist');
const copy = f => fs.cpSync(path.join(root, 'node_modules', f), path.join(out, 'vendor', f), { recursive: true });
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true, filter: f => !/\.DS_Store$|models\.html$/.test(f) });
for (const f of ['maplibre-gl.css', 'maplibre-gl.mjs', 'maplibre-gl-shared.mjs', 'maplibre-gl-worker.mjs']) copy('maplibre-gl/dist/' + f);
for (const f of ['three.module.js', 'three.core.js']) copy('three/build/' + f);
copy('three/examples/jsm/geometries/RoundedBoxGeometry.js');
copy('mediabunny/dist/bundles/mediabunny.min.mjs');
copy('flag-icons/flags/4x3');
for (const w of [400, 500, 600, 700, 800]) copy(`@fontsource/be-vietnam-pro/${w}.css`);
copy('@fontsource/be-vietnam-pro/files');
for (const p of ['maplibre-gl', 'three', 'mediabunny', 'flag-icons', '@fontsource/be-vietnam-pro']) for (const n of ['LICENSE', 'LICENSE.txt', 'LICENSE.md']) if (fs.existsSync(path.join(root, 'node_modules', p, n))) copy(`${p}/${n}`);
console.log('Xong: dist/');
