export const PROVIDER_COLOR = /^#?([0-9a-f]{6})$/iu;

const LIGHT_FILL = 0.453;

const DARK_WORDS = "#24292f";
const LIGHT_WORDS = "#ffffff";

const DARK_GROUND_WORDS = 0.6;

const EDGE_SHADE = 0.15;

const TINT_ALPHA = "20";
const EDGE_ALPHA = "40";

type Rgb = readonly [number, number, number];

export interface LabelInks {
  readonly fill: string;
  readonly edge: string;
  readonly words: string;
}

export interface LabelFill {
  readonly light: LabelInks;
  readonly dark: LabelInks;
}

function channelsOf(color: string): Rgb | undefined {
  const hex = PROVIDER_COLOR.exec(color.trim())?.[1];

  if (hex === undefined) return undefined;
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);

  return [channel(0), channel(2), channel(4)];
}

function lightnessOf([red, green, blue]: Rgb): number {
  return (red * 0.2126 + green * 0.7152 + blue * 0.0722) / 255;
}

function mixed([red, green, blue]: Rgb, toward: number, by: number): Rgb {
  const move = (channel: number) => Math.round(channel + (toward - channel) * by);

  return [move(red), move(green), move(blue)];
}

function hexOf(rgb: Rgb): string {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function labelFill(color: string): LabelFill | undefined {
  const rgb = channelsOf(color);

  if (rgb === undefined) return undefined;
  const fill = hexOf(rgb);
  const lightness = lightnessOf(rgb);

  const lift =
    lightness >= DARK_GROUND_WORDS ? 0 : (DARK_GROUND_WORDS - lightness) / (1 - lightness);

  const words = hexOf(mixed(rgb, 255, lift));

  return {
    light: {
      fill,
      edge: hexOf(mixed(rgb, 0, EDGE_SHADE)),
      words: lightness > LIGHT_FILL ? DARK_WORDS : LIGHT_WORDS,
    },
    dark: { fill: `${fill}${TINT_ALPHA}`, edge: `${words}${EDGE_ALPHA}`, words },
  };
}
