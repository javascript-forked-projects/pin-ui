// Pixel-art drawing on top of the paper Sketch renderer.
//
//  - Walls and floors are tiled with block textures (crisp, nearest-neighbour), with thin
//    printed seams in ink so the un-coloured rooms read as a pencil blueprint of blocks.
//  - Pop-ups are voxel builds: every cube face is a texture warped by the same isometric
//    projection the pop-up cards use, so flat paper cards read as solid blocks.

import type { Pt, Sketch } from "./unfold-sketch";
import { tile } from "./unfold-blocks";
import { Model, type Faces } from "./unfold-model";

export type { Faces };

/** One voxel, in room units. 12 blocks span a wall, so the floor grid lines up with the walls. */
export const U = 1 / 12;

/**
 * A textured cuboid in a 3D pop-up model. Position and size are in voxels
 * (x along the right wall, y along the left wall, z up). Textures repeat once per voxel
 * unless `stretch` is set (mob bodies and heads use one texture per face).
 */
export function cuboid(m: Model, x: number, y: number, z: number, dx: number, dy: number, dz: number, f: string | Faces, o: { stretch?: boolean; line?: number; glow?: boolean } = {}) {
  const fc = typeof f === "string" ? { top: f, a: f, b: f } : f;
  m.boxes.push({ x, y, z, dx, dy, dz, f: fc, stretch: o.stretch, glow: o.glow });
}

export type Vox = [number, number, number, string | Faces];

/** A set of unit cubes. */
export function voxels(m: Model, list: Vox[], _o: { line?: number } = {}) {
  for (const [x, y, z, f] of list) cuboid(m, x, y, z, 1, 1, 1, f);
}

/** A crossed pair of pixel planes standing on the floor (flowers, torches, grass). */
export function sprite(m: Model, x: number, y: number, z: number, name: string, h = 1) {
  m.sprites.push({ x, y, z, h, name });
}

// ---------------------------------------------------------------------------
// 2D: walls and floors

/** A textured axis-aligned block on a flat sheet (canvas coords 0..1, y down). */
export function block2d(s: Sketch, name: string, x: number, y: number, w: number, h = w, o: { shade?: number; fog?: [string, number]; line?: number } = {}) {
  const S = s.S;
  const c = s.wash;
  c.save();
  c.globalCompositeOperation = "source-over";
  c.imageSmoothingEnabled = false;
  const x0 = Math.floor(x * S);
  const y0 = Math.floor(y * S);
  const x1 = Math.ceil((x + w) * S);
  const y1 = Math.ceil((y + h) * S);
  c.drawImage(tile(name, o.shade ?? 1, o.fog), x0, y0, x1 - x0, y1 - y0);
  c.restore();
  const line = o.line ?? 0.2;
  if (line > 0) {
    const k = s.ink;
    k.save();
    k.globalAlpha = line;
    k.strokeStyle = "#000";
    k.lineWidth = 1.1 * s.k;
    k.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    k.restore();
  }
}

/** A sprite on a flat sheet. */
export function sprite2d(s: Sketch, name: string, x: number, y: number, size: number, o: { fog?: [string, number] } = {}) {
  const c = s.wash;
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(tile(`sprite:${name}`, 1, o.fog), x * s.S, y * s.S, size * s.S, size * s.S);
  c.restore();
}

/** Banded sky: a gradient quantised into hard steps, like the game's sky at low render distance. */
export function sky(s: Sketch, top: string, bottom: string, bands = 10, from = 0, to = 1) {
  const c = s.wash;
  const S = s.S;
  const a = parseInt(top.slice(1), 16);
  const b = parseInt(bottom.slice(1), 16);
  for (let i = 0; i < bands; i++) {
    const k = i / (bands - 1);
    const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k);
    c.fillStyle = `rgb(${ch(16)},${ch(8)},${ch(0)})`;
    const y0 = from + ((to - from) * i) / bands;
    c.fillRect(0, Math.floor(y0 * S), S, Math.ceil(((to - from) / bands) * S) + 1);
  }
}

/** A plain pixel rectangle in the wash (sun, clouds, stars, glows). */
export function px(s: Sketch, x: number, y: number, w: number, h: number, color: string, alpha = 1) {
  const c = s.wash;
  c.save();
  c.globalAlpha = alpha;
  c.fillStyle = color;
  c.fillRect(Math.round(x * s.S), Math.round(y * s.S), Math.max(1, Math.round(w * s.S)), Math.max(1, Math.round(h * s.S)));
  c.restore();
}

