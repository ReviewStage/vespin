export const HOLD = 3.75;
export const SIZE = 202;
const TAU = 2 * Math.PI;
const AMBER = "#ffaf4d";

export function ease(a: number, b: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));

  return u * u * (3 - 2 * u);
}

export function mark(c: CanvasRenderingContext2D, path: Path2D, size: number, fill = AMBER) {
  c.save();
  c.scale(size / 100, size / 100);
  c.translate(-50, -50);
  c.fillStyle = fill;
  c.fill(path);
  c.restore();
}

export function eclipse(c: CanvasRenderingContext2D, path: Path2D, t: number) {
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
