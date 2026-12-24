import { useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/Logo";
import Lenis from "lenis";
import { useLocation } from "react-router-dom";

// Where the last click happened, so the hex ripple starts under the user's finger/cursor.
let origin: { x: number; y: number } | null = null;
addEventListener("pointerdown", (e) => (origin = { x: e.clientX, y: e.clientY }), { capture: true });

const HEX_R = 52;
const HEX_W = Math.sqrt(3) * HEX_R;

const GLYPHS = "ABCDEF0123456789#$%&*<>/\\|=+";

/** Destination path that scrambles from random glyphs into place, with a 0→100% "securing" counter. */
function Decode({ text }: { text: string }) {
  const out = useRef<HTMLSpanElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const start = performance.now() + 380;
    const dur = 520;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / dur));
      const solid = Math.floor(p * text.length);
      if (out.current)
        out.current.textContent = text
          .split("")
          .map((c, i) => (i < solid || c === " " ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
          .join("");
      if (pct.current) pct.current.textContent = `${Math.round(p * 100)}`.padStart(3, "0") + "%";
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return (
    <div className="logo-word relative mt-4 flex w-64 flex-col items-center gap-2 font-mono text-xs uppercase tracking-[0.3em] [animation-delay:.38s]">
      <span ref={out} className="text-cyan-300">{text}</span>
      <div className="h-px w-full overflow-hidden bg-white/10">
        <div className="secure-bar h-full bg-gradient-to-r from-violet-400 to-cyan-300" />
      </div>
      <span className="flex w-full justify-between text-[10px] tracking-[0.25em] text-white/50">
        <span>securing route</span>
        <span ref={pct}>000%</span>
      </span>
    </div>
  );
}

const TILE_MS = 1300; // one tile's pop-in, hold and collapse
const RIPPLE_MS = 380; // extra delay for the tile farthest from the click
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Draws the honeycomb, shockwaves and scan beam on one canvas (hundreds of animated DOM nodes dropped frames). */
function drawCurtain(canvas: HTMLCanvasElement, done: () => void) {
  const ctx = canvas.getContext("2d")!;
  const W = innerWidth, H = innerHeight, dpr = Math.min(1.5, devicePixelRatio || 1);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const o = origin ?? { x: W / 2, y: H / 2 };
  origin = null;

  const tiles: { x: number; y: number; d: number; hue: number; lit: boolean }[] = [];
  let max = 1;
  for (let row = -1; row * HEX_R * 1.5 < H + HEX_R; row++)
    for (let col = -1; col * HEX_W < W + HEX_W; col++) {
      const x = col * HEX_W + (row % 2 ? HEX_W / 2 : 0), y = row * HEX_R * 1.5, d = Math.hypot(x - o.x, y - o.y);
      max = Math.max(max, d);
      tiles.push({ x, y, d, hue: 262 - (x / W) * 72, lit: Math.random() < 0.13 });
    }

  const reach = Math.max(W, H) * 1.5;
  let raf = 0, last = 0, el = 0;
  const frame = (now: number) => {
    el += last ? Math.min(34, now - last) : 0; // a long frame (page mounting) pauses the ripple instead of skipping it
    last = now;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1.5;
    for (const t of tiles) {
      const p = (el - (t.d / max) * RIPPLE_MS) / TILE_MS;
      if (p <= 0 || p >= 0.92) continue;
      const k = p < 0.25 ? ease(p / 0.25) : p < 0.62 ? 1 : 1 - ease((p - 0.62) / 0.3);
      const rot = p < 0.25 ? (k - 1) * 2.1 : p < 0.62 ? 0 : (1 - k) * 2.1;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = rot + Math.PI / 6 + (Math.PI / 3) * i;
        ctx.lineTo(t.x + Math.cos(a) * HEX_R * k, t.y + Math.sin(a) * HEX_R * k);
      }
      ctx.closePath();
      if (t.lit) {
        ctx.fillStyle = `hsl(${t.hue} 95% ${62 + 22 * Math.max(0, 1 - Math.abs(p - 0.4) / 0.12)}%)`;
        ctx.fill();
      } else {
        ctx.fillStyle = "hsl(240 8% 5%)";
        ctx.fill();
        ctx.strokeStyle = `hsl(${t.hue} 95% 62%)`;
        ctx.stroke();
      }
    }
    // shockwaves from the click point
    for (const delay of [0, 140]) {
      const p = (el - delay) / 900;
      if (p <= 0 || p >= 1) continue;
      const k = 1 - Math.pow(1 - p, 3), r = reach * k;
      for (const [hue, off] of [[188, 0], [262, 1]]) {
        ctx.strokeStyle = `hsl(${hue} 95% 67% / ${(1 - k) * 0.8})`;
        ctx.lineWidth = 3 + r * 0.02;
        ctx.beginPath();
        ctx.arc(o.x, o.y, r + off * ctx.lineWidth, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // scan beam
    const b = (el - 300) / 750;
    if (b > 0 && b < 1) {
      const y = b * (H + 96) - 96, g = ctx.createLinearGradient(0, y, 0, y + 96);
      g.addColorStop(0, "hsl(188 95% 60% / 0)");
      g.addColorStop(0.7, "hsl(188 95% 60% / .15)");
      g.addColorStop(1, "hsl(188 95% 72% / .85)");
      ctx.fillStyle = g;
      ctx.fillRect(0, y, W, 96);
    }
    if (el < TILE_MS + RIPPLE_MS) raf = requestAnimationFrame(frame);
    else done();
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

/**
 * OMNIA route transition: shockwaves burst from the click point, a honeycomb shield spins in behind them,
 * a scan beam sweeps the screen, the logo draws itself with a spark burst and glitching wordmark,
 * the destination decodes, then everything collapses to reveal the page. Unmounts itself when finished.
 */
function Curtain({ pathname }: { pathname: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => drawCurtain(canvas.current!, () => setDone(true)), []);
  if (done) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[90] overflow-hidden">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <div className="curtain-logo absolute inset-0 flex flex-col items-center justify-center">
        {/* dark halo separates the mark from the coloured tiles */}
        <div className="absolute h-[38rem] w-[38rem] max-w-[140vw] rounded-full bg-[radial-gradient(circle,hsl(240_12%_3%)_30%,hsl(240_12%_3%/0.85)_47%,transparent_70%)]" />
        <div className="relative">
          {Array.from({ length: 16 }, (_, i) => (
            <span key={i} className="spark" style={{ ["--a" as string]: `${i * 22.5}deg`, ["--d" as string]: `${120 + (i % 3) * 45}px`, animationDelay: `${520 + (i % 4) * 25}ms` }} />
          ))}
          <div className="absolute -inset-20 rounded-full bg-[radial-gradient(closest-side,hsl(262_90%_60%/0.5),transparent)]" />
          <LogoMark animated className="relative h-32 w-32" />
        </div>
        <p className="logo-word glitch relative mt-6 font-display text-6xl font-bold tracking-tight text-white" data-text="OMNIA">OMNIA</p>
        <Decode text={`→ ${pathname === "/" ? "/home" : pathname}`} />
      </div>
    </div>
  );
}

export function RouteCurtain() {
  const { pathname } = useLocation();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return <Curtain key={pathname} pathname={pathname} />;
}

/** Pauses CSS animations in page sections that are scrolled out of view. Render it next to the page, so it runs once the page has mounted. */
export function PauseOffscreen() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.target.toggleAttribute("data-offscreen", !e.isIntersecting)),
      { rootMargin: "80px" },
    );
    document.querySelectorAll("main section, main .glow-border, footer").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}

/** Glowing ring that trails the mouse and swells over anything clickable. Desktop pointers only. */
export function CursorFx() {
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let x = 0, y = 0, rx = 0, ry = 0, raf = 0, seen = false;
    const tick = () => {
      rx += (x - rx) * 0.18;
      ry += (y - ry) * 0.18;
      const settled = Math.abs(x - rx) + Math.abs(y - ry) < 0.2;
      if (ring.current) ring.current.style.translate = `${rx - 18}px ${ry - 18}px`;
      if (dot.current) dot.current.style.translate = `${x - 3}px ${y - 3}px`;
      raf = settled ? 0 : requestAnimationFrame(tick); // sleep until the mouse moves again
    };
    const move = (e: PointerEvent) => {
      x = e.clientX;
      y = e.clientY;
      if (!seen) { rx = x; ry = y; seen = true; }
      const hot = (e.target as Element)?.closest?.("a,button,[role=button],input,textarea,select,label");
      ring.current?.classList.toggle("hot", !!hot);
      ring.current?.classList.add("on");
      dot.current?.classList.add("on");
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const root = document.documentElement;
    const leave = () => { ring.current?.classList.remove("on"); dot.current?.classList.remove("on"); };
    addEventListener("pointermove", move, { passive: true });
    root.addEventListener("pointerleave", leave);
    return () => { removeEventListener("pointermove", move); root.removeEventListener("pointerleave", leave); cancelAnimationFrame(raf); };
  }, []);
  return (
    <>
      <div ref={ring} aria-hidden className="cursor-ring" />
      <div ref={dot} aria-hidden className="cursor-dot" />
    </>
  );
}

