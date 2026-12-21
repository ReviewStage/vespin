import { BRAND_PALETTE, MARK_ART, WORDMARK_ART } from "@repo/brand";
import { fitCanvas } from "../components/landing/landing-paint.js";

export const ECLIPSE_HOLD = 3.75;
const SIZE = 78;
const GAP = 24;
const WORD_SCALE = 0.8;

const [left = 0, top = 0, wordWidth = 0, wordHeight = 0] =
  WORDMARK_ART.VIEW_BOX.split(" ").map(Number);

const MARK_X = -(GAP + wordWidth * WORD_SCALE) / 2;
const MARK_Y = -36;
const WORD_X = MARK_X + SIZE / 2 + GAP - left * WORD_SCALE;
const BASELINE = MARK_Y + 35.5 * WORD_SCALE;

function progress(a: number, b: number, t: number) {
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

function ease(a: number, b: number, t: number) {
  const u = progress(a, b, t);

  return u * u * (3 - 2 * u);
}

function rise(a: number, b: number, t: number) {
  return 1 - (1 - progress(a, b, t)) ** 4;
}

function horizon(
  c: CanvasRenderingContext2D,
  halfWidth: number,
  halfHeight: number,
  pixel: number,
  t: number,
  opacity: number,
) {
  const radius = halfWidth * 3.4;
  const y = halfHeight / 2 + 36 * (1 - rise(0, 2.4, t));
  const center = y + radius;
  const u = progress(0.3, 2, t);
  const spread = u < 0.5 ? 4 * u ** 3 : 1 - 4 * (1 - u) ** 3;
  const span = halfWidth * (0.03 + 0.67 * spread);
  const light = ease(0.2, 1.2, t) * opacity;

  c.save();
  const band = c.createRadialGradient(0, center, radius, 0, center, radius + 46);
  band.addColorStop(0, "rgba(255,170,60,0.34)");
  band.addColorStop(0.18, "rgba(255,140,20,0.12)");
  band.addColorStop(0.5, "rgba(255,120,0,0.035)");
  band.addColorStop(1, "rgba(255,120,0,0)");
  c.beginPath();
  c.arc(0, center, radius + 46, 0, 2 * Math.PI);
  c.arc(0, center, radius, 0, 2 * Math.PI, true);
  c.fillStyle = band;
  c.globalAlpha = light;
  c.fill();

  const mask = c.createLinearGradient(-span * 1.15, 0, span * 1.15, 0);
  mask.addColorStop(0, "transparent");
  mask.addColorStop(0.5, "black");
  mask.addColorStop(1, "transparent");
  c.globalCompositeOperation = "destination-in";
  c.globalAlpha = 1;
  c.fillStyle = mask;
  c.fillRect(-halfWidth, y - 46, halfWidth * 2, halfHeight);
  c.restore();

  c.beginPath();
  c.arc(0, center, radius, 0, 2 * Math.PI);
  c.fillStyle = "#020203";
  c.globalAlpha = ease(0, 0.5, t) * opacity;
  c.fill();

  const edge = c.createLinearGradient(-span, 0, span, 0);
  edge.addColorStop(0, "rgba(255,153,0,0)");
  edge.addColorStop(0.28, "rgba(255,153,0,0.55)");
  edge.addColorStop(0.5, "#fff6e4");
  edge.addColorStop(0.72, "rgba(255,153,0,0.55)");
  edge.addColorStop(1, "rgba(255,153,0,0)");
  c.strokeStyle = edge;
  c.globalAlpha = light;
  c.lineWidth = 1.1 * pixel;
  c.stroke();
}

function clipAbove(c: CanvasRenderingContext2D, bottom: number, halfWidth: number) {
  c.beginPath();
  c.rect(-halfWidth, bottom - SIZE, halfWidth * 2, SIZE);
  c.clip();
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

  const mark = new Path2D(MARK_ART.PATH);
  const word = new Path2D(WORDMARK_ART.PATH);
  const dpr = fitCanvas(layer);
  const { width, height } = layer;
  const scale = Math.min(height, width) / 900;
  const pixel = dpr / scale;
  const halfWidth = width / (2 * scale);
  const halfHeight = height / (2 * scale);
  c.setTransform(scale, 0, 0, scale, width / 2, height / 2);

  return (t: number) => {
    const end = t - ECLIPSE_HOLD;

    if (t >= ECLIPSE_HOLD + 0.6) return false;
    c.clearRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
    const opacity = 1 - ease(0, 0.3, end);

    if (opacity > 0) horizon(c, halfWidth, halfHeight, pixel, t, opacity);

    c.globalCompositeOperation = "destination-over";
    c.globalAlpha = 0.71 * ease(0, 0.55, t) * (1 - ease(0.1, 0.59, end));
    c.fillStyle = "#030407";
    c.fillRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
    c.globalCompositeOperation = "source-over";

    const lettering = rise(1.6, 2.5, t);
    c.save();
    clipAbove(c, BASELINE + (top + wordHeight) * WORD_SCALE, halfWidth);
    c.translate(WORD_X, BASELINE + 46 * (1 - lettering));
    c.scale(WORD_SCALE, WORD_SCALE);
    c.globalAlpha = lettering * (1 - ease(0, 0.12, end));
    c.fillStyle = BRAND_PALETTE.DARK.TEXT;
    c.fill(word);
    c.restore();

    const reveal = rise(1.45, 2.3, t);
    const dock = 1 - (1 - ease(0, 0.58, end)) ** 2;
    const size = SIZE + (target.size * pixel - SIZE) * dock;
    c.save();

    if (reveal < 1) clipAbove(c, MARK_Y + SIZE / 2, halfWidth);
    c.translate(
      MARK_X + (target.x * pixel - halfWidth - MARK_X) * dock,
      MARK_Y + 46 * (1 - reveal) + (target.y * pixel - halfHeight - MARK_Y) * dock,
    );
    c.scale(size / 100, size / 100);
    c.translate(-50, -50);
    c.globalAlpha = reveal * (1 - ease(0.32, 0.42, end));
    c.fillStyle = BRAND_PALETTE.DARK.ACCENT;
    c.fill(mark);
    c.globalAlpha = ease(0.04, 0.42, end);
    c.fillStyle = target.ink;
    c.fill(mark);
    c.restore();

    if (end > 0.33) fade(1 - ease(0.33, 0.58, end));

    return true;
  };
}
