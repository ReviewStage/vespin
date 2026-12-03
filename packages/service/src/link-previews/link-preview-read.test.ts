import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { type HopAnswer, type HopTransport, readLinkPreview } from "./link-preview-read.js";

const PAGE_URL = "https://example.com/post";
const IMAGE_URL = "https://example.com/card";

const PAGE = `<html><head><title>A post</title><meta property="og:image" content="${IMAGE_URL}"></head></html>`;

function answer(contentType: string, bytes: Uint8Array): HopAnswer {
  return { status: 200, headers: { "content-type": contentType }, bytes, cut: false };
}

function serving(card: Uint8Array): HopTransport {
  return ({ url }) =>
    Effect.succeed(
      url.href === PAGE_URL
        ? answer("text/html", new TextEncoder().encode(PAGE))
        : answer("application/octet-stream", url.href === IMAGE_URL ? card : new Uint8Array()),
    );
}

it.effect(
  "a file that opens with only the first four bytes of a PNG's signature is no picture",
  () =>
    Effect.gen(function* () {
      const notAPng = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00);
      const read = yield* readLinkPreview(PAGE_URL, serving(notAPng));

      assert.ok("preview" in read);
      assert.equal(read.preview.title, "A post");
      assert.equal(read.preview.image, undefined);
    }),
);
