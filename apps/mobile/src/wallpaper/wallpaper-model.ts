// PROTOTYPE ONLY: per-manager chat backgrounds. Not for merge.
export const WALLPAPER = { WASH: "wash", AURORA: "aurora", PHOTO: "photo" } as const;

export type Wallpaper = (typeof WALLPAPER)[keyof typeof WALLPAPER];

type Rgb = readonly [number, number, number];

function rgbOf(hex: string): Rgb {
  const at = (from: number) => Number.parseInt(hex.slice(from, from + 2), 16);

  return [at(1), at(3), at(5)];
}

const rgba = ([r, g, b]: Rgb, alpha: number) =>
  `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${alpha.toFixed(3)})`;

// Face fills are pastels, which turn gray over near-black. Push each channel away from the mean.
function vivid(rgb: Rgb, amount: number): Rgb {
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const push = (channel: number) => Math.min(255, Math.max(0, mean + (channel - mean) * amount));

  return [push(rgb[0]), push(rgb[1]), push(rgb[2])];
}

// A falloff in many small steps, so no stop draws an edge.
function glow(rgb: Rgb, peak: number): string {
  const steps = 10;

  return Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps;
    const eased = (1 - t) ** 2 * (1 + 2 * t);

    return `${rgba(rgb, peak * eased)} ${t * 100}%`;
  }).join(", ");
}

const ellipse = (rgb: Rgb, peak: number) =>
  `radial-gradient(ellipse closest-side at 50% 50%, ${glow(rgb, peak)})`;

export interface Blob {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly turn: number;
  readonly image: string;
}

// Places are shares of the window: left, top and width of its width and height of its height.
export function washBlobs(fill: string): readonly Blob[] {
  const face = vivid(rgbOf(fill), 2.4);

  return [
    { left: -0.75, top: -0.48, width: 2.5, height: 1.1, turn: 0, image: ellipse(face, 0.32) },
    { left: -0.2, top: -0.2, width: 1.4, height: 0.44, turn: 0, image: ellipse(face, 0.2) },
  ];
}

export const AURORA_GROUND = "linear-gradient(to bottom, #0b1030, #0a0c1f 45%, #0a0814)";

const ribbon = (
  rgb: Rgb,
  peak: number,
  [left, top, width, height, turn]: readonly [number, number, number, number, number],
): Blob => ({ left, top, width, height, turn, image: ellipse(rgb, peak) });

export const AURORA_BLOBS: readonly Blob[] = [
  ribbon([70, 50, 190], 0.5, [-0.7, -0.1, 2.3, 0.5, -24]),
  ribbon([20, 150, 160], 0.32, [-0.75, 0.12, 2.3, 0.26, -30]),
  ribbon([50, 215, 170], 0.17, [-0.45, 0.2, 1.7, 0.1, -32]),
  ribbon([150, 60, 200], 0.44, [-0.35, 0.36, 2.2, 0.28, -26]),
  ribbon([225, 80, 170], 0.2, [0.0, 0.47, 1.6, 0.1, -28]),
  ribbon([30, 90, 210], 0.55, [-0.9, 0.62, 2.3, 0.34, -22]),
  ribbon([40, 180, 190], 0.32, [-0.5, 0.8, 1.7, 0.12, -24]),
];

export interface PhotoStats {
  /** 99th percentile relative luminance of the blurred rendition, measured once at upload. */
  readonly brightest: number;
}

export const FIXTURE_PHOTO: PhotoStats = { brightest: 0.99 };

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

const encoded = (light: number) =>
  light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;

const LEAST_SCRIM = 0.35;

/** The lightest black scrim whose brightest patch still leaves `ink` at `contrast`. */
export function scrimFor(photo: PhotoStats, ink: string, contrast: number): number {
  const [r, g, b] = rgbOf(ink);
  const light = 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
  const most = Math.max(0, (light + 0.05) / contrast - 0.05);

  return Math.max(LEAST_SCRIM, 1 - encoded(most) / encoded(photo.brightest));
}
