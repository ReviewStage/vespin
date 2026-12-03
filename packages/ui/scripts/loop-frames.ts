import { readFile, writeFile } from "node:fs/promises";
import { argv, exit } from "node:process";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const OUT = fileURLToPath(new URL("../src/components/motion/loop-frames.css", import.meta.url));

const SUPERSAMPLE = 4;

const LAP = {
  SIDE: 16,
  CELL: 3,
  PITCH: 5,
  SCALE: 4,
  STEP_MS: 400,
  TRACK_INK: 0.3,
} as const;

const TRACK = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
] as const;

const CHASERS = [
  { startsOn: 1, ink: 1 },
  { startsOn: 0, ink: 0.6 },
  { startsOn: 5, ink: 1 },
  { startsOn: 4, ink: 0.6 },
] as const;

const TYPING = {
  SIDE: 200,
  DOT: 0.12,
  GAP: 0.075,
  RISE: 0.075,
  PERIOD_MS: 1200,
  FRAME_MS: 200,
  REST_INK: 0.35,
  LIT_INK: 1,
  TOP: 0.3,
  BACK: 0.6,
} as const;

const TYPING_LEADS = [360, 160, -40] as const;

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

function lapFrame(step: number): Uint8Array {
  const side = LAP.SIDE * LAP.SCALE;
  const cell = LAP.CELL * LAP.SCALE;
  const inset = ((LAP.SIDE - (2 * LAP.PITCH + LAP.CELL)) / 2) * LAP.SCALE;

  const inks = TRACK.map((_, index) => {
    const lit = CHASERS.find(({ startsOn }) => (startsOn + step) % TRACK.length === index);

    return lit === undefined ? LAP.TRACK_INK : 1 - (1 - LAP.TRACK_INK) * (1 - lit.ink);
  });

  const alpha = new Uint8Array(side * side);

  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const ink = TRACK.reduce((most, [column, row], index) => {
        const left = inset + column * LAP.PITCH * LAP.SCALE;
        const top = inset + row * LAP.PITCH * LAP.SCALE;

        const covered = coverage(x, y, (px, py) =>
          inRoundedSquare(px, py, left, top, cell, cell / 4),
        );

        return Math.max(most, covered * (inks[index] ?? 0));
      }, 0);

      alpha[y * side + x] = Math.round(ink * 255);
    }
  }

  return alpha;
}

function easeInOut(progress: number): number {
  const bezier = (t: number, p1: number, p2: number) =>
    3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3;

  let low = 0;
  let high = 1;

  for (let round = 0; round < 40; round++) {
    const middle = (low + high) / 2;

    if (bezier(middle, 0.42, 0.58) < progress) low = middle;
    else high = middle;
  }

  return bezier((low + high) / 2, 0, 1);
}

function typingLift(phase: number): number {
  if (phase >= TYPING.BACK) return 0;

  if (phase <= TYPING.TOP) return easeInOut(phase / TYPING.TOP);

  return 1 - easeInOut((phase - TYPING.TOP) / (TYPING.BACK - TYPING.TOP));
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

function stylesheet(): string {
  const lapSide = LAP.SIDE * LAP.SCALE;

  const lap = animatedPng(
    lapSide,
    lapSide,
    TRACK.map((_, step) => lapFrame(step)),
    LAP.STEP_MS,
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

  const url = (png: Buffer) => `url("data:image/png;base64,${png.toString("base64")}")`;

  return `/* loop-frames.css -- generated by packages/ui/scripts/loop-frames.ts; do not edit.

   The frames the working mark's lap and a Manager's typing dots play on,
   each an endless animated PNG of white over alpha, for a mask over
   currentColor. */

:root {
  --ui-working-lap-frames: ${url(lap)};
  --ui-typing-dots-frames: ${url(typing)};
}
`;
}

const written = stylesheet();

if (argv.includes("--check")) {
  const standing = await readFile(OUT, "utf8").catch(() => "");

  if (standing !== written) {
    console.error(
      `${OUT} is stale: run \`pnpm --dir packages/ui exec tsx scripts/loop-frames.ts\``,
    );
    exit(1);
  }
} else {
  await writeFile(OUT, written);
}
