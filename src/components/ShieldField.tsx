import { useEffect, useRef } from "react";

type Cell = { x: number; y: number; e: number; hue: number };
type Threat = { x: number; y: number; vx: number; vy: number; trail: [number, number][] };
type Wave = { x: number; y: number; t: number; label: boolean };

const HEX = 17; // hex radius in CSS px

/** Live "blocked" counter that writes straight to the DOM, so a hit never re-renders the page around it. */
export function useBlockedCounter() {
  const ref = useRef<HTMLSpanElement>(null);
  const n = useRef(0);
  const onBlock = () => {
    n.current++;
    if (ref.current) ref.current.textContent = String(n.current).padStart(3, "0");
  };
  return { ref, onBlock };
}

/**
 * OMNIA's signature visual: a honeycomb shield. Cells glow where the cursor moves,
 * red threats fly in from the edges and get blocked at the shield wall.
 * The resting grid is drawn once and reused; each frame only redraws lit cells. Stops when off screen.
 */
export function ShieldField({
  className = "",
  onBlock,
  intensity = 1,
}: {
  className?: string;
  onBlock?: () => void;
  intensity?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ onBlock, intensity });
  live.current = { onBlock, intensity };

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const grid = document.createElement("canvas");
    let w = 0, h = 0, dpr = 1, R = 0, cx = 0, cy = 0, raf = 0, last = 0, clock = 0, nextSpawn = 0;
    let cells: Cell[] = [];
    const lit = new Set<Cell>();
    const threats: Threat[] = [];
    const waves: Wave[] = [];
    const mouse = { x: -999, y: -999 };

    const hex = (c: CanvasRenderingContext2D, x: number, y: number) => {
      const r = HEX - 2;
      c.moveTo(x + r, y);
      for (let i = 1; i < 6; i++) c.lineTo(x + r * Math.cos((Math.PI / 3) * i), y + r * Math.sin((Math.PI / 3) * i));
      c.closePath();
    };

    const layout = () => {
      dpr = Math.min(2, devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = grid.width = Math.max(1, Math.round(w * dpr));
      canvas.height = grid.height = Math.max(1, Math.round(h * dpr));
      cx = w / 2;
      cy = h / 2;
      R = Math.min(w, h) * 0.34;
      cells = [];
      lit.clear();
      const g = grid.getContext("2d")!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const inner = new Path2D(), outer = new Path2D();
      const dx = HEX * 1.5, dy = HEX * Math.sqrt(3);
      for (let col = -1; col * dx < w + HEX; col++)
        for (let row = -1; row * dy < h + HEX; row++) {
          const x = col * dx, y = row * dy + (col % 2 ? dy / 2 : 0);
          cells.push({ x, y, e: 0, hue: 255 });
          hex((Math.hypot(x - cx, y - cy) < R ? inner : outer) as unknown as CanvasRenderingContext2D, x, y);
        }
      g.strokeStyle = "hsl(255 90% 66% / .05)";
      g.stroke(outer);
      g.strokeStyle = "hsl(255 90% 66% / .2)";
      g.stroke(inner);
      draw(); // resizing clears the canvas, so repaint even when the loop isn't running
    };

    const energize = (x: number, y: number, radius: number, hue: number, amt: number) => {
      for (const c of cells) {
        const d = Math.hypot(c.x - x, c.y - y);
        if (d < radius) {
          c.e = Math.min(1, c.e + (1 - d / radius) * amt);
          c.hue = hue;
          lit.add(c);
        }
      }
    };

    const spawn = (k: number) => {
      const side = Math.floor(Math.random() * 4);
      const x = side === 0 ? -10 : side === 1 ? w + 10 : Math.random() * w;
      const y = side === 2 ? -10 : side === 3 ? h + 10 : Math.random() * h;
      const ang = Math.atan2(cy - y, cx - x) + (Math.random() - 0.5) * 0.5;
      const sp = (1.4 + Math.random() * 1.4) * k;
      threats.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, trail: [] });
    };

    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(grid, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pulse = 0.5 + Math.sin(clock * 0.03) * 0.5;

      ctx.lineWidth = 1;
      for (const c of lit) {
        ctx.beginPath();
        hex(ctx, c.x, c.y);
        ctx.fillStyle = `hsl(${c.hue} 95% 62% / ${c.e * 0.35})`;
        ctx.fill();
        ctx.strokeStyle = `hsl(${c.hue} 90% 66% / ${Math.min(0.9, c.e)})`;
        ctx.stroke();
      }

      // shield wall
      ctx.strokeStyle = `hsl(255 95% 65% / ${0.08 + pulse * 0.06})`;
      ctx.lineWidth = R * 0.14;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.94, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `hsl(200 95% 65% / ${0.45 + pulse * 0.3})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.lineDashOffset = -clock * 0.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // threats: tail, soft halo, core
      for (const t of threats) {
        t.trail.forEach(([x, y], i) => {
          ctx.fillStyle = `hsl(350 95% 62% / ${(i / t.trail.length) * 0.6})`;
          ctx.fillRect(x - 1, y - 1, 2, 2);
        });
        for (const [r, a] of [[8, 0.14], [5, 0.25], [3, 1]]) {
          ctx.fillStyle = `hsl(351 95% 71% / ${a})`;
          ctx.beginPath();
          ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // impact waves + labels
      ctx.font = "600 10px 'JetBrains Mono', monospace";
      for (const v of waves) {
        const k = v.t / 50;
        ctx.strokeStyle = ctx.fillStyle = `hsl(155 80% 58% / ${1 - k})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(v.x, v.y, 6 + k * 40, 0, Math.PI * 2);
        ctx.stroke();
        if (v.label) ctx.fillText("BLOCKED", v.x + 10, v.y - 12 - k * 14);
      }
    };

    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      if (now - last < 15) return; // cap at ~60fps on 120Hz screens
      const dt = Math.min(3, (now - last) / 16.67); // in 60fps frames, so speed is the same on every screen
      last = now;
      clock += dt;
      const k = live.current.intensity;
      if (clock > nextSpawn) {
        nextSpawn = clock + 34 / k;
        if (threats.length < 9) spawn(k);
      }
      const fade = Math.pow(0.955, dt);
      for (const c of lit) if ((c.e *= fade) < 0.02) { c.e = 0; lit.delete(c); }
      if (mouse.x > -999) energize(mouse.x, mouse.y, 70, 190, 0.09 * dt);

      for (let i = threats.length - 1; i >= 0; i--) {
        const t = threats[i];
        t.trail.push([t.x, t.y]);
        if (t.trail.length > 14) t.trail.shift();
        t.x += t.vx * dt;
        t.y += t.vy * dt;
        if (Math.hypot(t.x - cx, t.y - cy) <= R) {
          waves.push({ x: t.x, y: t.y, t: 0, label: true });
          energize(t.x, t.y, 60, 155, 1);
          threats.splice(i, 1);
          live.current.onBlock?.();
        } else if (t.x < -40 || t.y < -40 || t.x > w + 40 || t.y > h + 40) threats.splice(i, 1);
      }
      for (let i = waves.length - 1; i >= 0; i--) if ((waves[i].t += dt) > 50) waves.splice(i, 1);
      draw();
    };

    const move = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    };
    const leave = () => (mouse.x = mouse.y = -999);
    const click = (e: PointerEvent) => {
      move(e);
      energize(mouse.x, mouse.y, 140, 190, 1);
      waves.push({ x: mouse.x, y: mouse.y, t: 20, label: false });
    };

    const ro = new ResizeObserver(layout); // also fires once on observe, which does the first layout
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(raf);
      if (e.isIntersecting && !still) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    });
    io.observe(canvas);
    const host = canvas.parentElement!;
    host.addEventListener("pointermove", move, { passive: true });
    host.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointerdown", click);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointerdown", click);
    };
  }, []);

  return <canvas ref={ref} className={`h-full w-full ${className}`} aria-hidden />;
}
