/**
 * Cloth Select: the cloth engine. Everything ClothSelect.tsx draws while the
 * menu is falling, being pulled or being yanked shut; it must sit beside it.
 *
 * Cloth simulation for the dropdown panel.
 *
 *  - Cloth:          3D position-based Verlet cloth (pinned top edge, stretch-only
 *                    warp constraints so it can crumple, rigid weft so it keeps width).
 *  - ClothRenderer:  WebGL1 textured mesh with perspective + fold lighting.
 *  - paintPanel:     rasterises the real DOM panel into a texture, so the cloth
 *                    is pixel-identical to the interactive list it hands off to.
 */

export type Pointer = { x: number; y: number; vx: number; vy: number; active: boolean };

export class Cloth {
  readonly n: number;
  x: Float32Array; y: Float32Array; z: Float32Array;
  px: Float32Array; py: Float32Array; pz: Float32Array;
  tx: Float32Array; ty: Float32Array;
  inv: Float32Array;

  private cA: Uint16Array;
  private cB: Uint16Array;
  private cRest: Float32Array;
  private cSlack: Uint8Array;
  private cCount = 0;

  gravity = 4200; // px/s²
  damping = 0.993;
  settle = 0; // 0..1 spring toward the flat rest pose
  iterations = 12;
  /** 0..1 constraint strength. <1 lets the fabric stretch under a pull and recoil when let go. */
  stiffness = 1;
  pointer: Pointer = { x: 0, y: 0, vx: 0, vy: 0, active: false };

  /** Hand grab: vertices near the press point follow the pointer, weighted by distance. */
  private grab: { idx: Int32Array; w: Float32Array; ox: Float32Array; oy: Float32Array; x: number; y: number } | null = null;
  grabLift = -26; // grabbed fabric rises toward the viewer (negative z = closer)

  startGrab(px: number, py: number, radius = 78) {
    const idx: number[] = [], w: number[] = [], ox: number[] = [], oy: number[] = [];
    let best = -1, bestD = Infinity;
    for (let i = 0; i < this.n; i++) {
      const dx = this.x[i] - px, dy = this.y[i] - py;
      const d = Math.hypot(dx, dy);
      if (this.inv[i] !== 0 && d < bestD) { bestD = d; best = i; }
      if (this.inv[i] === 0 || d > radius) continue;
      const t = 1 - d / radius;
      idx.push(i); w.push(t * t * (3 - 2 * t)); ox.push(dx); oy.push(dy);
    }
    if (idx.length === 0 && best >= 0) { idx.push(best); w.push(1); ox.push(0); oy.push(0); }
    this.grab = { idx: Int32Array.from(idx), w: Float32Array.from(w), ox: Float32Array.from(ox), oy: Float32Array.from(oy), x: px, y: py };
  }

  moveGrab(px: number, py: number) {
    if (this.grab) { this.grab.x = px; this.grab.y = py; }
  }

  endGrab() {
    this.grab = null;
  }

  private applyGrab() {
    const g = this.grab;
    if (!g) return;
    const { x, y, z } = this;
    for (let k = 0; k < g.idx.length; k++) {
      const i = g.idx[k], w = g.w[k];
      x[i] += (g.x + g.ox[k] - x[i]) * w;
      y[i] += (g.y + g.oy[k] - y[i]) * w;
      z[i] += (this.grabLift * w - z[i]) * w * 0.5;
    }
  }

