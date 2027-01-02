import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { MANAGER_PHOTO_REFUSAL } from "@repo/wire/agents";
import { Effect } from "effect";
import sharp, { type Sharp } from "sharp";
import { describe } from "vitest";
import { type ManagerPhoto, normalizedManagerPhoto } from "./manager-photo.js";

const WIDTH = 900;
const HEIGHT = 600;

type Color = readonly [red: number, green: number, blue: number];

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

const normalize = (image: Sharp) =>
  Effect.flatMap(
    Effect.promise(() => image.toBuffer()),
    normalizedManagerPhoto,
  );

const pixelsOf = (photo: ManagerPhoto) =>
  Effect.promise(async () => {
    const { data, info } = await sharp(photo.bytes).raw().toBuffer({ resolveWithObject: true });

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

const near = (color: Color | undefined, wanted: Color, within = 6) =>
  assert.ok(
    color?.every((value, channel) => Math.abs(value - (wanted[channel] ?? 0)) <= within),
    `${color} is not near ${wanted}`,
  );

const refusalOf = (bytes: Uint8Array) =>
  Effect.map(Effect.flip(normalizedManagerPhoto(bytes)), ({ refusal }) => refusal);

describe("a manager's photo background", () => {
  it.effect.each([
    { photo: "a JPEG", image: () => scene().jpeg({ quality: 95 }) },
    { photo: "a PNG", image: () => scene().png() },
    { photo: "a 16-bit photo", image: () => scene().toColourspace("rgb16").png() },
    {
      photo: "a CMYK photo",
      image: () => scene().toColourspace("cmyk").jpeg({ quality: 95 }),
      within: 30,
    },
  ])("keeps the colors of $photo as they were", ({ image, within }) =>
    Effect.gen(function* () {
      const colors = yield* pixelsOf(yield* normalize(image()));

      near(colors[100 * WIDTH + 450], [60, 145, 230], within);
      near(colors[500 * WIDTH + 450], [150, 150, 98], within);
    }),
  );

  it.effect.each([
    { photo: "white", color: [255, 255, 255] },
    { photo: "black", color: [0, 0, 0] },
  ] as const)("neither darkens nor lightens a flat $photo photo", ({ color }) =>
    Effect.gen(function* () {
      const [first] = yield* pixelsOf(yield* normalize(flat(color).png()));

      near(first, color, 1);
    }),
  );

  it.effect("does not blur a page of words", () =>
    Effect.gen(function* () {
      const before = yield* Effect.promise(() => words().raw().toBuffer());
      const after = yield* pixelsOf(yield* normalize(words().png()));

      const moved = after.reduce(
        (sum, [, green], index) => sum + Math.abs(green - (before[index * 3 + 1] ?? 0)),
        0,
      );

      assert.ok(moved / after.length <= 10, `a pixel moved ${moved / after.length} on average`);
    }),
  );

  it.effect("fills transparency with mid gray, so black and white artwork both show", () =>
    Effect.gen(function* () {
      const artwork = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><rect width="300" height="600" fill="black"/><rect x="600" width="300" height="600" fill="white"/></svg>`,
      );

      const colors = yield* pixelsOf(yield* normalize(sharp(artwork).png()));
      const row = (x: number) => colors[300 * WIDTH + x]?.[1] ?? 0;

      near([row(100), row(450), row(800)], [0, 128, 255]);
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
        const photo = yield* normalize(type === "gif" ? animated.gif() : animated.webp());
        const [first] = yield* pixelsOf(photo);

        assert.deepEqual([photo.width, photo.height], [WIDTH, HEIGHT]);
        near(first, [20, 60, 220]);
      }),
  );

  it.effect("turns a rotated photo upright, drops its metadata, and crops a panorama to 2:1", () =>
    Effect.gen(function* () {
      const turned = yield* normalize(
        scene()
          .withExif({ IFD3: { GPSLatitude: "40/1 42/1 0/1" }, IFD0: { Copyright: "Test" } })
          .withMetadata({ orientation: 6 })
          .jpeg(),
      );

      assert.deepEqual([turned.width, turned.height], [HEIGHT, WIDTH]);

      const { format, exif, icc, xmp, orientation } = yield* Effect.promise(() =>
        sharp(turned.bytes).metadata(),
      );

      assert.deepEqual(
        [format, exif, icc, xmp, orientation],
        ["webp", undefined, undefined, undefined, undefined],
      );

      const wide = yield* normalize(painted((x) => [x % 255, 90, 90], 3000, 500).png());
      const tall = yield* normalize(painted((_, y) => [y % 255, 90, 90], 500, 3000).png());
      const large = yield* normalize(painted(() => [90, 120, 90], 4096, 3072).jpeg());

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
