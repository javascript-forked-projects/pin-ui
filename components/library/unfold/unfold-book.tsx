"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Line2 } from "three-stdlib";
import { H, L, N, dirOf, floorApex, focusAngle, focusOf, logicalOf, normalOf, pageAngles, roomOpenness, smooth } from "./unfold-fold";
import { makePaperMaterial } from "./unfold-paper";
import { HINGE_AXIS, LIGHT_LOCAL, makeVoxelMaterial } from "./unfold-voxel";
import { DRAGON_JOINTS, DRAGON_SCALE, type DragonPart } from "./unfold-dragon";
import { U } from "./unfold-pixel";
import type { Room } from "./unfold-worlds";
import { spring, type BookState } from "./unfold-fold";
import type { BookTextures } from "./unfold-textures";

const PAGE_GAP = 0.014; // thickness between pages when the book is shut

/** Hand-wobbled closed outline in a page's local XY plane. */
function wobbleRect(seed: number): THREE.Vector3[] {
  const corners = [
    [0, 0],
    [L, 0],
    [L, H],
    [0, H],
    [0, 0],
  ];
  const out: THREE.Vector3[] = [];
  for (let s = 0; s < 4; s++) {
    const [x1, y1] = corners[s];
    const [x2, y2] = corners[s + 1];
    const nx = -(y2 - y1);
    const ny = x2 - x1;
    for (let j = 0; j < 16; j++) {
      const t = j / 16;
      const o = 0.004 * (Math.sin(seed * 3.1 + (s * 16 + j) * 0.7) * 0.6 + Math.sin(seed * 1.7 + (s * 16 + j) * 1.9) * 0.4);
      out.push(new THREE.Vector3(x1 + (x2 - x1) * t + nx * o, y1 + (y2 - y1) * t + ny * o, 0));
    }
  }
  out.push(out[0].clone());
  return out;
}

const EDGE_STEPS = 12;
/** Writes a wobbly segment a→b into arr at offset (EDGE_STEPS+1 points). */
function writeEdge(arr: Float32Array, offset: number, a: number[], b: number[], seed: number) {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dz) || 1;
  const px = -dz / len;
  const pz = dx / len;
  for (let j = 0; j <= EDGE_STEPS; j++) {
    const t = j / EDGE_STEPS;
    const o = 0.005 * (Math.sin(seed + j * 0.9) * 0.6 + Math.sin(seed * 2.3 + j * 2.1) * 0.4);
    const i = (offset + j) * 3;
    arr[i] = a[0] + (b[0] - a[0]) * t + px * o;
    arr[i + 1] = a[1] + (b[1] - a[1]) * t + 0.002;
    arr[i + 2] = a[2] + (b[2] - a[2]) * t + pz * o;
  }
}

/**
 * Unfold: one book in the 3D scene: its pages, the creased floors, the pop-up
 * builds and the camera. It reads and steps the shared fold state it is given
 * (`book`), which Unfold.tsx owns. It must sit beside Unfold.tsx.
 */
