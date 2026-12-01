// Procedural 16×16 block textures and pixel sprites, in the spirit of Minecraft's art.
// Nothing is loaded from disk: every texture is generated from a seeded palette recipe,
// then cached as a tiny canvas so it can be stamped (crisp, no smoothing) anywhere.

export type Tex = (string | null)[]; // 16 × 16, row-major, null = transparent
const T = 16;

function mulberry(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
type R = () => number;
const pick = (r: R, pal: string[]) => pal[Math.floor(r() * pal.length)];

function make(name: string, f: (x: number, y: number, r: R) => string | null): Tex {
  const r = mulberry(hashStr(name));
  const out: Tex = [];
  for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) out.push(f(x, y, r));
  return out;
}

const noise = (pal: string[]) => (_x: number, _y: number, r: R) => pick(r, pal);

// ---- palettes -------------------------------------------------------------
const GRASS = ["#5e9d3a", "#6aab42", "#548f33", "#79b94c", "#4f8a30"];
const DIRT = ["#866043", "#79553a", "#6a4a32", "#966c4a", "#8b6446"];
const STONE = ["#7d7d7d", "#8a8a8a", "#717171", "#767676", "#828282"];
const SAND = ["#dbd3a0", "#e3dbb0", "#d4cb93", "#cfc58a", "#e8e0b8"];
const SNOW = ["#f8fcfd", "#eef5f7", "#ffffff", "#e4eef1"];
const OAK_LEAF = ["#3c7a1e", "#4a8c28", "#2f6517", "#58a032", "#447f22"];
const SPRUCE_LEAF = ["#3a5a3a", "#2f4a2f", "#466b44", "#29422a"];
const CHERRY_LEAF = ["#f4b0cf", "#e994bb", "#f9c9df", "#df82ae", "#fde0ec"];
const NETHERRACK = ["#6e2828", "#7c3131", "#612020", "#8a3a3a", "#552020"];
const OBSIDIAN = ["#140f1f", "#1d1630", "#0e0a17", "#241b3a", "#19132a"];
const END_STONE = ["#dde5a8", "#e8efb6", "#cfd795", "#d6de9f"];
const DEEPSLATE = ["#4a4a50", "#3e3e44", "#55555c", "#38383d"];
const SCULK = ["#0a2630", "#0d3240", "#071c24", "#0f3846"];

function bricks(mortar: string, pal: string[], h = 4, w = 8) {
  return (x: number, y: number, r: R) => {
    const row = Math.floor(y / h);
    const off = row % 2 ? w / 2 : 0;
    if (y % h === h - 1 || (x + off) % w === 0) return mortar;
    return pick(r, pal);
  };
}

function swirl(pal: string[], fx = 0.7, fy = 0.45, seed = 0) {
  return (x: number, y: number, r: R) => {
    const v = Math.sin(x * fx + Math.sin(y * fy + seed) * 2.2) + Math.sin(y * 0.9 - x * 0.35 + seed);
    const i = Math.max(0, Math.min(pal.length - 1, Math.floor(((v + 2) / 4) * pal.length + (r() - 0.5) * 0.9)));
    return pal[i];
  };
}

function voronoi(name: string, n: number, edge: string, pal: string[]) {
  const r = mulberry(hashStr(name + "v"));
  const pts = Array.from({ length: n }, () => [r() * T, r() * T, r()]);
  return (x: number, y: number, rr: R) => {
    let d1 = 1e9;
    let d2 = 1e9;
    let k = 0;
    for (const [px, py, c] of pts) {
      for (const ox of [-T, 0, T])
        for (const oy of [-T, 0, T]) {
          const d = Math.hypot(x + 0.5 - px - ox, y + 0.5 - py - oy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            k = c;
          } else if (d < d2) d2 = d;
        }
    }
    if (d2 - d1 < 0.9) return edge;
    return pal[Math.floor((k * 0.6 + rr() * 0.4) * pal.length) % pal.length];
  };
}

// faces painted on top of a base texture: [x, y, colour]
function decorate(base: Tex, marks: [number, number, string][]): Tex {
  const out = base.slice();
  for (const [x, y, c] of marks) out[y * T + x] = c;
  return out;
}
function rectMarks(x0: number, y0: number, w: number, h: number, c: string): [number, number, string][] {
  const m: [number, number, string][] = [];
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) m.push([x, y, c]);
  return m;
}

