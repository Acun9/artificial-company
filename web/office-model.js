import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  agentDoor,
  chargingDock,
  employeeDesks,
  lounge,
  ownerDesk,
  room,
  sharedAgentDesk,
  sharedTable,
  sharedTableSeats,
  waterDispenser,
  workstation,
} from './office-layout.mjs';

const { width: W, depth: D, height: H, margin: rimMargin } = room;
const { PI, cos, sin } = Math,
  tau = 2 * PI;
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const ink = '#23383e',
  ivory = '#ffefcf',
  porcelain = '#ece4d0',
  gold = '#d29c53',
  ash = '#97a4a4';
const palette = {
  wall: '#f3debd',
  edge: '#3a4248',
  wood: '#bc8753',
  brown: '#824f36',
  light: '#e5ad75',
  metal: '#374649',
  agent: '#86b2a5',
  desk: '#d9aa70',
  seat: '#45746b',
  seat2: '#6f9b89',
  floor: ['#b3947d', '#bb9b82', '#b99981', '#b7987e', '#b9977f'],
  plants: ['#1c644a', '#4a773b', '#7eaa4b', '#348260', '#9abe63'],
};
const seating = {
  classic: { sofa: '#417666', cush: '#69967a', rug: '#d8ba84' },
  garden: { sofa: '#577b5d', cush: '#a2b888', rug: '#c9c7a4' },
  evening: { sofa: '#665874', cush: '#a590ad', rug: '#918aa4' },
};

function group(p, x = 0, y = 0, z = 0, r = 0) {
  const g = new THREE.Group();
  p.add(g);
  g.position.set(x, y, z);
  g.rotation.y = r;
  return g;
}
function lit(c) {
  return new THREE.MeshBasicMaterial({ color: c });
}
function texture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Share shapes and finishes within one render, then release them with the scene.
function shapes() {
  const mat = new Map(),
    geo = new Map();
  function color(c) {
    if (typeof c !== 'string') return c;
    if (!mat.has(c)) mat.set(c, new THREE.MeshLambertMaterial({ color: c }));
    return mat.get(c);
  }
  function getGeo(key, f) {
    if (!geo.has(key)) geo.set(key, f());
    return geo.get(key);
  }
  function mesh(p, x, y, z, g, c, cast = true) {
    const obj = new THREE.Mesh(g, color(c));
    p.add(obj);
    obj.position.set(x, y, z);
    obj.castShadow = cast;
    obj.receiveShadow = true;
    return obj;
  }
  function box(p, x, y, z, w, h, d, c, r = 0, cast = true) {
    const g = getGeo([w, h, d, r].join('/'), () =>
      r
        ? new RoundedBoxGeometry(w, h, d, r < 0.022 ? 1 : 2, Math.min(w / 2, h / 2, d / 2, r))
        : new THREE.BoxGeometry(w, h, d),
    );
    return mesh(p, x, y, z, g, c, cast);
  }
  function ell(p, x, y, z, w, h, d, c, cast = true) {
    const m = mesh(
      p,
      x,
      y,
      z,
      getGeo('orb', () => new THREE.SphereGeometry(1, 16, 12)),
      c,
      cast,
    );
    m.scale.set(w, h, d);
    return m;
  }
  function cyl(p, x, y, z, r, h, c, rb = r, s = 24, cast = true) {
    const g = getGeo(['cy', r, h, rb, s].join('/'), () => new THREE.CylinderGeometry(r, rb, h, s));
    return mesh(p, x, y, z, g, c, cast);
  }
  function line(p, a, b, r, c, cast = true) {
    const A = v(...a),
      B = v(...b),
      m = A.clone().lerp(B, 0.5),
      length = A.distanceTo(B);
    const obj = cyl(p, m.x, m.y, m.z, r, length, c, r, 9, cast);
    obj.quaternion.setFromUnitVectors(v(0, 1, 0), B.sub(A).normalize());
    return obj;
  }
  function plane(p, x, y, z, w, h, t, orientation = 0, glow = false) {
    const material = glow ? new THREE.MeshBasicMaterial({ map: t }) : new THREE.MeshLambertMaterial({ map: t });
    const m = mesh(p, x, y, z, new THREE.PlaneGeometry(w, h), material, false);
    if (orientation === -1) m.rotation.x = -PI / 2;
    else m.rotation.y = orientation;
    return m;
  }
  function contact(p, x, z, w, d, opacity = 0.32, y = 0.009) {
    let key = 'shad' + opacity;
    if (!mat.has(key)) {
      const t = texture(128, 128, (k) => {
        const g = k.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(53,34,18,1)');
        g.addColorStop(0.51, 'rgba(53,34,18,.6)');
        g.addColorStop(0.84, 'rgba(53,34,18,.09)');
        g.addColorStop(1, 'rgba(53,34,18,0)');
        k.fillStyle = g;
        k.fillRect(0, 0, 128, 128);
      });
      mat.set(key, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity, depthWrite: false }));
    }
    const m = mesh(
      p,
      x,
      y,
      z,
      getGeo('pl', () => new THREE.PlaneGeometry(1, 1)),
      mat.get(key),
      false,
    );
    m.rotation.x = -PI / 2;
    m.scale.set(w, d, 1);
  }

  return { color, mesh, box, ell, cyl, line, plane, contact, getGeo };
}