export default function Book({
  tex,
  rooms,
  ink,
  active,
  book,
}: {
  tex: BookTextures;
  rooms: Room[];
  ink: string;
  active: boolean;
  book: BookState;
}) {
  const { camera, size, gl, scene } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const ROOMS = rooms;
  const INK_HEX = ink;
  const inkColor = useMemo(() => new THREE.Color(ink), [ink]);

  // ---- static pieces ------------------------------------------------------
  const pageGeo = useMemo(() => {
    const front = new THREE.PlaneGeometry(L, H).translate(L / 2, H / 2, 0);
    // back face: rotated so the spine sits at u = 1 (no mirrored drawings)
    const back = new THREE.PlaneGeometry(L, H).rotateY(Math.PI).translate(L / 2, H / 2, 0);
    return { front, back };
  }, []);

  // Page k front = right wall of physical room k (or the front cover for k = N).
  // Page k back  = left wall of physical room k-1 (or the back cover for k = 0).
  const pageMats = useMemo(
    () =>
      Array.from({ length: N + 1 }, (_, k) => ({
        front: makePaperMaterial(k === N ? tex.front : tex.rooms[logicalOf(k)].right, { seed: k * 2, flat: k === N, ink: inkColor }),
        back: makePaperMaterial(k === 0 ? tex.back : tex.rooms[logicalOf(k - 1)].left, { seed: k * 2 + 1, flat: k === 0, ink: inkColor }),
      })),
    [tex, inkColor],
  );

  const floors = useMemo(
    () =>
      Array.from({ length: N }, (_, p) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(18), 3));
        geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
        const mat = makePaperMaterial(tex.rooms[logicalOf(p)].floor, { side: THREE.DoubleSide, seed: 40 + p, ink: inkColor });
        return { geo, mat };
      }),
    [tex],
  );

  // Real 3D pop-ups: one merged mesh per piece, sharing a pixel atlas.
  const pop = useMemo(() => {
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0.003, 0.5);
    const crystalGeo = { outer: new THREE.BoxGeometry(1, 1, 1), mid: new THREE.BoxGeometry(0.66, 0.66, 0.66), core: new THREE.BoxGeometry(0.36, 0.36, 0.36) };
    const crystalMat = {
      outer: new THREE.MeshBasicMaterial({ color: "#f6ecff", transparent: true, opacity: 0.28, depthWrite: false }),
      edge: new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85 }),
      mid: new THREE.MeshBasicMaterial({ color: "#ff8ce0" }),
      core: new THREE.MeshBasicMaterial({ color: "#c75cff" }),
    };
    const edges = new THREE.EdgesGeometry(crystalGeo.outer);
    const rooms3d = Array.from({ length: N }, (_, p) => {
      const li = logicalOf(p);
      const mat = makeVoxelMaterial(tex.atlas.tex, inkColor);
      const pieces = tex.pieces[li].map((pc) => ({
        geo: pc.geo,
        hinge: pc.hinge,
        shadow: new THREE.MeshBasicMaterial({ map: pc.shadow, transparent: true, opacity: 0, depthWrite: false, color: "#1b1330" }),
        crystals: pc.crystals,
      }));
      return { mat, pieces };
    });
    // the Ender Dragon: its own material (no ground-contact darkening while airborne)
    let dragon: { p: number; mat: THREE.ShaderMaterial; parts: Record<DragonPart, THREE.BufferGeometry>; shadow: THREE.MeshBasicMaterial } | null = null;
    if (tex.dragon) {
      const mat = makeVoxelMaterial(tex.atlas.tex, inkColor);
      mat.uniforms.uGround.value = 0;
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, "rgba(0,0,0,0.85)");
      grad.addColorStop(0.55, "rgba(0,0,0,0.35)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      const blob = new THREE.CanvasTexture(c);
      dragon = {
        p: logicalOf(tex.dragon.room),
        mat,
        parts: tex.dragon.parts,
        shadow: new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: 0, depthWrite: false, color: "#1b1330" }),
      };
    }
    return { rooms3d, shadowGeo, crystalGeo, crystalMat, edges, dragon, blobGeo: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
  }, [tex, inkColor]);
  const dragonRefs = useRef<Partial<Record<DragonPart | "root" | "shadow", THREE.Object3D | null>>>({});
  const rise = useMemo(() => new Float32Array(N), []);
  const rising = useMemo(() => new Uint8Array(N), []);

  // Warm the GPU while this book is still hidden: upload every texture and compile every
  // shader now, so showing it (or a room's pop-ups for the first time) never hitches.
  useEffect(() => {
    let cancelled = false;
    const texs: THREE.Texture[] = [tex.front, tex.back, tex.atlas.tex, ...tex.rooms.flatMap((r) => [r.left, r.right, r.floor]), ...tex.pieces.flat().map((p) => p.shadow)];
    let i = 0;
    const next = () => {
      if (cancelled) return;
      if (i < texs.length) {
        gl.initTexture(texs[i++]);
        setTimeout(next, 0);
        return;
      }
      const root = rootRef.current;
      if (!root) return;
      const hidden: THREE.Object3D[] = [];
      root.traverse((o) => {
        if (!o.visible) {
          hidden.push(o);
          o.visible = true;
        }
      });
      gl.compile(scene, camera);
      hidden.forEach((o) => (o.visible = false));
    };
    const id = setTimeout(next, 0);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [tex, gl, scene, camera]);

  const outlines = useMemo(() => Array.from({ length: N + 1 }, (_, k) => wobbleRect(k + 1)), []);
  const floorLinePts = useMemo(() => Array.from({ length: N }, () => Array.from({ length: (EDGE_STEPS + 1) * 3 }, () => new THREE.Vector3())), []);
  const edgeBuf = useMemo(() => new Float32Array((EDGE_STEPS + 1) * 3 * 3), []);

  // ---- refs ---------------------------------------------------------------
  const pageRefs = useRef<(THREE.Group | null)[]>([]);
  const floorLineRefs = useRef<(Line2 | null)[]>([]);
  const outlineRefs = useRef<(Line2 | null)[]>([]);
  const roomRefs = useRef<(THREE.Group | null)[]>([]);
  const hingeRefs = useRef<(THREE.Group | null)[][]>(Array.from({ length: N }, () => []));
  const crystalRefs = useRef<THREE.Group[]>([]);
  const target = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }, dtRaw) => {
    const root = rootRef.current;
    if (!active) {
      // the other book: parked and invisible, its pop-ups folded
      if (root) root.visible = false;
      rise.fill(0);
      return;
    }
    if (root) root.visible = true;
    const dt = Math.min(dtRaw, 1 / 30);

    // a queued page turn waits until the pop-ups in front have folded flat
    if (book.queued !== null) {
      const folded = rise.every((r) => r < 0.02) || book.open < 0.9;
      if (folded) {
        book.target = book.queued;
        book.queued = null;
      }
    }
    if (book.dragging) book.fv = 0;
    else [book.f, book.fv] = spring(book.f, book.fv, book.target, 10, dt);
    book.f = Math.max(0, Math.min(N - 1, book.f));
    [book.open, book.openV] = spring(book.open, book.openV, book.openTarget, 9, dt);
    book.open = Math.max(0, Math.min(1, book.open));

    const f = book.f;
    const e = smooth(book.open);
    const phi = pageAngles(f, book.open);

    // pages
    for (let k = 0; k <= N; k++) {
      const g = pageRefs.current[k];
      if (!g) continue;
      const n = normalOf(phi[k]);
      const off = (k - N / 2) * PAGE_GAP * (1 - e);
      g.rotation.y = -phi[k];
      g.position.set(n[0] * off, 0, n[2] * off);
      const m = pageMats[k];
      const rf = k === N ? 1 : focusOf(k, f) * e;
      const rb = k === 0 ? 1 : focusOf(k - 1, f) * e;
      m.front.uniforms.uReveal.value = rf;
      m.back.uniforms.uReveal.value = rb;
      m.front.uniforms.uInkAmt.value = k === N ? 1 : 0.55 + 0.45 * rf;
      m.back.uniforms.uInkAmt.value = k === 0 ? 1 : 0.55 + 0.45 * rb;
    }

    // floors + pop-ups
    for (let p = 0; p < N; p++) {
      const a = phi[p];
      const b = phi[p + 1];
      const A = dirOf(a).map((v) => v * L);
      const B = dirOf(b).map((v) => v * L);
      const P = floorApex(a, b);
      const O = [0, 0, 0];
      const pos = floors[p].geo.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      [O, A, P, O, P, B].forEach((v, i) => {
        arr[i * 3] = v[0];
        arr[i * 3 + 1] = v[1] + 0.0005;
        arr[i * 3 + 2] = v[2];
      });
      pos.needsUpdate = true;
      floors[p].geo.computeVertexNormals();
      floors[p].geo.computeBoundingSphere();
      const fr = focusOf(p, f) * e;
      floors[p].mat.uniforms.uReveal.value = fr;
      floors[p].mat.uniforms.uInkAmt.value = 0.5 + 0.5 * fr;

      const line = floorLineRefs.current[p];
      if (line) {
        writeEdge(edgeBuf, 0, A, P, p * 3 + 1);
        writeEdge(edgeBuf, EDGE_STEPS + 1, P, B, p * 3 + 2);
        writeEdge(edgeBuf, (EDGE_STEPS + 1) * 2, O, P, p * 3 + 3);
        line.geometry.setPositions(edgeBuf);
        line.material.opacity = smooth((book.open - 0.05) / 0.25);
        line.visible = line.material.opacity > 0.01;
      }

      // Pop-ups stand up once the room has settled at a right angle (the floor is only flat
      // then), back pieces first, with a little paper overshoot; they fold away faster.
      // Pieces only stand while their room is settled: walls square, nothing queued.
      const settled =
        book.queued === null && !book.dragging && book.open > 0.985 && book.target === p && Math.abs(book.f - p) < 0.02 && roomOpenness(phi, p) > 0.995;
      const want = settled ? 1 : 0;
      if (!want && rising[p]) {
        // reversing mid-rise: continue from where the piece visibly is
        const k0 = rise[p] - 1;
        rise[p] = Math.max(0, Math.min(1, 1 + 2.35 * k0 * k0 * k0 + 1.35 * k0 * k0));
      }
      rising[p] = want;
      // up: a deliberate 0.8s unfold; down: a quick 0.16s fold so the page turn isn't held up
      rise[p] = want ? Math.min(1, rise[p] + dt / 0.8) : Math.max(0, rise[p] - dt / 0.16);
      const room = pop.rooms3d[p];
      const g = roomRefs.current[p];
      if (g) {
        g.visible = rise[p] > 0.001;
        g.rotation.y = -a;
      }
      room.mat.uniforms.uReveal.value = fr;
      room.mat.uniforms.uTime.value = clock.elapsedTime;
      const n = room.pieces.length;
      const step = n > 1 ? Math.min(0.16, 0.45 / (n - 1)) : 0;
      room.pieces.forEach((pc, j) => {
        const t = Math.max(0, Math.min(1, (rise[p] - j * step) / (1 - (n - 1) * step)));
        // up: easeOutBack (past vertical, then settle) — down: straight fold, no anticipation
        const c1 = 1.35;
        const k = t - 1;
        const eased = rising[p] ? 1 + (c1 + 1) * k * k * k + c1 * k * k : t;
        const hg = hingeRefs.current[p][j];
        if (hg) {
          hg.quaternion.setFromAxisAngle(HINGE_AXIS, (1 - eased) * (Math.PI / 2) * 0.97);
          hg.visible = t > 0.001;
        }
        pc.shadow.opacity = Math.pow(Math.max(0, Math.min(1, eased)), 2) * 0.42;
      });

      // The Ender Dragon flies laps above the room once it has opened: it glides in from
      // above, banks into the turn, flaps (the wing tips trail the shoulders) and sways its tail.
      if (pop.dragon && pop.dragon.p === p) {
        const d = dragonRefs.current;
        const vis = smooth(rise[p]);
        const t = clock.elapsedTime;
        const th = t * 0.42;
        // the lap stays clear of the crystal pillar in the back corner and inside the walls
        const R = 2.3;
        const da = 7.4 + R * Math.cos(th);
        const db = 7.4 + R * Math.sin(th);
        const flap = Math.sin(t * 3.1);
        const dh = 9.2 + 0.35 * Math.sin(t * 1.3) - flap * 0.12 + (1 - vis) * 5;
        pop.dragon.mat.uniforms.uReveal.value = fr;
        pop.dragon.mat.uniforms.uTime.value = t;
        if (d.root) {
          d.root.visible = vis > 0.01;
          d.root.position.set(da * U, dh * U, db * U);
          d.root.rotation.set(0.3, -(th + Math.PI / 2), 0, "YXZ");
          d.root.scale.setScalar(DRAGON_SCALE * (0.8 + 0.2 * vis));
        }
        if (d.wingL) d.wingL.rotation.x = flap * 0.55;
        if (d.wingR) d.wingR.rotation.x = -flap * 0.55;
        const tip = Math.sin(t * 3.1 - 0.75) * 0.5;
        if (d.wingLTip) d.wingLTip.rotation.x = tip;
        if (d.wingRTip) d.wingRTip.rotation.x = -tip;
        if (d.tail1) d.tail1.rotation.y = Math.sin(t * 1.6) * 0.28;
        if (d.tail2) d.tail2.rotation.y = Math.sin(t * 1.6 - 0.9) * 0.38;
        if (d.head) d.head.rotation.set(0, Math.sin(t * 0.9) * 0.15, Math.sin(t * 1.7 + 1) * 0.08);
        if (d.shadow) {
          const L = LIGHT_LOCAL;
          d.shadow.position.set((da - (L.x / L.y) * dh) * U, 0.004, (db - (L.z / L.y) * dh) * U);
          d.shadow.scale.setScalar(0.42 + 0.004 * dh);
          pop.dragon.shadow.opacity = 0.3 * vis;
          d.shadow.visible = vis > 0.01;
        }
      }
    }
    for (const c of crystalRefs.current) {
      if (!c) continue;
      c.rotation.y += dt * 1.4;
      c.rotation.x = 0.6 + Math.sin(clock.elapsedTime * 1.1) * 0.25;
      c.position.y = c.userData.baseY + Math.sin(clock.elapsedTime * 2) * 0.012;
    }

    // camera: front view of the cover when shut, looking into the focused room when open
    const gF = focusAngle(phi, f);
    const yaw = Math.PI / 2 + (gF - Math.PI / 2) * e;
    const pitch = THREE.MathUtils.degToRad(8 + 24 * e);
    const dF = dirOf(gF);
    target.set(L / 2 + (dF[0] * 0.45 - L / 2) * e, H / 2 + (0.5 - H / 2) * e, dF[2] * 0.45 * e);
    // moving in on a journal spot
    book.zoom += (book.zoomTarget - book.zoom) * (1 - Math.exp(-dt * 6));
    const zm = smooth(book.zoom);
    target.x += (book.zoomAt[0] - target.x) * zm;
    target.y += (book.zoomAt[1] - target.y) * zm;
    target.z += (book.zoomAt[2] - target.z) * zm;
    camera.position.set(target.x + Math.cos(yaw) * Math.cos(pitch) * 10, target.y + Math.sin(pitch) * 10, target.z + Math.sin(yaw) * Math.cos(pitch) * 10);
    camera.lookAt(target);
    // tall enough for the folded page stacks, which rise well above the open room
    const viewH = 1.7 + 1.0 * e;
    const narrow = size.width < 640;
    const viewW = (narrow ? 1.35 : 1.9) + (narrow ? 1.0 : 1.2) * e;
    const ortho = camera as THREE.OrthographicCamera;
    ortho.zoom = Math.min(size.height / viewH, size.width / viewW) * (1 + 2.6 * zm);
    ortho.updateProjectionMatrix();
  });

  return (
    <group ref={rootRef} visible={false}>
      {pageMats.map((m, k) => (
        <group key={k} ref={(el) => void (pageRefs.current[k] = el)}>
          <mesh geometry={pageGeo.front} material={m.front} />
          <mesh geometry={pageGeo.back} material={m.back} />
          <Line
            ref={(el) => void (outlineRefs.current[k] = el as unknown as Line2 | null)}
            points={outlines[k]}
            color={INK_HEX}
            lineWidth={1.7}
            transparent
          />
        </group>
      ))}
      {floors.map((fl, p) => (
        <group key={p}>
          <mesh geometry={fl.geo} material={fl.mat} />
          <Line
            ref={(el) => void (floorLineRefs.current[p] = el as unknown as Line2 | null)}
            points={floorLinePts[p]}
            transparent
            color={INK_HEX}
            lineWidth={1.5}
          />
        </group>
      ))}
      {pop.rooms3d.map((room, p) => (
        <group key={p} ref={(el) => void (roomRefs.current[p] = el)} visible={false}>
          {room.pieces.map((pc, j) => (
            <group key={j}>
              <mesh geometry={pop.shadowGeo} material={pc.shadow} renderOrder={1} />
              <group position={pc.hinge} ref={(el) => void (hingeRefs.current[p][j] = el)}>
                <group position={[-pc.hinge.x, -pc.hinge.y, -pc.hinge.z]}>
                  <mesh geometry={pc.geo} material={room.mat} />
                  {pc.crystals.map((c, ci) => (
                    <group
                      key={ci}
                      position={[c.x * U, (c.z + 0.55) * U, c.y * U]}
                      scale={U * 0.9}
                      userData={{ baseY: (c.z + 0.55) * U }}
                      ref={(el) => {
                        if (el && !crystalRefs.current.includes(el)) crystalRefs.current.push(el);
                      }}
                    >
                      <mesh geometry={pop.crystalGeo.core} material={pop.crystalMat.core} />
                      <mesh geometry={pop.crystalGeo.mid} material={pop.crystalMat.mid} rotation={[0.6, 0.6, 0]} />
                      <mesh geometry={pop.crystalGeo.outer} material={pop.crystalMat.outer} />
                      <lineSegments geometry={pop.edges} material={pop.crystalMat.edge} />
                    </group>
                  ))}
                </group>
              </group>
            </group>
          ))}
          {pop.dragon && pop.dragon.p === p && (() => {
            const dg = pop.dragon;
            const J = (k: DragonPart): [number, number, number] => [DRAGON_JOINTS[k][0] * U, DRAGON_JOINTS[k][2] * U, DRAGON_JOINTS[k][1] * U];
            const r = (k: keyof typeof dragonRefs.current) => (el: THREE.Object3D | null) => void (dragonRefs.current[k] = el);
            const part = (k: DragonPart) => <mesh geometry={dg.parts[k]} material={dg.mat} />;
            return (
              <>
                <mesh ref={r("shadow")} geometry={pop.blobGeo} material={dg.shadow} renderOrder={1} visible={false} />
                <group ref={r("root")} visible={false}>
                  {part("body")}
                  <group position={J("head")} ref={r("head")}>
                    {part("head")}
                  </group>
                  <group position={J("tail1")} ref={r("tail1")}>
                    {part("tail1")}
                    <group position={J("tail2")} ref={r("tail2")}>
                      {part("tail2")}
                    </group>
                  </group>
                  <group position={J("wingL")} ref={r("wingL")}>
                    {part("wingL")}
                    <group position={J("wingLTip")} ref={r("wingLTip")}>
                      {part("wingLTip")}
                    </group>
                  </group>
                  <group position={J("wingR")} ref={r("wingR")}>
                    {part("wingR")}
                    <group position={J("wingRTip")} ref={r("wingRTip")}>
                      {part("wingRTip")}
                    </group>
                  </group>
                </group>
              </>
            );
          })()}
        </group>
      ))}
    </group>
  );
}