/** Ink rectangle outline (for the blueprint version of big shapes). */
export function inkRect(s: Sketch, x: number, y: number, w: number, h: number, alpha = 0.8, lw = 2) {
  const c = s.ink;
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = "#000";
  c.lineWidth = lw * s.k;
  c.strokeRect(x * s.S, y * s.S, w * s.S, h * s.S);
  c.restore();
}

/** Ink polyline (silhouettes). */
export function inkLine(s: Sketch, pts: Pt[], alpha = 0.9, lw = 2.2) {
  const c = s.ink;
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = "#000";
  c.lineWidth = lw * s.k;
  c.lineJoin = "miter";
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x * s.S, y * s.S) : c.moveTo(x * s.S, y * s.S)));
  c.stroke();
  c.restore();
}

/** A soft radial light in the wash (lava glow, portal light, lanterns). */
export function glow(s: Sketch, x: number, y: number, r: number, color: string, alpha = 0.5) {
  const c = s.wash;
  const g = c.createRadialGradient(x * s.S, y * s.S, 0, x * s.S, y * s.S, r * s.S);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.save();
  c.globalAlpha = alpha;
  c.globalCompositeOperation = "screen";
  c.fillStyle = g;
  c.fillRect((x - r) * s.S, (y - r) * s.S, 2 * r * s.S, 2 * r * s.S);
  c.restore();
}

export type Side = "left" | "right";

/**
 * Terrain on a wall: columns of blocks whose height follows `height(d)`, where d is the
 * distance from the room's corner in blocks, so both walls meet seamlessly in the corner.
 * `layers` lists the block types from the surface down.
 */
export function terrain(
  s: Sketch,
  side: Side,
  o: { size: number; height: (d: number) => number; layers: [string, number][]; base: string; fog?: [string, number]; line?: number; silhouette?: number; floor?: number },
) {
  const cols = Math.ceil(1 / o.size);
  const floor = o.floor ?? 1;
  const tops: Pt[] = [];
  for (let d = 0; d < cols; d++) {
    const h = Math.max(0, Math.round(o.height(d)));
    const x = side === "left" ? 1 - (d + 1) * o.size : d * o.size;
    for (let k = 0; k < h; k++) {
      const depth = h - 1 - k;
      let name = o.base;
      let acc = 0;
      for (const [n, thick] of o.layers) {
        if (depth < acc + thick) {
          name = n;
          break;
        }
        acc += thick;
      }
      block2d(s, name, x, floor - (k + 1) * o.size, o.size, o.size, { fog: o.fog, line: o.line ?? 0.16 });
    }
    const yTop = floor - h * o.size;
    tops.push([x, yTop], [x + o.size, yTop]);
  }
  if (side === "left") tops.reverse();
  if ((o.silhouette ?? 0.7) > 0) inkLine(s, tops, o.silhouette ?? 0.7, 2.2);
}

/** Simple value noise for terrain heights. */
export function hills(seed: number, base: number, amp: number, freq = 0.35) {
  return (d: number) => base + amp * (0.6 * Math.sin(d * freq + seed) + 0.4 * Math.sin(d * freq * 2.3 + seed * 1.7));
}

/** A blocky cloud: rows of white rectangles. */
export function cloud(s: Sketch, x: number, y: number, w: number, color = "#ffffff", alpha = 0.95) {
  const h = w * 0.18;
  px(s, x, y, w, h, color, alpha);
  px(s, x + w * 0.15, y - h, w * 0.5, h, color, alpha);
  px(s, x + w * 0.25, y + h, w * 0.6, h * 0.8, color, alpha * 0.9);
  inkRect(s, x, y, w, h, 0.35, 1.4);
}

/** A field of 2D floor tiles. Floor canvas: room point (xa, xb) ↦ (xa, 1 − xb). */
export function floorGrid(s: Sketch, pick: (i: number, j: number) => string, line = 0.16) {
  const n = Math.round(1 / U);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) block2d(s, pick(i, j), i * U, 1 - (j + 1) * U, U, U, { line });
}

/** Overlay a sprite lying flat on a floor cell (petals, flowers seen from above). */
export function floorSprite(s: Sketch, name: string, i: number, j: number) {
  sprite2d(s, name, i * U, 1 - (j + 1) * U, U);
}
