// Tìm địa điểm (Photon, Nominatim) và đường đi thật (OSRM). Đều là dịch vụ công cộng của cộng đồng OpenStreetMap, không cần khoá.
import { contains, kmBetween, polygonsOf } from './geo.js';
const get = async (url, signal) => { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(`Máy chủ trả lỗi ${r.status}`); return r.json(); };
const RANK = { country: 0, city: 0, state: 1, county: 1, district: 2, locality: 3, other: 3, street: 6, house: 5 };

const photon = (q, lang, signal) => get(`https://photon.komoot.io/api/?limit=10&lang=${lang}&q=${encodeURIComponent(q)}`, signal);
export async function search(q, signal) {
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return [{ name: `${m[1]}, ${m[2]}`, where: 'Toạ độ', lnglat: [+m[2], +m[1]], cc: null }];
  // Tên ở Việt Nam lấy bản có dấu, nước khác lấy tên tiếng Anh
  const [vi, en] = await Promise.all([photon(q, 'default', signal), photon(q, 'en', signal)]);
  const id = f => f.properties.osm_type + f.properties.osm_id, local = new Map(vi.features.map(f => [id(f), f]));
  const out = [];
  for (const f of en.features) {
    const p = f.properties; if (!p.name || p.osm_value === 'historic' || p.osm_key === 'highway') continue;
    const L = p.countrycode === 'VN' ? local.get(id(f))?.properties || p : p;
    const it = { name: L.name, where: [...new Set([p.city, p.state, p.country])].filter(x => x && x !== L.name).join(', '), cc: p.countrycode || null, lnglat: f.geometry.coordinates, rank: RANK[p.type] ?? 4 };
    if (!out.some(o => o.name === it.name && kmBetween(o.lnglat, it.lnglat) < 25)) out.push(it);
  }
  return out.map((o, i) => [o, o.rank * 1.5 + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]).slice(0, 7);
}
// Nominatim hiểu tên tiếng Việt của địa danh nước ngoài (Thượng Hải, Băng Cốc…). Chỉ gọi khi bấm Enter vì họ không cho gọi theo từng phím.
export async function searchVi(q, signal) {
  const r = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=vi&q=${encodeURIComponent(q)}`, signal);
  return r.map(x => ({ name: x.name || x.display_name.split(',')[0], where: x.display_name.split(',').slice(1).slice(-2).join(',').trim(), cc: x.address?.country_code?.toUpperCase() || null, lnglat: [+x.lon, +x.lat] }));
}
export async function nameAt([lng, lat]) {
  const ask = async lang => (await get(`https://photon.komoot.io/reverse?lang=${lang}&lon=${lng}&lat=${lat}&radius=30&layer=city&layer=district&layer=county`)).features[0]?.properties;
  try {
    let p = await ask('en');
    if (p?.countrycode === 'VN') p = await ask('default') || p;
    return p ? { name: p.name || p.city || p.county || null, cc: p.countrycode || null } : { name: null, cc: null };
  } catch { return { name: null, cc: null }; }
}
// Đường biên đã rút gọn nên điểm sát biển có thể lọt ra ngoài: khi đó lấy nước có bờ gần nhất trong 30 km
export function countryAt(countries, lnglat) {
  const real = countries.features.filter(f => /^[A-Z]{2}$/.test(f.properties.iso)), hit = real.find(f => contains(f.geometry, lnglat));
  if (hit) return hit.properties.iso;
  let best = 30, iso = null;
  for (const f of real) for (const p of polygonsOf(f.geometry)) for (const q of p[0]) if (Math.abs(q[1] - lnglat[1]) < .3) { const d = kmBetween(q, lnglat); if (d < best) { best = d; iso = f.properties.iso; } }
  return iso;
}

const SERVERS = { bicycle: 'https://routing.openstreetmap.de/routed-bike', walk: 'https://routing.openstreetmap.de/routed-foot' };
export async function roadRoute(mode, a, b) {
  const near = kmBetween(a, b) < 90, r5 = p => p.map(x => +x.toFixed(5)).join(',');
  const d = await get(`${SERVERS[mode] || 'https://router.project-osrm.org'}/route/v1/driving/${r5(a)};${r5(b)}?geometries=geojson&overview=${near ? 'full' : 'simplified'}`, AbortSignal.timeout(15000));
  if (d.code !== 'Ok') throw new Error('Không có đường bộ');
  // Đích hoặc điểm đi nằm xa đường (qua biển…) thì coi như không có đường bộ
  if (d.waypoints.some(w => w.distance > 25000)) throw new Error('Không có đường bộ');
  return { km: d.routes[0].distance / 1000, coords: d.routes[0].geometry.coordinates.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) };
}
