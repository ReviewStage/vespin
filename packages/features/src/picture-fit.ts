import { base64Bytes } from "./agent-wire.js";

export const PICTURE_LONG_EDGE = 2048;

const QUALITY_STEP = 0.15;
const LEAST_QUALITY = 0.3;

function qualityLadder(first: number): readonly number[] {
  const ladder = [first];

  for (
    let quality = first - QUALITY_STEP;
    quality >= LEAST_QUALITY - 1e-9;
    quality -= QUALITY_STEP
  ) {
    ladder.push(Math.round(quality * 100) / 100);
  }

  if (first > LEAST_QUALITY && ladder.at(-1) !== LEAST_QUALITY) ladder.push(LEAST_QUALITY);

  return ladder;
}

export async function encodeWithin(
  encode: (quality: number) => Promise<string>,
  maxBytes: number,
  first: number,
): Promise<string> {
  let last = "";

  for (const quality of qualityLadder(first)) {
    last = await encode(quality);

    if (base64Bytes(last) <= maxBytes) return last;
  }

  return last;
}
