// Dựng lại public/data/countries.json từ Natural Earth 10m (bản biên giới theo góc nhìn Việt Nam).
// Dùng: node scripts/build-countries.mjs <file geojson gốc> <file đã rút gọn bằng mapshaper>
// Rút gọn: npx mapshaper goc.geojson -each 'iso=...,name=NAME' -filter-fields iso,name -dissolve iso copy-fields=name \
//          -simplify 22% keep-shapes -clean -o precision=0.001 countries.json
// Bước rút gọn làm rơi các đảo rất nhỏ, nên các đảo ở Biển Đông của Việt Nam được chép lại từ file gốc.
import fs from 'node:fs';
const [rawPath, simplePath] = process.argv.slice(2);
const polys = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const raw = JSON.parse(fs.readFileSync(rawPath)), out = JSON.parse(fs.readFileSync(simplePath));
const src = raw.features.find(f => f.properties.ISO_A2 === 'VN' || f.properties.NAME === 'Vietnam');
const isles = polys(src.geometry).filter(([r]) => r[0][0] > 110.5 && r[0][0] < 118 && r[0][1] > 6 && r[0][1] < 18);
const vn = out.features.find(f => f.properties.iso === 'VN');
const r4 = isles.map(p => p.map(r => r.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)])));
vn.geometry = { type: 'MultiPolygon', coordinates: [...polys(vn.geometry), ...r4] };
fs.writeFileSync(new URL('../public/data/countries.json', import.meta.url), JSON.stringify(out));
console.log(`${out.features.length} vùng, thêm lại ${isles.length} đảo của Việt Nam`);
