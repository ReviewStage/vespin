import assert from "node:assert/strict";
import { m4aBytes, mp4Bytes, pngBytes } from "@repo/wire/testing";
import { expect, test } from "vitest";
import { measuredMedia, mediaSampler, sniffMediaType } from "./media-signature.js";
import { recordingHasSound } from "./video-signature.js";

const FTYP_BYTES = 12;

const MDAT_BYTES = 12;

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

function m4aWithIndexToEnd(): Uint8Array {
  const m4a = m4aBytes();
  const index = m4a.slice(FTYP_BYTES + MDAT_BYTES);
  new DataView(index.buffer).setUint32(0, 0);

  return Uint8Array.from([...m4a.subarray(0, FTYP_BYTES), ...index]);
}

function ebmlElement(id: readonly number[], payload: Uint8Array): Uint8Array {
  const size = new Uint8Array(8);
  size[0] = 0x01;
  new DataView(size.buffer).setUint32(4, payload.length);

  return Uint8Array.from([...id, ...size, ...payload]);
}

function webmWithLongVoid(): Uint8Array {
  const docType = ebmlElement([0x42, 0x82], new TextEncoder().encode("webm"));
  const video = ebmlElement([0xe0], Uint8Array.from([0xb0, 0x81, 4, 0xba, 0x81, 3]));

  return Uint8Array.from([
    ...ebmlElement([0x1a, 0x45, 0xdf, 0xa3], docType),
    0x18,
    0x53,
    0x80,
    0x67,
    0x01,
    ...Array.from({ length: 7 }, () => 0xff),
    ...ebmlElement([0xec], new Uint8Array(PADDING_BYTES)),
    ...ebmlElement([0x16, 0x54, 0xae, 0x6b], ebmlElement([0xae], video)),
    ...ebmlElement([0x1f, 0x43, 0xb6, 0x75], new Uint8Array(4)),
  ]);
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
  [
    "a WebM whose tracks come after a long void",
    webmWithLongVoid(),
    { contentType: "video/webm", width: 4, height: 3 },
  ],
  ["a PNG", pngBytes(4, 3), { contentType: "image/png", width: 4, height: 3 }],
])("%s streamed in small chunks measures as the whole file does", (_name, bytes, expected) => {
  const sample = sampledInChunks(bytes);
  const sniffed = sniffMediaType(sample);

  assert.ok(sniffed !== undefined);
  assert.deepEqual(measuredMedia(sample, sniffed), expected);
});

test("a WebM whose doc type is too long to be one is not measured, and nothing throws", () => {
  const docType = ebmlElement([0x42, 0x82], new Uint8Array(1_000_000).fill(0x77));
  const bytes = ebmlElement([0x1a, 0x45, 0xdf, 0xa3], docType);
  const sniffed = sniffMediaType(bytes);

  assert.ok(sniffed !== undefined);
  assert.equal(measuredMedia(bytes, sniffed), undefined);
});

test("an MP4 whose index box runs to the end of the file has its sound heard, whole or streamed", () => {
  const bytes = m4aWithIndexToEnd();

  for (const read of [bytes, sampledInChunks(bytes)]) {
    expect(recordingHasSound(read)).toBe(true);
    expect(measuredMedia(read, "video/mp4")).toEqual({
      contentType: "audio/mp4",
      width: 0,
      height: 0,
    });
  }
});
