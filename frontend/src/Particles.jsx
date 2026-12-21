import { useEffect, useRef } from "react";

// Crisp 24px dot-grid that sways gently like a slow breeze as the mouse moves.
export default function Particles() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const SPACING = 24;
    const RADIUS = 1.55;
    const BREEZE_DIST = 140;
    const MAX_PUSH = 9;
    const SPRING = 0.045;
    const DAMPING = 0.84;

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    let raf = 0;
    let width = 0;
    let height = 0;
    let dots = [];

    const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };

    const buildGrid = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      dots = [];
      const offsetX = (width % SPACING) / 2;
      const offsetY = (height % SPACING) / 2;
      for (let y = offsetY; y <= height + SPACING; y += SPACING) {
        for (let x = offsetX; x <= width + SPACING; x += SPACING) {
          dots.push({ hx: x, hy: y, x, y, vx: 0, vy: 0 });
        }
      }
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "rgba(27, 27, 27, 0.14)";
      ctx.beginPath();
      for (const d of dots) {
        ctx.moveTo(d.x + RADIUS, d.y);
        ctx.arc(d.x, d.y, RADIUS, 0, Math.PI * 2);
      }
      ctx.fill();
    };

    const step = () => {
      if (document.hidden) {
        raf = requestAnimationFrame(step);
        return;
      }

      // Fade breeze velocity gently when mouse stops
      mouse.vx *= 0.88;
      mouse.vy *= 0.88;

      ctx.clearRect(0, 0, width, height);
      let moving = false;

      // Batch resting dots in one fast path; draw nudged dots slightly darker/warmer
      ctx.beginPath();
      const lit = [];

      for (const d of dots) {
        if (mouse.active) {
          const dx = d.x - mouse.x;
          const dy = d.y - mouse.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < BREEZE_DIST * BREEZE_DIST) {
            const dist = Math.sqrt(distSq) || 1;
            const falloff = 1 - dist / BREEZE_DIST;
            const ease = falloff * falloff;
            // Slow breeze: subtle drift along cursor direction + gentle radial part
            d.vx += mouse.vx * ease * 0.16 + (dx / dist) * ease * 0.22;
            d.vy += mouse.vy * ease * 0.16 + (dy / dist) * ease * 0.22;
          }
        }

        // Gentle spring back to exact grid home
        d.vx += (d.hx - d.x) * SPRING;
        d.vy += (d.hy - d.y) * SPRING;
        d.vx *= DAMPING;
        d.vy *= DAMPING;
        d.x += d.vx;
        d.y += d.vy;

        // Soft cap so dots sway ever so slightly without breaking the grid
        const ox = d.x - d.hx;
        const oy = d.y - d.hy;
        const oDist = Math.sqrt(ox * ox + oy * oy);
        if (oDist > MAX_PUSH) {
          const scale = MAX_PUSH / oDist;
          d.x = d.hx + ox * scale;
          d.y = d.hy + oy * scale;
        }

        if (oDist > 0.08 || Math.abs(d.vx) > 0.03 || Math.abs(d.vy) > 0.03) {
          moving = true;
          lit.push({ x: d.x, y: d.y, t: Math.min(1, oDist / MAX_PUSH) });
        } else {
          d.x = d.hx;
          d.y = d.hy;
          d.vx = 0;
          d.vy = 0;
          ctx.moveTo(d.x + RADIUS, d.y);
          ctx.arc(d.x, d.y, RADIUS, 0, Math.PI * 2);
        }
      }

      ctx.fillStyle = "rgba(27, 27, 27, 0.14)";
      ctx.fill();

      for (const l of lit) {
        const a = 0.14 + l.t * 0.14;
        ctx.beginPath();
        ctx.arc(l.x, l.y, RADIUS + l.t * 0.25, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(27, 27, 27, ${a.toFixed(3)})`;
        ctx.fill();
      }

      if (moving || Math.abs(mouse.vx) > 0.05 || Math.abs(mouse.vy) > 0.05) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
      }
    };

    const kick = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };

    buildGrid();
    drawStatic();

    if (reduceMotion) {
      const onStaticResize = () => { buildGrid(); drawStatic(); };
      window.addEventListener("resize", onStaticResize);
      return () => window.removeEventListener("resize", onStaticResize);
    }

    const updatePointer = (x, y) => {
      if (mouse.active) {
        mouse.vx = Math.max(-18, Math.min(18, x - mouse.x));
        mouse.vy = Math.max(-18, Math.min(18, y - mouse.y));
      }
      mouse.x = x;
      mouse.y = y;
      mouse.active = true;
      kick();
    };

    const onMove = (e) => updatePointer(e.clientX, e.clientY);
    const onTouchMove = (e) => {
      const t = e.touches && e.touches[0];
      if (t) updatePointer(t.clientX, t.clientY);
    };

    const onLeave = () => {
      mouse.active = false;
      kick();
    };

    const onResize = () => {
      buildGrid();
      drawStatic();
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mouseleave", onLeave);
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onLeave);
    window.addEventListener("touchcancel", onLeave);
    window.addEventListener("resize", onResize);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onLeave);
      window.removeEventListener("touchcancel", onLeave);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={canvasRef} className="dust-canvas" aria-hidden="true" />;
}
