import { MARK_ART } from "@repo/brand";
import { fitCanvas } from "../components/landing/landing-paint.js";

export const ECLIPSE_HOLD = 3.75;
const SIZE = 202;
const TAU = 2 * Math.PI;
const AMBER = "#ffaf4d";

function ease(a: number, b: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));

  return u * u * (3 - 2 * u);
}

function mark(c: CanvasRenderingContext2D, path: Path2D, size: number, fill = AMBER) {
  c.save();
  c.scale(size / 100, size / 100);
  c.translate(-50, -50);
  c.fillStyle = fill;
  c.fill(path);
  c.restore();
}

function eclipse(c: CanvasRenderingContext2D, path: Path2D, t: number) {
  const radius = SIZE / 2;
  const angle = -2.84 + 0.97 * ease(0.14, 1.54, t);
  const light = ease(0.12, 1.15, t) * (1 - ease(1.33, 2.12, t));
  c.save();

  if (light > 0) {
    const x = radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(114, 164);
    const halo = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, "#fff1be");
    halo.addColorStop(0.06, "#ffbc58eb");
    halo.addColorStop(0.17, "#ff972ca6");
    halo.addColorStop(0.34, "#ff871945");
    halo.addColorStop(0.62, "#ff7c0c10");
    halo.addColorStop(1, "#f9780700");
    c.globalAlpha = light;
    c.fillStyle = halo;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  const pulse = ease(1.26, 1.84, t) * (1 - ease(1.84, 2.7, t));

  if (pulse > 0) {
    const halo = c.createRadialGradient(0, 0, radius - 1, 0, 0, SIZE);
    halo.addColorStop(0, "#ffd58b00");
    halo.addColorStop(0.01, "#ffd58b");
    halo.addColorStop(0.05, "#ffac47ae");
    halo.addColorStop(0.24, "#ff891845");
    halo.addColorStop(1, "#ff770000");
    c.globalAlpha = pulse * 0.72;
    c.fillStyle = halo;
    c.fillRect(-SIZE, -SIZE, SIZE * 2, SIZE * 2);
  }

  c.beginPath();
  c.arc(0, 0, radius, 0, TAU);
  c.globalAlpha = ease(0.02, 0.52, t) * (1 - ease(2.12, 2.7, t));
  c.fillStyle = "#060608";
  c.fill();

  if (light > 0) {
    const rim = c.createConicGradient(angle - Math.PI, 0, 0);
    rim.addColorStop(0.16, "#ff951400");
    rim.addColorStop(0.42, AMBER);
    rim.addColorStop(0.5, "#fffce7");
    rim.addColorStop(0.58, AMBER);
    rim.addColorStop(0.84, "#ff951400");
    c.globalAlpha = light;
    c.strokeStyle = rim;
    c.lineWidth = 2.4;
    c.stroke();
  }

  const reveal = ease(1.64, 1.96, t);
  c.globalAlpha = reveal;
  mark(c, path, SIZE);
  c.globalAlpha = 0.46 * reveal * (1 - ease(1.96, 2.7, t));
  mark(c, path, SIZE, "#fff0c5");
  c.restore();
}

export interface MarkTarget {
  x: number;
  y: number;
  size: number;
  ink: string;
}

export function eclipsePainter(
  layer: HTMLCanvasElement,
  target: MarkTarget,
  fade: (opacity: number) => void,
) {
  const c = layer.getContext("2d");

  if (!c) return;

  const path = new Path2D(MARK_ART.PATH);
  const dpr = fitCanvas(layer);
  const { width, height } = layer;
  const scale = Math.min(height, width) / 900;
  c.setTransform(scale, 0, 0, scale, width / 2, height / 2);

  return (t: number) => {
    const end = t - ECLIPSE_HOLD;

    if (end >= 0.6) return false;
    c.clearRect(-width / (2 * scale), -height / (2 * scale), width / scale, height / scale);
    c.globalAlpha = 0.71 * ease(0, 0.55, t) * (1 - ease(0.1, 0.59, end));
    c.fillStyle = "#030407";
    c.fillRect(-width / (2 * scale), -height / (2 * scale), width / scale, height / scale);
    c.globalAlpha = 1;

    if (end <= 0) {
      eclipse(c, path, t);
    } else {
      const dock = 1 - (1 - ease(0, 0.58, end)) ** 2;
      c.save();
      c.translate(
        (((target.x - innerWidth / 2) * dpr) / scale) * dock,
        (((target.y - innerHeight / 2) * dpr) / scale) * dock,
      );
      const size = SIZE + ((target.size * dpr) / scale - SIZE) * dock;
      c.globalAlpha = 1 - ease(0.32, 0.42, end);
      mark(c, path, size);
      c.globalAlpha = ease(0.04, 0.42, end);
      mark(c, path, size, target.ink);
      c.restore();

      if (end > 0.33) fade(1 - ease(0.33, 0.58, end));
    }

    return true;
  };
}