export function makeStation() {
  const { box, contact } = shapes();
  const g = new THREE.Group();
  contact(g, 0, 0, 0.89, 0.88, 0.33, 0.009);
  box(g, 0, 0.071, 0, 0.555, 0.14, 0.503, palette.metal, 0.045);
  box(g, 0, 0.41, 0, 0.536, 0.693, 0.507, '#abc7bd', 0.061);
  box(g, 0, 0.7, 0.006, 0.456, 0.141, 0.433, palette.agent, 0.049);

  box(g, 0, 0.503, 0.205, 0.551, 0.232, 0.166, ink, 0.052);
  for (const dir of [-1, 1]) {
    box(g, dir * 0.268, 0.519, 0.265, 0.044, 0.075, 0.012, lit('#9bffe5'), 0.005).rotation.y = dir * 1.043;
    for (let j = 0; j < 3; j++)
      box(g, dir * 0.267, 0.184 + 0.056 * j, -0.055, 0.009, 0.023, 0.223, palette.metal, 0.005);
  }
  box(g, 0, 0.178, 0.255, 0.295, 0.037, 0.008, '#486b61', 0.006);
  box(g, -0.079, 0.178, 0.261, 0.118, 0.02, 0.007, lit('#afeebb'), 0.003);

  return g;
}

