// Pop-up builds as plain data: boxes, crossed sprites and end crystals, in room voxels.
// lib/voxelMesh.ts turns a Model into real 3D geometry.

export type Faces = { top: string; a: string; b: string };
export type Box = { x: number; y: number; z: number; dx: number; dy: number; dz: number; f: Faces; stretch?: boolean; glow?: boolean };
export type Spr = { x: number; y: number; z: number; h: number; name: string };
export type Crystal = { x: number; y: number; z: number };

export class Model {
  boxes: Box[] = [];
  sprites: Spr[] = [];
  crystals: Crystal[] = [];
}

/** Each build function becomes one pop-up piece; pieces rise back to front, in this order. */
export function layers(builds: ((m: Model) => void)[], _legacyHalo?: number): Model[] {
  return builds.map((b) => {
    const m = new Model();
    b(m);
    return m;
  });
}
