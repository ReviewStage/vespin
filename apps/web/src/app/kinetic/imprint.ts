import { ease, type Frame, mark, mix, TAU, texture } from "./art";

export function imprint(frame: Frame) {
  const { c, width, height, t } = frame;
  c.fillStyle = "#fff4de";
  c.fillRect(-width / 2, -height / 2, width, height);
  const pull = 1 - (1 - ease(-0.04, 1.36, t)) ** 2;
  const size = mix(1260, 229, pull);
  const press = ease(0.79, 1.58, t);
  c.save();
  c.rotate(-0.31 * (1 - press));
  c.fillStyle = "#cf6918";
  const wave = 1120 * ease(0.2, 2.24, t);

  for (let j = -49; j <= 49 && t < 1.96; j++) {
    for (let i = -76; i <= 76; i++) {
      const x = i * 17;
      const y = j * 17;
      const radius = Math.hypot(x, y);
      const peak = Math.exp(-(((radius - wave) / 127) ** 2));
      const r = (0.94 + 6.1 * peak) * ease(1.96, 1.47, t);

      if (r < 0.08) continue;
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
  }

  c.globalCompositeOperation = "multiply";

  for (let i = 8; i >= 0; i--) {
    const offset = 1 - ease(0.54 + i * 0.058, 1.14 + i * 0.058, t);
    c.save();
    c.translate(offset * (i - 4) * 103, offset * (i - 4) * -28);
    c.scale(1 - 0.038 * i * offset, 1 - 0.038 * i * offset);
    c.globalAlpha = (0.29 + 0.05 * i) * (1 - ease(1.45, 1.69, t));
    mark(c, frame.path, size, i < 4 ? "#ffad25" : "#ff4822");
    c.restore();
  }

  c.globalCompositeOperation = "source-over";
  c.globalAlpha = ease(0.77, 1.47, t);

  if (!frame.docking) mark(c, frame.path, size, "#ed6816");
  c.restore();
  texture(frame, 0.93);
}
