// Real 3D pop-ups: a Model becomes one merged BufferGeometry (hidden faces culled, per-vertex
// ambient occlusion like the game's smooth lighting), textured from a crisp pixel atlas and
// shaded as printed card: matte paper, grain, inked fold creases and a lit paper rim.
//
// Local room space: x = along the right wall (xa), y = up, z = along the left wall (xb).

import * as THREE from "three";
import { tile } from "./unfold-blocks";
import type { Faces, Model } from "./unfold-model";
import { U } from "./unfold-pixel";

/** Light in room space (towards the light). Shading and the floor shadows share it. */
export const LIGHT_LOCAL = new THREE.Vector3(0.3, 1, -0.5).normalize();

// ---- atlas -------------------------------------------------------------------

export type Atlas = { tex: THREE.Texture; uv: Map<string, [number, number, number, number]> };

function namesOf(models: Model[]) {
  const set = new Set<string>();
  for (const m of models) {
    for (const b of m.boxes) [b.f.top, b.f.a, b.f.b].forEach((n) => set.add(n));
    for (const s of m.sprites) set.add(`sprite:${s.name}`);
  }
  return [...set];
}

export function buildAtlas(models: Model[]): Atlas {
  const names = namesOf(models);
  const cell = 18; // 16px tile + a 1px extruded border on each side
  const cols = Math.ceil(Math.sqrt(names.length));
  const rows = Math.ceil(names.length / cols);
  const W = cols * cell;
  const H = rows * cell;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const uv = new Map<string, [number, number, number, number]>();
  names.forEach((n, i) => {
    const x = (i % cols) * cell;
    const y = Math.floor(i / cols) * cell;
    const img = tile(n);
    // extrude the border so nearest sampling never bleeds into a neighbour
    ctx.drawImage(img, x, y + 1, 16, 16);
    ctx.drawImage(img, x + 2, y + 1, 16, 16);
    ctx.drawImage(img, x + 1, y, 16, 16);
    ctx.drawImage(img, x + 1, y + 2, 16, 16);
    ctx.clearRect(x + 1, y + 1, 16, 16);
    ctx.drawImage(img, x + 1, y + 1, 16, 16);
    // canvas y-down → texture v-up (flipY)
    uv.set(n, [(x + 1) / W, 1 - (y + 17) / H, (x + 17) / W, 1 - (y + 1) / H]);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { tex, uv };
}

// ---- geometry ------------------------------------------------------------------

type V = [number, number, number]; // (a, b, h) in voxels
type FaceDef = { n: V; tex: keyof Faces; corners: (a0: number, a1: number, b0: number, b1: number, h0: number, h1: number) => [V, V, V, V] };

// corners are bl, br, tr, tl as seen from outside the face
const FACES: FaceDef[] = [
  { n: [1, 0, 0], tex: "a", corners: (a0, a1, b0, b1, h0, h1) => [[a1, b1, h0], [a1, b0, h0], [a1, b0, h1], [a1, b1, h1]] },
  { n: [0, 1, 0], tex: "b", corners: (a0, a1, b0, b1, h0, h1) => [[a0, b1, h0], [a1, b1, h0], [a1, b1, h1], [a0, b1, h1]] },
  { n: [-1, 0, 0], tex: "a", corners: (a0, a1, b0, b1, h0, h1) => [[a0, b0, h0], [a0, b1, h0], [a0, b1, h1], [a0, b0, h1]] },
  { n: [0, -1, 0], tex: "b", corners: (a0, a1, b0, b1, h0, h1) => [[a1, b0, h0], [a0, b0, h0], [a0, b0, h1], [a1, b0, h1]] },
  { n: [0, 0, 1], tex: "top", corners: (a0, a1, b0, b1, _h0, h1) => [[a0, b1, h1], [a1, b1, h1], [a1, b0, h1], [a0, b0, h1]] },
];

const AO = [1, 0.8, 0.66, 0.52];

export function buildModelGeometry(m: Model, atlas: Atlas): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvs: number[] = [];
  const fuv: number[] = [];
  const ao: number[] = [];
  const glow: number[] = [];

  // occupancy of whole, grid-aligned unit cells (for culling and AO)
  const occ = new Set<string>();
  const key = (a: number, b: number, h: number) => `${a},${b},${h}`;
  type Cell = { a: number; b: number; h: number; sa: number; sb: number; sh: number; f: Faces; glow: boolean; unit: boolean; sub: [number, number, number] };
  const cells: Cell[] = [];
  for (const bx of m.boxes) {
    const na = bx.stretch ? 1 : Math.max(1, Math.round(bx.dx));
    const nb = bx.stretch ? 1 : Math.max(1, Math.round(bx.dy));
    const nh = bx.stretch ? 1 : Math.max(1, Math.round(bx.dz));
    const sa = bx.dx / na;
    const sb = bx.dy / nb;
    const sh = bx.dz / nh;
    for (let i = 0; i < na; i++)
      for (let j = 0; j < nb; j++)
        for (let k = 0; k < nh; k++) {
          const a = bx.x + i * sa;
          const b = bx.y + j * sb;
          const h = bx.z + k * sh;
          const unit = sa === 1 && sb === 1 && sh === 1 && Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(h) && !bx.glow;
          cells.push({ a, b, h, sa, sb, sh, f: bx.f, glow: !!bx.glow, unit, sub: [i, j, k] });
          if (unit) occ.add(key(a, b, h));
        }
  }
  const solid = (a: number, b: number, h: number) => occ.has(key(a, b, h));

  const push = (p: V, n: V, u: [number, number], f: [number, number], o: number, g: number) => {
    pos.push(p[0] * U, p[2] * U, p[1] * U);
    nrm.push(n[0], n[2], n[1]);
    uvs.push(u[0], u[1]);
    fuv.push(f[0], f[1]);
    ao.push(o);
    glow.push(g);
  };

  for (const c of cells) {
    const a1 = c.a + c.sa;
    const b1 = c.b + c.sb;
    const h1 = c.h + c.sh;
    for (const fd of FACES) {
      if (c.unit && solid(c.a + fd.n[0], c.b + fd.n[1], c.h + fd.n[2])) continue;
      const q = fd.corners(c.a, a1, c.b, b1, c.h, h1);
      const [u0, v0, u1, v1] = atlas.uv.get(c.f[fd.tex])!;
      const tuv: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      const fl: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
      // ambient occlusion from the neighbours in front of the face
      const o = q.map((v) => {
        if (!c.unit) return 1;
        const axes = [0, 1, 2].filter((ax) => fd.n[ax] === 0);
        const base: V = [c.a + fd.n[0], c.b + fd.n[1], c.h + fd.n[2]];
        const cellC: V = [c.a + 0.5, c.b + 0.5, c.h + 0.5];
        const d = axes.map((ax) => (v[ax] > cellC[ax] ? 1 : -1));
        const off = (ax: number, s: number): V => {
          const r: V = [0, 0, 0];
          r[ax] = s;
          return r;
        };
        const add = (...vs: V[]): V => vs.reduce((acc, x) => [acc[0] + x[0], acc[1] + x[1], acc[2] + x[2]], [0, 0, 0] as V);
        const s1 = solid(...add(base, off(axes[0], d[0])));
        const s2 = solid(...add(base, off(axes[1], d[1])));
        const cc = solid(...add(base, off(axes[0], d[0]), off(axes[1], d[1])));
        return AO[s1 && s2 ? 3 : Number(s1) + Number(s2) + Number(cc)];
      });
      const g = c.glow ? 1 : 0;
      // flip the diagonal to follow the AO gradient (avoids the classic anisotropy artefact)
      const order = o[0] + o[2] > o[1] + o[3] ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
      for (const idx of order) push(q[idx], fd.n, tuv[idx], fl[idx], o[idx], g);
    }
  }

  // crossed sprites, turned so both planes catch the camera
  for (const s of m.sprites) {
    const [u0, v0, u1, v1] = atlas.uv.get(`sprite:${s.name}`)!;
    for (const ang of [-Math.PI / 4 + 0.5, -Math.PI / 4 - 0.5]) {
      const dx = (Math.cos(ang) * s.h) / 2;
      const dy = (Math.sin(ang) * s.h) / 2;
      const q: V[] = [
        [s.x - dx, s.y - dy, s.z],
        [s.x + dx, s.y + dy, s.z],
        [s.x + dx, s.y + dy, s.z + s.h],
        [s.x - dx, s.y - dy, s.z + s.h],
      ];
      const tuv: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (const idx of [0, 1, 2, 0, 2, 3]) push(q[idx], [0, 0, 1], tuv[idx], [0.5, 0.5], 1, 0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("aFuv", new THREE.Float32BufferAttribute(fuv, 2));
  geo.setAttribute("aAo", new THREE.Float32BufferAttribute(ao, 1));
  geo.setAttribute("aGlow", new THREE.Float32BufferAttribute(glow, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Where a piece hinges: the front edge of its footprint (largest a + b), so folding it
 * forward lays it flat on the floor without passing through it.
 */
export function hingeOf(m: Model): THREE.Vector3 {
  let sMax = -Infinity;
  let dMin = Infinity;
  let dMax = -Infinity;
  const pts: [number, number][] = [];
  for (const b of m.boxes) pts.push([b.x, b.y], [b.x + b.dx, b.y], [b.x, b.y + b.dy], [b.x + b.dx, b.y + b.dy]);
  for (const s of m.sprites) pts.push([s.x, s.y]);
  for (const c of m.crystals) pts.push([c.x, c.y]);
  for (const [a, b] of pts) {
    sMax = Math.max(sMax, a + b);
    dMin = Math.min(dMin, a - b);
    dMax = Math.max(dMax, a - b);
  }
  const d = (dMin + dMax) / 2;
  return new THREE.Vector3(((sMax + d) / 2) * U, 0, ((sMax - d) / 2) * U);
}
/** Hinge axis in room space: horizontal, across the view diagonal. Positive angles tip towards the viewer. */
export const HINGE_AXIS = new THREE.Vector3(1, 0, -1).normalize();

// ---- shadows ---------------------------------------------------------------------

/** A soft shadow of the piece cast on the floor, baked once (the light never moves). */
export function shadowTexture(m: Model, size = 256): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const L = LIGHT_LOCAL;
  const proj = (a: number, b: number, h: number): [number, number] => {
    // room point → along −light to the floor → canvas (x = a, y = b)
    const x = a * U - (L.x / L.y) * h * U;
    const z = b * U - (L.z / L.y) * h * U;
    return [x * size, z * size];
  };
  const hull = (p: [number, number][]) => {
    const s = p.slice().sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo: [number, number][] = [];
    for (const q of s) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
      lo.push(q);
    }
    const up: [number, number][] = [];
    for (const q of s.reverse()) {
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
      up.push(q);
    }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const raw = document.createElement("canvas");
  raw.width = raw.height = size;
  const r = raw.getContext("2d")!;
  r.fillStyle = "#000";
  const poly = (pts: [number, number][]) => {
    const h = hull(pts);
    r.beginPath();
    h.forEach(([x, y], i) => (i ? r.lineTo(x, y) : r.moveTo(x, y)));
    r.closePath();
    r.fill();
  };
  for (const b of m.boxes) {
    const pts: [number, number][] = [];
    for (const a of [b.x, b.x + b.dx]) for (const bb of [b.y, b.y + b.dy]) for (const h of [b.z, b.z + b.dz]) pts.push(proj(a, bb, h));
    poly(pts);
  }
  for (const s of m.sprites) {
    const w = s.h * 0.35;
    poly([proj(s.x - w, s.y - w, 0), proj(s.x + w, s.y + w, 0), proj(s.x, s.y, s.h * 0.8), proj(s.x + w, s.y - w, 0), proj(s.x - w, s.y + w, 0)]);
  }
  ctx.filter = `blur(${size / 90}px)`;
  ctx.globalAlpha = 0.9;
  ctx.drawImage(raw, 0, 0);
  // a tighter, darker contact shadow right under each grounded piece
  ctx.filter = `blur(${size / 260}px)`;
  ctx.globalAlpha = 0.6;
  for (const b of m.boxes)
    if (b.z < 0.01) {
      const [x0, y0] = proj(b.x, b.y, 0);
      const [x1, y1] = proj(b.x + b.dx, b.y + b.dy, 0);
      ctx.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
    }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// ---- material ----------------------------------------------------------------------

const vertex = /* glsl */ `
  attribute vec2 aFuv;
  attribute float aAo;
  attribute float aGlow;
  varying vec2 vUv;
  varying vec2 vFuv;
  varying float vAo;
  varying float vGlow;
  varying vec3 vN;
  varying vec3 vP;
  void main() {
    vUv = uv;
    vFuv = aFuv;
    vAo = aAo;
    vGlow = aGlow;
    vN = normal;
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uInk;
  uniform vec3 uLight;
  uniform float uTime;
  uniform float uReveal;
  uniform float uGround;
  varying vec2 vUv;
  varying vec2 vFuv;
  varying float vAo;
  varying float vGlow;
  varying vec3 vN;
  varying vec3 vP;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  void main() {
    vec4 t = texture2D(uAtlas, vUv);
    if (t.a < 0.5) discard;
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float top = step(0.5, n.y);

    // printed on matte card: a touch less saturated, blacks lifted like ink on paper
    vec3 col = t.rgb;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(lum), 0.07) * 0.93 + 0.045;

    // paper fibres and tooth
    vec2 q = vP.xz * 260.0 + vP.y * 190.0;
    float g = noise(q) * 0.55 + noise(q * 3.1 + 7.0) * 0.45;
    float fibre = noise(vec2(q.x * 0.25, q.y * 2.0));
    col *= 0.94 + 0.07 * g + 0.025 * fibre;

    if (vGlow > 0.5) {
      // portal surfaces shimmer
      float s = 0.5 + 0.5 * sin(uTime * 2.4 + vP.y * 55.0 + (vP.x + vP.z) * 38.0);
      float s2 = 0.5 + 0.5 * sin(uTime * 1.3 - vP.y * 31.0 + vP.x * 19.0);
      col *= 0.8 + 0.3 * s + 0.15 * s2;
      col += vec3(0.07, 0.02, 0.12) * s;
    } else {
      float diff = max(dot(n, uLight), 0.0);
      float light = 0.5 + 0.55 * diff;
      float ground = mix(1.0, 0.58 + 0.42 * smoothstep(0.0, 0.08, vP.y), uGround);
      col *= light * vAo * ground;
    }

    // folded card: an inked crease on every edge, a lit paper rim along top edges
    vec2 e2 = min(vFuv, 1.0 - vFuv);
    float e = min(e2.x, e2.y);
    float crease = 1.0 - smoothstep(0.0, 0.03, e);
    col = mix(col, uInk, crease * 0.42 * (1.0 - 0.6 * vGlow));
    float rim = smoothstep(0.03, 0.045, e) * (1.0 - smoothstep(0.045, 0.085, e));
    col = mix(col, vec3(1.0), rim * (0.1 + 0.12 * top));

    // rooms that aren't in front stay pencil sketches
    col = mix(vec3(0.96, 0.955, 0.94) * (0.85 + 0.15 * top), col, uReveal);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function makeVoxelMaterial(atlas: THREE.Texture, ink: THREE.Color) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    uniforms: {
      uAtlas: { value: atlas },
      uInk: { value: ink },
      uLight: { value: LIGHT_LOCAL },
      uTime: { value: 0 },
      uReveal: { value: 1 },
      uGround: { value: 1 },
    },
  });
}
