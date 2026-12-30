import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { MANAGER_PHOTO_REFUSAL } from "@repo/wire/agents";
import { Effect } from "effect";
import sharp, { type Sharp } from "sharp";
import { describe } from "vitest";
import {
  type ManagerPhoto,
  PHOTO_MODE,
  type PhotoMode,
  treatedManagerPhoto,
} from "./manager-photo.js";

const WIDTH = 900;
const HEIGHT = 600;

const CHAT_TEXT_COLORS = {
  [PHOTO_MODE.DARK]: { reading: ["#ededed", "#a1a1a1"], accent: ["#ff9900", "#ff5e63"] },
  [PHOTO_MODE.LIGHT]: { reading: ["#171717", "#4d4d4d"], accent: ["#a64f00", "#d60020"] },
} as const;

const READING_CONTRAST = 4.5;
const ACCENT_CONTRAST = 3;

type Color = readonly [red: number, green: number, blue: number];

const linear = (value: number) =>
  value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4;

const luminance = ([red, green, blue]: Color) =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

const inkOf = (hex: string): Color => {
  const value = Number.parseInt(hex.slice(1), 16);

  return [value >> 16, (value >> 8) & 255, value & 255];
};

const contrast = (one: number, other: number) =>
  (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);

function painted(colorAt: (x: number, y: number) => Color, width = WIDTH, height = HEIGHT): Sharp {
  const data = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(colorAt(x, y), (y * width + x) * 3);
  }

  return sharp(data, { raw: { width, height, channels: 3 } });
}

const flat = (color: Color) => painted(() => color);

const scene = () =>
  painted((x, y) => (y < 300 ? [60, 120 + y / 4, 230] : [200 - x / 9, 150, 60 + x / 12]));

const words = () =>
  painted((x, y) =>
    y % 16 < 8 && (x * 7919 + Math.floor(y / 16) * 104729) % 23 < 14
      ? [15, 15, 15]
      : [255, 255, 255],
  );

const neon = () =>
  painted((x) => (x < 300 ? [255, 0, 200] : x < 600 ? [0, 240, 255] : [58, 0, 255]));

const noise = (level: number) =>
  painted((x, y) => {
    const step = (x * 374761393 + y * 668265263) % 5;

    return [level + step, level, level + 4 - step];
  });

const treat = (image: Sharp) =>
  Effect.flatMap(
    Effect.promise(() => image.toBuffer()),
    treatedManagerPhoto,
  );

const pixelsOf = (photo: ManagerPhoto, mode: PhotoMode) =>
  Effect.promise(async () => {
    const { data, info } = await sharp(photo[mode]).raw().toBuffer({ resolveWithObject: true });

    const colors = Array.from(
      { length: data.length / info.channels },
      (_, index): Color => [
        data[index * info.channels] ?? 0,
        data[index * info.channels + 1] ?? 0,
        data[index * info.channels + 2] ?? 0,
      ],
    );

    return colors;
  });

const readable = (photo: ManagerPhoto) =>
  Effect.forEach(
    Object.values(PHOTO_MODE),
    (mode) =>
      Effect.map(pixelsOf(photo, mode), (colors) => {
        const lights = colors.map(luminance);

        const worst =
          mode === PHOTO_MODE.DARK
            ? lights.reduce((most, light) => Math.max(most, light), 0)
            : lights.reduce((least, light) => Math.min(least, light), 1);

        const against = (ink: string) => contrast(luminance(inkOf(ink)), worst);

        for (const ink of CHAT_TEXT_COLORS[mode].reading) {
          assert.ok(against(ink) >= READING_CONTRAST, `${mode} ${ink} reads at ${against(ink)}`);
        }

        for (const ink of CHAT_TEXT_COLORS[mode].accent) {
          assert.ok(against(ink) >= ACCENT_CONTRAST, `${mode} ${ink} reads at ${against(ink)}`);
        }
      }),
    { discard: true },
  );

const spread = (colors: readonly Color[]) => {
  const tones = colors.map(([, green]) => green).toSorted((one, other) => one - other);

  return (
    (tones[Math.floor(tones.length * 0.99)] ?? 0) - (tones[Math.floor(tones.length * 0.01)] ?? 0)
  );
};

const refusalOf = (bytes: Uint8Array) =>
  Effect.map(Effect.flip(treatedManagerPhoto(bytes)), ({ refusal }) => refusal);