  constructor(public width: number, public height: number, public cols: number, public rows: number) {
    const n = (this.n = cols * rows);
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n);
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n);
    this.tx = new Float32Array(n); this.ty = new Float32Array(n);
    this.inv = new Float32Array(n);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        this.tx[i] = (c / (cols - 1)) * width;
        this.ty[i] = (r / (rows - 1)) * height;
        this.inv[i] = r === 0 ? 0 : 1;
      }
    }

    const max = cols * rows * 4;
    this.cA = new Uint16Array(max); this.cB = new Uint16Array(max);
    this.cRest = new Float32Array(max); this.cSlack = new Uint8Array(max);
    const add = (a: number, b: number, slack: boolean) => {
      const k = this.cCount++;
      this.cA[k] = a; this.cB[k] = b; this.cSlack[k] = slack ? 1 : 0;
      this.cRest[k] = Math.hypot(this.tx[a] - this.tx[b], this.ty[a] - this.ty[b]);
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c < cols - 1) add(i, i + 1, false); // weft: rigid
        if (r < rows - 1) {
          add(i, i + cols, true); // warp: resists stretch only → cloth can bunch up
          if (c < cols - 1) { add(i, i + cols + 1, true); add(i + 1, i + cols, true); } // shear
        }
      }
    }
    this.reset();
  }

  reset() {
    this.x.set(this.tx); this.y.set(this.ty); this.z.fill(0);
    this.px.set(this.tx); this.py.set(this.ty); this.pz.fill(0);
  }

  /** Bunched up under the trigger, folded like an accordion, then released. */
  initOpen(dir: number) {
    const { cols, rows } = this;
    const fold = 9 + Math.random() * 4;
    for (let r = 0; r < rows; r++) {
      const f = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const u = c / (cols - 1);
        this.x[i] = this.tx[i] + dir * 26 * f * f + Math.sin(u * Math.PI) * dir * 4 * f;
        this.y[i] = r * 0.8;
        this.z[i] = r === 0 ? 0 : (r % 2 ? 1 : -1) * fold * Math.min(1, f * 3) + Math.sin(u * 5 + r) * 2;
        this.px[i] = this.x[i]; this.py[i] = this.y[i]; this.pz[i] = this.z[i];
      }
    }
    this.gravity = 4200;
    this.settle = 0;
  }

  /** Flat panel that gets yanked back up into the trigger. */
  initClose() {
    this.reset();
    const { cols, rows } = this;
    for (let r = 1; r < rows; r++) {
      const f = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const u = c / (cols - 1);
        // tiny initial velocities in z so it crumples instead of sliding rigidly
        this.pz[i] = this.z[i] - (Math.sin(u * 7.3 + r * 1.7) * 0.9 + Math.cos(u * 3.1 - r) * 0.6) * f * 2;
        this.px[i] = this.x[i] - Math.sin(r * 0.9 + u * 4) * 0.25 * f;
      }
    }
    this.gravity = -5200;
    this.settle = 0;
  }

  step(dt: number) {
    const { x, y, z, px, py, pz, tx, ty, inv, n } = this;
    const g = this.gravity * dt * dt;
    const d = this.damping;
    const s = this.settle;
    const p = this.pointer;

    for (let i = 0; i < n; i++) {
      if (inv[i] === 0) continue;
      const vx = (x[i] - px[i]) * d, vy = (y[i] - py[i]) * d, vz = (z[i] - pz[i]) * d;
      px[i] = x[i]; py[i] = y[i]; pz[i] = z[i];
      x[i] += vx; y[i] += vy + g; z[i] += vz;

      if (p.active) {
        const dx = x[i] - p.x, dy = y[i] - p.y;
        const R = 90;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < R * R) {
          const f = 1 - Math.sqrt(dist2) / R;
          const k = f * f * dt;
          x[i] += p.vx * k * 0.5;
          y[i] += p.vy * k * 0.5;
          z[i] += Math.hypot(p.vx, p.vy) * k * 0.35;
        }
      }

      if (s > 0) {
        x[i] += (tx[i] - x[i]) * s;
        y[i] += (ty[i] - y[i]) * s;
        z[i] -= z[i] * s;
      }
    }

    const { cA, cB, cRest, cSlack, cCount } = this;
    const stiff = this.stiffness;
    for (let it = 0; it < this.iterations; it++) {
      for (let k = 0; k < cCount; k++) {
        const a = cA[k], b = cB[k];
        const dx = x[b] - x[a], dy = y[b] - y[a], dz = z[b] - z[a];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const rest = cRest[k];
        if (cSlack[k] && dist <= rest) continue;
        const wa = inv[a], wb = inv[b], w = wa + wb;
        if (w === 0) continue;
        const diff = ((dist - rest) / (dist * w)) * stiff;
        x[a] += dx * diff * wa; y[a] += dy * diff * wa; z[a] += dz * diff * wa;
        x[b] -= dx * diff * wb; y[b] -= dy * diff * wb; z[b] -= dz * diff * wb;
      }
      this.applyGrab();
    }
  }

  maxError() {
    let m = 0;
    for (let i = 0; i < this.n; i++) {
      const e = Math.abs(this.x[i] - this.tx[i]) + Math.abs(this.y[i] - this.ty[i]) + Math.abs(this.z[i]);
      if (e > m) m = e;
    }
    return m;
  }
}

