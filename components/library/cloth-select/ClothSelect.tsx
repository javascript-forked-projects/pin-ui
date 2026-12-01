"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Cloth, ClothRenderer, paintPanel } from "./cloth-select-engine";
import "./cloth-select.css";

/* ══ Cloth Select ═════════════════════════════════════════
   A select whose menu is a sheet of cloth. It falls out of the
   trigger bunched like an accordion, swings and settles flat; it
   is yanked back up into the trigger to close. Once it is open,
   press and drag anywhere on it and the fabric stretches toward
   your hand from its pinned top edge, then recoils and wobbles
   flat when you let go.

   The cloth is a Verlet sheet drawn with WebGL, textured with a
   rasterised copy of the real menu, so the hand-off between the
   cloth and the live, clickable list is pixel-exact. The list
   underneath is an ordinary listbox: arrows, Home/End, Page keys,
   type-ahead, Enter, Escape. Any key or click mid-fall snaps the
   cloth flat. Without WebGL, or with reduced motion, it is a
   plain select that opens and closes at once.
   cloth-select-engine.ts is the simulation and the renderer. */

const DEFAULT_OPTIONS = ["Under 18", "18–24", "25–34", "35–44", "45–54", "55 and over"];

type Phase = "closed" | "opening" | "open" | "closing";

const SIDE = 64; // canvas bleed so the cloth can swing past the panel edges
const BOTTOM = 110;
const STEP = 1 / 120;
const GRAB_SIDE = 200; // grab canvas bleed (px) on each side
const GRAB_TOP = 140;
const GRAB_BOTTOM = 300;
const PULL_LIMIT = 300; // rubber-band length scale for the pull
const GRAB_STIFFNESS = 0.2; // how much the fabric gives while held (lower = stretchier)
// Release is a lightly damped spring: the sheet recoils, overshoots and wobbles a few times.
const RELEASE_SPRING = 0.032; // pull toward the flat pose per substep (~3.4 Hz wobble)
const RELEASE_DAMPING = 0.958; // velocity kept per substep (damping ratio ≈ 0.12)
const DRAG_SLOP = 6; // px of travel before a press becomes a grab

const smoothstep = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

/**
 * Hides the cloth and gives back the room it took. The canvas is drawn with a
 * generous bleed around the menu (up to 400px wider and 440px taller while it
 * is pulled), and a hidden element still counts toward a scrolling parent's
 * overflow, so left at that size it would give the select's container
 * scrollbars long after the cloth is gone.
 */
