import { expect, test } from "vitest";
import { auroraGlows, auroraGround, washGlows } from "./chat-background-model.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { MANAGER_FACE_FILL } from "./tokens/manager-face-fills.js";

const READABLE = 4.5;

const INKS = [
  "TEXT",
  "TEXT_MUTED",
  "ACCENT_TEXT",
  "DANGER_TEXT",
  "ATTENTION",
  "WORKING",
  "COMPLETE",
  "MERGED",
] as const;

function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((from) => {
    const share = Number.parseInt(hex.slice(from, from + 2), 16) / 255;

    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [darker = 0, lighter = 0] = [luminance(one), luminance(other)].toSorted((a, b) => a - b);

  return (lighter + 0.05) / (darker + 0.05);
}

test.each([
  ["dark", true],
  ["light", false],
] as const)("every ink reads on every color a %s chat background draws", (_, dark) => {
  const brand = dark ? BRAND_COLOR.DARK : BRAND_COLOR.LIGHT;

  const fills = [
    brand.ACCENT,
    ...Object.values(MANAGER_FACE_FILL).map((fill) => (dark ? fill.DARK : fill.LIGHT)),
  ];

  const drawn = [...fills.flatMap((fill) => washGlows(fill, dark)), ...auroraGlows(dark)].map(
    (glow) => glow.color,
  );

  const grounds = auroraGround(dark).match(/#[\da-f]{6}/gu) ?? [];
  expect(grounds).toHaveLength(3);

  for (const color of [...drawn, ...grounds]) {
    for (const ink of INKS) {
      expect(contrast(brand[ink], color), `${ink} on ${color}`).toBeGreaterThanOrEqual(READABLE);
    }
  }
});
