// Mô hình 3D dựng bằng khối cơ bản, không dùng file tải về. Quy ước: +X là phía trước, +Y là lên, +Z là bên phải; dài khoảng 1.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const mats = new Map();
const mat = (c, glow = 0) => { const k = c + glow; if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide, emissive: c, emissiveIntensity: glow })); return mats.get(k); };
const WHITE = '#fbfcff', GLASS = '#22334a', DARK = '#23262d', GREY = '#aeb6c2', SKIN = '#f0b98d';

const put = (g, geo, color, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], s = 1) => {
  const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); if (Array.isArray(s)) m.scale.set(...s); else m.scale.setScalar(s);
  g.add(m); return m;
};
const box = (w, h, d, r = Math.min(w, h, d) * .3) => new RoundedBoxGeometry(w, h, d, 4, r);
const cyl = (r1, r2, h, n = 24) => new THREE.CylinderGeometry(r1, r2, h, n);
const ball = r => new THREE.SphereGeometry(r, 24, 16);
// Thanh nối hai điểm
const rod = (g, a, b, r, color) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = put(g, cyl(r, r, d.length(), 10), color);
  m.position.copy(A).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
};
// Tấm phẳng dày t: 'xz' nằm ngang (cánh), 'xy' dựng đứng (đuôi)
const plate = (pts, t, plane, bevel = t * .35) => {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth: t, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  geo.translate(0, 0, -t / 2); if (plane === 'xz') geo.rotateX(Math.PI / 2); return geo;
};
const wheel = (g, x, y, z, r, w, rim = GREY) => { put(g, cyl(r, r, w), DARK, [x, y, z], [Math.PI / 2, 0, 0]); put(g, cyl(r * .55, r * .55, w * 1.08), rim, [x, y, z], [Math.PI / 2, 0, 0]); };

function plane() {
  const g = new THREE.Group(), blue = '#2f7df6';
  const prof = [[.5, .001], [.495, .014], [.475, .03], [.44, .044], [.39, .053], [.32, .057], [-.2, .057], [-.3, .05], [-.4, .033], [-.48, .015], [-.5, .001]].map(([x, r]) => new THREE.Vector2(r, x));
  put(g, new THREE.LatheGeometry(prof, 36), WHITE, [0, 0, 0], [0, 0, -Math.PI / 2]);
  for (const s of [1, -1]) {
    put(g, plate([[.15, s * .03], [-.09, s * .48], [-.15, s * .48], [-.07, s * .03]], .014, 'xz'), '#e9eef6', [0, -.022, 0], [s * -.07, 0, 0]);
    put(g, plate([[-.09, 0], [-.155, .055], [-.175, .055], [-.15, 0]], .008, 'xy'), blue, [0, .012, s * .482]);
    put(g, plate([[-.36, s * .01], [-.445, s * .175], [-.485, s * .175], [-.455, s * .01]], .011, 'xz'), '#e9eef6', [0, .018, 0]);
    put(g, cyl(.029, .023, .12), GREY, [.075, -.055, s * .165], [0, 0, -Math.PI / 2]);
    put(g, cyl(.03, .03, .022), blue, [.128, -.055, s * .165], [0, 0, -Math.PI / 2]);
    for (let i = 0; i < 15; i++) put(g, box(.012, .014, .006, .002), GLASS, [.33 - i * .037, .02, s * .0535]);
    put(g, box(.035, .017, .02, .005), GLASS, [.435, .027, s * .022], [0, s * .5, -.35]);
  }
  put(g, plate([[-.32, .035], [-.45, .2], [-.505, .2], [-.465, .02]], .014, 'xy'), blue);
  return g;
}

