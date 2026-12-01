// The two pop-up books: Biomes and Portals. Four rooms each, all drawn in code.
//
// Canvas conventions (inherited from the fold engine, all 0..1, y down):
//   left wall  – the room's corner is at x = 1, the floor at y = 1
//   right wall – the room's corner is at x = 0, the floor at y = 1
//   floor      – room point (xa, xb) ↦ (xa, 1 − xb); see floorGrid
//   pop-ups    – voxel builds in room voxels: x = along the right wall, y = along the left wall

import { Model, layers } from "./unfold-model";
import type { Sketch } from "./unfold-sketch";
import { isoBlockIcon, tile } from "./unfold-blocks";
import {
  U,
  block2d,
  cloud,
  cuboid,
  floorGrid,
  floorSprite,
  glow,
  hills,
  inkLine,
  inkRect,
  px,
  sky,
  sprite,
  sprite2d,
  terrain,
  voxels,
  type Faces,
  type Side,
  type Vox,
} from "./unfold-pixel";

export type Room = {
  name: string;
  mood: string;
  icon: [string, string, string]; // hotbar block: top, left, right
  left: (s: Sketch) => void;
  right: (s: Sketch) => void;
  floor: (s: Sketch) => void;
  popups: Model[];
  /** an Ender Dragon circles this room */
  dragon?: boolean;
};
export type ThemeId = "biomes" | "portals";
export type Theme = {
  id: ThemeId;
  label: string;
  title: string;
  subtitle: string;
  ink: string;
  rooms: Room[];
  front: (s: Sketch) => void;
  back: (s: Sketch) => void;
};

// ---------------------------------------------------------------------------
// helpers

const h3 = (x: number, y: number, z: number) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 1000 / 1000;
const LOG: Faces = { top: "oak_log_top", a: "oak_log", b: "oak_log" };
const SPRUCE: Faces = { top: "oak_log_top", a: "spruce_log", b: "spruce_log" };
const CHERRY: Faces = { top: "oak_log_top", a: "cherry_log", b: "cherry_log" };
const GRASS_BLOCK: Faces = { top: "grass_top", a: "grass_side", b: "grass_side" };
const SNOW_BLOCK: Faces = { top: "snow", a: "snow_side", b: "snow_side" };

const xOf = (side: Side, d: number, size: number) => (side === "left" ? 1 - (d + 1) * size : d * size);

/** A little 2D tree standing on a wall's terrain. */
function tree2d(s: Sketch, side: Side, d: number, groundRows: number, size: number, kind: "oak" | "spruce" | "cherry" | "snowy", fog?: [string, number]) {
  const x = xOf(side, d, size);
  const ground = 1 - groundRows * size;
  const trunk = kind === "oak" ? "oak_log" : kind === "cherry" ? "cherry_log" : "spruce_log";
  const leaf = kind === "oak" ? "oak_leaves" : kind === "cherry" ? "cherry_leaves" : kind === "snowy" ? "snowy_spruce_leaves" : "spruce_leaves";
  const tall = kind === "spruce" || kind === "snowy" ? 4 : 3;
  for (let k = 0; k < tall; k++) block2d(s, trunk, x, ground - (k + 1) * size, size, size, { fog, line: 0.18 });
  if (kind === "spruce" || kind === "snowy") {
    const rows = [2, 1, 2, 1, 0];
    rows.forEach((r, i) => {
      for (let dx = -r; dx <= r; dx++) block2d(s, i === rows.length - 1 || dx !== 0 || i > 2 ? leaf : leaf, x + dx * size, ground - (i + 2) * size, size, size, { fog, line: 0.18 });
    });
    block2d(s, kind === "snowy" ? "snow" : leaf, x, ground - (rows.length + 2) * size, size, size, { fog, line: 0.18 });
  } else {
    const w = kind === "cherry" ? 3 : 2;
    for (let r = 0; r < 2; r++) for (let dx = -w; dx <= w; dx++) block2d(s, leaf, x + dx * size, ground - (tall + r) * size, size, size, { fog, line: 0.18 });
    for (let dx = -1; dx <= 1; dx++) block2d(s, leaf, x + dx * size, ground - (tall + 2) * size, size, size, { fog, line: 0.18 });
  }
}

function sun(s: Sketch, x: number, y: number, r: number, color = "#fff6b8", core = "#ffffff") {
  glow(s, x + r / 2, y + r / 2, r * 2.4, color, 0.6);
  px(s, x, y, r, r, color);
  px(s, x + r * 0.2, y + r * 0.2, r * 0.6, r * 0.6, core);
  inkRect(s, x, y, r, r, 0.85, 2);
}

function moon(s: Sketch, x: number, y: number, r: number) {
  glow(s, x + r / 2, y + r / 2, r * 2.2, "#c8d4ff", 0.45);
  px(s, x, y, r, r, "#eef0dc");
  px(s, x + r * 0.15, y + r * 0.2, r * 0.25, r * 0.25, "#c9cbb4");
  px(s, x + r * 0.6, y + r * 0.55, r * 0.2, r * 0.2, "#c9cbb4");
  px(s, x + r * 0.35, y + r * 0.65, r * 0.15, r * 0.15, "#d6d8c2");
  inkRect(s, x, y, r, r, 0.85, 2);
}

function stars(s: Sketch, n: number, maxY: number, color = "#ffffff") {
  for (let i = 0; i < n; i++) {
    const x = s.r();
    const y = s.r() * maxY;
    const sz = s.r() < 0.15 ? 0.008 : 0.0045;
    px(s, x, y, sz, sz, color, 0.6 + s.r() * 0.4);
  }
}

