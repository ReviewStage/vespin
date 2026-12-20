import { amber, ease, type Frame, glow, type Ink, mix, randomSource, TAU } from "./art";

function corona(c: Ink, radius: number, t: number) {
  const angle = mix(-2.95, -0.96, ease(0.08, 1.29, t));
  const light = ease(0.09, 0.49, t) * (1 - ease(0.92, 1.65, t));
  const x = radius * Math.cos(angle);
  const y = radius * Math.sin(angle);
  c.save();
  c.globalAlpha = light;
  const edge = c.createConicGradient(angle - Math.PI, 0, 0);
  edge.addColorStop(0, "#b9753410");
  edge.addColorStop(0.26, "#ed832763");
  edge.addColorStop(0.44, "#ffb145");
  edge.addColorStop(0.5, "#fff9ec");
  edge.addColorStop(0.56, "#ffb145");
  edge.addColorStop(0.74, "#ed832763");
  edge.addColorStop(1, "#b9753410");
  c.beginPath();
  c.arc(0, 0, radius, 0, TAU);
  c.strokeStyle = edge;
  c.lineWidth = 1.4;
  c.stroke();
  c.globalCompositeOperation = "lighter";
  glow(c, x, y, 142, 142, "#e67d1b", 0.36);
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  glow(c, 0, 0, 21, 70, "#ff970e", 0.68);
  glow(c, 0, 0, 4, 29, "#ffecb6", 0.96);
  c.restore();
  const random = randomSource(73);

  for (let i = 0; i < 86; i++) {
    const age = t - random() * 0.87 - 0.16;
    const a = angle + random() * 1.32 - 1.16 - age * 1.45;
    const distance = radius + (9 + random() ** 2 * 94) * age;
    c.globalAlpha = ease(0, 0.1, age) * (1 - ease(0.13, 0.72, age)) * random() * light;
    c.fillStyle = "#ffdb99";
    c.beginPath();
    c.arc(Math.cos(a) * distance, Math.sin(a) * distance, 0.36 + random() * 0.59, 0, TAU);
    c.fill();
  }

  c.restore();
}

export function eclipse({ c, t, path, size: settled }: Frame) {
  const size = mix(252, settled, 1 - (1 - ease(0, 1.93, t)) ** 2);
  const radius = size / 2;
  const appear = ease(0.08, 0.42, t);
  const open = ease(0.72, 1.65, t);
  const rim = appear * (1 - ease(0.84, 1.58, t));
  c.save();
  c.globalAlpha = rim;
  c.beginPath();
  c.arc(0, 0, radius, 0, TAU);
  c.fillStyle = "#0c0c0e";
  c.fill();
  c.globalAlpha = appear * ease(0.6, 0.84, t);

  if (t > 0.6) amber(c, path, size, open);
  c.restore();
  corona(c, radius, t);
}