/* ------------------------------------------------------------------ */

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;
uniform vec2 uRes;
uniform vec2 uOffset;
uniform vec2 uVanish;
uniform float uFocal;
varying vec2 vUv;
varying vec3 vN;
void main() {
  float s = uFocal / (uFocal + aPos.z);
  vec2 p = uOffset + uVanish + (aPos.xy - uVanish) * s;
  vec2 clip = (p / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = aUv;
  vN = aNormal;
}`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  if (n.z > 0.0) n = -n;                    // two-sided
  vec3 V = vec3(0.0, 0.0, -1.0);
  vec3 L = normalize(vec3(-0.35, -0.6, -1.0));
  float flatLit = dot(V, L);
  float lit = max(dot(n, L), 0.0) / flatLit; // == 1.0 when flat → exact handoff
  vec3 H = normalize(L + V);
  float spec = max(pow(max(dot(n, H), 0.0), 48.0) - pow(dot(V, H), 48.0), 0.0) * 0.35;
  float ao = mix(0.86, 1.0, smoothstep(0.55, 0.98, -n.z));
  vec4 t = texture2D(uTex, vUv);
  vec3 col = t.rgb * clamp(lit, 0.55, 1.08) * ao + spec * t.a;
  gl_FragColor = vec4(col, t.a) * uAlpha;
}`;

export class ClothRenderer {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private posBuf: WebGLBuffer;
  private nrmBuf: WebGLBuffer;
  private uvBuf: WebGLBuffer;
  private idxBuf: WebGLBuffer;
  private tex: WebGLTexture;
  private idxCount = 0;
  private pos = new Float32Array(0);
  private nrm = new Float32Array(0);
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private attr: Record<string, number> = {};

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!gl) throw new Error("WebGL unavailable");
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    this.prog = prog;
    for (const u of ["uRes", "uOffset", "uVanish", "uFocal", "uTex", "uAlpha"]) this.loc[u] = gl.getUniformLocation(prog, u);
    for (const a of ["aPos", "aNormal", "aUv"]) this.attr[a] = gl.getAttribLocation(prog, a);
    this.posBuf = gl.createBuffer()!; this.nrmBuf = gl.createBuffer()!;
    this.uvBuf = gl.createBuffer()!; this.idxBuf = gl.createBuffer()!;
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setTexture(src: HTMLCanvasElement) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }

  setMesh(cloth: Cloth) {
    const gl = this.gl;
    const { cols, rows, n } = cloth;
    const uv = new Float32Array(n * 2);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        uv[i * 2] = c / (cols - 1);
        uv[i * 2 + 1] = r / (rows - 1);
      }
    const idx = new Uint16Array((cols - 1) * (rows - 1) * 6);
    let k = 0;
    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < cols - 1; c++) {
        const i = r * cols + c;
        idx[k++] = i; idx[k++] = i + 1; idx[k++] = i + cols;
        idx[k++] = i + 1; idx[k++] = i + cols + 1; idx[k++] = i + cols;
      }
    this.idxCount = k;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    this.pos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
  }

  resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
  }

  render(cloth: Cloth, o: { offsetX: number; offsetY: number; alpha: number; cssW: number; cssH: number }) {
    const gl = this.gl;
    const { x, y, z, cols, rows, n } = cloth;
    const pos = this.pos, nrm = this.nrm;
    for (let i = 0; i < n; i++) { pos[i * 3] = x[i]; pos[i * 3 + 1] = y[i]; pos[i * 3 + 2] = z[i]; }
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const l = c > 0 ? i - 1 : i, rt = c < cols - 1 ? i + 1 : i;
        const u = r > 0 ? i - cols : i, d = r < rows - 1 ? i + cols : i;
        const ex = x[rt] - x[l], ey = y[rt] - y[l], ez = z[rt] - z[l];
        const fx = x[d] - x[u], fy = y[d] - y[u], fz = z[d] - z[u];
        // cross(down, right) → (0,0,-1) when flat (facing the viewer)
        nrm[i * 3] = fy * ez - fz * ey;
        nrm[i * 3 + 1] = fz * ex - fx * ez;
        nrm[i * 3 + 2] = fx * ey - fy * ex;
      }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.prog);

    const bind = (buf: WebGLBuffer, name: string, size: number, data?: Float32Array) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      const a = this.attr[name];
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, size, gl.FLOAT, false, 0, 0);
    };
    bind(this.posBuf, "aPos", 3, pos);
    bind(this.nrmBuf, "aNormal", 3, nrm);
    bind(this.uvBuf, "aUv", 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);

    gl.uniform2f(this.loc.uRes, o.cssW, o.cssH);
    gl.uniform2f(this.loc.uOffset, o.offsetX, o.offsetY);
    gl.uniform2f(this.loc.uVanish, cloth.width / 2, 0);
    gl.uniform1f(this.loc.uFocal, 700);
    gl.uniform1f(this.loc.uAlpha, o.alpha);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.loc.uTex, 0);
    gl.drawElements(gl.TRIANGLES, this.idxCount, gl.UNSIGNED_SHORT, 0);
  }
}