const RECIPES: Record<string, () => Tex> = {
  grass_top: () => make("grass_top", noise(GRASS)),
  dirt: () => make("dirt", noise(DIRT)),
  grass_side: () =>
    make("grass_side", (x, y, r) => {
      const drip = [3, 4, 3, 2, 3, 4, 5, 3, 2, 3, 4, 3, 2, 4, 3, 3][x];
      if (y < drip) return pick(r, GRASS);
      return pick(r, DIRT);
    }),
  snow_side: () =>
    make("snow_side", (x, y, r) => {
      const drip = [3, 4, 3, 2, 3, 5, 4, 3, 2, 3, 4, 3, 2, 4, 3, 3][x];
      if (y < drip) return pick(r, SNOW);
      return pick(r, DIRT);
    }),
  stone: () => make("stone", noise(STONE)),
  cobblestone: () => make("cobblestone", voronoi("cobble", 9, "#4f4f4f", ["#8a8a8a", "#7a7a7a", "#9a9a9a", "#6d6d6d"])),
  gravel: () => make("gravel", noise(["#837f7e", "#6b6766", "#9a9493", "#5a5655", "#a8a2a0"])),
  sand: () => make("sand", noise(SAND)),
  sandstone: () =>
    make("sandstone", (x, y, r) => {
      if (y < 3) return pick(r, ["#e5dcae", "#ded5a4"]);
      if (y === 3 || y === 11) return "#c8bd86";
      if (y > 12) return pick(r, ["#d6cb93", "#cfc38a"]);
      return pick(r, ["#ddd29c", "#d8cd96", "#e2d8a6"]);
    }),
  sandstone_top: () => make("sandstone_top", noise(["#e5dcae", "#ded5a4", "#e9e1b6"])),
  oak_log: () =>
    make("oak_log", (x, _y, r) => {
      if (x % 4 === 0 && r() < 0.8) return "#4f3a22";
      return pick(r, ["#6b5130", "#5a4326", "#76593a", "#664c2d"]);
    }),
  oak_log_top: () =>
    make("oak_log_top", (x, y, r) => {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (d > 6.5) return pick(r, ["#6b5130", "#5a4326"]);
      return Math.floor(d) % 2 ? pick(r, ["#b8945f", "#b08c58"]) : pick(r, ["#a07f4e", "#9a784a"]);
    }),
  oak_leaves: () => make("oak_leaves", (_x, _y, r) => (r() < 0.1 ? "#1f4510" : pick(r, OAK_LEAF))),
  oak_planks: () =>
    make("oak_planks", (x, y, r) => {
      if (y % 4 === 3) return "#6b5232";
      const row = Math.floor(y / 4);
      if (x === (row * 7 + 3) % 16) return "#7d6140";
      return pick(r, ["#b8945f", "#a8874f", "#c29d66", "#b28e59"]);
    }),
  spruce_log: () =>
    make("spruce_log", (x, _y, r) => (x % 3 === 0 && r() < 0.7 ? "#22160b" : pick(r, ["#3d2a17", "#4a331c", "#35240f"]))),
  spruce_leaves: () => make("spruce_leaves", (_x, _y, r) => (r() < 0.08 ? "#1a2c1a" : pick(r, SPRUCE_LEAF))),
  snowy_spruce_leaves: () =>
    make("snowy_spruce_leaves", (x, y, r) => {
      const drip = [3, 4, 2, 3, 5, 3, 2, 4, 3, 2, 4, 3, 5, 2, 3, 4][x];
      if (y < drip) return pick(r, SNOW);
      return r() < 0.08 ? "#1a2c1a" : pick(r, SPRUCE_LEAF);
    }),
  cherry_log: () => make("cherry_log", (x, _y, r) => (x % 4 === 1 && r() < 0.7 ? "#22121b" : pick(r, ["#3b2330", "#4c2c3c", "#2e1a25"]))),
  cherry_leaves: () => make("cherry_leaves", (_x, _y, r) => (r() < 0.07 ? "#c0628f" : pick(r, CHERRY_LEAF))),
  cactus: () =>
    make("cactus", (x, y, r) => {
      if (x === 0 || x === 15) return "#3e6a1c";
      if (x % 4 === 0) return "#4a7a22";
      if (x % 4 === 2 && y % 4 === 1) return "#f1ebc4";
      return pick(r, ["#5f8f2e", "#56852a", "#6c9f35"]);
    }),
  cactus_top: () =>
    make("cactus_top", (x, y, r) => {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (d > 6.5) return "#3e6a1c";
      if (d < 2) return "#8db84e";
      return pick(r, ["#6c9f35", "#5f8f2e"]);
    }),
  water: () => make("water", swirl(["#2c5fc9", "#3466d0", "#3e74de", "#4a82ec", "#5c92f2"], 0.5, 0.3, 1)),
  ice: () => make("ice", (x, y, r) => ((x + y * 2) % 11 === 0 ? "#d6e8ff" : pick(r, ["#9ec2f5", "#a8c9f7", "#8ab3ee"]))),
  snow: () => make("snow", noise(SNOW)),
  wool: () => make("wool", noise(["#eaeaea", "#f4f4f4", "#dcdcdc", "#e4e4e4", "#d6d6d6"])),
  pink_wool: () => make("pink_wool", noise(["#f2a6c4", "#ee98ba", "#f6b6cf", "#e78db0"])),
  pumpkin: () => make("pumpkin", (x, _y, r) => (x % 4 === 0 ? "#b8650f" : pick(r, ["#e3901f", "#d98319", "#eea13a"]))),
  pumpkin_top: () =>
    make("pumpkin_top", (x, y, r) => {
      if (Math.abs(x - 7.5) < 1.2 && Math.abs(y - 7.5) < 1.2) return "#5b6e1d";
      return pick(r, ["#e3901f", "#d98319", "#eea13a"]);
    }),
  sheep_face: () =>
    decorate(make("sheep_face", noise(["#e8e8e8", "#f2f2f2", "#dedede"])), [
      ...rectMarks(4, 4, 8, 10, "#d7b7a0"),
      ...rectMarks(4, 7, 2, 2, "#ffffff"),
      ...rectMarks(5, 7, 1, 2, "#1c1c1c"),
      ...rectMarks(10, 7, 2, 2, "#ffffff"),
      ...rectMarks(10, 7, 1, 2, "#1c1c1c"),
      ...rectMarks(6, 11, 4, 1, "#e9a7a5"),
      ...rectMarks(7, 12, 2, 1, "#b27c72"),
    ]),
  sheep_leg: () => make("sheep_leg", noise(["#d7b7a0", "#c9a891", "#e0c3ad"])),
  pumpkin_face: () =>
    decorate(make("pumpkin_face", (x, _y, r) => (x % 4 === 0 ? "#b8650f" : pick(r, ["#e3901f", "#d98319", "#eea13a"]))), [
      ...rectMarks(3, 5, 3, 3, "#3a1d06"),
      ...rectMarks(10, 5, 3, 3, "#3a1d06"),
      ...rectMarks(3, 10, 10, 2, "#3a1d06"),
      ...rectMarks(5, 12, 2, 1, "#3a1d06"),
      ...rectMarks(9, 12, 2, 1, "#3a1d06"),
    ]),
  warden_horn: () => make("warden_horn", noise(["#29dfeb", "#7ff8ff", "#1aa3b8"])),
  netherrack: () => make("netherrack", (_x, _y, r) => (r() < 0.06 ? "#a14a4a" : pick(r, NETHERRACK))),
  nether_bricks: () => make("nether_bricks", bricks("#1a0b0e", ["#3b1c22", "#45222a", "#311519", "#4b262e"])),
  lava: () => make("lava", swirl(["#b83206", "#cf3d06", "#e85a10", "#f5861d", "#ffb836", "#ffd65c"], 0.6, 0.5, 2)),
  glowstone: () => make("glowstone", voronoi("glow", 10, "#8a5a24", ["#fbd56b", "#ffeaa0", "#f2c45e", "#e8a948", "#fff3c4"])),
  soul_sand: () => make("soul_sand", (x, y, r) => ((x * 7 + y * 3) % 13 === 0 ? "#2b1f15" : pick(r, ["#4f3b2b", "#5b4532", "#41301f", "#6a5340"]))),
  crimson_nylium: () => make("crimson_nylium", (_x, _y, r) => (r() < 0.6 ? pick(r, ["#8c1d1d", "#a12626", "#7a1515"]) : pick(r, NETHERRACK))),
  shroomlight: () => make("shroomlight", voronoi("shroom", 8, "#b65a1c", ["#f4a548", "#ffc062", "#f8b155", "#ffd98a"])),
  obsidian: () => make("obsidian", (_x, _y, r) => (r() < 0.05 ? "#3b2d5e" : pick(r, OBSIDIAN))),
  crying_obsidian: () =>
    make("crying_obsidian", (x, y, r) => {
      if ((x * 5 + y * 3) % 17 === 0) return pick(r, ["#7a3fe0", "#9d5cff", "#5a2ad0"]);
      return r() < 0.05 ? "#3b2d5e" : pick(r, OBSIDIAN);
    }),
  portal: () => make("portal", swirl(["#3d0a8c", "#5a14b0", "#7a2bd6", "#9b4bf0", "#c08bff", "#e0c4ff"], 0.9, 0.6, 3)),
  end_stone: () => make("end_stone", (_x, _y, r) => (r() < 0.09 ? "#b3ba78" : pick(r, END_STONE))),
  end_stone_bricks: () => make("end_stone_bricks", bricks("#aeb57a", END_STONE, 8, 8)),
  purpur: () =>
    make("purpur", (x, y, r) => {
      if (x % 8 === 0 || y % 8 === 0) return "#8a5c8a";
      return pick(r, ["#a97ca9", "#b48ab4", "#9f72a0"]);
    }),
  bedrock: () => make("bedrock", noise(["#565656", "#3a3a3a", "#777777", "#2a2a2a", "#4a4a4a"])),
  end_portal: () =>
    make("end_portal", (x, y, r) => {
      const v = r();
      if (v < 0.05) return pick(r, ["#7ff0d0", "#bdfff0", "#5ac8ff"]);
      if (v < 0.12) return pick(r, ["#2a6b5e", "#1a4d6b"]);
      return pick(r, ["#08121a", "#0b1720", "#050c12", "#0e1c28"]);
    }),
  end_frame_top: () =>
    make("end_frame_top", (x, y, r) => {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d < 1.4) return "#0b2a16";
      if (d < 3.4) return pick(r, ["#2b8a4a", "#3aa05a", "#227a3e"]);
      if (x === 0 || y === 0 || x === 15 || y === 15) return "#24463c";
      return pick(r, ["#3b6b5c", "#2f5a4d", "#447a69"]);
    }),
  end_frame_side: () =>
    make("end_frame_side", (x, y, r) => {
      if (y < 4) return pick(r, ["#3b6b5c", "#2f5a4d", "#447a69"]);
      if (y === 4) return "#24463c";
      return r() < 0.09 ? "#b3ba78" : pick(r, END_STONE);
    }),
  chorus: () => make("chorus", (_x, _y, r) => pick(r, ["#5f3a6b", "#6e4a7a", "#53305e", "#7d5a8a"])),
  chorus_flower: () => make("chorus_flower", (x, y, r) => (x % 5 === 2 || y % 5 === 2 ? "#e6d2ea" : pick(r, ["#b48ab4", "#c8a0c8", "#a47aa6"]))),
  dragon_egg: () => make("dragon_egg", (_x, _y, r) => (r() < 0.08 ? pick(r, ["#6b3fa0", "#8e5bd0"]) : pick(r, ["#0c0610", "#1a0f24", "#140a1c"]))),
  enderman: () => make("enderman", noise(["#0f0f12", "#161619", "#0a0a0c", "#131316"])),
  enderman_face: () =>
    decorate(make("enderman_face", noise(["#0f0f12", "#161619", "#0a0a0c"])), [
      ...rectMarks(1, 9, 5, 1, "#e079fa"),
      ...rectMarks(2, 9, 2, 1, "#cc00fa"),
      ...rectMarks(10, 9, 5, 1, "#e079fa"),
      ...rectMarks(12, 9, 2, 1, "#cc00fa"),
    ]),
  ghast: () => make("ghast", noise(["#f2f2f2", "#e8e8e8", "#fafafa", "#dedede"])),
  ghast_face: () =>
    decorate(make("ghast_face", noise(["#f2f2f2", "#e8e8e8", "#fafafa"])), [
      ...rectMarks(3, 5, 3, 1, "#7a7a7a"),
      ...rectMarks(10, 5, 3, 1, "#7a7a7a"),
      ...rectMarks(3, 6, 3, 1, "#bdbdbd"),
      ...rectMarks(10, 6, 3, 1, "#bdbdbd"),
      ...rectMarks(6, 10, 4, 3, "#3a3a3a"),
      ...rectMarks(7, 13, 2, 1, "#3a3a3a"),
    ]),
  deepslate: () => make("deepslate", (x, y, r) => ((y * 5 + x) % 9 === 0 ? "#2c2c30" : pick(r, DEEPSLATE))),
  deepslate_bricks: () => make("deepslate_bricks", bricks("#26262a", ["#4f4f55", "#46464c", "#58585f", "#4a4a50"])),
  deepslate_tiles: () => make("deepslate_tiles", bricks("#202024", ["#3d3d43", "#36363b", "#444449"], 4, 4)),
  reinforced_deepslate: () =>
    make("reinforced_deepslate", (x, y, r) => {
      const edge = x < 2 || y < 2 || x > 13 || y > 13;
      const corner = (x < 3 || x > 12) && (y < 3 || y > 12);
      if (corner) return pick(r, ["#cfc9a0", "#bdb68c"]);
      if (edge) return pick(r, ["#6a6f5f", "#7c7f6c", "#5f6455"]);
      if (Math.abs(x - 7.5) < 2 && Math.abs(y - 7.5) < 2) return pick(r, ["#1d2a2c", "#22343a"]);
      return pick(r, ["#3c3f3a", "#33362f", "#43463f"]);
    }),
  sculk: () =>
    make("sculk", (x, y, r) => {
      if ((x * 3 + y * 7) % 19 === 0 || r() < 0.04) return pick(r, ["#29dfeb", "#1aa3b8", "#7ff8ff"]);
      return pick(r, SCULK);
    }),
  sculk_shrieker: () =>
    make("sculk_shrieker", (x, y, r) => {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (d > 6.5) return pick(r, ["#d8d2b0", "#c9c29c"]);
      if (d < 3) return pick(r, ["#0e3a44", "#29dfeb"]);
      return pick(r, ["#e4dfc0", "#d0c9a5"]);
    }),
  sculk_shrieker_side: () =>
    make("sculk_shrieker_side", (x, y, r) => {
      if (y < 3) return pick(r, ["#d8d2b0", "#c9c29c"]);
      return (x * 3 + y * 7) % 13 === 0 ? "#29dfeb" : pick(r, SCULK);
    }),
  warden_hide: () =>
    make("warden_hide", (x, y, r) => {
      if ((x * 7 + y * 11) % 23 === 0 || ((x + 3) * 5 + y * 3) % 29 === 0) return pick(r, ["#1f8e99", "#29a9b3"]);
      if ((x * 3 + y * 5) % 13 === 0) return "#08222b";
      return pick(r, ["#0d3440", "#103d4b", "#0b2d38", "#124453"]);
    }),
  warden_limb: () =>
    make("warden_limb", (x, y, r) => {
      if (x % 5 === 0) return pick(r, ["#082029", "#0a2530"]);
      if ((x * 5 + y * 7) % 19 === 0) return pick(r, ["#1f8e99", "#29a9b3"]);
      return pick(r, ["#0e3441", "#113c4a", "#0c2f3b"]);
    }),
  warden_chest: () =>
    make("warden_chest", (x, y, r) => {
      const cx = Math.abs(x - 7.5);
      // ribs: lighter bone-teal arcs either side of the sternum
      if ((y === 3 || y === 6 || y === 9 || y === 12) && cx > 1 && cx < 6.5) return pick(r, ["#5aa3a6", "#4c9396"]);
      if (cx < 1 && y > 1 && y < 14) return pick(r, ["#4c9396", "#5aa3a6"]);
      // the souls trapped inside: glowing cyan faces between the ribs
      if (cx > 1.5 && cx < 5 && y > 3 && y < 12 && y % 3 !== 0) {
        if ((x === 4 || x === 11) && y % 3 === 1) return "#062a30";
        return pick(r, ["#4ff2ff", "#8ff8ff", "#2fd6e3", "#b8fdff"]);
      }
      if (y > 13 || y < 2) return pick(r, ["#0d3440", "#103d4b"]);
      return pick(r, ["#061e25", "#082630"]);
    }),
  warden_face: () =>
    make("warden_face", (x, y, r) => {
      // no eyes; a wide jaw, cheek spots that glow, a heavy brow
      if (y < 3) return pick(r, ["#0b2d38", "#0d3440"]);
      if ((y === 5 || y === 6) && (x === 2 || x === 3 || x === 12 || x === 13)) return pick(r, ["#4ff2ff", "#2fd6e3"]);
      if (y >= 9 && y <= 12 && x >= 3 && x <= 12) {
        if (y === 9 || y === 12) return "#05161c";
        return (x % 2 === 0) ? "#d3cfb2" : "#05161c"; // teeth
      }
      if (y > 12) return pick(r, ["#0e3441", "#113c4a"]);
      return pick(r, ["#103d4b", "#124453", "#0d3440"]);
    }),
  warden_tendril: () =>
    make("warden_tendril", (x, y, r) => {
      const d = Math.abs(x - 7.5) + Math.abs(y - 7.5) * 0.6;
      if (d < 2.5) return pick(r, ["#0b3d48", "#0e4652"]);
      if (d < 6.5) return pick(r, ["#2fd6e3", "#4ff2ff", "#1fa7b0"]);
      return pick(r, ["#1a8a93", "#147a83"]);
    }),
  warden_souls: () => make("warden_souls", (_x, _y, r) => pick(r, ["#4ff2ff", "#8ff8ff", "#b8fdff", "#2fd6e3"])),
  // ---- the Ender Dragon: black scales, grey spines, purple eyes, membrane wings ----
  dragon_scales: () =>
    make("dragon_scales", (x, y, r) => {
      const row = Math.floor(y / 3);
      if (y % 3 === 0 && (x + row * 2) % 4 === 0) return pick(r, ["#5a5a68", "#646473"]);
      if (y % 3 === 2 && (x + row * 2) % 4 === 1) return "#101014";
      return pick(r, ["#2a2a33", "#31313b", "#25252d", "#383843"]);
    }),
  dragon_belly: () => make("dragon_belly", (x, y, r) => (y % 4 === 3 ? "#26262e" : pick(r, ["#40404b", "#484854", "#3a3a44"]))),
  dragon_spike: () => make("dragon_spike", (_x, y, r) => (y > 11 ? "#3a3a44" : pick(r, ["#9a9aa8", "#8a8a98", "#acacb8"]))),
  dragon_head_side: () =>
    decorate(make("dragon_head_side", noise(["#2a2a33", "#31313b", "#25252d", "#383843"])), [
      ...rectMarks(9, 6, 4, 2, "#cc00fa"),
      ...rectMarks(10, 6, 2, 1, "#f3b6ff"),
      ...rectMarks(8, 5, 6, 1, "#3c3c46"),
    ]),
  dragon_snout: () =>
    decorate(make("dragon_snout", noise(["#2a2a33", "#31313b", "#25252d", "#383843"])), [
      ...rectMarks(3, 10, 2, 2, "#050507"),
      ...rectMarks(11, 10, 2, 2, "#050507"),
      ...rectMarks(1, 2, 14, 1, "#34343d"),
    ]),
  dragon_wing: () =>
    make("dragon_wing", (x, y, r) => {
      if ((x + y) % 8 === 0 || (x - y + 16) % 11 === 0) return "#1a1a20";
      return pick(r, ["#4a4656", "#524d60", "#433f4e", "#5a5568"]);
    }),
  dragon_bone: () => make("dragon_bone", (_x, _y, r) => pick(r, ["#5c5c6a", "#686876", "#747484"])),
  dragon_eye: () => make("dragon_eye", (_x, _y, r) => pick(r, ["#cc00fa", "#e079fa", "#f3b6ff"])),
  leather: () => make("leather", (_x, _y, r) => pick(r, ["#7a4a24", "#6b3f1e", "#87542b", "#5f3719", "#80502a"])),
  parchment: () => make("parchment", noise(["#f2ead2", "#ebe1c4", "#f6efdb", "#e6dcbd"])),
  torch_block: () => make("torch_block", noise(["#ffd84a"])),
};