declare global {
  interface Window { __lenis?: Lenis }
}

/** Inertia smooth scrolling. Pauses while a dialog locks the page and ignores scrollable inner panels. */
export function SmoothScroll() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({
      duration: 1.15,
      prevent: (node) =>
        !!node.closest?.("[role=dialog],[data-lenis-prevent],[cmdk-list]") ||
        /(auto|scroll)/.test(getComputedStyle(node).overflowY),
    });
    // Run the loop only while a scroll is easing, so an idle page costs nothing.
    let raf = 0;
    const loop = (t: number) => {
      lenis.raf(t);
      raf = lenis.isScrolling === "smooth" ? requestAnimationFrame(loop) : 0;
    };
    const scrollTo = lenis.scrollTo.bind(lenis);
    lenis.scrollTo = (...args: Parameters<Lenis["scrollTo"]>) => {
      scrollTo(...args);
      if (raf) return;
      lenis.time = performance.now(); // forget the idle gap, or the first step would jump to the end
      raf = requestAnimationFrame(loop);
    };
    window.__lenis = lenis;
    const sync = () => (document.body.hasAttribute("data-scroll-locked") ? lenis.stop() : lenis.start());
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { attributes: true, attributeFilter: ["data-scroll-locked"] });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
      lenis.destroy();
      delete window.__lenis;
    };
  }, []);
  return null;
}
