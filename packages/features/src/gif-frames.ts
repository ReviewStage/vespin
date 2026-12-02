const GIF87A = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const;
const GIF89A = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const;

const SCREEN_END = 13;

const BLOCK = {
  EXTENSION: 0x21,
  IMAGE: 0x2c,
  TRAILER: 0x3b,
} as const;

const IMAGE_DESCRIPTOR_BYTES = 9;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function colorTableBytes(packed: number): number {
  return (packed & 0x80) === 0 ? 0 : 3 * 2 ** ((packed & 0x07) + 1);
}

function pastSubBlocks(bytes: Uint8Array, at: number): number {
  let next = at;

  while (next < bytes.length) {
    const size = bytes[next] ?? 0;
    next += 1 + size;

    if (size === 0) return next;
  }

  return bytes.length + 1;
}

export function isGif(bytes: Uint8Array): boolean {
  return startsWith(bytes, GIF87A) || startsWith(bytes, GIF89A);
}

function framesUpToTwo(bytes: Uint8Array): number | undefined {
  if (!isGif(bytes) || bytes.length < SCREEN_END) return undefined;
  let at = SCREEN_END + colorTableBytes(bytes[10] ?? 0);
  let frames = 0;

  while (at < bytes.length && frames < 2) {
    const block = bytes[at];

    if (block === BLOCK.TRAILER) return frames;

    if (block === BLOCK.EXTENSION) {
      at = pastSubBlocks(bytes, at + 2);
      continue;
    }

    if (block !== BLOCK.IMAGE) return undefined;
    const packed = bytes[at + IMAGE_DESCRIPTOR_BYTES] ?? 0;
    at = pastSubBlocks(bytes, at + 1 + IMAGE_DESCRIPTOR_BYTES + colorTableBytes(packed) + 1);

    if (at > bytes.length) return undefined;
    frames += 1;
  }

  return frames < 2 ? undefined : frames;
}

export function isStillGif(bytes: Uint8Array): boolean {
  return framesUpToTwo(bytes) === 1;
}