const texCache = new Map<string, Tex>();
export function tex(name: string): Tex {
  let t = texCache.get(name);
  if (!t) {
    const recipe = RECIPES[name];
    t = recipe ? recipe() : make(name, () => "#ff00ff");
    texCache.set(name, t);
  }
  return t;
}

// ---- sprites ---------------------------------------------------------------
// 16×16 pixel maps; "." is transparent.

const SPRITES: Record<string, { map: string[]; pal: Record<string, string> }> = {
  poppy: {
    pal: { r: "#c8221d", R: "#8f1410", k: "#2a1a12", g: "#3f7a1e", G: "#57a032" },
    map: [
      "................",
      "................",
      "................",
      "......rr........",
      ".....rRrr.......",
      "....rrkkrr......",
      "....rRkkRr......",
      ".....rrrr.......",
      "......rr........",
      ".......g........",
      "......Gg........",
      ".......g.G......",
      ".......gG.......",
      ".......g........",
      "......Gg........",
      ".......g........",
    ],
  },
  dandelion: {
    pal: { y: "#f6d43a", Y: "#d9a51f", g: "#3f7a1e", G: "#57a032" },
    map: [
      "................",
      "................",
      "................",
      "................",
      "................",
      "................",
      "......yy........",
      ".....yYYy.......",
      ".....yYYy.......",
      "......yy........",
      ".......g........",
      ".......gG.......",
      "......Gg........",
      ".......g........",
      ".......g........",
      ".......g........",
    ],
  },
  cornflower: {
    pal: { b: "#4a6fe0", B: "#2f4cb8", w: "#e8eeff", g: "#3f7a1e", G: "#57a032" },
    map: [
      "................",
      "................",
      "................",
      "................",
      ".....b..b.......",
      "......bBb.......",
      "....bbBwBbb.....",
      "......bBb.......",
      ".....b..b.......",
      ".......g........",
      ".......gG.......",
      "......Gg........",
      ".......g........",
      ".......gG.......",
      ".......g........",
      ".......g........",
    ],
  },
  grass: {
    pal: { g: "#5e9d3a", G: "#3f7a1e" },
    map: [
      "................",
      "................",
      "................",
      "................",
      "....g......g....",
      "....g..g...g....",
      ".g..gG.g..gg....",
      ".g...g.g..g..g..",
      ".gG..g.gG.g..g..",
      "..g..gG.g.g.gg..",
      "..gG..g.g.gG.g..",
      "...g..g.gGg.g...",
      "...gG.gG.gg.g...",
      "....g..g.g.gG...",
      "....gG.gGgg.g...",
      ".....g.gGg.g....",
    ],
  },
  dead_bush: {
    pal: { b: "#8a6a3a", B: "#6b4f26" },
    map: [
      "................",
      "................",
      "..b.........b...",
      "...b....b..b....",
      "...b...b..b.....",
      "b...b..b.b...b..",
      ".b..b.b..b..b...",
      "..b..bb.b..b....",
      "...b..bbb.b.....",
      "....b.bb.bb.....",
      ".....bbbbb......",
      "......Bbb.......",
      ".......BB.......",
      ".......B........",
      ".......B........",
      ".......B........",
    ],
  },
  torch: {
    pal: { w: "#8a6a3a", W: "#5f4626", f: "#ffd84a", F: "#ff9a1f", h: "#fff6b0" },
    map: [
      "................",
      "................",
      "................",
      ".......hf.......",
      "......fFFf......",
      ".......FF.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
    ],
  },
  soul_torch: {
    pal: { w: "#8a6a3a", W: "#5f4626", f: "#7ff8ff", F: "#2ac7d8", h: "#e6ffff" },
    map: [
      "................",
      "................",
      "................",
      ".......hf.......",
      "......fFFf......",
      ".......FF.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
      ".......wW.......",
    ],
  },
  crimson_fungus: {
    pal: { r: "#c32a2a", R: "#8f1717", y: "#f2b94a", s: "#d8c9a0", S: "#b0a07a" },
    map: [
      "................",
      "................",
      "................",
      "................",
      "......rrrr......",
      "....rrRrrRrr....",
      "...rRrryrrRrr...",
      "...rrrrrrrrrr...",
      "....R..ss..R....",
      ".......sS.......",
      ".......sS.......",
      "......ssS.......",
      ".......sS.......",
      ".......sS.......",
      "......sSs.......",
      ".......s........",
    ],
  },
  candle: {
    pal: { c: "#d8d2b0", C: "#b8b290", f: "#ffd84a", h: "#fff6b0" },
    map: [
      "................",
      "................",
      "................",
      "................",
      "................",
      ".......h........",
      ".......f........",
      "......cC........",
      "......cC........",
      "......cC....h...",
      "......cC....f...",
      "......cC...cC...",
      "......cC...cC...",
      "...h..cC...cC...",
      "...f..cC...cC...",
      "..cC..cC...cC...",
    ],
  },
  sculk_sensor: {
    pal: { t: "#29dfeb", T: "#7ff8ff", d: "#0d3240", D: "#071c24" },
    map: [
      "................",
      "................",
      "................",
      "................",
      "...t........t...",
      "...tT......Tt...",
      "....t......t....",
      "....tT....Tt....",
      ".....t....t.....",
      ".....t....t.....",
      ".dddddddddddddd.",
      ".dDdddDdddDdddd.",
      ".ddddtdddddtddd.",
      ".dddddddDdddddd.",
      ".dDddddddddDddd.",
      ".dddddddddddddd.",
    ],
  },
  petals: {
    pal: { p: "#f4b0cf", P: "#df82ae" },
    map: [
      "................",
      "..p.............",
      "...........P....",
      "......p.........",
      "................",
      ".P..........p...",
      "........p.......",
      "...p............",
      "..........P.....",
      "................",
      "....P........p..",
      "........p.......",
      ".p..............",
      "...........p....",
      "......P.........",
      "................",
    ],
  },
};