function specks(s: Sketch, n: number, y0: number, y1: number, colors: string[], size = 0.006) {
  for (let i = 0; i < n; i++) px(s, s.r(), y0 + s.r() * (y1 - y0), size, size, colors[Math.floor(s.r() * colors.length)], 0.85);
}

// voxel models ------------------------------------------------------------------

function oakTree(x: number, y: number, tall = 4): Vox[] {
  const v: Vox[] = [];
  for (let k = 0; k < tall; k++) v.push([x, y, k, LOG]);
  for (let k = tall - 1; k <= tall; k++)
    for (let dx = -2; dx <= 2; dx++)
      for (let dy = -2; dy <= 2; dy++) {
        if (dx === 0 && dy === 0 && k < tall) continue;
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2 && h3(x + dx, y + dy, k) < 0.6) continue;
        v.push([x + dx, y + dy, k, "oak_leaves"]);
      }
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      if (Math.abs(dx) === 1 && Math.abs(dy) === 1 && h3(x + dx, y + dy, tall + 1) < 0.5) continue;
      v.push([x + dx, y + dy, tall + 1, "oak_leaves"]);
    }
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) v.push([x + dx, y + dy, tall + 2, "oak_leaves"]);
  return v;
}

function spruceTree(x: number, y: number, h: number, snowy: boolean): Vox[] {
  const v: Vox[] = [];
  const leaf: string | Faces = snowy ? { top: "snow", a: "snowy_spruce_leaves", b: "snowy_spruce_leaves" } : "spruce_leaves";
  for (let k = 0; k < h; k++) v.push([x, y, k, SPRUCE]);
  for (let k = 2; k <= h; k++) {
    const fromTop = h - k;
    const r = fromTop <= 1 ? 1 : fromTop % 2 === 0 ? 1 : 2;
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++) {
        if (Math.abs(dx) + Math.abs(dy) > r + (r === 2 ? 1 : 0)) continue;
        if (dx === 0 && dy === 0 && k < h) continue;
        v.push([x + dx, y + dy, k, leaf]);
      }
  }
  v.push([x, y, h + 1, leaf]);
  return v;
}

function cherryTree(x: number, y: number): Vox[] {
  const v: Vox[] = [];
  for (const [a, b, c] of [[0, 0, 0], [0, 0, 1], [0, 0, 2], [1, 0, 3], [1, 1, 4]]) v.push([x + a, y + b, c, CHERRY]);
  const cx = x + 1;
  const cy = y + 1;
  const layers: [number, number, number][] = [
    [4, 3.3, 2.8],
    [5, 3.7, 3.1],
    [6, 2.5, 2.1],
  ];
  for (const [k, rx, ry] of layers)
    for (let dx = -4; dx <= 4; dx++)
      for (let dy = -4; dy <= 4; dy++) {
        if ((dx / rx) ** 2 + (dy / ry) ** 2 > 1) continue;
        if (dx === 0 && dy === 0 && k === 4) continue;
        v.push([cx + dx, cy + dy, k, "cherry_leaves"]);
      }
  // drooping leaves on the rim
  for (let dx = -3; dx <= 3; dx++)
    for (let dy = -3; dy <= 3; dy++) {
      const e = (dx / 3.3) ** 2 + (dy / 2.8) ** 2;
      if (e > 0.6 && e <= 1 && h3(dx, dy, 3) < 0.4) v.push([cx + dx, cy + dy, 3, "cherry_leaves"]);
    }
  return v;
}

function sheep(iso: Model, x: number, y: number, wool = "wool") {
  for (const [a, b] of [[0.1, 0.1], [1.05, 0.1], [0.1, 0.6], [1.05, 0.6]]) cuboid(iso, x + a, y + b, 0, 0.28, 0.28, 0.62, "sheep_leg", { stretch: true, line: 0.2 });
  cuboid(iso, x, y, 0.6, 1.45, 0.98, 0.85, wool, { stretch: true, line: 0.3 });
  cuboid(iso, x + 1.25, y + 0.17, 0.95, 0.66, 0.64, 0.64, { top: wool, a: "sheep_face", b: wool }, { stretch: true, line: 0.3 });
}

function snowGolem(iso: Model, x: number, y: number) {
  cuboid(iso, x + 0.42, y - 0.55, 1.18, 0.12, 0.65, 0.12, "spruce_log", { stretch: true });
  cuboid(iso, x + 0.05, y + 0.05, 0, 0.9, 0.9, 0.9, "snow", { stretch: true });
  cuboid(iso, x + 0.12, y + 0.12, 0.9, 0.76, 0.76, 0.72, "snow", { stretch: true });
  cuboid(iso, x + 0.42, y + 0.88, 1.18, 0.12, 0.65, 0.12, "spruce_log", { stretch: true });
  cuboid(iso, x + 0.1, y + 0.1, 1.62, 0.8, 0.8, 0.8, { top: "pumpkin_top", a: "pumpkin_face", b: "pumpkin" }, { stretch: true });
}

function cactus(iso: Model, x: number, y: number, h: number) {
  cuboid(iso, x + 0.06, y + 0.06, 0, 0.88, 0.88, h, { top: "cactus_top", a: "cactus", b: "cactus" });
}

function netherPortal(x: number, y: number, frame = "obsidian", w = 4, h = 5): Vox[] {
  const v: Vox[] = [];
  for (let i = 0; i < w; i++)
    for (let k = 0; k < h; k++) {
      const edge = i === 0 || i === w - 1 || k === 0 || k === h - 1;
      if (edge) v.push([x + i, y, k, (i + k) % 5 === 2 && frame === "obsidian" ? "crying_obsidian" : frame]);
    }
  return v;
}

