"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Canvas } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import Book from "./unfold-book";
import { N, createBook, logicalOf, physicalOf } from "./unfold-fold";
import { buildBook, type BookTextures } from "./unfold-textures";
import { THEMES, iconURL, type ThemeId } from "./unfold-worlds";
import "./unfold.css";

/* ══ Unfold ═══════════════════════════════════════════════
   A paper pop-up book of Minecraft worlds. Open the cover and
   four rooms fold out one at a time, each a little papercraft
   diorama: tiled block walls, a block floor, and voxel builds
   that rise out of the page as the room comes to the front.
   Two books: Biomes, and Portals.

   It is a real pop-up mechanism, worked out in code. Every
   page hinges on one spine; the room in front always opens to
   a right angle and the rest share what is left of the half
   circle, folding flat into stacks. Each floor is a square
   creased on its diagonal and glued to the two walls, so it
   lies flat at 90° and rises like a tent as they close — it
   folds itself away. Every surface starts as ink line art and
   washes with colour as its room comes to the front.

   Nothing is an image: the 16×16 block textures, the voxel
   builds and both books are drawn in code when it mounts.

   Drag sideways to turn the rooms, or use the arrows, the
   hotbar, the arrow keys, 1–4, Enter to open and Esc to close,
   M to swap books. The keys only listen while it has focus,
   and the scene stops drawing while it is off screen.

   Built on unfold by Dakshi (MIT, © 2026):
   https://github.com/Dksie09/unfold — a fan piece, not
   affiliated with Mojang or Microsoft. */

export type UnfoldProps = {
  /** The book on the table when it mounts. */
  defaultBook?: ThemeId;
  /** Take the container's whole box. Without it the scene is 600px tall. */
  fill?: boolean;
};

const FONT = "Minecraft";
const ORDER: ThemeId[] = ["biomes", "portals"];

const SPLASH: Record<ThemeId, string[]> = {
  biomes: ["Now in paper!", "Touch grass!", "100% blocky!", "Folds itself!"],
  portals: ["Bring flint & steel!", "Shh... the Warden!", "Eyes of Ender sold separately!", "Mind the void!"],
};

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Pixel arrow, drawn on a 9×7 grid so it stays crisp at any size. */
function PixelArrow({ flip = false }: { flip?: boolean }) {
  return (
    <svg viewBox="0 0 9 7" width="54" height="42" shapeRendering="crispEdges" style={flip ? { transform: "scaleX(-1)" } : undefined} aria-hidden>
      <path className="punf__arrow-shadow" d="M1 3h5V1h1v1h1v1h1v1H8v1H7v1H6V4H1z" transform="translate(0.5 0.5)" />
      <path className="punf__arrow-body" d="M1 3h5V1h1v1h1v1h1v1H8v1H7v1H6V4H1z" />
    </svg>
  );
}

