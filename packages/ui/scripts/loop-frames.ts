import { readFile, writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const MOTION = new URL("../src/components/motion/", import.meta.url);

const OUT = {
  STYLESHEET: fileURLToPath(new URL("loop-frames.css", MOTION)),
  BREATH: fileURLToPath(new URL("working-breath.png", MOTION)),
  TYPING: fileURLToPath(new URL("typing-dots.png", MOTION)),
} as const;

const SUPERSAMPLE = 4;

const BREATH = {
  SIDE: 16,
  CELL: 3,
  PITCH: 5,
  SCALE: 4,
  FRAMES: 16,
  FRAME_MS: 100,
  LAG: 2,
  REST_INK: 0.3,
} as const;

const GRID = [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => [column, row] as const));

const TYPING = {
  SIDE: 200,
  DOT: 0.12,
  GAP: 0.075,
  RISE: 0.075,
  PERIOD_MS: 1200,
  FRAME_MS: 100,
  REST_INK: 0.35,
  LIT_INK: 1,
} as const;

const TYPING_LEADS = [600, 400, 200] as const;

function pngChunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));

  return Buffer.concat([head, body, tail]);
}

function fields(...values: readonly (readonly [number, 2 | 4])[]): Buffer {
  const record = Buffer.alloc(values.reduce((sum, [, size]) => sum + size, 0));
  values.reduce((at, [value, size]) => {
    if (size === 4) record.writeUInt32BE(value, at);
    else record.writeUInt16BE(value, at);

    return at + size;
  }, 0);

  return record;
}

function animatedPng(
  width: number,
  height: number,
  frames: readonly Uint8Array[],
  frameMs: number,
): Buffer {
  const header = Buffer.concat([fields([width, 4], [height, 4]), Buffer.from([8, 4, 0, 0, 0])]);
  const chunks = [pngChunk("IHDR", header), pngChunk("acTL", fields([frames.length, 4], [0, 4]))];
  let sequence = 0;

  frames.forEach((alpha, index) => {
    const rows = Buffer.alloc(height * (1 + width * 2));

    for (let y = 0; y < height; y++) {
      const row = y * (1 + width * 2);

      for (let x = 0; x < width; x++) {
        rows[row + 1 + x * 2] = 255;
        rows[row + 2 + x * 2] = alpha[y * width + x] ?? 0;
      }
    }

    const control = Buffer.concat([
      fields([sequence++, 4], [width, 4], [height, 4], [0, 4], [0, 4], [frameMs, 2], [1000, 2]),
      Buffer.from([0, 0]),
    ]);

    chunks.push(pngChunk("fcTL", control));
    const data = deflateSync(rows, { level: 9 });
    chunks.push(
      index === 0
        ? pngChunk("IDAT", data)
        : pngChunk("fdAT", Buffer.concat([fields([sequence++, 4]), data])),
    );
  });
  chunks.push(pngChunk("IEND", new Uint8Array()));

  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}

function coverage(x: number, y: number, inside: (px: number, py: number) => boolean): number {
  let hits = 0;

  for (let i = 0; i < SUPERSAMPLE; i++) {
    for (let j = 0; j < SUPERSAMPLE; j++) {
      if (inside(x + (i + 0.5) / SUPERSAMPLE, y + (j + 0.5) / SUPERSAMPLE)) hits++;
    }
  }

  return hits / SUPERSAMPLE ** 2;
}

function inRoundedSquare(
  px: number,
  py: number,
  left: number,
  top: number,
  side: number,
  radius: number,
): boolean {
  const x = px - left;
  const y = py - top;

  if (x < 0 || y < 0 || x > side || y > side) return false;
  const nearestX = Math.min(Math.max(x, radius), side - radius);
  const nearestY = Math.min(Math.max(y, radius), side - radius);

  return (x - nearestX) ** 2 + (y - nearestY) ** 2 <= radius ** 2;
}

function breathInk(frame: number, column: number, row: number): number {
  const phase = ((((frame - (column + row) * BREATH.LAG) / BREATH.FRAMES) % 1) + 1) % 1;

  return BREATH.REST_INK + (1 - BREATH.REST_INK) * (1 - Math.abs(1 - 2 * phase));
}