function portalPanes(iso: Model, x: number, y: number, w: number, h: number) {
  cuboid(iso, x, y + 0.4, 1, w, 0.2, h, "portal", { glow: true, line: 0.12 });
}

function enderman(iso: Model, x: number, y: number) {
  const B = "enderman";
  cuboid(iso, x + 0.2, y - 0.32, 1.0, 0.24, 0.24, 2.05, B, { stretch: true, line: 0.15 });
  cuboid(iso, x + 0.2, y + 0.05, 0, 0.26, 0.26, 2.0, B, { stretch: true, line: 0.15 });
  cuboid(iso, x + 0.2, y + 0.55, 0, 0.26, 0.26, 2.0, B, { stretch: true, line: 0.15 });
  cuboid(iso, x + 0.1, y, 2.0, 0.45, 0.85, 1.1, B, { stretch: true, line: 0.15 });
  cuboid(iso, x - 0.08, y + 0.0, 3.1, 0.85, 0.85, 0.85, { top: B, a: "enderman_face", b: B }, { stretch: true, line: 0.15 });
  cuboid(iso, x + 0.2, y + 0.88, 1.0, 0.24, 0.24, 2.05, B, { stretch: true, line: 0.15 });
}

function ghast(iso: Model, x: number, y: number, z: number) {
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const len = 1.1 + h3(i, j, 7) * 1.4;
      cuboid(iso, x + 0.35 + i * 0.95, y + 0.35 + j * 0.95, z - len, 0.3, 0.3, len, "ghast", { stretch: true, line: 0.2 });
    }
  cuboid(iso, x, y, z, 3, 3, 3, { top: "ghast", a: "ghast_face", b: "ghast" }, { stretch: true, line: 0.3 });
}

/**
 * The Warden, built to the game's proportions (pixels ÷ 16): stubby legs, a broad torso with
 * a glowing ribcage of souls, long arms, an eyeless head and the two tendrils on top.
 * It faces +x (towards the right-front of the room).
 */
function warden(iso: Model, x: number, y: number) {
  const LIMB = { top: "warden_hide", a: "warden_limb", b: "warden_limb" };
  const S = 1.12; // a touch larger than life so it reads at book scale
  const c = (a0: number, b0: number, h0: number, da: number, db: number, dh: number, f: string | Faces, o: { glow?: boolean } = {}) =>
    cuboid(iso, x + a0 * S, y + b0 * S, h0 * S, da * S, db * S, dh * S, f, { stretch: true, ...o });
  // far arm (−b side), drawn first
  c(0.1, -0.5, 0.36, 0.5, 0.5, 1.76, LIMB);
  // legs (6×13×6 px)
  c(0.16, 0.12, 0, 0.375, 0.375, 0.81, LIMB);
  c(0.16, 0.6, 0, 0.375, 0.375, 0.81, LIMB);
  // torso (18×21×11 px) with the ribcage on its front
  c(0, -0.06, 0.81, 0.69, 1.125, 1.31, { top: "warden_hide", a: "warden_chest", b: "warden_hide" });
  // the souls glow through the chest, pulsing
  c(0.69, 0.33, 1.2, 0.012, 0.42, 0.46, "warden_souls", { glow: true });
  // head (16×16×10 px): no eyes, wide jaw
  c(0.03, 0.0, 2.12, 0.625, 1.0, 1.0, { top: "warden_hide", a: "warden_face", b: "warden_hide" });
  // tendrils (the "ears"): flat, glowing, angled up and out from the top of the head
  c(0.27, -0.72, 2.78, 0.06, 0.74, 0.82, "warden_tendril", { glow: true });
  c(0.27, 0.98, 2.78, 0.06, 0.74, 0.82, "warden_tendril", { glow: true });
  // near arm (+b side), in front of the torso
  c(0.1, 1.065, 0.36, 0.5, 0.5, 1.76, LIMB);
}

/** An end crystal hovering above a block (a real spinning cube in 3D). */
function endCrystal(iso: Model, x: number, y: number, z: number) {
  iso.crystals.push({ x, y, z });
}

// ---------------------------------------------------------------------------
// BIOMES

const SKY_DAY: [string, string] = ["#79a6ff", "#cfe2ff"];

