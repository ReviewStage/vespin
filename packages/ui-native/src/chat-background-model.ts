type Rgb = readonly [number, number, number];

export interface BackgroundGlow {
  readonly color: string;
  readonly peak: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly turn: number;
}

type GlowPlace = Omit<BackgroundGlow, "color">;

const GLOW_LUMINANCE = { DARK: 0.024, LIGHT: 0.875 } as const;

const FACE_VIVIDNESS = 2.4;

const GLOW_STEPS = 10;

const LUMINANCE_SHARE = [0.2126, 0.7152, 0.0722] as const;

const WASH_PLACES: readonly GlowPlace[] = [
  { peak: 0.85, left: -0.75, top: -0.48, width: 2.5, height: 1.1, turn: 0 },
  { peak: 0.6, left: -0.2, top: -0.2, width: 1.4, height: 0.44, turn: 0 },
];

const AURORA_RIBBONS = [
  {
    DARK: "#271a72",
    LIGHT: "#eeecff",
    place: { peak: 0.9, left: -0.7, top: -0.1, width: 2.3, height: 0.5, turn: -24 },
  },
  {
    DARK: "#023034",
    LIGHT: "#cdf8f8",
    place: { peak: 0.75, left: -0.75, top: 0.12, width: 2.3, height: 0.26, turn: -30 },
  },
  {
    DARK: "#053125",
    LIGHT: "#ccfbe6",
    place: { peak: 0.6, left: -0.45, top: 0.2, width: 1.7, height: 0.1, turn: -32 },
  },
  {
    DARK: "#411659",
    LIGHT: "#f7ebff",
    place: { peak: 0.85, left: -0.35, top: 0.36, width: 2.2, height: 0.28, turn: -26 },
  },
  {
    DARK: "#4d1638",
    LIGHT: "#ffebf5",
    place: { peak: 0.6, left: 0, top: 0.47, width: 1.6, height: 0.1, turn: -28 },
  },
  {
    DARK: "#082764",
    LIGHT: "#e0f1ff",
    place: { peak: 0.9, left: -0.9, top: 0.62, width: 2.3, height: 0.34, turn: -22 },
  },
  {
    DARK: "#053033",
    LIGHT: "#cdf8f8",
    place: { peak: 0.7, left: -0.5, top: 0.8, width: 1.7, height: 0.12, turn: -24 },
  },
] as const;

const AURORA_GROUND = {
  DARK: ["#0b1030", "#0a0c1f 45%", "#0a0814"],
  LIGHT: ["#f3f5ff", "#fbfaff 45%", "#fff7fc"],
} as const;

function rgbOf(hex: string): Rgb {
  const channel = (from: number) => Number.parseInt(hex.slice(from, from + 2), 16);

  return [channel(1), channel(3), channel(5)];
}

function hexOf(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

function mapped(rgb: Rgb, change: (channel: number) => number): Rgb {
  return [change(rgb[0]), change(rgb[1]), change(rgb[2])];
}

function linear(channel: number): number {
  const share = channel / 255;

  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

function encoded(light: number): number {
  return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
}

function luminanceOf(light: Rgb): number {
  return (
    light[0] * LUMINANCE_SHARE[0] + light[1] * LUMINANCE_SHARE[1] + light[2] * LUMINANCE_SHARE[2]
  );
}

function vivid(rgb: Rgb): Rgb {
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;

  return mapped(rgb, (channel) =>
    Math.min(255, Math.max(0, mean + (channel - mean) * FACE_VIVIDNESS)),
  );
}

function washColor(fill: string, dark: boolean): string {
  const light = mapped(vivid(rgbOf(fill)), linear);
  const luminance = luminanceOf(light);

  if (dark) {
    const share = GLOW_LUMINANCE.DARK / luminance;

    return hexOf(mapped(light, (channel) => encoded(channel * share)));
  }

  const share = (1 - GLOW_LUMINANCE.LIGHT) / (1 - luminance);

  return hexOf(mapped(light, (channel) => encoded(1 - (1 - channel) * share)));
}

export function washGlows(fill: string, dark: boolean): readonly BackgroundGlow[] {
  const color = washColor(fill, dark);

  return WASH_PLACES.map((place) => ({ ...place, color }));
}

export function auroraGlows(dark: boolean): readonly BackgroundGlow[] {
  return AURORA_RIBBONS.map(({ place, DARK, LIGHT }) => ({ ...place, color: dark ? DARK : LIGHT }));
}

export function auroraGround(dark: boolean): string {
  return `linear-gradient(to bottom, ${(dark ? AURORA_GROUND.DARK : AURORA_GROUND.LIGHT).join(", ")})`;
}

export function glowImage({ color, peak }: BackgroundGlow): string {
  const channels = rgbOf(color).join(", ");

  const stops = Array.from({ length: GLOW_STEPS + 1 }, (_, step) => {
    const out = step / GLOW_STEPS;
    const strength = peak * (1 - out) ** 2 * (1 + 2 * out);

    return `rgba(${channels}, ${strength.toFixed(3)}) ${out * 100}%`;
  });

  return `radial-gradient(ellipse closest-side at 50% 50%, ${stops.join(", ")})`;
}