function rider(g, { x, y, shirt, lean = 0, helmet, hands, feet, r = 1 }) {
  const p = new THREE.Group(); p.position.set(x, y, 0); g.add(p);
  const sh = [Math.sin(lean) * .24 * r, Math.cos(lean) * .24 * r];
  put(p, new THREE.CapsuleGeometry(.075 * r, .15 * r, 6, 16), shirt, [sh[0] * .5, sh[1] * .5 + .01, 0], [0, 0, -lean], [1, 1, 1.15]);
  put(p, ball(.072 * r), SKIN, [sh[0] * 1.25, sh[1] + .115 * r, 0]);
  if (helmet) { put(p, new THREE.SphereGeometry(.092 * r, 24, 14, 0, Math.PI * 2, 0, Math.PI * .56), helmet, [sh[0] * 1.2, sh[1] + .125 * r, 0]); put(p, box(.05, .014, .13 * r), DARK, [sh[0] * 1.2 + .085 * r, sh[1] + .125 * r, 0]); }
  for (const s of [1, -1]) {
    if (hands) rod(p, [sh[0] * .95, sh[1] * .88, s * .08 * r], [hands[0] - x, hands[1] - y, s * hands[2]], .024 * r, shirt);
    if (feet) { const k = feet.knee; rod(p, [0, 0, s * .05], [k[0] - x, k[1] - y, s * .08], .035 * r, '#2d4263'); rod(p, [k[0] - x, k[1] - y, s * .08], [feet.at[0] - x, feet.at[1] - y, s * .075], .03 * r, '#2d4263'); put(p, box(.08, .035, .045), WHITE, [feet.at[0] - x + .02, feet.at[1] - y, s * .075]); }
  }
  return p;
}

function motorbike() {
  const g = new THREE.Group(), red = '#ef3e42', cream = '#fff4e2';
  wheel(g, .34, .115, 0, .115, .062); wheel(g, -.32, .115, 0, .115, .07);
  put(g, box(.44, .2, .19, .085), red, [-.24, .26, 0]); put(g, box(.34, .05, .17, .02), cream, [.05, .165, 0]);
  put(g, box(.05, .36, .25, .024), red, [.235, .32, 0], [0, 0, .24]); put(g, box(.17, .035, .09, .017), red, [.35, .245, 0], [0, 0, -.2]);
  rod(g, [.34, .12, .05], [.2, .52, .02], .014, GREY); rod(g, [.34, .12, -.05], [.2, .52, -.02], .014, GREY);
  put(g, box(.1, .1, .13, .04), red, [.21, .52, 0]); put(g, ball(.042), mat('#fff3b0', .8), [.258, .525, 0]);
  rod(g, [.175, .56, -.17], [.175, .56, .17], .013, DARK);
  for (const s of [1, -1]) { put(g, cyl(.02, .02, .06, 12), DARK, [.165, .56, s * .16], [Math.PI / 2, 0, 0]); rod(g, [.18, .56, s * .11], [.16, .66, s * .15], .006, GREY); put(g, ball(.03), GREY, [.16, .67, s * .155], [0, 0, 0], [.4, .8, 1]); }
  put(g, box(.36, .06, .16, .03), DARK, [-.2, .385, 0]); put(g, box(.17, .16, .2, .035), cream, [-.45, .5, 0]); put(g, box(.03, .035, .12, .01), mat('#ff5a4f', .5), [-.462, .3, 0]);
  rider(g, { x: -.13, y: .44, shirt: '#ffb52e', lean: .12, helmet: '#2f7df6', hands: [.165, .57, .15], feet: { knee: [.1, .4], at: [.1, .2] }, r: 1.1 });
  return g;
}

function car() {
  const g = new THREE.Group(), y = '#ffc22e';
  for (const x of [.29, -.29]) for (const s of [1, -1]) wheel(g, x, .1, s * .19, .1, .07);
  put(g, box(.98, .17, .44, .07), y, [0, .19, 0]); put(g, box(.56, .19, .39, .075), GLASS, [-.05, .34, 0]); put(g, box(.46, .05, .37, .022), y, [-.05, .435, 0]);
  for (const s of [1, -1]) { for (const x of [.13, -.06, -.27]) put(g, box(.035, .19, .02, .006), y, [x, .35, s * .192], [0, 0, x > 0 ? .35 : x < -.2 ? -.25 : 0]); put(g, box(.03, .055, .1, .012), mat('#fff6c8', .8), [.48, .22, s * .145]); put(g, box(.03, .045, .09, .012), mat('#ff4a43', .5), [-.482, .22, s * .15]); }
  put(g, box(.03, .05, .4, .012), DARK, [.485, .13, 0]); put(g, box(.03, .05, .4, .012), DARK, [-.485, .13, 0]);
  put(g, box(.2, .09, .15, .02), '#c4683f', [-.13, .505, .07]); put(g, box(.17, .12, .12, .02), '#3aa6a0', [-.12, .52, -.09]);
  return g;
}

