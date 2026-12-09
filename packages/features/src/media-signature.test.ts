import assert from "node:assert/strict";
import { m4aBytes, mp4Bytes, pngBytes } from "@repo/wire/testing";
import { test } from "vitest";
import { measuredMedia, mediaSampler, sniffMediaType } from "./media-signature.js";

const FTYP_BYTES = 12;

const PADDING_BYTES = 2_000_000;

const CHUNK_BYTES = 7;

function paddedPastHead(mp4: Uint8Array): Uint8Array {
  const padded = new Uint8Array(mp4.length + PADDING_BYTES);
  padded.set(mp4.subarray(0, FTYP_BYTES));
  new DataView(padded.buffer).setUint32(FTYP_BYTES, PADDING_BYTES);
  padded.set([0x66, 0x72, 0x65, 0x65], FTYP_BYTES + 4);
  padded.set(mp4.subarray(FTYP_BYTES), FTYP_BYTES + PADDING_BYTES);

  return padded;
}

function sampledInChunks(bytes: Uint8Array): Uint8Array {
  const sampler = mediaSampler();

  for (let at = 0; at < bytes.length; at += CHUNK_BYTES) {
    sampler.take(bytes.subarray(at, at + CHUNK_BYTES));
  }

  return sampler.sample();
}

test.each([
  [
    "a fast-start MP4",
    paddedPastHead(mp4Bytes(4, 3)),
    { contentType: "video/mp4", width: 4, height: 3 },
  ],
  ["an MP4 whose media comes before its index", paddedPastHead(mp4Bytes(4, 3, true)), undefined],
  [
    "an M4A whose index comes last",
    paddedPastHead(m4aBytes()),
    { contentType: "audio/mp4", width: 0, height: 0 },
  ],
  ["a PNG", pngBytes(4, 3), { contentType: "image/png", width: 4, height: 3 }],
])("%s streamed in small chunks measures as the whole file does", (_name, bytes, expected) => {
  const sample = sampledInChunks(bytes);
  const sniffed = sniffMediaType(sample);

  assert.ok(sniffed !== undefined);
  assert.deepEqual(measuredMedia(sample, sniffed), expected);
});