describe("a manager's photo background", () => {
  it.effect.each([
    { photo: "a scene", image: () => scene().jpeg() },
    { photo: "a whiteout", image: () => flat([255, 255, 255]).jpeg() },
    { photo: "pitch black", image: () => flat([0, 0, 0]).png() },
    { photo: "a page of words", image: () => words().png() },
    { photo: "neon", image: () => neon().png() },
    { photo: "dark noise", image: () => noise(3).png() },
    { photo: "a CMYK photo", image: () => scene().toColourspace("cmyk").jpeg() },
    { photo: "a 16-bit photo", image: () => scene().toColourspace("rgb16").png() },
  ])("keeps the chat's text readable on every pixel of $photo", ({ image }) =>
    Effect.flatMap(treat(image()), readable),
  );

  it.effect("stays clearly visible in both modes", () =>
    Effect.gen(function* () {
      const photo = yield* treat(scene().jpeg());

      assert.ok(spread(yield* pixelsOf(photo, PHOTO_MODE.DARK)) >= 20);
      assert.ok(spread(yield* pixelsOf(photo, PHOTO_MODE.LIGHT)) >= 35);

      const [sky] = yield* pixelsOf(photo, PHOTO_MODE.LIGHT);
      assert.ok(sky !== undefined && sky[2] - sky[0] >= 40, "the sky is still blue");
    }),
  );

  it.effect("settles a flat photo on a middle tone and does not raise its noise", () =>
    Effect.gen(function* () {
      const black = yield* pixelsOf(yield* treat(noise(3).png()), PHOTO_MODE.LIGHT);
      const white = yield* pixelsOf(yield* treat(flat([255, 255, 255]).png()), PHOTO_MODE.DARK);

      assert.ok(spread(black) <= 6);
      assert.ok(spread(white) <= 2);
      assert.ok((white[0]?.[1] ?? 0) >= 30);
    }),
  );

  it.effect(
    "blurs a page of words until its lines no longer stand out, and leaves a scene sharp",
    () =>
      Effect.gen(function* () {
        const page = yield* pixelsOf(yield* treat(words().png()), PHOTO_MODE.LIGHT);
        const line = page.filter((_, index) => index % WIDTH === WIDTH / 2).slice(200, 400);
        assert.ok(spread(line) <= 20);

        const horizon = yield* pixelsOf(yield* treat(scene().png()), PHOTO_MODE.LIGHT);
        const above = horizon[294 * WIDTH + 100]?.[2] ?? 0;
        const below = horizon[306 * WIDTH + 100]?.[2] ?? 0;
        assert.ok(above - below >= 30);
      }),
  );

  it.effect("fills transparency with mid grey, so black and white artwork both show", () =>
    Effect.gen(function* () {
      const artwork = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="300" height="600" fill="black"/><rect x="600" width="300" height="600" fill="white"/></svg>`,
      );

      const colors = yield* pixelsOf(yield* treat(sharp(artwork).png()), PHOTO_MODE.LIGHT);
      const row = (x: number) => colors[300 * WIDTH + x]?.[1] ?? 0;

      assert.ok(row(450) - row(100) >= 10);
      assert.ok(row(800) - row(450) >= 10);
    }),
  );

  it.effect.each([{ type: "gif" }, { type: "webp" }] as const)(
    "takes the first frame of an animated $type",
    ({ type }) =>
      Effect.gen(function* () {
        const frames = yield* Effect.promise(() =>
          Promise.all(
            [flat([20, 60, 220]), flat([220, 40, 20])].map((frame) => frame.png().toBuffer()),
          ),
        );

        const animated = sharp(frames, { join: { animated: true } });
        const photo = yield* treat(type === "gif" ? animated.gif() : animated.webp());
        const [first] = yield* pixelsOf(photo, PHOTO_MODE.LIGHT);

        assert.deepEqual([photo.width, photo.height], [WIDTH, HEIGHT]);
        assert.ok(first !== undefined && first[2] > first[0]);
      }),
  );

  it.effect("turns a rotated photo upright, drops its metadata, and crops a panorama to 2:1", () =>
    Effect.gen(function* () {
      const turned = yield* treat(
        scene()
          .withExif({ IFD3: { GPSLatitude: "40/1 42/1 0/1" }, IFD0: { Copyright: "Test" } })
          .withMetadata({ orientation: 6 })
          .jpeg(),
      );

      assert.deepEqual([turned.width, turned.height], [HEIGHT, WIDTH]);

      for (const file of [turned.dark, turned.light]) {
        const { exif, icc, xmp, orientation } = yield* Effect.promise(() => sharp(file).metadata());
        assert.deepEqual(
          [exif, icc, xmp, orientation],
          [undefined, undefined, undefined, undefined],
        );
      }

      const wide = yield* treat(painted((x) => [x % 255, 90, 90], 3000, 500).png());
      const tall = yield* treat(painted((_, y) => [y % 255, 90, 90], 500, 3000).png());
      const large = yield* treat(painted(() => [90, 120, 90], 4096, 3072).jpeg());

      assert.deepEqual(
        [wide, tall, large].map(({ width, height }) => [width, height]),
        [
          [1000, 500],
          [500, 1000],
          [2048, 1536],
        ],
      );
    }),
  );

  it.effect("refuses what it cannot take, by reason", () =>
    Effect.gen(function* () {
      const bytesOf = (image: Sharp) => Effect.promise(() => image.toBuffer());
      const box = (brand: string) => Buffer.from(`\0\0\0\u0018ftyp${brand}`, "latin1");
      const jpeg = yield* bytesOf(scene().jpeg());

      const bomb = yield* bytesOf(
        sharp({
          create: { width: 10_000, height: 5_001, channels: 3, background: "#000" },
          limitInputPixels: false,
        }).png(),
      );

      assert.deepEqual(
        yield* Effect.forEach(
          [
            box("heic"),
            box("avif"),
            Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
            Buffer.alloc(20_000_001, jpeg.subarray(0, 4)),
            bomb,
            yield* bytesOf(painted(() => [9, 9, 9], 900, 479).png()),
            jpeg.subarray(0, 40),
            jpeg.subarray(0, jpeg.length / 2),
          ],
          refusalOf,
        ),
        [
          MANAGER_PHOTO_REFUSAL.HEIC,
          MANAGER_PHOTO_REFUSAL.HEIC,
          MANAGER_PHOTO_REFUSAL.TYPE,
          MANAGER_PHOTO_REFUSAL.BYTES,
          MANAGER_PHOTO_REFUSAL.PIXELS,
          MANAGER_PHOTO_REFUSAL.SMALL,
          MANAGER_PHOTO_REFUSAL.UNREADABLE,
          MANAGER_PHOTO_REFUSAL.UNREADABLE,
        ],
      );
    }),
  );
});
