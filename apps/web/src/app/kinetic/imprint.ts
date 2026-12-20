import { ease, type Frame, mark, mix, TAU } from "./art";

const INKS = ["#ffb044", "#ffa32f", "#f7862e", "#f56528", "#f34722"];

export function imprint({ c, t, path, size }: Frame) {
  const press = ease(0.58, 1.54, t);
  const pull = mix(502, size, 1 - (1 - ease(0.09, 1.56, t)) ** 2);
  const wave = mix(150, 586, ease(0.98, 1.91, t));
  c.save();
  c.rotate(-0.25 * (1 - press));
  c.fillStyle = "#ffb969";
  c.globalAlpha = 0.49 * ease(1.05, 1.31, t) * (1 - ease(1.35, 1.87, t));
  c.beginPath();

  for (let j = -36; j <= 36; j++) {
    for (let i = -44; i <= 44; i++) {
      const x = i * 16;
      const y = j * 16;
      const distance = Math.hypot(x, y);
      const peak = Math.exp(-(((distance - wave) / 85) ** 2));
      const radius = 3.2 * peak * ease(pull / 2 + 27, pull / 2 + 91, distance);

      if (radius < 0.28) continue;
      c.moveTo(x + radius, y);
      c.arc(x, y, radius, 0, TAU);
    }
  }

  c.fill();

  c.globalCompositeOperation = "screen";
  INKS.forEach((ink, i) => {
    const offset = (i - 2) * (1 - ease(0.47 + i * 0.08, 1.19 + i * 0.08, t));
    c.save();
    c.translate(offset * 142, offset * -24);
    c.globalAlpha = ease(0.09 + i * 0.085, 0.39 + i * 0.085, t) * (1 - ease(1.12, 1.54, t)) * 0.76;
    mark(c, path, pull, ink);
    c.restore();
  });
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = ease(1.03, 1.49, t);
  mark(c, path, pull, "#ff992e");
  c.restore();
}