const plains: Room = {
  name: "Plains",
  mood: "rolling grass, wandering sheep, one lonely oak",
  icon: ["grass_top", "grass_side", "grass_side"],
  left(s) {
    sky(s, ...SKY_DAY, 12);
    sun(s, 0.2, 0.1, 0.1);
    cloud(s, 0.48, 0.18, 0.26);
    cloud(s, 0.05, 0.34, 0.18);
    const fog: [string, number] = ["#cfe2ff", 0.45];
    terrain(s, "left", { size: U / 2, height: hills(1, 9, 3), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    tree2d(s, "left", 14, 10, U / 2, "oak", fog);
    tree2d(s, "left", 20, 9, U / 2, "oak", fog);
    terrain(s, "left", { size: U, height: hills(3, 3, 1, 0.6), layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
  },
  right(s) {
    sky(s, ...SKY_DAY, 12);
    cloud(s, 0.3, 0.12, 0.3);
    cloud(s, 0.7, 0.26, 0.2);
    const fog: [string, number] = ["#cfe2ff", 0.45];
    terrain(s, "right", { size: U / 2, height: hills(1, 9, 3), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    tree2d(s, "right", 6, 9, U / 2, "oak", fog);
    tree2d(s, "right", 17, 10, U / 2, "oak", fog);
    terrain(s, "right", { size: U, height: hills(3, 3, 1, 0.6), layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
    for (const [d, f] of [[7, "poppy"], [9, "dandelion"]] as const) sprite2d(s, f, xOf("right", d, U), 1 - 4 * U - U * 0.9, U * 0.9);
  },
  floor(s) {
    floorGrid(s, (i, j) => ((i * 7 + j * 3) % 23 === 0 ? "dirt" : "grass_top"));
    for (const [i, j, f] of [[9, 3, "poppy"], [2, 9, "dandelion"], [10, 10, "cornflower"], [6, 1, "poppy"]] as const) floorSprite(s, f, i, j);
  },
  popups: layers(
    [
      (iso) => voxels(iso, oakTree(3, 3)),
      (iso) => {
        sheep(iso, 6.5, 6.2);
        sprite(iso, 9.2, 3.5, 0, "poppy", 0.9);
        sprite(iso, 4.4, 8.6, 0, "dandelion", 0.9);
        sprite(iso, 10.4, 7.4, 0, "grass", 1);
        sprite(iso, 2.5, 6.5, 0, "cornflower", 0.9);
        sprite(iso, 8.8, 10.2, 0, "grass", 1);
      },
    ],
    7,
  ),
};

const desert: Room = {
  name: "Desert",
  mood: "endless dunes, cacti and an old sandstone well",
  icon: ["sand", "sand", "sand"],
  left(s) {
    sky(s, "#7fb4f2", "#f7e9c4", 12);
    sun(s, 0.55, 0.08, 0.13, "#fff2a8");
    const fog: [string, number] = ["#f3e3bc", 0.4];
    terrain(s, "left", { size: U / 2, height: hills(2, 8, 2, 0.25), layers: [["sand", 3]], base: "sandstone", fog, line: 0.08, silhouette: 0.45 });
    // a distant desert pyramid
    const base = 1 - 8 * (U / 2);
    for (let row = 0; row < 6; row++)
      for (let c = row; c < 11 - row; c++) block2d(s, row === 3 ? "pumpkin" : "sandstone", 0.06 + c * (U / 2), base - (row + 1) * (U / 2), U / 2, U / 2, { fog: ["#f3e3bc", 0.3], line: 0.12 });
    terrain(s, "left", { size: U, height: hills(4, 2.5, 0.8, 0.5), layers: [["sand", 2]], base: "sandstone" });
  },
  right(s) {
    sky(s, "#7fb4f2", "#f7e9c4", 12);
    const fog: [string, number] = ["#f3e3bc", 0.4];
    terrain(s, "right", { size: U / 2, height: hills(2, 8, 2, 0.25), layers: [["sand", 3]], base: "sandstone", fog, line: 0.08, silhouette: 0.45 });
    for (const [d, h] of [[8, 3], [15, 2], [19, 4]])
      for (let k = 0; k < h; k++) block2d(s, "cactus", xOf("right", d, U / 2), 1 - (8 + k + 1) * (U / 2), U / 2, U / 2, { fog, line: 0.12 });
    terrain(s, "right", { size: U, height: hills(4, 2.5, 0.8, 0.5), layers: [["sand", 2]], base: "sandstone" });
    sprite2d(s, "dead_bush", xOf("right", 6, U), 1 - 3 * U - U * 0.9, U * 0.9);
  },
  floor(s) {
    floorGrid(s, (i, j) => (i >= 6 && i <= 8 && j >= 6 && j <= 8 ? (i === 7 && j === 7 ? "water" : "sandstone_top") : (i * 5 + j * 11) % 29 === 0 ? "sandstone_top" : "sand"));
  },
  popups: layers(
    [
      (iso) => {
        cactus(iso, 2, 2, 3);
        cactus(iso, 9, 1, 2);
        sprite(iso, 4.5, 1.5, 0, "dead_bush", 1);
      },
      (iso) => {
        // the desert well: a sandstone basin, four posts and a slab roof
        const W: Vox[] = [];
        for (let i = 6; i <= 8; i++)
          for (let j = 6; j <= 8; j++) if (!(i === 7 && j === 7)) W.push([i, j, 0, { top: "sandstone_top", a: "sandstone", b: "sandstone" }]);
        for (const [i, j] of [[6, 6], [8, 6], [6, 8], [8, 8]]) {
          W.push([i, j, 1, { top: "sandstone_top", a: "sandstone", b: "sandstone" }]);
          W.push([i, j, 2, { top: "sandstone_top", a: "sandstone", b: "sandstone" }]);
        }
        for (let i = 6; i <= 8; i++) for (let j = 6; j <= 8; j++) W.push([i, j, 3, { top: "sandstone_top", a: "sandstone", b: "sandstone" }]);
        voxels(iso, W);
      },
      (iso) => {
        cactus(iso, 10, 8, 1);
        sprite(iso, 3.5, 9.5, 0, "dead_bush", 1);
        sprite(iso, 10.5, 4.5, 0, "dead_bush", 0.9);
      },
    ],
    7,
  ),
};

const snowy: Room = {
  name: "Snowy Taiga",
  mood: "spruce forests, powder snow and a frosty friend",
  icon: ["snow", "snow_side", "snow_side"],
  left(s) {
    sky(s, "#a9c6ea", "#eef4fb", 12);
    const fog: [string, number] = ["#e6eef8", 0.45];
    terrain(s, "left", { size: U / 2, height: (d) => 13 + 6 * Math.sin(d * 0.22 + 1) + 2 * Math.sin(d * 0.7), layers: [["snow", 1], ["stone", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    terrain(s, "left", { size: U, height: hills(5, 3, 1, 0.5), layers: [["snow_side", 1], ["dirt", 1]], base: "stone" });
    tree2d(s, "left", 7, 3, U * 0.75, "snowy");
    specks(s, 70, 0, 0.7, ["#ffffff"], 0.007);
  },
  right(s) {
    sky(s, "#a9c6ea", "#eef4fb", 12);
    const fog: [string, number] = ["#e6eef8", 0.45];
    terrain(s, "right", { size: U / 2, height: (d) => 13 + 6 * Math.sin(d * 0.22 + 1) + 2 * Math.sin(d * 0.7), layers: [["snow", 1], ["stone", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    terrain(s, "right", { size: U, height: hills(5, 3, 1, 0.5), layers: [["snow_side", 1], ["dirt", 1]], base: "stone" });
    tree2d(s, "right", 12, 4, U * 0.75, "snowy");
    specks(s, 70, 0, 0.7, ["#ffffff"], 0.007);
  },
  floor(s) {
    floorGrid(s, (i, j) => (i >= 8 && j <= 2 ? "ice" : (i * 3 + j * 7) % 31 === 0 ? "gravel" : "snow"));
  },
  popups: layers(
    [
      (iso) => voxels(iso, [...spruceTree(3, 3, 7, true), ...spruceTree(9, 1, 5, true)]),
      (iso) => {
        snowGolem(iso, 7, 7);
        voxels(iso, [[2, 9, 0, SNOW_BLOCK], [3, 9, 0, SNOW_BLOCK], [2, 10, 0, SNOW_BLOCK]]);
      },
    ],
    7,
  ),
};

const cherry: Room = {
  name: "Cherry Grove",
  mood: "pink petals drifting on a mountain breeze",
  icon: ["cherry_leaves", "cherry_leaves", "cherry_leaves"],
  left(s) {
    sky(s, "#9cc0ff", "#ffe4f0", 12);
    sun(s, 0.25, 0.12, 0.09, "#fff1f6");
    const fog: [string, number] = ["#fbe3ef", 0.4];
    terrain(s, "left", { size: U / 2, height: hills(7, 10, 3, 0.3), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    tree2d(s, "left", 6, 11, U / 2, "cherry", fog);
    tree2d(s, "left", 17, 10, U / 2, "cherry", fog);
    terrain(s, "left", { size: U, height: hills(1, 3, 1, 0.55), layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
    specks(s, 60, 0.05, 0.85, ["#f4b0cf", "#df82ae", "#fde0ec"], 0.008);
  },
  right(s) {
    sky(s, "#9cc0ff", "#ffe4f0", 12);
    cloud(s, 0.55, 0.15, 0.22, "#fff7fb");
    const fog: [string, number] = ["#fbe3ef", 0.4];
    terrain(s, "right", { size: U / 2, height: hills(7, 10, 3, 0.3), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.45 });
    tree2d(s, "right", 11, 11, U / 2, "cherry", fog);
    terrain(s, "right", { size: U, height: hills(1, 3, 1, 0.55), layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
    specks(s, 60, 0.05, 0.85, ["#f4b0cf", "#df82ae", "#fde0ec"], 0.008);
  },
  floor(s) {
    floorGrid(s, () => "grass_top");
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if (h3(i, j, 1) < 0.45) floorSprite(s, "petals", i, j);
  },
  popups: layers(
    [
      (iso) => voxels(iso, cherryTree(3, 2)),
      (iso) => {
        sheep(iso, 7, 7.5, "pink_wool");
        sprite(iso, 10.3, 4, 0, "grass", 1);
        sprite(iso, 3.5, 9.8, 0, "poppy", 0.9);
      },
    ],
    7,
  ),
};

// ---------------------------------------------------------------------------
// PORTALS

const overworld: Room = {
  name: "Overworld",
  mood: "light the obsidian frame — every journey starts here",
  icon: ["grass_top", "grass_side", "grass_side"],
  left(s) {
    sky(s, "#0b1230", "#3d4f86", 12);
    stars(s, 90, 0.55);
    moon(s, 0.6, 0.1, 0.1);
    const night = 0.62;
    const fog: [string, number] = ["#2c3a68", 0.45];
    terrain(s, "left", { size: U / 2, height: hills(2, 8, 2), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.4 });
    // a village house with a lit window
    const hx = 0.1;
    const hb = 1 - 3 * U;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) block2d(s, r === 0 && c === 1 ? "oak_log" : "oak_planks", hx + c * U, hb - (r + 1) * U, U, U, { shade: night });
    for (let c = -1; c < 5; c++) block2d(s, "oak_log", hx + c * U, hb - 4 * U, U, U, { shade: 0.5 });
    for (let c = 0; c < 4; c++) block2d(s, "oak_log", hx + c * U, hb - 5 * U, U, U, { shade: 0.5 });
    px(s, hx + 2.2 * U, hb - 2.6 * U, U * 0.6, U * 0.6, "#ffd36b");
    glow(s, hx + 2.5 * U, hb - 2.3 * U, U * 1.6, "#ffb84a", 0.7);
    terrain(s, "left", { size: U, height: () => 3, layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
  },
  right(s) {
    sky(s, "#0b1230", "#3d4f86", 12);
    stars(s, 90, 0.55);
    const fog: [string, number] = ["#2c3a68", 0.45];
    terrain(s, "right", { size: U / 2, height: hills(2, 8, 2), layers: [["grass_top", 1], ["dirt", 2]], base: "stone", fog, line: 0.08, silhouette: 0.4 });
    tree2d(s, "right", 15, 9, U / 2, "oak", fog);
    tree2d(s, "right", 9, 8, U / 2, "oak", fog);
    terrain(s, "right", { size: U, height: hills(6, 3, 0.8, 0.6), layers: [["grass_side", 1], ["dirt", 1]], base: "stone" });
    glow(s, 0.6, 0.72, 0.28, "#a65cff", 0.5);
  },
  floor(s) {
    floorGrid(s, (i, j) => ((i === 6 || i === 7) && j >= 2 ? "gravel" : "grass_top"));
    for (const [i, j, f] of [[10, 5, "poppy"], [4, 4, "dandelion"], [10, 10, "cornflower"]] as const) floorSprite(s, f, i, j);
  },
  popups: layers(
    [
      (iso) => {
        voxels(iso, netherPortal(5, 1));
        portalPanes(iso, 6, 1, 2, 3);
        sprite(iso, 4.3, 2.4, 0, "torch", 1);
        sprite(iso, 9.5, 2.2, 0, "torch", 1);
      },
      (iso) => voxels(iso, oakTree(2, 8, 4)),
      (iso) => {
        sprite(iso, 9.5, 8.5, 0, "grass", 1);
        sprite(iso, 2.2, 9.2, 0, "poppy", 0.9);
        sprite(iso, 6.8, 9.8, 0, "grass", 1);
      },
    ],
    7,
  ),
};

const nether: Room = {
  name: "The Nether",
  mood: "lava seas, wailing ghasts and glowstone skies",
  icon: ["netherrack", "netherrack", "netherrack"],
  left(s) {
    sky(s, "#200606", "#7a1d10", 12);
    specks(s, 50, 0, 0.9, ["#ff8a3a", "#ffcc66"], 0.005);
    const fog: [string, number] = ["#5a140c", 0.4];
    terrain(s, "left", { size: U / 2, height: hills(4, 12, 4, 0.3), layers: [["netherrack", 6]], base: "netherrack", fog, line: 0.08, silhouette: 0.4 });
    // lavafall
    for (let k = 0; k < 18; k++) block2d(s, "lava", 0.34, k * (U / 2), U / 2, U / 2, { line: 0.05 });
    glow(s, 0.36, 0.6, 0.18, "#ff7a1a", 0.6);
    // glowstone hanging from the roof
    for (const [c, n] of [[1, 2], [2, 3], [3, 1], [12, 2], [13, 1]]) for (let k = 0; k < n; k++) block2d(s, "glowstone", c * (U / 2), k * (U / 2), U / 2, U / 2, { line: 0.12 });
    glow(s, 0.1, 0.06, 0.15, "#ffd36b", 0.55);
    terrain(s, "left", { size: U, height: hills(2, 2, 1, 0.6), layers: [["netherrack", 2]], base: "netherrack" });
  },
  right(s) {
    sky(s, "#200606", "#7a1d10", 12);
    specks(s, 50, 0, 0.9, ["#ff8a3a", "#ffcc66"], 0.005);
    const fog: [string, number] = ["#5a140c", 0.35];
    // a nether fortress bridge
    const y = 0.42;
    for (let c = 0; c < 24; c++) block2d(s, "nether_bricks", c * (U / 2), y, U / 2, U / 2, { fog, line: 0.12 });
    for (const c of [4, 13, 21]) for (let k = 1; k < 14; k++) block2d(s, "nether_bricks", c * (U / 2), y + k * (U / 2), U / 2, U / 2, { fog, line: 0.12 });
    inkLine(s, [[0, y], [1, y]], 0.7);
    // lava sea
    for (let c = 0; c < 12; c++) block2d(s, "lava", c * U, 1 - 2 * U, U, U, { line: 0.06 });
    glow(s, 0.5, 0.86, 0.5, "#ff7a1a", 0.5);
    terrain(s, "right", { size: U, height: (d) => (d < 3 ? 3 : d > 9 ? 4 : 1), layers: [["netherrack", 2]], base: "netherrack" });
  },
  floor(s) {
    floorGrid(s, (i, j) => {
      if (i >= 8 && j >= 1 && j <= 4 && !(i === 8 && j === 1)) return "lava";
      if (i <= 3 && j >= 8) return "soul_sand";
      return h3(i, j, 2) < 0.25 ? "crimson_nylium" : "netherrack";
    });
  },
  popups: layers(
    [
      (iso) => {
        const M: Vox[] = [];
        for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
          const h = Math.max(1, 3 - i - Math.floor(j / 2));
          for (let k = 0; k < h; k++) M.push([i, j, k, "netherrack"]);
        }
        M.push([0, 0, 3, "glowstone"], [1, 0, 2, "shroomlight"]);
        for (let k = 0; k < 4; k++) M.push([1, 9, k, "nether_bricks"]);
        M.push([1, 9, 4, "glowstone"]);
        voxels(iso, M);
        ghast(iso, 5, 2.5, 5.2);
      },
      (iso) => {
        sprite(iso, 6, 7, 0, "crimson_fungus", 1.1);
        sprite(iso, 4.2, 9.3, 0, "crimson_fungus", 0.9);
        voxels(iso, [[9, 8, 0, "netherrack"], [10, 8, 0, "netherrack"], [10, 8, 1, "shroomlight"]]);
      },
    ],
    7,
  ),
};

const theEnd: Room = {
  dragon: true,
  name: "The End",
  mood: "end stone, crystal towers and the endless void",
  icon: ["end_frame_top", "end_frame_side", "end_frame_side"],
  left(s) {
    sky(s, "#07040d", "#1f1433", 12);
    stars(s, 120, 0.9, "#d9c8ff");
    // distant obsidian pillars with crystals
    for (const [x, h, w] of [[0.12, 0.55, 0.06], [0.42, 0.7, 0.07], [0.7, 0.48, 0.05]]) {
      const y = 0.82 - h;
      px(s, x, y, w, h, "#1a1226");
      px(s, x + w * 0.15, y, w * 0.2, h, "#2b1f45");
      inkRect(s, x, y, w, h, 0.6, 1.6);
      glow(s, x + w / 2, y - 0.02, 0.05, "#ff8ce0", 0.8);
      px(s, x + w / 2 - 0.01, y - 0.035, 0.02, 0.02, "#ffb8f0");
    }
    terrain(s, "left", { size: U / 2, height: hills(5, 5, 1.5, 0.4), layers: [["end_stone", 4]], base: "end_stone", fog: ["#2a2040", 0.35], line: 0.08, silhouette: 0.45 });
    terrain(s, "left", { size: U, height: hills(1, 2.5, 0.8, 0.5), layers: [["end_stone", 3]], base: "end_stone" });
  },
  right(s) {
    sky(s, "#07040d", "#1f1433", 12);
    stars(s, 120, 0.9, "#d9c8ff");
    terrain(s, "right", { size: U / 2, height: hills(5, 5, 1.5, 0.4), layers: [["end_stone", 4]], base: "end_stone", fog: ["#2a2040", 0.35], line: 0.08, silhouette: 0.45 });
    // chorus plants
    for (const d of [4, 9]) {
      for (let k = 0; k < 4; k++) block2d(s, "chorus", xOf("right", d, U / 2), 1 - (5 + k + 1) * (U / 2), U / 2, U / 2, { fog: ["#2a2040", 0.2], line: 0.12 });
      block2d(s, "chorus_flower", xOf("right", d, U / 2), 1 - 10 * (U / 2), U / 2, U / 2, { line: 0.12 });
    }
    terrain(s, "right", { size: U, height: hills(1, 2.5, 0.8, 0.5), layers: [["end_stone", 3]], base: "end_stone" });
  },
  floor(s) {
    floorGrid(s, (i, j) => (h3(i, j, 4) < 0.12 ? "end_stone_bricks" : "end_stone"));
  },
  popups: layers(
    [
      (iso) => {
        const P: Vox[] = [];
        for (let k = 0; k < 8; k++) for (const [i, j] of [[1, 1], [2, 1], [1, 2], [2, 2]]) P.push([i, j, k, "obsidian"]);
        P.push([1, 1, 8, "bedrock"]);
        voxels(iso, P);
        endCrystal(iso, 1.5, 1.5, 9.6);
        enderman(iso, 8.5, 2);
      },
      (iso) => {
        const FR: Faces = { top: "end_frame_top", a: "end_frame_side", b: "end_frame_side" };
        const ring: [number, number][] = [];
        for (let t = 6; t <= 8; t++) ring.push([5, t], [9, t], [t, 5], [t, 9]);
        const behind = ring.filter(([i, j]) => i + j < 15);
        const front = ring.filter(([i, j]) => i + j >= 15);
        for (const [i, j] of behind.sort((a, b) => a[0] + a[1] - b[0] - b[1])) cuboid(iso, i, j, 0, 1, 1, 0.8125, FR);
        cuboid(iso, 6, 6, 0, 3, 3, 0.72, "end_portal", { glow: true, line: 0.1 });
        for (const [i, j] of front.sort((a, b) => a[0] + a[1] - b[0] - b[1])) cuboid(iso, i, j, 0, 1, 1, 0.8125, FR);
      },
      (iso) => {
        for (const [x, y, h] of [[2.2, 9.2, 3], [10, 9.5, 2]] as const) {
          for (let k = 0; k < h; k++) cuboid(iso, x, y, k, 0.6, 0.6, 1, "chorus", { line: 0.2 });
          cuboid(iso, x - 0.1, y - 0.1, h, 0.8, 0.8, 0.8, "chorus_flower", { stretch: true });
        }
      },
    ],
    7,
  ),
};

const deepDark: Room = {
  name: "The Deep Dark",
  mood: "shh… the ancient city's portal never lights",
  icon: ["sculk", "sculk", "sculk"],
  left(s) {
    sky(s, "#03070a", "#0d1a20", 10);
    const fog: [string, number] = ["#071015", 0.55];
    for (let r = 0; r < 24; r++) for (let c = 0; c < 24; c++) if (r < 4 || h3(c, r, 3) < 0.18) block2d(s, "deepslate", c * (U / 2), r * (U / 2), U / 2, U / 2, { fog, line: 0.06 });
    // ancient city arches
    for (const x0 of [0.08, 0.55]) {
      for (let k = 0; k < 9; k++) {
        block2d(s, "deepslate_bricks", x0, 0.3 + k * (U / 2), U / 2, U / 2, { fog: ["#071015", 0.3], line: 0.12 });
        block2d(s, "deepslate_bricks", x0 + 0.3, 0.3 + k * (U / 2), U / 2, U / 2, { fog: ["#071015", 0.3], line: 0.12 });
      }
      for (let c = 0; c < 8; c++) block2d(s, "deepslate_tiles", x0 + c * (U / 2), 0.26, U / 2, U / 2, { fog: ["#071015", 0.3], line: 0.12 });
      glow(s, x0 + 0.17, 0.4, 0.08, "#4ff2ff", 0.7);
      px(s, x0 + 0.155, 0.38, 0.03, 0.04, "#7ff8ff");
      inkLine(s, [[x0 + 0.17, 0.26], [x0 + 0.17, 0.38]], 0.6, 1.2);
    }
    terrain(s, "left", { size: U, height: hills(3, 2, 0.6, 0.5), layers: [["sculk", 1]], base: "deepslate" });
    specks(s, 40, 0.1, 0.9, ["#29dfeb", "#7ff8ff"], 0.005);
  },
  right(s) {
    sky(s, "#03070a", "#0d1a20", 10);
    const fog: [string, number] = ["#071015", 0.55];
    for (let r = 0; r < 24; r++) for (let c = 0; c < 24; c++) if (r < 3 || h3(c, r, 5) < 0.2) block2d(s, "deepslate", c * (U / 2), r * (U / 2), U / 2, U / 2, { fog, line: 0.06 });
    for (let k = 0; k < 12; k++) for (const c of [10, 11]) block2d(s, "deepslate_bricks", c * (U / 2), 0.25 + k * (U / 2), U / 2, U / 2, { fog: ["#071015", 0.3], line: 0.12 });
    for (let c = 6; c < 16; c++) block2d(s, "deepslate_tiles", c * (U / 2), 0.21, U / 2, U / 2, { fog: ["#071015", 0.3], line: 0.12 });
    glow(s, 0.75, 0.55, 0.12, "#4ff2ff", 0.5);
    terrain(s, "right", { size: U, height: hills(3, 2, 0.6, 0.5), layers: [["sculk", 1]], base: "deepslate" });
    sprite2d(s, "candle", xOf("right", 8, U), 1 - 3 * U - U * 0.9, U * 0.9);
    specks(s, 40, 0.1, 0.9, ["#29dfeb", "#7ff8ff"], 0.005);
  },
  floor(s) {
    floorGrid(s, (i, j) => (j === 2 && i >= 1 && i <= 8 ? "deepslate_tiles" : h3(i, j, 6) < 0.2 ? "deepslate" : "sculk"));
  },
  popups: layers(
    [
      (iso) => {
        voxels(iso, netherPortal(1, 1, "reinforced_deepslate", 8, 6));
        for (let i = 2; i <= 7; i++) cuboid(iso, i, 2, 0, 1, 1, 0.5, "deepslate_tiles", { line: 0.2 });
      },
      (iso) => {
        warden(iso, 6.6, 5.8);
        sprite(iso, 3.2, 6.5, 0, "sculk_sensor", 1);
      },
      (iso) => {
        cuboid(iso, 2, 9, 0, 1, 1, 0.5, { top: "sculk_shrieker", a: "sculk_shrieker_side", b: "sculk_shrieker_side" });
        sprite(iso, 10.4, 3.5, 0, "candle", 0.9);
        sprite(iso, 10, 9.6, 0, "soul_torch", 1);
      },
    ],
    7,
  ),
};

// ---------------------------------------------------------------------------
// covers

function leather(s: Sketch, name: string, shade = 1) {
  for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) block2d(s, name, c * U, r * U, U, U, { line: 0, shade });
}

function cover(s: Sketch, title: string, sub: string, icon: [string, string, string], dark: boolean) {
  leather(s, "leather", dark ? 0.55 : 1);
  // stitched border
  const c = s.wash;
  c.save();
  c.setLineDash([14 * s.k, 10 * s.k]);
  c.strokeStyle = dark ? "#c08bff" : "#f1d9a6";
  c.lineWidth = 5 * s.k;
  c.strokeRect(0.07 * s.S, 0.07 * s.S, 0.86 * s.S, 0.86 * s.S);
  c.restore();
  inkRect(s, 0.04, 0.04, 0.92, 0.92, 0.6, 2.4);
  // the block, big
  isoBlockIcon(s.wash, 0.5 * s.S, 0.36 * s.S, 0.15 * s.S, ...icon);
  // parchment label
  for (let c2 = 0; c2 < 8; c2++) for (let r = 0; r < 2; r++) block2d(s, "parchment", 0.17 + c2 * 0.0825, 0.6 + r * 0.0825, 0.0825, 0.0825, { line: 0 });
  inkRect(s, 0.17, 0.6, 0.66, 0.165, 0.85, 2.4);
  // title, Minecraft-style: drop shadow one pixel down and right
  const w = s.wash;
  w.save();
  w.textAlign = "center";
  w.textBaseline = "middle";
  w.font = `${0.085 * s.S}px ${s.fontFamily}`;
  w.fillStyle = "#3f3f3f";
  w.fillText(title, 0.5 * s.S + 6 * s.k, 0.683 * s.S + 6 * s.k);
  w.fillStyle = dark ? "#7a2bd6" : "#3d6b1e";
  w.fillText(title, 0.5 * s.S, 0.683 * s.S);
  w.font = `${0.034 * s.S}px ${s.fontFamily}`;
  w.fillStyle = dark ? "#e6d6ff" : "#ffeebf";
  w.fillText(sub, 0.5 * s.S, 0.84 * s.S);
  w.restore();
}

function backCover(s: Sketch, dark: boolean) {
  leather(s, "leather", dark ? 0.55 : 1);
  inkRect(s, 0.04, 0.04, 0.92, 0.92, 0.6, 2.4);
}

export const THEMES: Record<ThemeId, Theme> = {
  biomes: {
    id: "biomes",
    label: "Biomes",
    title: "BIOMES",
    subtitle: "a pop-up atlas of the overworld",
    ink: "#26203a",
    rooms: [plains, desert, snowy, cherry],
    front: (s) => cover(s, "BIOMES", "a pop-up atlas of the overworld", ["grass_top", "grass_side", "grass_side"], false),
    back: (s) => backCover(s, false),
  },
  portals: {
    id: "portals",
    label: "Portals",
    title: "PORTALS",
    subtitle: "four dimensions, one book",
    ink: "#1d1433",
    rooms: [overworld, nether, theEnd, deepDark],
    front: (s) => cover(s, "PORTALS", "four dimensions, one book", ["portal", "obsidian", "crying_obsidian"], true),
    back: (s) => backCover(s, true),
  },
};

/** A hotbar icon as a data URL. */
export function iconURL(icon: [string, string, string], size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  isoBlockIcon(ctx, size / 2, size / 2, size * 0.42, ...icon);
  return c.toDataURL();
}

// make sure tile() is warmed for icons used on covers (keeps first bake smooth)
export const warm = () => ["grass_top", "grass_side", "portal", "obsidian"].forEach((n) => tile(n));