/* ------------------------------------------------------------------ */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Decoded images by absolute URL, so paintPanel can draw rows whose <img> hasn't finished loading yet. */
export const imageCache = new Map<string, HTMLImageElement>();

export function preloadImages(urls: string[]) {
  for (const url of urls) {
    const abs = new URL(url, location.href).href;
    if (imageCache.has(abs)) continue;
    const img = new Image();
    img.decoding = "async";
    img.src = abs;
    imageCache.set(abs, img);
  }
}

const transparent = (c: string) => c === "transparent" || c === "rgba(0, 0, 0, 0)";

/** Rasterise the live panel DOM (exact fonts, positions, scroll offset) into a canvas. */
export function paintPanel(panel: HTMLElement, list: HTMLElement, scale: number): HTMLCanvasElement {
  const pr = panel.getBoundingClientRect();
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(pr.width * scale);
  cv.height = Math.ceil(pr.height * scale);
  const ctx = cv.getContext("2d")!;
  ctx.scale(scale, scale);

  const pcs = getComputedStyle(panel);
  const radius = parseFloat(pcs.borderTopLeftRadius) || 0;
  const bw = parseFloat(pcs.borderTopWidth) || 0;
  roundRect(ctx, 0, 0, pr.width, pr.height, radius);
  ctx.fillStyle = pcs.backgroundColor;
  ctx.fill();
  if (bw > 0) {
    roundRect(ctx, bw / 2, bw / 2, pr.width - bw, pr.height - bw, radius - bw / 2);
    ctx.strokeStyle = pcs.borderTopColor;
    ctx.lineWidth = bw;
    ctx.stroke();
  }

  const lr = list.getBoundingClientRect();
  ctx.save();
  ctx.beginPath();
  ctx.rect(lr.left - pr.left, lr.top - pr.top, lr.width, lr.height);
  ctx.clip();

  list.querySelectorAll<HTMLElement>('[role="option"]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.bottom < lr.top || r.top > lr.bottom) return;
    const ecs = getComputedStyle(el);
    if (!transparent(ecs.backgroundColor)) {
      roundRect(ctx, r.left - pr.left, r.top - pr.top, r.width, r.height, parseFloat(ecs.borderTopLeftRadius) || 0);
      ctx.fillStyle = ecs.backgroundColor;
      ctx.fill();
    }
    // flags (or any decoded <img>) ride along on the cloth texture
    el.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
      const pic = img.complete && img.naturalWidth ? img : imageCache.get(img.src);
      if (!pic || !pic.complete || !pic.naturalWidth) return;
      const ir = img.getBoundingClientRect();
      const ics = getComputedStyle(img);
      ctx.save();
      roundRect(ctx, ir.left - pr.left, ir.top - pr.top, ir.width, ir.height, parseFloat(ics.borderTopLeftRadius) || 0);
      ctx.clip();
      ctx.drawImage(pic, ir.left - pr.left, ir.top - pr.top, ir.width, ir.height);
      ctx.restore();
    });
    const label = el.querySelector<HTMLElement>("[data-label]");
    if (label) {
      const lb = label.getBoundingClientRect();
      const lcs = getComputedStyle(label);
      ctx.font = `${lcs.fontStyle} ${lcs.fontWeight} ${lcs.fontSize} ${lcs.fontFamily}`;
      ctx.fillStyle = lcs.color;
      ctx.textBaseline = "alphabetic";
      const text = label.textContent ?? "";
      const m = ctx.measureText(text);
      const asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
      const baseline = lb.top - pr.top + (lb.height - (asc + desc)) / 2 + asc;
      ctx.fillText(text, lb.left - pr.left, baseline);
    }
    const svg = el.querySelector<SVGSVGElement>("svg");
    if (svg) {
      const sr = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      const s = sr.width / (vb?.width || 24);
      ctx.save();
      ctx.translate(sr.left - pr.left, sr.top - pr.top);
      ctx.scale(s, s);
      ctx.strokeStyle = getComputedStyle(svg).color;
      ctx.lineWidth = parseFloat(svg.getAttribute("stroke-width") ?? "2");
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      svg.querySelectorAll("path").forEach((p) => ctx.stroke(new Path2D(p.getAttribute("d") ?? "")));
      ctx.restore();
    }
  });
  ctx.restore();
  return cv;
}
