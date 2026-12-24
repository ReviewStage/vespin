import { BRAND_PALETTE, MARK_ART } from "@repo/brand";
import { fitCanvas } from "../components/landing/landing-paint.js";

export const DAYBREAK_HOLD = 3.75;
const SIZE = 174;
const MARK_Y = -26;
const { ACCENT, SIDEBAR, TEXT } = BRAND_PALETTE.DARK;

function progress(a: number, b: number, t: number) {
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

function ease(a: number, b: number, t: number) {
  const u = progress(a, b, t);

  return u * u * (3 - 2 * u);
}

function sunlight(
  c: CanvasRenderingContext2D,
  halfWidth: number,
  edge: number,
  t: number,
  opacity: number,
) {
  c.save();
  c.translate(0, edge);
  const sky = c.createLinearGradient(0, 0, 0, 352.5);
  sky.addColorStop(0, TEXT);
  sky.addColorStop(1, `${TEXT}00`);
  c.fillStyle = sky;
  c.globalAlpha = 0.05;
  c.fillRect(-halfWidth, -200, halfWidth * 2, 650);

  c.save();
  c.scale(halfWidth * (0.18 + 0.82 * ease(0.12, 2.2, t)), 260);
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, ACCENT);
  glow.addColorStop(1, `${ACCENT}00`);
  c.fillStyle = glow;
  c.globalAlpha = 0.14;
  c.fillRect(-1, -1, 2, 2);
  c.restore();

  const mask = c.createLinearGradient(0, -200, 0, 0);
  mask.addColorStop(0, "transparent");
  mask.addColorStop(1, SIDEBAR);
  c.globalCompositeOperation = "destination-in";
  c.globalAlpha = ease(0.1, 1.32, t) * opacity;
  c.fillStyle = mask;
  c.fillRect(-halfWidth, -200, halfWidth * 2, 650);
  c.restore();
}

function curve(c: CanvasRenderingContext2D, halfWidth: number, edge: number) {
  c.beginPath();
  c.moveTo(-halfWidth, edge + 84);
  c.quadraticCurveTo(0, edge - 84, halfWidth, edge + 84);
}

function horizon(
  c: CanvasRenderingContext2D,
  halfWidth: number,
  halfHeight: number,
  edge: number,
  t: number,
  opacity: number,
) {
  sunlight(c, halfWidth, edge, t, opacity);
  curve(c, halfWidth, edge);
  c.lineTo(halfWidth, halfHeight + 1);
  c.lineTo(-halfWidth, halfHeight + 1);
  c.closePath();
  c.globalAlpha = opacity * ease(0, 0.6, t);
  c.fillStyle = SIDEBAR;
  c.fill();

  const u = progress(0.3, 2, t);
  const spread = u < 0.5 ? 4 * u ** 3 : 1 - 4 * (1 - u) ** 3;
  const span = halfWidth * (0.03 + 0.7 * spread);
  const rim = c.createLinearGradient(-span, 0, span, 0);
  rim.addColorStop(0, `${ACCENT}00`);
  rim.addColorStop(0.28, `${ACCENT}66`);
  rim.addColorStop(0.5, ACCENT);
  rim.addColorStop(0.72, `${ACCENT}66`);
  rim.addColorStop(1, `${ACCENT}00`);
  c.strokeStyle = rim;
  c.lineWidth = 1.35;
  c.globalAlpha = opacity * ease(0.12, 1.22, t) * (0.95 - 0.24 * ease(1.78, 2.7, t));
  c.stroke();
}

export interface MarkTarget {
  x: number;
  y: number;
  size: number;
  ink: string;
}

export function daybreakPainter(
  layer: HTMLCanvasElement,
  target: MarkTarget,
  fade: (opacity: number) => void,
) {
  const c = layer.getContext("2d");

  if (!c) return;

  const mark = new Path2D(MARK_ART.PATH);
  const dpr = fitCanvas(layer);
  const { width, height } = layer;
  const scale = Math.min(height, width) / 900;
  const pixel = dpr / scale;
  const halfWidth = width / (2 * scale);
  const halfHeight = height / (2 * scale);
  c.setTransform(scale, 0, 0, scale, width / 2, height / 2);

  return (t: number) => {
    if (t >= DAYBREAK_HOLD + 0.6) return false;

    const end = t - DAYBREAK_HOLD;
    const edge = 126 + 36 * (1 - progress(0, 2.4, t)) ** 4;
    const opacity = 1 - ease(0, 0.31, end);
    c.clearRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);

    if (opacity > 0) horizon(c, halfWidth, halfHeight, edge, t, opacity);

    c.globalCompositeOperation = "destination-over";
    c.globalAlpha = 0.71 * ease(0, 0.55, t);
    c.fillStyle = "#030407";
    c.fillRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
    c.globalCompositeOperation = "source-over";

    if (t <= 1.68) return true;

    const p = progress(1.68, 2.7, t);
    const rise = 1 - (1 - p) ** 4 * (1 + 4 * p);
    const dock = 1 - (1 - ease(0, 0.58, end)) ** 2;
    const size = SIZE + (target.size * pixel - SIZE) * dock;
    const start = edge + SIZE / 2 + 2;
    const y = start + (MARK_Y - start) * rise + (target.y * pixel - halfHeight - MARK_Y) * dock;

    c.save();

    if (rise < 1) {
      curve(c, halfWidth, edge);
      c.lineTo(halfWidth, -halfHeight);
      c.lineTo(-halfWidth, -halfHeight);
      c.clip();
    }

    c.translate((target.x * pixel - halfWidth) * dock, y);
    c.scale(size / 100, size / 100);
    c.translate(-50, -50);
    c.globalAlpha = ease(1.68, 1.86, t);
    c.fillStyle = ACCENT;
    c.fill(mark);

    if (end > 0.04) {
      c.globalAlpha = ease(0.04, 0.42, end);
      c.fillStyle = target.ink;
      c.fill(mark);
    }

    c.restore();

    if (end > 0.33) fade(1 - ease(0.33, 0.58, end));

    return true;
  };
}
