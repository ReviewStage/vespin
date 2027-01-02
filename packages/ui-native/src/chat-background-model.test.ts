import { expect, test } from "vitest";
import { CHAT_BACKGROUND_FILL, photoTreatment } from "./chat-background-model.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";

const READABLE = 4.5;

const STEP = 5;

type Rgb = readonly [number, number, number];

const PHOTO_COLORS = {
  DARK: (light: Rgb) => luminance(light) <= 0.035 && Math.max(...light) <= 0.2,
  LIGHT: (light: Rgb) => luminance(light) >= 0.58 && Math.min(...light) >= 0.22,
} as const;

function linear(channel: number): number {
  const share = channel / 255;

  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

function lightOf(rgb: Rgb): Rgb {
  return [linear(rgb[0]), linear(rgb[1]), linear(rgb[2])];
}

function luminance(light: Rgb): number {
  return 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2];
}

function channelAt(hex: string, place: number): number {
  return Number.parseInt(hex.slice(1 + place * 2, 3 + place * 2), 16);
}

function rgbOf(hex: string): Rgb {
  return [channelAt(hex, 0), channelAt(hex, 1), channelAt(hex, 2)];
}

function laidOver(fill: string, under: Rgb): Rgb {
  const share = channelAt(fill, 3) / 255;
  const over = rgbOf(fill);
  const mixed = (place: 0 | 1 | 2) => over[place] * share + under[place] * (1 - share);

  return [mixed(0), mixed(1), mixed(2)];
}

function contrast(one: number, other: number): number {
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}

function photoColors(theme: keyof typeof PHOTO_COLORS): readonly Rgb[] {
  const channels = Array.from({ length: 255 / STEP + 1 }, (_, step) => step * STEP);

  return channels
    .flatMap((red) => channels.flatMap((green) => channels.map((blue): Rgb => [red, green, blue])))
    .filter((color) => PHOTO_COLORS[theme](lightOf(color)));
}

test.each(["DARK", "LIGHT"] as const)(
  "red words read on a card and on their backing over any %s photo",
  (theme) => {
    const ink = luminance(lightOf(rgbOf(BRAND_COLOR[theme].DANGER_TEXT)));
    const { CARD, RED_WORDS } = CHAT_BACKGROUND_FILL[theme];
    const colors = photoColors(theme);

    for (const fill of [CARD, RED_WORDS]) {
      const least = Math.min(
        ...colors.map((color) => contrast(ink, luminance(lightOf(laidOver(fill, color))))),
      );

      expect(least, fill).toBeGreaterThanOrEqual(READABLE);
    }
  },
);

test.each(["DARK", "LIGHT"] as const)(
  "%s words read over an original photo of any color",
  (theme) => {
    const scrim = photoTreatment({ dark: "original", light: "original" }, theme)?.scrim ?? "";
    const inks = [BRAND_COLOR[theme].TEXT_BODY, BRAND_COLOR[theme].TEXT_MUTED];

    for (const extreme of ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff"]) {
      const shown = lightOf(laidOver(scrim, rgbOf(extreme)));

      expect(PHOTO_COLORS[theme](shown), extreme).toBe(true);

      for (const ink of inks) {
        expect(
          contrast(luminance(lightOf(rgbOf(ink))), luminance(shown)),
          `${ink} on ${extreme}`,
        ).toBeGreaterThanOrEqual(READABLE);
      }
    }
  },
);

test("a photo toned when it was stored is drawn as it is", () => {
  expect(photoTreatment({ dark: "toned-dark", light: "toned-light" }, "DARK")).toBeUndefined();
  expect(photoTreatment({ dark: "toned-dark", light: "toned-light" }, "LIGHT")).toBeUndefined();
});
