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

export function mark(c: Ink, path: Path2D, size: number, fill: string | CanvasGradient) {
  c.save();
  c.scale(size / 100, size / 100);
  c.translate(-50, -50);
  c.fillStyle = fill;
  c.fill(path);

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

export interface Frame {
  c: Ink;
  t: number;
  size: number;
  width: number;
  path: Path2D;
}

export function amber(c: Ink, path: Path2D, size: number, shadow = 1) {
  const metal = c.createLinearGradient(34, -8, 64, 104);
  metal.addColorStop(0, "#ffdfa1");
  metal.addColorStop(0.28, "#ffba5f");
  metal.addColorStop(0.82, "#d7802d");
  metal.addColorStop(1, "#c36a21");
  mark(c, path, size, metal);

  if (shadow < 1) {
    const x = 50 + 52 * shadow;
    const y = 50 + 89 * shadow;
    const falloff = c.createRadialGradient(x, y, 42, x, y, 53);
    falloff.addColorStop(0, "#0c0c0e");
    falloff.addColorStop(0.54, "#1d120ded");
    falloff.addColorStop(0.73, "#562809bb");
    falloff.addColorStop(0.87, "#ffde99ca");
    falloff.addColorStop(1, "#ffcc8100");
    mark(c, path, size, falloff);
  }
}
