import { ease, type Frame, gilt, glow, mix, randomSource, TAU, texture, unit } from "./art";

function sample(path: Path2D) {
  const random = randomSource(47);
  const ctx = document.createElement("canvas").getContext("2d");

  return Array.from({ length: 9200 }, (_, i) => {
    let x = 0;
    let y = 0;

    do {
      x = random() * 100;
      y = random() * 100;
    } while (ctx && !ctx.isPointInPath(path, x, y));

    return {
      x: (x - 50) * 2.04,
      y: (y - 50) * 2.04,
      angle: random() * TAU,
      phase: random(),
      weight: random() ** 4,
      speed: 0.54 + random() * 0.11,
      scatter: random() ** 3,
      side: i % 2 ? 1 : -1,
      stream: i % 5,
    };
  });
}

const colors = ["#ffb743", "#fa5423", "#ffb743", "#ffb743", "#fff9eb"];
let points: ReturnType<typeof sample> | undefined;

function curve(d: number, t: number, stream: number) {
  const twist = 6.2 * d - t * 2.45 + stream * 0.34;

  return Math.sin(twist) * (85 + Math.min(1, d) * 185) * ease(0, 0.31, d);
}

export function currents(frame: Frame) {
  const { c, t, width, height } = frame;
  const join = ease(0.66, 1.27, t);
  const crest = Math.exp(-(((t - 1.16) / 0.28) ** 2));
  c.fillStyle = "#08090f";
  c.fillRect(-width / 2, -height / 2, width, height);
  c.save();
  c.globalCompositeOperation = "lighter";
  glow(c, 0, 0, 820, 595, "#38203b", 0.52);
  glow(c, 0, 0, 630, 315, "#ff4106", join * 0.26 + crest * 0.5);
  glow(c, 0, 0, 268, 247, "#ff9e2a", crest * 0.58);
  const span = width * 0.65;
  const random = randomSource(71);

  for (let i = 0; i < 50; i++) {
    const side = i % 2 ? 1 : -1;
    const stream = (i % 5) + random() * 0.23;
    const head = Math.max(0.01, 0.61 - t * 0.58 + random() * 0.18);
    c.globalAlpha = (1 - ease(1.14, 1.77, t)) * (0.03 + random() * 0.13);
    c.strokeStyle = "#ff922d";
    c.lineWidth = random() ** 3 * 4 + 0.55;
    c.beginPath();

    for (let d = head; d < 0.87; d += 0.008) {
      c.lineTo(side * d * span, side * curve(d, t, stream));
    }

    c.stroke();
  }

  points ??= sample(frame.path);

  if (t < 2.23)
    for (const point of points) {
      const { side, stream, angle, phase, weight, speed, scatter } = point;
      const u = phase * 0.83 + 0.6 - t * speed;
      const distance = Math.max(0, u);
      const travel = ease(1.06, 1.76, t - 0.32 * phase);
      const spread = (10 + distance * 154) * (0.04 + scatter);
      const twist = angle + side * t * 1.95;
      const orbit = ease(0.26, -0.08, u);
      const radius = orbit * (71 + scatter * 186);
      const x = side * (span * distance + spread * Math.cos(angle));
      const y = side * (curve(distance, t, stream) + spread * Math.sin(angle));
      const px = mix(x + Math.cos(twist) * radius, point.x, travel);
      const py = mix(y + Math.sin(twist) * radius, point.y, travel);
      const bright = unit(0.23 + 0.77 * weight + 0.26 * Math.cos(twist * 5));
      c.globalAlpha = bright * (1 - ease(1.79, 2.18, t)) * (1 - 0.45 * travel);
      c.fillStyle = colors[stream] ?? "#ffb743";
      const size = 0.85 + 1.75 * weight;
      c.fillRect(px, py, size, size);

      if (weight > 0.86) {
        glow(c, px, py, 18, 18, "#ff7a16", 0.46 * (1 - travel));
        glow(c, px, py, 4, 4, "#ffdc8d", 0.76);
      }
    }

  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = ease(1.84, 2.2, t);

  if (!frame.docking) gilt(c, frame.path, 204, ease(1.94, 2.54, t));
  c.restore();
  texture(frame, 0.35);
}
