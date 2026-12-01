// The Ender Dragon as an articulated voxel model. Each part is built around its own joint
// (in voxels: a = forward, b = left/right, h = up), so the book can flap the wings, sway the
// tail and bob the head every frame. Geometry comes from voxelMesh, so it shares the paper
// shading and pixel atlas with everything else in the book.

import { Model } from "./unfold-model";
import { cuboid } from "./unfold-pixel";

const SC = { top: "dragon_scales", a: "dragon_scales", b: "dragon_scales" };
const SPIKE = "dragon_spike";

export type DragonPart = "body" | "head" | "tail1" | "tail2" | "wingL" | "wingLTip" | "wingR" | "wingRTip";

/** Joint positions (voxels), each relative to its parent part. */
export const DRAGON_JOINTS: Record<DragonPart, [number, number, number]> = {
  body: [0, 0, 0],
  head: [3.45, 0, 0.55],
  tail1: [-1.6, 0, 0.05],
  tail2: [-1.95, 0, 0],
  wingL: [0.35, -0.9, 0.55],
  wingLTip: [0, -2.6, 0],
  wingR: [0.35, 0.9, 0.55],
  wingRTip: [0, 2.6, 0],
};

/** Overall size of the dragon relative to a voxel room (it's huge in-game; here it fits the room). */
export const DRAGON_SCALE = 0.72;

function spikeRow(m: Model, a: number, top: number, h = 0.32) {
  cuboid(m, a, -0.09, top, 0.24, 0.18, h, SPIKE, { stretch: true });
}

function body(): Model {
  const m = new Model();
  // legs, tucked under in flight
  for (const [a, h0] of [[0.9, -1.15], [-1.25, -1.25]] as const)
    for (const b of [-0.85, 0.5]) cuboid(m, a, b, h0, 0.42, 0.35, 0.6, SC, { stretch: true });
  // torso
  cuboid(m, -1.6, -0.9, -0.6, 3.2, 1.8, 1.3, { top: "dragon_scales", a: "dragon_scales", b: "dragon_belly" });
  for (const a of [-1.25, -0.45, 0.35, 1.15]) spikeRow(m, a, 0.7, 0.38);
  // neck, rising towards the head
  const neck: [number, number, number, number][] = [
    [1.6, 0.7, -0.1, 0.4],
    [2.3, 0.7, 0.05, 0.37],
    [3.0, 0.5, 0.2, 0.35],
  ];
  for (const [a, len, h0, hw] of neck) {
    cuboid(m, a, -hw, h0, len, hw * 2, 0.72, SC, { stretch: true });
    spikeRow(m, a + 0.2, h0 + 0.72, 0.24);
  }
  return m;
}

function head(): Model {
  const m = new Model();
  // skull, snout and lower jaw
  cuboid(m, 0, -0.55, -0.3, 1.1, 1.1, 0.85, { top: "dragon_scales", a: "dragon_scales", b: "dragon_head_side" }, { stretch: true });
  cuboid(m, 1.1, -0.36, -0.22, 0.95, 0.72, 0.42, { top: "dragon_snout", a: "dragon_scales", b: "dragon_scales" }, { stretch: true });
  cuboid(m, 1.0, -0.3, -0.5, 0.9, 0.6, 0.26, "dragon_belly", { stretch: true });
  // horns
  for (const b of [-0.42, 0.24]) cuboid(m, 0.05, b, 0.55, 0.3, 0.18, 0.38, SPIKE, { stretch: true });
  // nostril ridges
  for (const b of [-0.3, 0.18]) cuboid(m, 1.75, b, 0.2, 0.18, 0.12, 0.1, "dragon_spike", { stretch: true });
  // glowing eyes on both sides
  for (const b of [-0.57, 0.55]) cuboid(m, 0.55, b, 0.06, 0.28, 0.02, 0.13, "dragon_eye", { stretch: true, glow: true });
  return m;
}

function tail(from: number): Model {
  const m = new Model();
  for (let i = 0; i < 3; i++) {
    const w = 0.52 - (from + i) * 0.06;
    const a = -(i + 1) * 0.65;
    cuboid(m, a, -w / 2, -w / 2, 0.66, w, w, SC, { stretch: true });
    spikeRow(m, a + 0.2, w / 2, 0.26 - (from + i) * 0.02);
  }
  return m;
}

/** Left wing (extends to −b); `tip` is the outer half past the elbow. */
function wing(tip: boolean): Model {
  const m = new Model();
  if (!tip) {
    cuboid(m, 0, -2.6, -0.08, 0.28, 2.6, 0.22, "dragon_bone", { stretch: true });
    cuboid(m, -1.7, -2.6, 0, 1.7, 2.6, 0.06, "dragon_wing");
  } else {
    cuboid(m, 0, -2.4, -0.06, 0.24, 2.4, 0.18, "dragon_bone", { stretch: true });
    // a stepped, pixel-style trailing edge
    const steps: [number, number, number][] = [
      [0, 0.8, 1.6],
      [0.8, 1.6, 1.15],
      [1.6, 2.4, 0.65],
    ];
    for (const [b0, b1, len] of steps) cuboid(m, -len, -b1, 0, len, b1 - b0, 0.06, "dragon_wing");
  }
  return m;
}

function mirror(src: Model): Model {
  const m = new Model();
  for (const b of src.boxes) m.boxes.push({ ...b, y: -(b.y + b.dy) });
  return m;
}

export function dragonParts(): Record<DragonPart, Model> {
  const wingL = wing(false);
  const wingLTip = wing(true);
  return {
    body: body(),
    head: head(),
    tail1: tail(0),
    tail2: tail(3),
    wingL,
    wingLTip,
    wingR: mirror(wingL),
    wingRTip: mirror(wingLTip),
  };
}
