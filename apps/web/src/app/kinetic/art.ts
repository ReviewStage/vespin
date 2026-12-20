export type Ink = CanvasRenderingContext2D;

export const TAU = Math.PI * 2;
export const unit = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function ease(a: number, b: number, t: number) {
  const u = unit((t - a) / (b - a));

  return u * u * (3 - 2 * u);
}

export function randomSource(seed: number) {
  let state = seed;

  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;

    return state / 4294967296;
  };
}

export function mark(
  c: Ink,
  path: Path2D,
  size: number,
  fill: string | CanvasGradient,
  rim?: CanvasGradient,
) {
  c.save();
  c.scale(size / 100, size / 100);
  c.translate(-50, -50);
  c.fillStyle = fill;
  c.fill(path);

  if (rim) {
    c.strokeStyle = rim;
    c.lineWidth = 0.82;
    c.stroke(path);
  }

  c.restore();
}

export function glow(
  c: Ink,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  energy: number,
) {
  if (energy < 0.001) return;
  c.save();
  c.globalAlpha *= unit(energy);
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(0.23, `${color}80`);
  g.addColorStop(0.55, `${color}26`);
  g.addColorStop(1, `${color}00`);
  c.fillStyle = g;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

export function grain() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 384;
  const c = tile.getContext("2d");

  if (!c) return null;
  const pixels = c.createImageData(tile.width, tile.height);
  const random = randomSource(44);

  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = random() > 0.5 ? 255 : 0;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
    pixels.data[i + 3] = random() ** 2 * 17;
  }

  c.putImageData(pixels, 0, 0);

  return c.createPattern(tile, "repeat");
}

export interface Frame {
  c: Ink;
  t: number;
  width: number;
  height: number;
  paper: CanvasPattern | null;
  docking: boolean;
  path: Path2D;
}

export function texture({ c, width, height, paper }: Frame, opacity: number) {
  if (!paper) return;
  c.save();
  c.globalAlpha *= opacity;
  c.fillStyle = paper;
  c.fillRect(-width / 2, -height / 2, width, height);
  c.restore();
}

export function gilt(c: Ink, path: Path2D, size: number, light: number) {
  const g = c.createLinearGradient(18, 0, 77, 100);
  g.addColorStop(0, "#ffecb8");
  g.addColorStop(0.25, "#ffb14a");
  g.addColorStop(0.68, "#ee7920");
  g.addColorStop(1, "#b44212");
  const edge = c.createLinearGradient(10, 0, 90, 80);
  edge.addColorStop(0, "#fff7de");
  edge.addColorStop(0.5, "#ffa629");
  edge.addColorStop(1, "#ffda8c");
  mark(c, path, size, g, edge);
  c.save();
  c.scale(size / 100, size / 100);
  c.translate(-50, -50);
  c.clip(path);
  c.globalCompositeOperation = "lighter";
  c.rotate(-0.5);
  glow(c, light * 210 - 80, 70, 38, 160, "#ffe9bc", 0.58);
  c.restore();
}