function breathFrame(frame: number): Uint8Array {
  const side = BREATH.SIDE * BREATH.SCALE;
  const cell = BREATH.CELL * BREATH.SCALE;
  const inset = ((BREATH.SIDE - (2 * BREATH.PITCH + BREATH.CELL)) / 2) * BREATH.SCALE;
  const alpha = new Uint8Array(side * side);

  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const ink = GRID.reduce((most, [column, row]) => {
        const left = inset + column * BREATH.PITCH * BREATH.SCALE;
        const top = inset + row * BREATH.PITCH * BREATH.SCALE;

        const covered = coverage(x, y, (px, py) =>
          inRoundedSquare(px, py, left, top, cell, cell / 4),
        );

        return Math.max(most, covered * breathInk(frame, column, row));
      }, 0);

      alpha[y * side + x] = Math.round(ink * 255);
    }
  }

  return alpha;
}

function typingLift(phase: number): number {
  return 1 - Math.abs(1 - 2 * phase);
}

function typingSize() {
  return {
    width: Math.round((3 * TYPING.DOT + 2 * TYPING.GAP) * TYPING.SIDE),
    height: Math.round((TYPING.DOT + TYPING.RISE) * TYPING.SIDE),
  };
}

function typingFrame(atMs: number): Uint8Array {
  const { width, height } = typingSize();
  const dot = TYPING.DOT * TYPING.SIDE;
  const rise = TYPING.RISE * TYPING.SIDE;

  const dots = TYPING_LEADS.map((lead, index) => {
    const phase =
      ((((atMs + lead) % TYPING.PERIOD_MS) + TYPING.PERIOD_MS) % TYPING.PERIOD_MS) /
      TYPING.PERIOD_MS;

    const lift = typingLift(phase);

    return {
      left: index * (TYPING.DOT + TYPING.GAP) * TYPING.SIDE,
      top: rise * (1 - lift),
      ink: TYPING.REST_INK + (TYPING.LIT_INK - TYPING.REST_INK) * lift,
    };
  });

  const alpha = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ink = dots.reduce(
        (most, { left, top, ink: dotInk }) =>
          Math.max(
            most,
            dotInk * coverage(x, y, (px, py) => inRoundedSquare(px, py, left, top, dot, dot / 2)),
          ),
        0,
      );

      alpha[y * width + x] = Math.round(ink * 255);
    }
  }

  return alpha;
}

function frames(): readonly { readonly file: string; readonly bytes: Buffer }[] {
  const breathSide = BREATH.SIDE * BREATH.SCALE;

  const breath = animatedPng(
    breathSide,
    breathSide,
    Array.from({ length: BREATH.FRAMES }, (_, frame) => breathFrame(frame)),
    BREATH.FRAME_MS,
  );

  const { width, height } = typingSize();

  const typing = animatedPng(
    width,
    height,
    Array.from({ length: TYPING.PERIOD_MS / TYPING.FRAME_MS }, (_, index) =>
      typingFrame(index * TYPING.FRAME_MS),
    ),
    TYPING.FRAME_MS,
  );

  const stylesheet = `/* loop-frames.css -- generated by packages/ui/scripts/loop-frames.ts; do not edit.

   The frames the working mark's breath and a Manager's typing dots play on,
   each an endless animated PNG of white over alpha, for a mask over
   currentColor, kept as files beside this sheet so the boot's stylesheet
   carries no image bytes. */

:root {
  --ui-working-breath-frames: url("./working-breath.png");
  --ui-typing-dots-frames: url("./typing-dots.png");
}
`;

  return [
    { file: OUT.STYLESHEET, bytes: Buffer.from(stylesheet) },
    { file: OUT.BREATH, bytes: breath },
    { file: OUT.TYPING, bytes: typing },
  ];
}

const written = frames();

if (argv.includes("--check")) {
  const standing = await Promise.all(
    written.map(({ file }) => readFile(file).catch(() => Buffer.alloc(0))),
  );

  const stale = written
    .filter(({ bytes }, index) => standing[index]?.equals(bytes) !== true)
    .map(({ file }) => file);

  if (stale.length > 0) {
    console.error(
      `${stale.join(", ")} stale: run \`pnpm --dir packages/ui exec tsx scripts/loop-frames.ts\``,
    );
    exit(1);
  }
} else {
  for (const { file, bytes } of written) await writeFile(file, bytes);
}