const hideCanvas = (canvas: HTMLCanvasElement) => {
  canvas.style.visibility = "hidden";
  canvas.style.width = "0px";
  canvas.style.height = "0px";
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

export type ClothSelectProps = {
  /** The choices, as labels. Six fit without scrolling. */
  options?: string[];
  placeholder?: string;
  defaultValue?: string | null;
  onChange?: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  theme?: "light" | "dark";
};

export default function ClothSelect({
  options = DEFAULT_OPTIONS,
  placeholder = "Select your age range",
  defaultValue = null,
  onChange,
  onOpenChange,
  theme = "light",
}: ClothSelectProps) {
  const id = useId();
  const [phase, setPhase] = useState<Phase>("closed");
  const [value, setValue] = useState<string | null>(defaultValue);
  const [active, setActive] = useState(() => Math.max(0, defaultValue ? options.indexOf(defaultValue) : 0));

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<ClothRenderer | null | false>(null);
  const simRef = useRef<{ finish: () => void } | null>(null);
  const typeahead = useRef({ q: "", t: 0 });
  const reduced = usePrefersReducedMotion();

  const isOpen = phase !== "closed";
  const expanded = isOpen && phase !== "closing";
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => { onOpenChangeRef.current?.(expanded); }, [expanded]);
  const open = useCallback(() => setPhase("opening"), []);
  const close = useCallback(() => setPhase((p) => (p === "closed" ? p : "closing")), []);

  /* ---------------- cloth driver ---------------- */
  const runCloth = useCallback(
    (mode: "open" | "close", onDone: () => void) => {
      const panel = panelRef.current, list = listRef.current, canvas = canvasRef.current;
      if (!panel || !list || !canvas || reduced) { onDone(); return () => {}; }

      if (rendererRef.current === null) {
        try { rendererRef.current = new ClothRenderer(canvas); } catch { rendererRef.current = false; }
      }
      const renderer = rendererRef.current;
      if (!renderer) { onDone(); return () => {}; }

      const W = panel.offsetWidth, H = panel.offsetHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setTexture(paintPanel(panel, list, Math.max(2, dpr)));

      const cols = 22;
      const rows = Math.max(8, Math.round(H / (W / (cols - 1))) + 1);
      const cloth = new Cloth(W, H, cols, rows);
      renderer.setMesh(cloth);

      const cssW = W + SIDE * 2, cssH = H + BOTTOM;
      canvas.style.left = `${panel.offsetLeft - SIDE}px`;
      canvas.style.top = `${panel.offsetTop}px`;
      renderer.resize(cssW, cssH, dpr);

      if (mode === "open") cloth.initOpen(Math.random() < 0.5 ? -1 : 1);
      else cloth.initClose();

      const draw = (alpha: number) => renderer.render(cloth, { offsetX: SIDE, offsetY: 0, alpha, cssW, cssH });
      draw(1);
      canvas.style.visibility = "visible";

      // pointer "wind": moving the cursor through the falling cloth pushes it
      let lastPt: { x: number; y: number; t: number } | null = null;
      const onMove = (e: PointerEvent) => {
        if (mode !== "open") return;
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left - SIDE, y = e.clientY - r.top, t = performance.now();
        if (lastPt) {
          const dt = Math.max(1, t - lastPt.t) / 1000;
          cloth.pointer = { x, y, vx: (x - lastPt.x) / dt, vy: (y - lastPt.y) / dt, active: true };
        }
        lastPt = { x, y, t };
      };
      window.addEventListener("pointermove", onMove);

      let t = 0, acc = 0, last = performance.now(), raf = 0, done = false;
      const cleanup = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("pointermove", onMove);
        hideCanvas(canvas);
      };
      const finish = () => {
        if (done) return;
        done = true;
        if (mode === "open") panel.dataset.phase = "open"; // reveal DOM in the same frame the canvas hides
        cleanup();
        onDone();
      };

      const frame = (now: number) => {
        // wall-clock driven (up to 100ms catch-up) so slow/throttled frames don't stretch the motion
        acc += Math.min((now - last) / 1000, 0.1);
        last = now;
        while (acc >= STEP) {
          acc -= STEP;
          t += STEP;
          if (mode === "open") cloth.settle = t < 0.38 ? 0 : Math.min(0.16, (t - 0.38) * 0.45);
          cloth.step(STEP);
          cloth.pointer.vx *= 0.9; cloth.pointer.vy *= 0.9;
        }
        if (mode === "open") {
          draw(1);
          if ((t > 0.55 && cloth.maxError() < 0.4) || t > 1.1) return finish();
        } else {
          draw(1 - smoothstep(0.06, 0.3, t));
          if (t > 0.32) return finish();
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);

      simRef.current = { finish };
      return () => { done = true; cleanup(); simRef.current = null; };
    },
    [reduced],
  );

  /* ---------------- grab & stretch ----------------
     Press on the open menu and drag: the DOM list hands off to the cloth (same pixels),
     the fabric stretches toward the pointer from its pinned top edge, and on release it
     recoils and settles flat before handing back to the live list. */
  const grabbingRef = useRef(false);
  const suppressClick = useRef(false);

  const startGrab = useCallback(
    (sx: number, sy: number) => {
      const panel = panelRef.current, list = listRef.current, canvas = canvasRef.current;
      if (!panel || !list || !canvas) return null;
      if (rendererRef.current === null) {
        try { rendererRef.current = new ClothRenderer(canvas); } catch { rendererRef.current = false; }
      }
      const renderer = rendererRef.current;
      if (!renderer) return null;

      const W = panel.offsetWidth, H = panel.offsetHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setTexture(paintPanel(panel, list, Math.max(2, dpr)));
      const cols = 22;
      const rows = Math.max(8, Math.round(H / (W / (cols - 1))) + 1);
      const cloth = new Cloth(W, H, cols, rows);
      renderer.setMesh(cloth);
      cloth.gravity = 0;
      cloth.settle = 0.014; // the rest of the sheet keeps wanting to lie flat
      cloth.stiffness = GRAB_STIFFNESS; // elastic: it gives under the pull
      cloth.iterations = 8;

      // generous bleed so a stretched sheet never clips at the canvas edge
      const cssW = W + GRAB_SIDE * 2, cssH = H + GRAB_TOP + GRAB_BOTTOM;
      canvas.style.left = `${panel.offsetLeft - GRAB_SIDE}px`;
      canvas.style.top = `${panel.offsetTop - GRAB_TOP}px`;
      renderer.resize(cssW, cssH, dpr);
      const draw = () => renderer.render(cloth, { offsetX: GRAB_SIDE, offsetY: GRAB_TOP, alpha: 1, cssW, cssH });

      const pr = panel.getBoundingClientRect();
      const ax = sx - pr.left, ay = sy - pr.top;
      cloth.startGrab(ax, ay);
      draw();
      canvas.style.visibility = "visible";
      panel.dataset.phase = "grab"; // DOM list hides in the same frame the cloth appears
      rootRef.current?.setAttribute("data-grabbing", "true");
      grabbingRef.current = true;

      let released = false, rt = 0, acc = 0, last = performance.now(), raf = 0, done = false;
      const finish = () => {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        panel.dataset.phase = "open";
        hideCanvas(canvas);
        rootRef.current?.removeAttribute("data-grabbing");
        grabbingRef.current = false;
        if (simRef.current === session) simRef.current = null;
      };
      const frame = (now: number) => {
        acc += Math.min((now - last) / 1000, 0.1);
        last = now;
        while (acc >= STEP) {
          acc -= STEP;
          if (released) {
            rt += STEP;
            // recoil: the fabric snaps back to its rest length, and an underdamped spring
            // carries it past flat and back a few times before it comes to rest
            cloth.stiffness = Math.min(1, cloth.stiffness + STEP * 8);
            cloth.settle = RELEASE_SPRING;
            cloth.damping = RELEASE_DAMPING;
          }
          cloth.step(STEP);
        }
        draw();
        if (released && ((rt > 0.5 && cloth.maxError() < 0.5) || rt > 2.4)) return finish();
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);

      const session = {
        move(cx: number, cy: number) {
          // rubber-band: the pull gets heavier the further you go, like real fabric reaching its limit
          const dx = cx - sx, dy = cy - sy, d = Math.hypot(dx, dy);
          const k = d > 0 ? (PULL_LIMIT * (1 - Math.exp(-d / PULL_LIMIT))) / d : 0;
          cloth.moveGrab(ax + dx * k, ay + dy * k);
        },
        release() {
          if (released) return;
          released = true;
          cloth.endGrab();
        },
        finish,
      };
      simRef.current = session;
      return session;
    },
    [],
  );

  const onPanelPointerDown = (e: React.PointerEvent) => {
    simRef.current?.finish(); // clicking mid-fall snaps to the settled list
    if (phase !== "open" || e.button !== 0 || reduced || grabbingRef.current) return;
    const sx = e.clientX, sy = e.clientY, id = e.pointerId, touch = e.pointerType === "touch";
    let session: ReturnType<typeof startGrab> = null;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!session) {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (Math.hypot(dx, dy) < DRAG_SLOP) return;
        if (touch && Math.abs(dy) > Math.abs(dx)) return stop(); // vertical swipe on touch = scroll the list
        session = startGrab(sx, sy);
        if (!session) return stop();
        suppressClick.current = true;
      }
      ev.preventDefault();
      session.move(ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      session?.release();
      // the click that follows a drag must not select a row
      if (session) setTimeout(() => { suppressClick.current = false; }, 0);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  useLayoutEffect(() => {
    if (phase === "opening") {
      const list = listRef.current;
      const sel = list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]');
      if (list && sel) list.scrollTop = Math.max(0, sel.offsetTop - sel.offsetHeight - 6);
      list?.focus({ preventScroll: true });
      return runCloth("open", () => setPhase("open"));
    }
    if (phase === "closing") {
      return runCloth("close", () => setPhase("closed"));
    }
  }, [phase, runCloth]);

  /* ---------------- outside click ---------------- */
  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [isOpen, close]);

  /* ---------------- interaction ---------------- */
  const select = (i: number) => {
    const v = options[i];
    setValue(v);
    setActive(i);
    onChange?.(v);
    close();
    triggerRef.current?.focus({ preventScroll: true });
  };

  const moveActive = (i: number) => {
    const next = Math.max(0, Math.min(options.length - 1, i));
    setActive(next);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" }),
    );
  };

  const onTriggerKey = (e: React.KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      if (!isOpen || phase === "closing") open();
    }
  };

  const onListKey = (e: React.KeyboardEvent) => {
    simRef.current?.finish(); // any key fast-forwards the cloth to its settled state
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); moveActive(active + 1); break;
      case "ArrowUp": e.preventDefault(); moveActive(active - 1); break;
      case "Home": e.preventDefault(); moveActive(0); break;
      case "End": e.preventDefault(); moveActive(options.length - 1); break;
      case "PageDown": e.preventDefault(); moveActive(active + 5); break;
      case "PageUp": e.preventDefault(); moveActive(active - 5); break;
      case "Enter": case " ": e.preventDefault(); select(active); break;
      case "Escape": e.preventDefault(); close(); triggerRef.current?.focus({ preventScroll: true }); break;
      case "Tab": close(); break;
      default:
        if (e.key.length === 1 && /\S/.test(e.key)) {
          const now = performance.now();
          const ta = typeahead.current;
          ta.q = now - ta.t > 600 ? e.key.toLowerCase() : ta.q + e.key.toLowerCase();
          ta.t = now;
          const start = ta.q.length === 1 ? active + 1 : active;
          for (let k = 0; k < options.length; k++) {
            const i = (start + k) % options.length;
            if (options[i].toLowerCase().startsWith(ta.q)) { moveActive(i); break; }
          }
        }
    }
  };

  const listId = `${id}-list`;
  const optId = (i: number) => `${id}-opt-${i}`;

  return (
    <div ref={rootRef} className="pcloth" data-theme={theme}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen && phase !== "closing"}
        aria-controls={listId}
        onClick={() => (isOpen && phase !== "closing" ? close() : open())}
        onKeyDown={onTriggerKey}
        className="pcloth__trigger"
      >
        <span className="pcloth__trigger-main">
          <span className={value ? "pcloth__value" : "pcloth__placeholder"}>{value ?? placeholder}</span>
        </span>
        <motion.svg
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" className="pcloth__chev"
          animate={{ rotate: isOpen && phase !== "closing" ? 180 : 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 26 }}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </motion.svg>
      </button>

      {isOpen && (
        <div
          ref={panelRef}
          className="pcloth__panel"
          data-phase={phase}
          onPointerDown={onPanelPointerDown}
        >
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={placeholder}
            aria-activedescendant={optId(active)}
            onKeyDown={onListKey}
            className="pcloth__list"
          >
            {options.map((o, i) => (
              <div
                key={o}
                id={optId(i)}
                role="option"
                data-index={i}
                aria-selected={o === value}
                data-active={i === active}
                onPointerMove={() => !grabbingRef.current && active !== i && setActive(i)}
                onClick={() => !suppressClick.current && select(i)}
                className="pcloth__option"
              >
                <span className="pcloth__option-main">
                  <span data-label>{o}</span>
                </span>
                {o === value && (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <canvas ref={canvasRef} className="pcloth__cloth" aria-hidden />
    </div>
  );
}
