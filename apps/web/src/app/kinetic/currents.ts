import { amber, ease, type Frame, glow, mix, randomSource, TAU, unit } from "./art";

function sample(path: Path2D, size: number) {
  const random = randomSource(47);
  const ctx = document.createElement("canvas").getContext("2d");

  return Array.from({ length: 5400 }, (_, i) => {
    let x = 0;
    let y = 0;

    do {
      x = random() * 100;
      y = random() * 100;
    } while (ctx && !ctx.isPointInPath(path, x, y));

    return {
      x: ((x - 50) * size) / 100,
      y: ((y - 50) * size) / 100,
      angle: random() * TAU,
      phase: random(),
      weight: random() ** 4,
      speed: 0.54 + random() * 0.11,
      scatter: random() ** 3,
      side: i % 2 ? 1 : -1,
      stream: i % COLORS.length,
    };
  });
}

const COLORS = ["#ffb743", "#ff8543", "#fff3c5"];
let points: ReturnType<typeof sample> | undefined;

function curve(d: number, t: number, stream: number) {
  const twist = 6.2 * d - t * 2.45 + stream * 0.44;

  return Math.sin(twist) * (85 + Math.min(1, d) * 185) * ease(0, 0.31, d);
}

export function currents(frame: Frame) {
  const { c, t, width } = frame;
  c.save();
  c.globalCompositeOperation = "lighter";
  const arrival = ease(0.04, 0.34, t);
  const span = width * 0.65;
  const random = randomSource(71);

  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1;
    const stream = (i % COLORS.length) + random() * 0.23;
    const head = Math.max(0.01, 0.61 - t * 0.58 + random() * 0.18);
    c.globalAlpha = arrival * (1 - ease(1.14, 1.77, t)) * (0.1 + random() * 0.24);
    c.strokeStyle = "#ff922d";
    c.lineWidth = random() * 0.7 + 0.55;
    c.beginPath();

    for (let d = head; d < 0.87; d += 0.008) {
      c.lineTo(side * d * span, side * curve(d, t, stream));
    }

    c.stroke();
  }

  points ??= sample(frame.path, frame.size);

  if (t < 2.07)
    for (const point of points) {
      const { side, stream, angle, phase, weight, speed, scatter } = point;
      const u = phase * 0.83 + 0.6 - t * speed;
      const distance = Math.max(0, u);
      const travel = ease(0.88, 1.56, t - 0.25 * phase);
      const spread = (6 + distance * 115) * (0.04 + scatter);
      const twist = angle + side * t * 1.95;
      const orbit = ease(0.26, -0.08, u);
      const radius = orbit * (62 + scatter * 116);
      const x = side * (span * distance + spread * Math.cos(angle));
      const y = side * (curve(distance, t, stream) + spread * Math.sin(angle));
      const px = mix(x + Math.cos(twist) * radius, point.x, travel);
      const py = mix(y + Math.sin(twist) * radius, point.y, travel);
      const bright = unit(0.36 + 0.72 * weight + 0.26 * Math.cos(twist * 5));
      c.globalAlpha = arrival * bright * (1 - ease(1.74, 2.06, t)) * (1 - 0.18 * travel);
      c.fillStyle = COLORS[stream] ?? "#ffb743";
      const size = 1.26 + 1.48 * weight;
      c.fillRect(px - size / 2, py - size / 2, size, size);

      if (weight > 0.87) {
        glow(c, px, py, 12, 12, "#ff7a16", 0.46 * (1 - travel));
        glow(c, px, py, 4, 4, "#ffdc8d", 0.74);
      }
    }

  c.globalCompositeOperation = "source-over";
  c.globalAlpha = ease(1.74, 2.06, t);
  amber(c, frame.path, frame.size);
  c.restore();
}
