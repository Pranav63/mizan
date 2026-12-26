import { useEffect, useRef, type ReactNode } from 'react';
import pans from './pans.json';

// 61 path-traced pictures of one balance (scripts/render_balance.py), from the left pan
// fully down to the right pan fully down. A damped spring picks which one to show.
const LAST = pans.length - 1;
const SIZE = { width: 1120, height: 806 };
const pictures: HTMLImageElement[] = [];
const picture = (i: number) => {
  if (!pictures[i]) { pictures[i] = new Image(); pictures[i].src = `/balance/${String(i).padStart(2, '0')}.avif`; }
  return pictures[i];
};

export function Balance({ tilt, still, left, right }: { tilt: number; still: boolean; left: ReactNode; right: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const goal = useRef(LAST / 2);
  const push = useRef<(velocity: number) => void>(() => {});
  const calm = still || matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext('2d')!;
    let at = calm ? goal.current : LAST * 0.72, speed = 0, raf = 0, last = 0, gone = false;

    const draw = () => {
      const low = Math.floor(at), mix = at - low;
      const ready = (i: number) => picture(i).complete && picture(i).naturalWidth > 0;
      const { width, height } = element;
      const show = ready(low) ? low : [...pictures.keys()].filter(i => pictures[i] && ready(i)).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
      if (show !== undefined) {
        context.clearRect(0, 0, width, height);
        context.globalCompositeOperation = 'lighter';
        const blend = show === low && mix > 0.01 && ready(low + 1) ? mix : 0;
        context.globalAlpha = 1 - blend;
        context.drawImage(picture(show), 0, 0, width, height);
        if (blend) { context.globalAlpha = blend; context.drawImage(picture(low + 1), 0, 0, width, height); }
      }
      labels.forEach((label, side) => {
        const a = pans[low][side], b = pans[Math.min(LAST, low + 1)][side];
        label.current!.style.translate = `calc(${(a[0] + (b[0] - a[0]) * mix) * element.clientWidth}px - 50%) ${(a[1] + (b[1] - a[1]) * mix) * element.clientHeight}px`;
      });
    };
    const tick = (now: number) => {
      raf = 0;
      let left = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      for (; left > 0; left -= 0.008) {
        const step = Math.min(0.008, left);
        speed += ((goal.current - at) * 13 - speed * 1.5) * step;
        at += speed * step;
        if (at < 0 || at > LAST) { at = Math.min(LAST, Math.max(0, at)); speed *= -0.3; }
      }
      const rest = Math.abs(goal.current - at) < 0.05 && Math.abs(speed) < 0.12;
      if (rest) { at = goal.current; speed = 0; }
      draw();
      if (!rest) raf = requestAnimationFrame(tick);
    };
    push.current = velocity => {
      if (gone) return;
      if (calm) { at = goal.current; draw(); return; }
      speed += velocity;
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };

    const fit = () => {
      const width = Math.min(SIZE.width, Math.round(element.clientWidth * devicePixelRatio));
      element.width = width;
      element.height = Math.round(width * SIZE.height / SIZE.width);
      draw();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    // The level picture first, then outwards.
    const order = [...pans.keys()].sort((a, b) => Math.abs(a - goal.current) - Math.abs(b - goal.current));
    let next = 0;
    const load = () => { if (!gone && next < order.length) { const image = picture(order[next++]); image.decode().catch(() => {}).then(() => { if (!raf && !gone) draw(); load(); }); } };
    for (let i = 0; i < 6; i++) load();
    push.current(0);
    return () => { gone = true; observer.disconnect(); cancelAnimationFrame(raf); };
  }, [calm]);

  useEffect(() => {
    goal.current = Math.round((Math.max(-1, Math.min(1, tilt)) + 1) / 2 * LAST);
    push.current(0);
  }, [tilt]);

  return <div className="balance" onPointerDown={event => {
    const box = event.currentTarget.getBoundingClientRect();
    push.current((event.clientX - box.left) / box.width < 0.5 ? -38 : 38);
  }}>
    <canvas ref={canvas} aria-hidden="true" />
    <div className="pan-label a" ref={labels[0]}>{left}</div>
    <div className="pan-label b" ref={labels[1]}>{right}</div>
  </div>;
}