export function spriteTex(name: string): Tex {
  const key = `sprite:${name}`;
  let t = texCache.get(key);
  if (!t) {
    const sp = SPRITES[name];
    t = [];
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const ch = sp ? sp.map[y][x] : ".";
      t.push(ch === "." ? null : sp.pal[ch] ?? null);
    }
    texCache.set(key, t);
  }
  return t;
}

// ---- canvases ----------------------------------------------------------------

function mixHex(a: string, b: string, k: number) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
function shadeHex(a: string, k: number) {
  const p = parseInt(a.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((p >> s) & 255) * k)));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0")}`;
}

const canvasCache = new Map<string, HTMLCanvasElement>();
/**
 * A 16×16 canvas of a texture (or sprite, prefixed "sprite:"), darkened by `shade` and
 * optionally pulled towards a fog colour (for distant scenery).
 */
export function tile(name: string, shade = 1, fog?: [string, number]): HTMLCanvasElement {
  const key = `${name}|${shade.toFixed(3)}|${fog ? fog.join(",") : ""}`;
  let c = canvasCache.get(key);
  if (c) return c;
  const t = name.startsWith("sprite:") ? spriteTex(name.slice(7)) : tex(name);
  c = document.createElement("canvas");
  c.width = c.height = T;
  const ctx = c.getContext("2d")!;
  for (let i = 0; i < T * T; i++) {
    const col = t[i];
    if (!col) continue;
    let out = shade === 1 ? col : shadeHex(col, shade);
    if (fog) out = mixHex(out.startsWith("#") ? out : col, fog[0], fog[1]);
    ctx.fillStyle = out;
    ctx.fillRect(i % T, Math.floor(i / T), 1, 1);
  }
  canvasCache.set(key, c);
  return c;
}

/** Draw a tiny isometric block icon (for the hotbar and the covers). */
export function isoBlockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, top: string, left: string, right = left) {
  // r = half-width of the icon; true 2:1 isometric
  const h = r / 2;
  const faces: [string, number, [number, number, number, number, number, number]][] = [
    // [texture, shade, transform a b c d e f]
    [top, 1, [r / 16, -h / 16, r / 16, h / 16, cx - r, cy - h]],
    [left, 0.78, [r / 16, h / 16, 0, r / 16, cx - r, cy - h]],
    [right, 0.62, [r / 16, -h / 16, 0, r / 16, cx, cy]],
  ];
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const [name, sh, m] of faces) {
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.drawImage(tile(name, sh), -0.05, -0.05, 16.1, 16.1);
  }
  ctx.restore();
}