function bus() {
  const g = new THREE.Group(), c = '#22b07d';
  for (const x of [.3, -.28]) for (const s of [1, -1]) wheel(g, x, .08, s * .125, .08, .05);
  put(g, box(1, .33, .29, .045), WHITE, [0, .245, 0]); put(g, box(1.008, .1, .298, .03), c, [0, .14, 0]);
  for (const s of [1, -1]) for (let i = 0; i < 6; i++) put(g, box(.115, .12, .012, .005), GLASS, [.33 - i * .145, .305, s * .143]);
  put(g, box(.02, .17, .25, .008), GLASS, [.495, .3, 0]); put(g, box(.02, .1, .22, .008), GLASS, [-.495, .33, 0]);
  for (const s of [1, -1]) put(g, box(.02, .04, .05, .008), mat('#fff6c8', .8), [.5, .14, s * .1]);
  put(g, box(.28, .035, .18, .015), GREY, [-.15, .425, 0]); put(g, box(.6, .006, .1, .002), c, [.05, .412, 0]);
  return g;
}

function train() {
  const g = new THREE.Group(), c = '#e5484d';
  const nose = [[.5, .02], [.5, .06], [.44, .15], [.34, .195], [.17, .2], [.17, .02]];
  const ng = plate(nose, .145, 'xy', .01); put(g, ng, WHITE); put(g, plate([[.503, .025], [.503, .06], [.488, .083], [.17, .083], [.17, .025]], .155, 'xy', .01), c);
  put(g, plate([[.455, .135], [.375, .186], [.33, .19], [.33, .135]], .15, 'xy', .01), GLASS);
  for (const x of [0, -.335]) {
    put(g, box(.31, .185, .165, .035), WHITE, [x, .11, 0]); put(g, box(.314, .058, .172, .015), c, [x, .055, 0]); put(g, box(.22, .015, .09, .006), GREY, [x, .206, 0]);
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) put(g, box(.05, .05, .008, .003), GLASS, [x + .1 - i * .067, .135, s * .082]);
  }
  for (const x of [.16, -.17]) put(g, box(.04, .13, .12, .01), DARK, [x, .1, 0]);
  for (let x = -.45; x < .46; x += .11) for (const s of [1, -1]) put(g, cyl(.024, .024, .02, 14), DARK, [x, .015, s * .06], [Math.PI / 2, 0, 0]);
  for (const s of [1, -1]) put(g, ball(.014), mat('#fff6c8', .9), [.5, .055, s * .05]);
  return g;
}

