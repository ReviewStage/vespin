import { ease, type Frame, gilt, glow, mix, randomSource, TAU, texture } from "./art";

export function eclipse(frame: Frame) {
  const { c, t, width, height } = frame;
  const pull = 1 - (1 - ease(-0.15, 1.62, t)) ** 2;
  const ignition = ease(0.04, 0.98, t);
  const reveal = ease(1.03, 1.57, t);
  const flash = Math.exp(-(((t - 1.16) / 0.21) ** 2));
  const heat = (0.19 + ignition * 0.81) * (1 - 0.82 * reveal);
  const r = mix(548, 110, pull);
  const cy = (1 - pull) * 520;
  c.fillStyle = "#080709";
  c.fillRect(-width / 2, -height / 2, width, height);
  c.save();
  c.translate(0, cy);
  c.globalCompositeOperation = "lighter";
  glow(c, 0, -r * 0.7, 1010, 820, "#83240c", heat * 0.79);
  glow(c, 0, -r * 0.85, 510, 422, "#ea4b0a", heat);
  const random = randomSource(171);

  for (let i = 0; i < 2400; i++) {
    const angle = random() * TAU;
    const radius = r + random() ** 2 * 880 + 31 * t;
    const size = random() ** 5 * 1.9 + 0.4;
    c.fillStyle = "#ffcd8f";
    c.globalAlpha = (0.08 + 0.72 * random() ** 3) * heat;
    c.fillRect(Math.sin(angle) * radius, Math.cos(angle) * radius, size, size);
  }

  c.globalAlpha = 1;
  const halo = c.createRadialGradient(0, 0, r - 1, 0, 0, r + 362);
  halo.addColorStop(0, "#fff2c8");
  halo.addColorStop(0.009, "#ffbb58");
  halo.addColorStop(0.04, "#ff7d21ac");
  halo.addColorStop(0.22, "#ed47094b");
  halo.addColorStop(1, "#67150d00");
  c.globalAlpha = heat * (1 - ease(1.72, 2.31, t));
  c.fillStyle = halo;
  c.fillRect(-r - 365, -r - 365, 2 * r + 730, 2 * r + 730);

  for (let i = 0; i < 1450; i++) {
    const a = random() * TAU;

    const len =
      (0.09 + random() ** 3) * (180 + 130 * Math.cos(7 * a + t) + 70 * Math.sin(21 * a - 2 * t));

    const x = Math.cos(a);
    const y = Math.sin(a);
    c.globalAlpha = heat * (0.007 + random() ** 5 * 0.068);
    c.fillStyle = "#ffa748";
    c.beginPath();
    c.moveTo(x * r - y * 2, y * r + x * 2);
    c.lineTo(x * (r + len), y * (r + len));
    c.lineTo(x * r + y * 2, y * r - x * 2);
    c.fill();
  }

  c.globalCompositeOperation = "source-over";
  c.globalAlpha = 1 - reveal;
  const disc = c.createRadialGradient(0, r * 0.16, r * 0.15, 0, 0, r);
  disc.addColorStop(0, "#09080a");
  disc.addColorStop(0.85, "#100b0c");
  disc.addColorStop(0.98, "#34140e");
  disc.addColorStop(1, "#8d3510");
  c.fillStyle = disc;
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fill();
  const angle = mix(-1.03, 0.73, ease(-0.16, 1.32, t));
  const x = r * Math.sin(angle);
  const y = -r * Math.cos(angle);
  c.globalCompositeOperation = "lighter";
  const beam = 0.36 + ignition * 0.64;
  glow(c, x, y, 640, 280, "#cd3b08", beam * 0.68);
  glow(c, x, y, 198, 116, "#ff800d", beam);
  glow(c, x, y, 78, 52, "#ffe9a0", beam);
  glow(c, x, y, 590, 2.5, "#ff9142", beam);
  glow(c, x, y, 180, 8, "#fff3ce", beam);
  c.globalAlpha = flash;
  glow(c, 0, 0, 690, 690, "#ff6a03", 0.88);
  glow(c, 0, 0, 400, 260, "#ffd482", 1);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.globalAlpha = ease(1.1, 1.36, t);

  if (!frame.docking) gilt(c, frame.path, 2 * r, ease(1.26, 2.3, t));
  c.restore();
  texture(frame, 0.53);
}