export default function Unfold({ defaultBook = "biomes", fill = false }: UnfoldProps) {
  // this book's own fold state, outside React so dragging never re-renders
  const [book] = useState(createBook);
  const [mode, setMode] = useState<ThemeId>(defaultBook); // the selected book (buttons, backdrop)
  const [shown, setShown] = useState<ThemeId>(defaultBook); // the book on the table (swapped while shut)
  const [texs, setTexs] = useState<Partial<Record<ThemeId, BookTextures>>>({});
  const [room, setRoom] = useState(0); // logical index
  const [open, setOpen] = useState(false);
  const [dip, setDip] = useState(false);
  const [icons, setIcons] = useState<Record<ThemeId, string[]> | null>(null);
  const [splash, setSplash] = useState(0);
  const [awake, setAwake] = useState(true); // on screen; off it, the scene stops drawing
  const rootRef = useRef<HTMLElement>(null);
  const drag = useRef({ x: 0, startX: 0, active: false });
  const switching = useRef(0);
  const texRef = useRef(texs);
  texRef.current = texs;

  const theme = THEMES[shown];
  const tex = texs[shown];

  // Bake a book in the background (chunked, so nothing stalls). Shared promise per book.
  const pending = useRef<Partial<Record<ThemeId, Promise<BookTextures>>>>({});
  const ensure = useCallback((id: ThemeId) => {
    let p = pending.current[id];
    if (!p) {
      p = buildBook(THEMES[id], `${FONT}, monospace`).then((t) => {
        texRef.current = { ...texRef.current, [id]: t };
        setTexs((prev) => ({ ...prev, [id]: t }));
        return t;
      });
      pending.current[id] = p;
    }
    return p;
  }, []);

  // Draw every surface once the font is ready; the other book bakes while you look at the first.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await document.fonts.load(`32px ${FONT}`);
      } catch {
        /* a monospace fallback is fine */
      }
      if (!alive) return;
      await nextFrame();
      await ensure(defaultBook);
      if (!alive) return;
      setIcons({
        biomes: THEMES.biomes.rooms.map((r) => iconURL(r.icon)),
        portals: THEMES.portals.rooms.map((r) => iconURL(r.icon)),
      });
      // let the first book settle on screen, then bake the second one quietly
      await sleep(400);
      if (alive) ensure(defaultBook === "biomes" ? "portals" : "biomes");
    })();
    return () => {
      alive = false;
    };
  }, [ensure, defaultBook]);

  // Off screen, the scene stops drawing (the book keeps its place).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setAwake(e.isIntersecting), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The caption and hotbar answer at once; the book folds its pop-ups, then turns.
  const goTo = useCallback((logical: number) => {
    const li = Math.max(0, Math.min(N - 1, logical));
    const phys = physicalOf(li);
    book.queued = phys === book.target ? null : phys;
    setRoom(li);
  }, [book]);

  const setBookOpen = useCallback((v: boolean) => {
    book.openTarget = v ? 1 : 0;
    setOpen(v);
  }, [book]);

  /**
   * Swap books: the open book folds shut, the shut book is swapped behind a short blur dip,
   * then the new book unfolds to its first room. Re-triggering mid-way wins (token).
   */
  const switchMode = useCallback(
    async (next: ThemeId) => {
      if (next === mode && switching.current === 0) return;
      const token = ++switching.current;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setMode(next);
      setSplash((n) => n + 1);
      book.openTarget = 0;
      setOpen(false);
      // wait for the fold to close (it eases exponentially; ~450ms from fully open)
      const t0 = performance.now();
      while (book.open > 0.05 && performance.now() - t0 < 900) {
        await nextFrame();
        if (token !== switching.current) return;
      }
      await ensure(next);
      if (token !== switching.current) return;
      if (!reduce) setDip(true);
      setShown(next);
      book.f = book.target = physicalOf(0);
      book.fv = 0;
      book.queued = null;
      setRoom(0);
      await sleep(reduce ? 0 : 150);
      if (token !== switching.current) return;
      setDip(false);
      await sleep(reduce ? 0 : 90);
      if (token !== switching.current) return;
      book.openTarget = 1;
      setOpen(true);
      switching.current = 0;
    },
    [mode, ensure, book],
  );

  // The keys only listen while the book has focus, and leave Tab to the page.
  const onKey = (ev: ReactKeyboardEvent<HTMLElement>) => {
      const onButton = (ev.target as HTMLElement).closest("button") !== null;
      if (onButton && (ev.key === "Enter" || ev.key === " ")) return; // the button's own press
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === "ArrowRight") {
        ev.preventDefault();
        if (!open) setBookOpen(true);
        else goTo(room + 1);
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        if (open) {
          if (room === 0) setBookOpen(false);
          else goTo(room - 1);
        }
      } else if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        setBookOpen(!open);
      } else if (ev.key === "Escape") setBookOpen(false);
      else if (/^[1-4]$/.test(ev.key)) {
        if (!open) setBookOpen(true);
        goTo(Number(ev.key) - 1);
      } else if (ev.key === "m" || ev.key === "M") {
        switchMode(mode === "biomes" ? "portals" : "biomes");
      }
  };

  // Drag sideways to page through: content follows your finger.
  const onDown = (ev: React.PointerEvent) => {
    drag.current = { x: ev.clientX, startX: ev.clientX, active: true };
    (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId);
    if (open) book.dragging = true;
  };
  const onMove = (ev: React.PointerEvent) => {
    if (!drag.current.active || !open) return;
    const dx = ev.clientX - drag.current.x;
    drag.current.x = ev.clientX;
    book.f = Math.max(0, Math.min(N - 1, book.f + dx / 170));
  };
  const onUp = (ev: React.PointerEvent) => {
    if (!drag.current.active) return;
    drag.current.active = false;
    const moved = Math.abs(ev.clientX - drag.current.startX);
    if (!open) {
      if (moved < 6) setBookOpen(true);
      return;
    }
    book.dragging = false;
    goTo(logicalOf(Math.round(book.f)));
  };

  const current = theme.rooms[room];
  const splashText = SPLASH[mode][splash % SPLASH[mode].length];

  return (
    <section
      ref={rootRef}
      className="punf"
      data-theme={mode}
      data-fill={fill || undefined}
      aria-label="Unfold, a pop-up book"
      onKeyDown={onKey}
    >
      <header className="punf__topbar">
        <div className="punf__brand">
          <div className="punf__wordmark">UNFOLD</div>
          <div className="punf__splash" key={splashText}>
            {splashText}
          </div>
        </div>
        <div className="punf__modes" role="tablist" aria-label="Book">
          {ORDER.map((id) => (
            <button key={id} role="tab" aria-selected={mode === id} className={`punf__btn ${mode === id ? "is-on" : ""}`} onClick={() => switchMode(id)}>
              {THEMES[id].label}
            </button>
          ))}
        </div>
      </header>

      <div
        className={`punf__canvas ${dip ? "is-dip" : ""}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => setBookOpen(!open)}
        tabIndex={0}
        role="group"
        aria-roledescription="pop-up book"
        aria-label={open ? `${current.name}. Arrow keys turn the rooms, Escape closes the book.` : `${theme.title}. Press Enter to open the book.`}
      >
        {texs[defaultBook] && (
          <Canvas frameloop={awake ? "always" : "never"} orthographic flat linear dpr={[1, 2]} camera={{ position: [0, 2, 10], zoom: 200, near: 0.1, far: 100 }} gl={{ alpha: true, antialias: true }}>
            {/* both books stay mounted (and GPU-warm); swapping just changes which one is shown */}
            {ORDER.map((id) => {
              const t = texs[id];
              return t ? <Book key={id} book={book} active={shown === id} tex={t} rooms={THEMES[id].rooms} ink={THEMES[id].ink} /> : null;
            })}
            <ContactShadows
              position={[0, -0.04, 0]}
              scale={5}
              resolution={256}
              far={1.4}
              blur={2.4}
              opacity={mode === "portals" ? 0.55 : 0.32}
              color={mode === "portals" ? "#000000" : "#2a2350"}
              frames={Infinity}
            />
          </Canvas>
        )}
        {!tex && (
          <div className="punf__loading">
            <div>Generating world</div>
            <div className="punf__loading-bar">
              <span />
            </div>
          </div>
        )}
      </div>

      <button
        className={`punf__arrow punf__arrow--left ${open ? "" : "is-off"}`}
        aria-label={room === 0 ? "Close the book" : "Previous room"}
        onClick={() => (room === 0 ? setBookOpen(false) : goTo(room - 1))}
        disabled={!open}
      >
        <PixelArrow flip />
      </button>
      <button
        className={`punf__arrow punf__arrow--right ${!open || room < N - 1 ? "" : "is-off"}`}
        aria-label={open ? "Next room" : "Open the book"}
        onClick={() => (open ? goTo(room + 1) : setBookOpen(true))}
        disabled={open && room === N - 1}
      >
        <PixelArrow />
      </button>

      <footer className="punf__caption">
        <div className="punf__caption-text" key={open ? `${shown}-${room}` : `${shown}-shut`}>
          {open ? (
            <>
              <div className="punf__room-name">{current.name}</div>
              <div className="punf__room-mood">{current.mood}</div>
            </>
          ) : (
            <>
              <div className="punf__room-name">{theme.title}</div>
              <div className="punf__room-mood">click the book to open · M swaps books</div>
            </>
          )}
        </div>
        <nav className="punf__hotbar" aria-label="Rooms">
          {theme.rooms.map((r, i) => (
            <button
              key={`${shown}-${i}`}
              className={`punf__slot ${open && room === i ? "is-on" : ""}`}
              aria-label={r.name}
              title={`${i + 1} · ${r.name}`}
              onClick={() => {
                if (!open) setBookOpen(true);
                goTo(i);
              }}
            >
              {icons && <img src={icons[shown][i]} alt="" draggable={false} />}
              <span className="punf__slot-key">{i + 1}</span>
            </button>
          ))}
        </nav>
      </footer>
    </section>
  );
}