function ship() {
  const g = new THREE.Group(), navy = '#1f4e8c';
  const hull = (k, h, y, c) => { const geo = new THREE.ExtrudeGeometry(new THREE.Shape([[.5, 0], [.38, .085], [.22, .135], [-.42, .135], [-.47, .1], [-.47, -.1], [-.42, -.135], [.22, -.135], [.38, -.085]].map(([x, z]) => new THREE.Vector2(x * k, z * k))), { depth: h, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); put(g, geo, c, [0, y, 0]); };
  hull(.9, .05, 0, '#d9483b'); hull(.95, .06, .05, navy); hull(1, .05, .11, WHITE); hull(.93, .012, .155, '#c99a66');
  put(g, box(.52, .1, .19, .03), WHITE, [-.09, .215, 0]); put(g, box(.36, .09, .16, .03), WHITE, [-.1, .305, 0]); put(g, box(.13, .06, .15, .02), GLASS, [.03, .312, 0]);
  for (const s of [1, -1]) for (let i = 0; i < 7; i++) put(g, box(.035, .035, .008, .003), GLASS, [.12 - i * .065, .222, s * .094]);
  put(g, cyl(.04, .046, .13), '#ff8a3c', [-.17, .405, 0], [0, 0, .12]); put(g, cyl(.042, .042, .025), DARK, [-.178, .465, 0], [0, 0, .12]); rod(g, [.0, .34, 0], [.0, .5, 0], .007, GREY);
  return g;
}

function bicycle() {
  const g = new THREE.Group(), c = '#22b8a6';
  for (const x of [.3, -.3]) { put(g, new THREE.TorusGeometry(.17, .02, 12, 36), DARK, [x, .19, 0]); put(g, cyl(.02, .02, .06, 12), GREY, [x, .19, 0], [Math.PI / 2, 0, 0]); for (let i = 0; i < 5; i++) { const a = i * Math.PI / 5; rod(g, [x + Math.cos(a) * .16, .19 + Math.sin(a) * .16, 0], [x - Math.cos(a) * .16, .19 - Math.sin(a) * .16, 0], .004, GREY); } }
  const bb = [-.03, .17, 0], seat = [-.11, .44, 0], head = [.2, .44, 0];
  for (const [a, b] of [[bb, seat], [seat, head], [bb, head], [[-.3, .19, 0], bb], [[-.3, .19, 0], seat], [[.3, .19, 0], [.18, .52, 0]]]) rod(g, a, b, .018, c);
  put(g, box(.15, .035, .09), DARK, [-.12, .48, 0]); rod(g, [.18, .53, -.13], [.18, .53, .13], .013, DARK); put(g, cyl(.04, .04, .03), GREY, bb, [Math.PI / 2, 0, 0]);
  rider(g, { x: -.11, y: .52, shirt: '#ff6f91', lean: .45, helmet: WHITE, hands: [.17, .54, .12], feet: { knee: [.07, .43], at: [-.01, .14] }, r: 1.1 });
  return g;
}

function walk() {
  const g = new THREE.Group(); g.userData.legs = [];
  put(g, new THREE.CapsuleGeometry(.12, .2, 8, 18), '#ffb52e', [0, .56, 0], [0, 0, -.06], [1, 1, 1.15]); put(g, ball(.125), SKIN, [.03, .86, 0]);
  put(g, new THREE.SphereGeometry(.135, 24, 14, 0, Math.PI * 2, 0, Math.PI * .5), '#2f7df6', [.02, .88, 0]); put(g, box(.15, .022, .2, .01), '#2f7df6', [.13, .885, 0], [0, 0, -.12]);
  put(g, box(.15, .3, .25, .06), '#e5484d', [-.17, .6, 0]); put(g, cyl(.045, .045, .28), '#3aa6a0', [-.17, .79, 0], [Math.PI / 2, 0, 0]);
  for (const s of [1, -1]) {
    const L = new THREE.Group(); L.position.set(0, .4, s * .07); put(L, new THREE.CapsuleGeometry(.05, .24, 6, 12), '#2d4263', [0, -.17, 0]); put(L, box(.15, .06, .09), WHITE, [.03, -.36, 0]); g.add(L); g.userData.legs.push([L, s]);
    const A = new THREE.Group(); A.position.set(0, .68, s * .16); put(A, new THREE.CapsuleGeometry(.038, .2, 6, 12), '#ffb52e', [0, -.12, 0]); put(A, ball(.042), SKIN, [0, -.27, 0]); g.add(A); g.userData.legs.push([A, -s]);
  }
  g.userData.step = u => { for (const [o, s] of g.userData.legs) o.rotation.z = s * Math.sin(u) * .55; };
  g.userData.step(1);
  return g;
}

export const BUILDERS = { plane, motorbike, car, bus, train, ship, bicycle, walk };
