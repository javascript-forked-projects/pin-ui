import type * as THREE from "three";
import { bake } from "./unfold-sketch";
import type { Theme } from "./unfold-worlds";
import type { Crystal } from "./unfold-model";
import { buildAtlas, buildModelGeometry, hingeOf, shadowTexture, type Atlas } from "./unfold-voxel";
import { dragonParts, type DragonPart } from "./unfold-dragon";

type RoomTextures = { left: THREE.Texture; right: THREE.Texture; floor: THREE.Texture };
export type Piece = { geo: THREE.BufferGeometry; hinge: THREE.Vector3; shadow: THREE.Texture; crystals: Crystal[] };
export type BookTextures = {
  rooms: RoomTextures[];
  front: THREE.Texture;
  back: THREE.Texture;
  /** 3D pop-ups, indexed by logical room */
  atlas: Atlas;
  pieces: Piece[][];
  /** the Ender Dragon's parts, if a room in this book has one (logical room index) */
  dragon: { room: number; parts: Record<DragonPart, THREE.BufferGeometry> } | null;
};

const WALL = 1024;

/** Give the browser a chance to paint between heavy steps, so nothing ever blocks for long. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Draws every surface of one book and builds its 3D pop-ups, one piece of work per task,
 * so baking a book in the background never stalls an animation that's playing.
 */
export async function buildBook(theme: Theme, font: string): Promise<BookTextures> {
  const rooms: RoomTextures[] = [];
  for (let i = 0; i < theme.rooms.length; i++) {
    const room = theme.rooms[i];
    const left = bake(WALL, 100 + i * 10, font, true, room.left);
    await breathe();
    const right = bake(WALL, 101 + i * 10, font, true, room.right);
    await breathe();
    const floor = bake(WALL, 102 + i * 10, font, true, room.floor);
    await breathe();
    rooms.push({ left, right, floor });
  }
  const front = bake(WALL, 7, font, true, theme.front);
  await breathe();
  const back = bake(WALL, 8, font, true, theme.back);
  await breathe();
  const dragonRoom = theme.rooms.findIndex((r) => r.dragon);
  const dParts = dragonRoom >= 0 ? dragonParts() : null;
  const atlas = buildAtlas([...theme.rooms.flatMap((r) => r.popups), ...(dParts ? Object.values(dParts) : [])]);
  const pieces: Piece[][] = [];
  for (const room of theme.rooms) {
    await breathe();
    pieces.push(room.popups.map((m) => ({ geo: buildModelGeometry(m, atlas), hinge: hingeOf(m), shadow: shadowTexture(m), crystals: m.crystals })));
  }
  let dragon: BookTextures["dragon"] = null;
  if (dParts) {
    await breathe();
    const parts = Object.fromEntries(Object.entries(dParts).map(([k, m]) => [k, buildModelGeometry(m, atlas)])) as Record<DragonPart, THREE.BufferGeometry>;
    dragon = { room: dragonRoom, parts };
  }
  return { rooms, front, back, atlas, pieces, dragon };
}