export function createOfficeModel(preset = 'classic', setupOffice = false) {
  const scene = new THREE.Scene();
  const P = { ...palette, ...(seating[preset] ?? seating.classic) };
  const { color, mesh, box, ell, cyl, line, plane, contact, getGeo } = shapes();
  let seed = 11209;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const floorExtension = 0.16;
  const leftWall = { x: -0.078, thickness: 0.157 };
  const leftPost = { x: -0.06, width: 0.206, zOffset: 0.046, depth: 0.152 };

  function fabric(p, x, z, w, d, c, edge) {
    box(p, x, 0.021, z, w, 0.032, d, edge, 0.015, false);
    box(p, x, 0.037, z, w - 0.14, 0.016, d - 0.14, c, 0.008, false);
    for (const a of [-1, 1]) {
      box(p, x, 0.046, z + a * (d / 2 - 0.14), w - 0.28, 0.003, 0.016, edge, 0, false);
      box(p, x + a * (w / 2 - 0.14), 0.046, z, 0.017, 0.003, d - 0.27, edge, 0, false);
    }
  }
  function leaves(p, x, y, z, size, n = 17) {
    const g = group(p, x, y, z);
    g.scale.setScalar(size);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399 + rand() * 0.6,
        h = 0.45 + rand() * 0.62,
        spread = (1.41 - h) * (0.3 + rand() * 0.2),
        o = rand() * 0.085;
      const start = [cos(a) * o, 0, sin(a) * o],
        end = [cos(a) * spread, h, sin(a) * spread];
      const mid = v(...start).lerp(v(...end), 0.77);
      const c = P.plants[i % P.plants.length];
      line(g, start, mid.toArray(), 0.009, '#62773a', false);
      const leaf = ell(g, mid.x, mid.y, mid.z, 0.072 + rand() * 0.053, 0.27 + rand() * 0.07, 0.026, c);
      leaf.quaternion.setFromUnitVectors(
        v(0, 1, 0),
        v(cos(a) * spread * 2.3, h * 0.92, sin(a) * spread * 2.3).normalize(),
      );
      leaf.rotateY(PI / 2 - a + 0.38);
    }
  }

  function plant(p, x, y, z, size) {
    const g = group(p, x, y, z);
    g.scale.setScalar(size);
    contact(g, 0, 0, 0.91, 0.74, 0.3, 0.008);
    const surface = size < 0.7 ? ivory : P.light;
    cyl(g, 0, 0.185, 0, 0.224, 0.37, surface, 0.177, 22);
    cyl(g, 0, 0.354, 0, 0.233, 0.048, surface, 0.233, 22);
    cyl(g, 0, 0.38, 0, 0.201, 0.014, '#543e23');
    leaves(g, 0, 0.38, 0, 0.98);
  }
  function planter(p, x, z, w, d, s) {
    contact(p, x, z, w * 1.55, d * 1.6, 0.22);
    box(p, x, 0.205, z, w, 0.4, d, porcelain, 0.048);
    box(p, x, 0.408, z, w - 0.07, 0.043, d - 0.07, '#493524', 0.02);
    const length = Math.max(w, d);
    const n = Math.ceil(length / 0.23);
    for (let i = 0; i < n; i++) {
      const l = ((i - (n - 1) / 2) * (length - 0.24)) / n;
      leaves(
        p,
        x + (w > d ? l : rand() * 0.2 - 0.1),
        0.42,
        z + (w > d ? rand() * 0.2 - 0.1 : l),
        s * (0.64 + rand() * 0.48),
        11,
      );
    }
  }
  function mug(p, x, y, z, c = ivory) {
    cyl(p, x, y + 0.065, z, 0.071, 0.128, c, 0.064);
    cyl(p, x, y + 0.131, z, 0.059, 0.004, '#603e2a');
    const m = mesh(
      p,
      x + 0.071,
      y + 0.067,
      z,
      getGeo('handle', () => new THREE.TorusGeometry(0.036, 0.01, 8, 16)),
      c,
    );
    m.scale.y = 1.22;
  }
  function book(p, x, y, z, c, rot = 0, w = 0.25, d = 0.32) {
    const g = group(p, x, y, z, rot);
    box(g, 0, 0.021, 0, w, 0.039, d, c, 0.008);
    box(g, 0.006, 0.021, 0, w - 0.012, 0.025, d + 0.001, '#efe2bc', 0.002);
    box(g, 0.068, 0.042, 0, 0.011, 0.004, d + 0.002, '#a4805b');
  }
  function books(p, x, y, z, n = 7) {
    const cols = ['#51797a', '#c77a42', '#957559', '#d8bf90', '#914735', '#6d8963', '#40505c', '#c98a6c'];
    for (let i = 0; i < n; i++) {
      let h = 0.23 + rand() * 0.14;
      let a = x + 0.09 * i;
      box(p, a, y + h * 0.5, z, 0.082, h, 0.2, cols[i % 8], 0.006);
      box(p, a, y + h * 0.68, z + 0.1, 0.054, 0.017, 0.007, ivory, 0, false);
    }
  }
  function lamp(p, x, y, z, h = 1.72) {
    cyl(p, x, y + 0.035, z, 0.205, 0.049, P.brown);
    cyl(p, x, y + h * 0.45, z, 0.022, h * 0.89, gold);
    cyl(p, x, y + h - 0.13, z, 0.175, 0.34, lit('#ffe7ac'), 0.288, 32);
    cyl(p, x, y + h - 0.306, z, 0.284, 0.01, ivory);
  }

  function floor() {
    const map = texture(2900, 1800, (c, w, h) => {
      const rows = 10,
        height = h / rows;
      for (let j = 0; j < rows; j++) {
        let x = 0,
          y = j * height;
        while (x < w) {
          const len = w / 15;
          c.fillStyle = P.floor[Math.floor(rand() * P.floor.length)];
          c.fillRect(x - 1, y - 1, len + 2, height + 2);
          c.strokeStyle = 'rgba(105,71,56,.40)';
          c.lineWidth = 1.32;
          // Only the internal joints are visible, never an outline at the open edge.
          c.strokeRect(x, y, len + (x + len >= w - 0.01 ? 3 : 0), height + (j === rows - 1 ? 3 : 0));
          for (let j = 0; j < 130; j++) {
            c.fillStyle = j % 2 ? 'rgba(51,72,44,.1)' : 'rgba(255,255,255,.33)';
            c.fillRect(x + rand() * len, y + rand() * height, rand() * 4, rand() * 4);
          }
          x += len;
        }
      }
    });

    // A single slab with the existing parquet on its upper face. Keep its grain anchored.
    const w = W + 2 * rimMargin,
      d = D + 2 * rimMargin,
      h = 0.17;
    const slab = new THREE.BoxGeometry(w, h, d);
    const { position, uv } = slab.attributes;
    const upper = slab.groups[2];
    for (let i = upper.start; i < upper.start + upper.count; i++) {
      const n = slab.index.getX(i);
      uv.setXY(n, 0.5 + position.getX(n) / (W + 2 * floorExtension), 0.5 - position.getZ(n) / (D + 2 * floorExtension));
    }
    const ends = color('#a47452'),
      finish = new THREE.MeshLambertMaterial({ map });
    mesh(scene, W / 2, -h / 2, D / 2, slab, [ends, ends, finish, ends, ends, ends], false);
  }
  function city(x, w, h, bot) {
    const light = '#f5c692';
    const t = texture(768, 500, (k, a, b) => {
      const sky = k.createLinearGradient(0, 0, 0, b);
      sky.addColorStop(0, '#9caac9');
      sky.addColorStop(0.62, light);
      sky.addColorStop(1, '#fce8cc');
      k.fillStyle = sky;
      k.fillRect(0, 0, a, b);
      const cols = ['#cd9999', '#ba8385', '#856977'];
      for (let l = 0; l < 3; l++) {
        for (let x = -16; x < a;) {
          const w = 44 + rand() * 94,
            Y = b * (0.56 + l * 0.13 - rand() * 0.33);
          k.fillStyle = cols[l];
          k.fillRect(x, Y, w, b - Y);
          if (rand() > 0.5) k.fillRect(x + w * 0.18, Y - 18, w * 0.55, 19);
          k.fillStyle = 'rgba(68,74,74,.13)';
          k.fillRect(x + w * 0.67, Y, w * 0.33, b - Y);
          k.fillStyle = '#fff0b9';
          for (let y = Y + 16; y < b; y += 23)
            for (let l = x + 9; l < x + w - 7; l += 19) if (rand() > 0.39) k.fillRect(l, y, 9, 11);
          x += w + rand() * 22;
        }
      }
      for (const xx of [37, 143, 541]) {
        k.fillStyle = 'rgba(255,255,255,.2)';
        k.beginPath();
        k.moveTo(xx, 0);
        k.lineTo(xx + 42, 0);
        k.lineTo(xx + 232, b);
        k.lineTo(xx + 190, b);
        k.fill();
      }
    });
    plane(scene, x, bot + h / 2, 0.016, w, h, t, 0, true);
    const frame = '#28343e';
    for (const dir of [-1, 1]) {
      box(scene, x + (dir * w) / 2, bot + h / 2, 0.074, 0.081, h + 0.055, 0.142, frame, 0.009);
      box(scene, x, bot + ((dir + 1) * h) / 2, 0.074, w + 0.09, 0.081, 0.142, frame, 0.009);
    }
    const n = 4;
    for (let j = 1; j < n; j++) box(scene, x - w / 2 + (j * w) / n, bot + h / 2, 0.064, 0.036, h, 0.069, frame, 0.004);
    box(scene, x, bot + h * 0.626, 0.067, w, 0.033, 0.075, frame, 0.004);
    box(scene, x, bot - 0.06, 0.133, w + 0.23, 0.098, 0.294, P.light, 0.014);
  }
  function art(p, x, y, z, w, h, r, k = 0) {
    const g = group(p, x, y, z, r);
    box(g, 0, 0, 0, w, h, 0.055, P.brown, 0.01);
    box(g, 0, 0, 0.035, w - 0.052, h - 0.052, 0.024, ivory);
    const t = texture(310, 400, (c, a, b) => {
      c.fillStyle = ['#efbd81', '#9abaa9', '#e2a079'][k];
      c.fillRect(0, 0, a, b);
      c.fillStyle = k === 0 ? '#d06b3f' : '#ffe6a7';
      c.beginPath();
      c.arc(a * 0.627, b * 0.283, a * 0.179, 0, tau);
      c.fill();
      ['#859c77', '#497969', '#25535a'].forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(0, 400);
        c.lineTo(0, 205 + i * 49);
        c.lineTo(80 + i * 75, 133 + i * 78);
        c.lineTo(310, 234 + i * 20);
        c.lineTo(310, 400);
        c.fill();
      });
    });
    plane(g, 0, 0, 0.049, w - 0.154, h - 0.154, t, 0, false);
  }

  const unit = 0.68,
    outerX = leftWall.x + leftWall.thickness / 2,
    outerInset = -floorExtension;
  function cornerStorage() {
    const g = group(scene, outerX, 0, D - outerInset);
    const u = unit,
      L = 5 * u;
    function slab(bottom, top, back, end, face, bevel, finish) {
      const a = back + bevel,
        b = L - end - bevel,
        f = u - face - bevel;
      const postX = leftPost.x + leftPost.width / 2 - outerX;
      const postZ = floorExtension - leftPost.zOffset + leftPost.depth / 2;
      const cornerX = Math.max(back, postX) + bevel;
      const profile = new THREE.Shape();
      profile.moveTo(cornerX, bevel);
      for (const [x, z] of [
        [b, bevel],
        [b, f],
        [f, f],
        [f, b],
        [a, b],
      ])
        profile.lineTo(x, z);
      if (back < postX) {
        profile.lineTo(a, postZ + bevel);
        profile.lineTo(cornerX, postZ + bevel);
      }
      profile.closePath();
      const geom = new THREE.ExtrudeGeometry(profile, {
        depth: top - bottom - 2 * bevel,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 3,
        steps: 1,
      });
      geom.rotateX(-PI / 2);
      return mesh(g, 0, bottom + bevel, 0, geom, finish);
    }
    contact(g, L * 0.5, -u * 0.83, L, 1.11, 0.28);
    contact(g, u * 0.83, -L * 0.5, 1.11, L, 0.28);
    slab(0, 0.153, 0.06, 0.081, 0.089, 0.012, P.brown);
    slab(0.151, 0.721, 0, 0.018, 0.056, 0.009, P.wood);
    slab(0.701, 0.784, 0, 0, 0, 0.012, P.light);
    box(g, u - 0.031, 0.414, -u + 0.031, 0.064, 0.569, 0.064, P.wood, 0.006);
    // One flush corner lid makes the shared bay usable from above.
    const lid = group(g, u / 2, 0, -u / 2);
    const rim = '#ab7145';
    box(lid, u / 2, 0.784, 0, 0.009, 0.002, u - 0.018, rim, 0.001, false);
    box(lid, 0, 0.784, -u / 2, u - 0.018, 0.002, 0.009, rim, 0.001, false);
    cyl(lid, 0.183, 0.785, -0.183, 0.043, 0.004, '#b98545', 0.043, 28, false);
    cyl(lid, 0.183, 0.787, -0.183, 0.028, 0.003, P.metal, 0.028, 28, false);
    for (const vertical of [true, false]) {
      for (let k = 1; k <= 4; k++) {
        const d = (k + 0.5) * u;
        const center = group(g, vertical ? u / 2 : d, 0, vertical ? -d : -u / 2, vertical ? PI / 2 : PI);
        box(center, 0, 0.421, 0.302, u - 0.02, 0.55, 0.044, k % 2 ? P.wood : P.light, 0.013);
        box(center, 0, 0.588, 0.339, 0.158, 0.026, 0.037, P.metal, 0.011);
        if (k < 4) box(center, vertical ? u / 2 : -u / 2, 0.784, 0, 0.004, 0.0017, u - 0.026, '#c28c5a', 0.0006, false);
      }
    }
  }
  function storageTop(vertical) {
    const u = unit;
    const x = outerX + (vertical ? 0.5 : 3) * u,
      z = D - outerInset - (vertical ? 3 : 0.5) * u;
    const g = group(scene, x, 0, z, vertical ? PI / 2 : 0);
    const start = -2 * u + 0.119;
    const library = group(g, start + 0.27, 0, 0, vertical ? 0 : PI);
    books(library, -0.27, 0.785, 0, 7);
    plant(g, 2 * u - 0.326, 0.793, vertical ? 0.018 : -0.018, 0.47);
    cyl(g, -0.061, 0.803, 0, 0.124, 0.049, P.brown);
    cyl(g, -0.061, 0.934, 0, 0.017, 0.211, gold);
    ell(g, -0.061, 1.108, 0, 0.164, 0.164, 0.164, lit('#ffe8a4'));
  }

  function wallFrame(top = false) {
    const yTop = H + 0.068,
      yBottom = H - 0.1435;
    const front = (top ? W : D) + rimMargin;
    const innerX = leftPost.x + leftPost.width / 2;
    const outside = -rimMargin;
    const inside = top ? W - 0.0275 : D + leftPost.zOffset - leftPost.depth / 2,
      back = -rimMargin;
    const radius = 0.006,
      sign = top ? 1 : -1;
    const section = new THREE.Shape();
    section.moveTo(sign * (front - radius), radius);
    section.lineTo(sign * (inside + radius), radius);
    section.lineTo(sign * (inside + radius), yBottom + radius);
    section.lineTo(sign * (back + radius), yBottom + radius);
    section.lineTo(sign * (back + radius), yTop - radius);
    section.lineTo(sign * (front - radius), yTop - radius);
    section.closePath();
    const geometry = new THREE.ExtrudeGeometry(section, {
      steps: 1,
      depth: innerX - outside - 2 * radius,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: radius,
      bevelThickness: radius,
    });

    // Both rails terminate on the same 45-degree cut, without a rounded end at the join.
    const p = geometry.attributes.position;
    for (let j = 0; j < p.count; j++) {
      if (sign * p.getX(j) < -0.15) p.setX(j, sign * (outside + radius + p.getZ(j)));
    }
    if (top) return mesh(scene, 0, 0, outside + radius, geometry, P.edge, false);
    geometry.rotateY(PI / 2);
    return mesh(scene, outside + radius, 0, 0, geometry, P.edge, false);
  }

  // Cast the narrow shadow independently of the flush wall trim.
  function walls() {
    const z = agentDoor.z;
    const inner = leftWall.x + leftWall.thickness / 2;
    box(
      scene,
      (W + 0.11 - rimMargin) / 2,
      H / 2,
      (inner - rimMargin) / 2,
      W + 0.11 + rimMargin,
      H,
      rimMargin + inner,
      P.wall,
      0,
      false,
    );
    box(scene, (inner - rimMargin) / 2, H / 2, D / 2, inner + rimMargin, H, D + 0.207, P.wall, 0, false);
    wallFrame(false);
    wallFrame(true);
    box(scene, W / 2, 0.082, 0.024, W, 0.137, 0.059, P.edge, 0.006);
    box(scene, 0.024, 0.082, D / 2, 0.059, 0.137, D, P.edge, 0.006);
    const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    box(scene, W / 2, H + 0.028, -0.068, W + 0.346, 0.08, 0.228, shadowOnly, 0.016);
    box(scene, W / 2, H - 0.075, 0.024, W, 0.137, 0.059, shadowOnly, 0.006);
    box(scene, W + 0.047, H / 2, -0.061, 0.149, H, 0.204, shadowOnly, 0.013);
    box(scene, -0.068, H + 0.028, D / 2, 0.228, 0.08, D + 0.346, shadowOnly, 0.016);
    box(scene, 0.024, H - 0.075, D / 2, 0.059, 0.137, D, shadowOnly, 0.006);
    box(scene, leftPost.x, H / 2, D + leftPost.zOffset, leftPost.width, H, leftPost.depth, shadowOnly, 0.012);
    const door = group(scene, 0.061, 0, z, PI / 2);
    box(door, 0, 1.125, 0, 1.454, 2.252, 0.083, P.edge, 0.013);
    box(door, 0, 1.083, 0.064, 1.281, 2.167, 0.083, P.wood, 0.011);
    box(door, 0, 1.526, 0.101, 1.042, 0.867, 0.039, P.brown, 0.018);
    box(door, 0, 1.526, 0.128, 0.97, 0.801, 0.028, '#a2c8c7', 0.011);
    box(door, 0.461, 0.957, 0.157, 0.201, 0.051, 0.103, gold, 0.017);
    box(door, 0, 2.414, 0.024, 0.331, 0.092, 0.128, lit('#99e3b5'), 0.02);

    const spacing = (W - 5.24) / 4;
    for (let j = 0; j < 4; j++) city(0.49 + (j + 0.5) * spacing, spacing - 0.211, 1.862, 0.69);
    const center = W - 2.43;
    for (let j = 0; j < 25; j++)
      box(scene, W - 4.35 + j * 0.17, 1.462, 0.041, 0.091, H - 0.245, 0.106, P.wood, 0.011, false);
    for (const dx of [-1.2, 0, 1.2]) {
      box(scene, center + dx, 2.203, 0.18, 1.104, 0.091, 0.33, P.brown, 0.016);
      plant(scene, center + dx, 2.243, 0.225, 0.344);
      for (let j = 0; j < 6; j++)
        ell(scene, center + dx + sin(j * 0.97) * 0.09, 2.204 - 0.089 * j, 0.371, 0.079, 0.094, 0.044, P.plants[j % 4]);
    }

    art(scene, 0.059, 1.923, D * 0.225, 0.887, 1.107, PI / 2, 1);
    art(scene, 0.059, 1.808, D * 0.225 + 0.945, 0.64, 0.85, PI / 2, 0);
    plant(scene, 0.794, 0, 0.809, 1.143);
    cornerStorage();
    storageTop(true);
    planter(scene, 2.774, 0.473, 2.592, 0.598, 0.65);
  }
  function glass(x, z, w, r = 0, h = 1.47) {
    const g = group(scene, x, 0, z, r);
    const panel = new THREE.MeshPhysicalMaterial({
      color: '#82bcbe',
      transparent: true,
      opacity: 0.146,
      depthWrite: false,
      roughness: 0.23,
    });
    const endCap = r === 0 ? 0.045 / 2 : 0;
    box(g, endCap / 2, 0.066, 0, w + endCap, 0.086, 0.072, P.metal, 0.011);
    box(g, endCap / 2, h, 0, w + endCap, 0.055, 0.052, P.metal, 0.008);
    const panels = w > 2 ? 2 : 1;
    for (let j = 0; j <= panels; j++) box(g, -w / 2 + (w * j) / panels, h / 2, 0, 0.045, h, 0.055, P.metal, 0.007);
    box(g, 0, h / 2, 0, w, h, 0.022, panel, 0, false);
  }
  function chair(p, x, z, r = 0, owner = false) {
    const g = group(p, x, 0, z, r);
    const seat = owner ? P.brown : P.seat,
      back = owner ? P.wood : P.seat2;
    contact(g, 0, 0, 1.14, 0.9, 0.31, 0.052);
    cyl(g, 0, 0.23, 0, 0.046, 0.345, P.metal);
    for (let i = 0; i < 5; i++) {
      const a = (i * tau) / 5,
        dx = 0.28 * cos(a),
        dz = 0.28 * sin(a);
      line(g, [0, 0.146, 0], [dx, 0.08, dz], 0.025, P.metal);
      ell(g, dx, 0.052, dz, 0.048, 0.046, 0.048, ink);
    }
    box(g, 0, 0.411, 0, 0.56, 0.13, 0.5, seat, 0.065);
    box(g, 0, 0.7, -0.226, 0.525, 0.58, 0.098, seat, 0.049).rotation.x = -0.1;
    box(g, 0, 0.76, -0.178, 0.487, 0.387, 0.09, back, 0.04).rotation.x = -0.1;
    for (const dx of [-0.284, 0.284]) {
      box(g, dx, 0.544, -0.042, 0.035, 0.24, 0.038, P.metal, 0.009);
      box(g, dx, 0.666, -0.025, 0.069, 0.041, 0.24, seat, 0.022);
    }
  }
  function keyboard(g, s) {
    const base = group(g, 0, s, workstation.keyboard, PI);
    box(base, 0, 0.013, 0, 0.458, 0.025, 0.151, ink, 0.01);
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 14; i++) {
        if (j === 4 && i >= 4 && i < 10) continue;
        box(
          base,
          (i - 6.5) * 0.031,
          0.028,
          (j - 2) * 0.027,
          0.026,
          0.009,
          0.022,
          j === 0 && i === 0 ? '#fbba62' : j === 0 ? '#94adae' : '#e0e6df',
          0.002,
          false,
        );
      }
    box(base, 0, 0.028, 0.054, 0.18, 0.009, 0.022, porcelain, 0.002, false);
    ell(base, 0.344, 0.028, 0.004, 0.038, 0.03, 0.064, '#e9ecdf');
    box(base, 0.344, 0.054, -0.018, 0.008, 0.009, 0.021, P.metal, 0.003);
  }
  function monitor(p, y) {
    const g = group(p, 0, y, workstation.monitor);
    box(g, 0, 0.018, 0.037, 0.29, 0.032, 0.17, P.metal, 0.012);
    box(g, 0, 0.153, 0.067, 0.079, 0.275, 0.05, P.metal, 0.014);
    const panel = group(g, 0, 0.352, 0);
    panel.rotation.x = 0.069;
    box(panel, 0, 0, 0, 0.713, 0.425, 0.056, ink, 0.021);
    box(panel, 0, 0, 0.026, 0.682, 0.394, 0.029, P.metal, 0.022);
    box(panel, 0, -0.025, 0.052, 0.138, 0.127, 0.043, '#5b716e', 0.02);
    box(panel, 0, -0.144, 0.065, 0.061, 0.14, 0.032, '#748784', 0.012);
    for (let j = -1; j <= 1; j++)
      box(panel, j * 0.023, 0.093, 0.044, 0.012, 0.034 - Math.abs(j) * 0.01, 0.004, porcelain, 0.002);
    for (let i = 0; i < 12; i++) box(panel, 0.205 + i * 0.009, -0.158, 0.043, 0.005, 0.019, 0.003, ink);
    const t = texture(600, 338, (k, w, h) => {
      k.fillStyle = '#1b3041';
      k.fillRect(0, 0, w, h);
      k.fillStyle = '#273f4e';
      k.fillRect(0, 0, w, 34);
      k.fillRect(0, 34, 138, h);
      ['#e88e67', '#ffd072', '#7fdab5'].forEach((c, i) => {
        k.fillStyle = c;
        k.beginPath();
        k.arc(17 + i * 18, 16, 5, 0, tau);
        k.fill();
      });
      k.fillStyle = '#cee5de';
      k.font = 'bold 14px sans-serif';
      k.fillText('Artificial Company', 161, 22);
      for (let i = 0; i < 8; i++) {
        k.fillStyle = i === 1 ? '#539692' : '#507081';
        k.fillRect(12, 55 + i * 23, 11, 11);
        k.fillStyle = '#799daa';
        k.fillRect(31, 57 + i * 23, 62 + ((i * 17) % 33), 6);
      }
      for (let i = 0; i < 12; i++) {
        let x = 158 + (i % 4 === 0 ? 0 : i % 4 === 1 ? 20 : 40);
        for (let j = 0; j < 2 + (i % 3); j++) {
          k.fillStyle = ['#efbd81', '#77cbc3', '#82a1e2', '#e6ece6', '#cd99d0'][(i + j * 2) % 5];
          const ww = 24 + ((i * 43 + j * 71) % 65);
          k.fillRect(x, 57 + i * 22, ww, 7);
          x += ww + 13;
        }
      }
    });
    plane(panel, 0, 0.007, -0.029, 0.666, 0.366, t, PI, true);
    box(panel, -0.292, -0.191, -0.029, 0.019, 0.005, 0.002, lit('#72ffd3'));
  }
  function workDesk(p, x, z, id, r = 0) {
    const owner = id === 4,
      w = owner ? workstation.ownerWidth : workstation.width,
      d = workstation.depth,
      s = workstation.height;
    const g = group(p, x, 0, z, r);
    contact(g, 0, 0, w * 1.53, 1.46, 0.26, 0.052);
    chair(g, 0, workstation.chair, 0, owner);
    const rail = owner ? P.brown : P.metal;
    for (const dir of [-1, 1]) {
      const dx = (w / 2 - 0.123) * dir;
      for (const dz of [-0.304, 0.305]) {
        box(g, dx, 0.38, dz, 0.071, 0.721, 0.071, rail, 0.012);
        box(g, dx, 0.055, dz, 0.078, 0.069, 0.078, ink, 0.013);
      }
      box(g, dx, 0.101, 0, 0.065, 0.05, 0.61, rail, 0.01);
    }
    box(g, 0, 0.622, 0.295, w - 0.2, 0.16, 0.048, rail, 0.018);
    box(g, 0, s - 0.068, 0, w - 0.07, 0.07, d - 0.045, rail, 0.021);
    box(g, 0, s - 0.039, 0, w, 0.078, d, owner ? P.wood : P.desk, 0.027);
    box(g, 0, s + 0.004, -0.013, 0.974, 0.006, 0.695, owner ? '#996344' : '#8caa99', 0.003);
    keyboard(g, s + 0.007);
    monitor(g, s + 0.008);
    mug(g, w * 0.5 - 0.16, s + 0.002, -0.179, id === 3 ? '#eeae5c' : porcelain);
    const accent = ['#397a72', '#3f619d', '#bd7430', '#98567e', '#315f56'][id];
    book(g, -w * 0.5 + 0.165, s, -0.042, accent, 0.06, 0.224, 0.311);
    box(g, -w * 0.5 + 0.163, s + 0.042, -0.116, 0.103, 0.006, 0.045, ivory, 0.002, false);
    box(g, -w * 0.5 + 0.16, s - 0.041, d / 2 + 0.003, 0.275, 0.062, 0.008, accent, 0.004, false);
    if (owner) plant(g, w * 0.5 - 0.19, s, 0.215, 0.291);
    if (id === 1 || id === 3) book(g, w * 0.5 - 0.155, s, 0.135, porcelain, -0.08, 0.182, 0.216);
  }

  function meeting() {
    const { x, z, radiusX, radiusZ } = sharedTable;
    const g = group(scene, x, 0, z);
    const w = radiusX * 2;
    contact(g, 0, 0, w * 1.43, 2.73, 0.31, 0.057);
    for (const dx of [-1.11, 1.11]) {
      cyl(g, dx, 0.357, 0, 0.174, 0.695, P.brown, 0.266, 24);
      cyl(g, dx, 0.052, 0, 0.354, 0.076, P.metal, 0.365, 24);
    }
    const edge = cyl(g, 0, 0.7, 0, 1, 0.097, P.brown, 1, 72);
    edge.scale.set(w / 2, 1, 0.78);
    const top = cyl(g, 0, 0.763, 0, 1, 0.05, P.light, 1, 72);
    top.scale.set(w / 2, 1, radiusZ);

    for (const seat of sharedTableSeats) chair(scene, seat.x, seat.z, seat.yaw);
    plant(g, 0.04, 0.792, 0.012, 0.321);
    book(g, -1.13, 0.79, -0.239, P.seat, 0.04);
    book(g, 1.18, 0.79, -0.223, '#c57d4e', -0.034);
    mug(g, -0.777, 0.79, -0.325);
    mug(g, 1.5, 0.79, -0.129, P.agent);
    book(g, 0.674, 0.79, 0.325, '#fff1c8', -0.128);
  }

  function lab() {
    const { x, z, width: side } = sharedAgentDesk;
    const half = side / 2;
    const g = group(scene, x, 0, z);
    contact(g, 0, 0, side * 1.47, side * 1.41, 0.235);
    for (const dx of [-1, 1])
      for (const dz of [-1, 1]) {
        box(g, dx * (half - 0.128), 0.38, dz * (half - 0.128), 0.094, 0.724, 0.094, P.metal, 0.014);
      }
    box(g, 0, 0.31, 0, side - 0.273, 0.065, side - 0.273, P.metal, 0.024);
    for (const z of [-0.576, 0.576])
      for (const x of [-0.658, 0, 0.658]) {
        box(g, x, 0.484, z, 0.602, 0.275, 0.782, x ? '#c7b28b' : '#8cafa6', 0.031);
        box(g, x, 0.508, z + Math.sign(z) * 0.394, 0.186, 0.024, 0.01, P.metal, 0.004);
      }
    box(g, 0, 0.676, 0, side - 0.105, 0.064, side - 0.105, P.metal, 0.014);
    box(g, 0, 0.741, 0, side, 0.112, side, P.agent, 0.034);

    book(g, -0.047, 0.798, -0.002, ivory, 0.129, 0.251, 0.38);
  }
  function waterCooler(g) {
    const a = group(g, waterDispenser.x - lounge.x, 0, waterDispenser.z - lounge.z - 0.46);
    contact(a, 0, 0.015, 0.795, 0.68, 0.4);
    box(a, 0, 0.036, 0, 0.411, 0.072, 0.386, P.metal, 0.019);
    box(a, 0, 0.411, 0, 0.455, 0.724, 0.413, porcelain, 0.044);
    box(a, 0, 0.494, 0.207, 0.32, 0.303, 0.026, P.metal, 0.021);
    box(a, 0, 0.359, 0.238, 0.331, 0.04, 0.105, ash, 0.01);
    for (const sign of [-1, 1]) {
      box(a, 0.078 * sign, 0.59, 0.225, 0.083, 0.043, 0.04, sign > 0 ? '#4994ba' : '#c96242', 0.012);
      cyl(a, 0.078 * sign, 0.551, 0.231, 0.019, 0.042, '#bebfb5');
    }
    for (let j = 0; j < 3; j++) box(a, 0, 0.113 + j * 0.027, 0.208, 0.254, 0.009, 0.006, '#b7b19d', 0.002, false);
    cyl(a, 0, 0.774, 0, 0.155, 0.048, '#526875');
    cyl(a, 0, 0.825, 0, 0.168, 0.074, '#80b9ce', 0.095, 32);
    cyl(a, 0, 0.989, 0, 0.168, 0.262, '#95c7d2', 0.168, 32);
    cyl(a, 0, 1.137, 0, 0.148, 0.043, '#9dcddd', 0.168, 32);
    for (const h of [0.89, 1.061]) cyl(a, 0, h, 0, 0.173, 0.014, '#abd8e5', 0.173, 32);
  }
  function charger(g) {
    const dock = group(g, chargingDock.x - lounge.x, 0, chargingDock.z - lounge.z - 0.184);
    const enamel = '#d5e3d8',
      body = '#2e484c',
      litMint = lit('#97f0ce'),
      brass = '#dfab5b';
    contact(dock, 0, 0.06, 0.88, 1.2, 0.35, 0.009);
    const post = group(dock, 0, 0.04, -0.262);
    box(post, 0, -0.002, -0.001, 0.492, 0.076, 0.251, body, 0.023);
    box(post, 0, 0.467, 0, 0.586, 0.922, 0.303, body, 0.084);
    box(post, 0, 0.504, 0.012, 0.557, 0.878, 0.291, enamel, 0.068);
    box(post, 0, 0.549, 0.148, 0.441, 0.637, 0.061, body, 0.04);
    box(post, 0, 0.579, 0.171, 0.388, 0.476, 0.025, '#204044', 0.018);
    const bolt = new THREE.Shape();
    bolt.moveTo(-0.005, 0.188);
    bolt.lineTo(0.125, 0.188);
    bolt.lineTo(0.035, 0.031);
    bolt.lineTo(0.122, 0.031);
    bolt.lineTo(-0.108, -0.19);
    bolt.lineTo(-0.033, -0.022);
    bolt.lineTo(-0.131, -0.022);
    bolt.closePath();
    mesh(post, 0, 0.584, 0.189, new THREE.ShapeGeometry(bolt), lit('#ffce68'), false);
    for (let i = 0; i < 4; i++)
      box(post, (i - 1.5) * 0.083, 0.283, 0.184, 0.065, 0.032, 0.009, i < 3 ? litMint : '#60837d', 0.005, false);
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) box(post, s * 0.278, 0.388 + 0.053 * k, 0, 0.011, 0.019, 0.138, body, 0.004, false);
      box(post, s * 0.111, 0.143, 0.159, 0.054, 0.081, 0.036, brass, 0.01);
    }
    box(post, 0, 0.944, 0, 0.248, 0.013, 0.063, litMint, 0.006, false);
    const pad = group(dock, 0, 0.04, 0.184);
    pad.scale.set(0.775, 1, 0.775);
    cyl(pad, 0, -0.016, 0, 0.422, 0.048, body, 0.403, 48);
    cyl(pad, 0, 0.05, 0, 0.407, 0.087, body, 0.427, 48);
    cyl(pad, 0, 0.099, 0, 0.383, 0.021, litMint, 0.389, 48);
    cyl(pad, 0, 0.114, 0, 0.345, 0.026, '#526b69', 0.347, 48);
    cyl(pad, 0, 0.13, 0, 0.226, 0.012, body, 0.226, 48);
    for (const sign of [-1, 1]) box(pad, sign * 0.101, 0.14, 0, 0.053, 0.015, 0.153, brass, 0.007);
  }
  function seatingArea(x, z) {
    const g = group(scene, x, 0, z);
    fabric(g, 0, 0.58, 3.47, 2.49, P.rug, ivory);
    contact(g, 0, 0, 3.78, 1.85, 0.3, 0.053);
    for (const dx of [-1.17, 1.17]) for (const dz of [-0.39, 0.39]) cyl(g, dx, 0.134, dz, 0.058, 0.229, P.brown, 0.04);
    box(g, 0, 0.311, 0, 2.864, 0.307, 1.079, P.sofa, 0.093);
    box(g, 0, 0.708, -0.432, 2.775, 0.811, 0.277, P.sofa, 0.096);
    for (const j of [-1, 1]) {
      box(g, j * 0.63, 0.514, 0.104, 1.226, 0.231, 0.813, P.cush, 0.084);
      box(g, j * 0.625, 0.824, -0.282, 1.237, 0.636, 0.248, P.cush, 0.098).rotation.x = -0.102;
      box(g, j * 1.336, 0.634, 0.01, 0.202, 0.48, 1.02, P.sofa, 0.077);
      const pillow = box(g, j * 1.037, 0.813, 0.037, 0.429, 0.413, 0.19, j > 0 ? '#f3c972' : '#faf1d2', 0.09);
      pillow.rotation.set(-0.19, 0.21 * j, 0.174 * j);
    }
    for (let i = 0; i < 3; i++) {
      const dx = 0.296 * cos((i * tau) / 3),
        dz = 0.296 * sin((i * tau) / 3);
      line(g, [dx, 0.061, dz + 1.221], [dx * 0.7, 0.437, dz * 0.7 + 1.221], 0.04, P.brown);
    }
    contact(g, 0, 1.221, 1.38, 1.048, 0.23, 0.05);
    cyl(g, 0, 0.45, 1.221, 0.49, 0.083, P.light, 0.465, 48);
    book(g, 0.14, 0.495, 1.191, P.edge, -0.157, 0.218, 0.279);
    mug(g, -0.155, 0.495, 1.242, ivory);

    if (!setupOffice) {
      waterCooler(g);
      charger(g);
    }
  }

  floor();
  walls();
  seatingArea(lounge.x, lounge.z);
  const { x: ox, z: oz } = ownerDesk;
  const rug = { x: ox, z: oz - 0.32, w: 3.128, d: 2.925 };
  fabric(scene, rug.x, rug.z, rug.w, rug.d, '#92a990', ivory);
  const rail = 0.072 / 2,
    post = 0.045 / 2,
    top = rug.z - rug.d / 2 - rail,
    left = rug.x - rug.w / 2 - rail;
  const end = rug.x + rug.w / 2 - post,
    side = rug.z - post;
  glass((left + end) / 2, top, end - left, 0, 1.231);
  glass(left, (top + side) / 2, side - top, PI / 2, 1.231);
  const light = group(scene, W - 0.74, 0, oz - 1.498);
  contact(light, 0, 0.012, 0.65, 0.68, 0.32, 0.052);
  lamp(light, 0, 0.036, 0);

  if (!setupOffice) {
    fabric(scene, sharedTable.x, sharedTable.z, 5.85, 3.29, '#9fae8e', '#e1e5c9');
    meeting();
    lab();
    for (const [id, { x, z, yaw }] of employeeDesks.entries()) {
      fabric(scene, x - 0.298 * Math.sin(yaw), z, 2.427, 2.1, '#d6c297', '#f3e1bd');
      workDesk(scene, x, z, id, yaw);
      if (yaw > 0) planter(scene, sharedTable.x, z, 0.668, 1.754, 0.715);
    }
    workDesk(scene, ox, oz, 4);
  }
  plant(scene, 4.535, 0, 0.805, 1.145);
  storageTop(false);
  return scene;
}
