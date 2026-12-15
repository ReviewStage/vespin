import { expect, it } from "@effect/vitest";
import { PICTURE_TYPE } from "@repo/features/image-signature";
import { EMBED_SITE } from "@repo/features/link-preview-route";
import { Effect } from "effect";
import {
  type HopAnswer,
  type HopTransport,
  readEmbedPreview,
  readLinkPreview,
} from "./link-preview-read.js";

const PAGE_URL = "https://example.com/post";
const IMAGE_URL = "https://example.com/card";
const VECTOR_ICON_URL = "https://example.com/favicon/favicon.svg";
const ICO_URL = "https://example.com/favicon/favicon.ico";

const PAGE = `<html><head><title>A post</title><meta property="og:image" content="${IMAGE_URL}"></head></html>`;

const VECTOR_FIRST_PAGE = `<html><head><title>A post</title><link rel="icon" href="/favicon/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon/favicon.ico" sizes="32x32"></head></html>`;

const ICO = Uint8Array.of(0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x20, 0x20);

const VECTOR = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

function answer(contentType: string, bytes: Uint8Array): HopAnswer {
  return { status: 200, headers: { "content-type": contentType }, bytes, cut: false };
}

function serving(page: string, files: ReadonlyMap<string, Uint8Array>): HopTransport {
  return ({ url }) =>
    Effect.succeed(
      url.href === PAGE_URL
        ? answer("text/html", new TextEncoder().encode(page))
        : answer("application/octet-stream", files.get(url.href) ?? new Uint8Array()),
    );
}

it.effect(
  "a file that opens with only the first four bytes of a PNG's signature is no picture",
  () =>
    Effect.gen(function* () {
      const notAPng = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00);
      const read = yield* readLinkPreview(PAGE_URL, serving(PAGE, new Map([[IMAGE_URL, notAPng]])));

      expect("preview" in read && read.preview.title).toBe("A post");
      expect("preview" in read && read.preview.image).toBeUndefined();
    }),
);

it.effect("a page whose first icon is a vector still shows the raster icon it lists next", () =>
  Effect.gen(function* () {
    const files = new Map([
      [VECTOR_ICON_URL, VECTOR],
      [ICO_URL, ICO],
    ]);

    const read = yield* readLinkPreview(PAGE_URL, serving(VECTOR_FIRST_PAGE, files));

    expect("preview" in read && read.preview.icon?.type).toBe(PICTURE_TYPE.ICO);
  }),
);

it.effect("a page whose declared icons all fail still shows its /favicon.ico", () =>
  Effect.gen(function* () {
    const page = `<html><head><title>A post</title><link rel="icon" href="/a.png"><link rel="shortcut icon" href="/b.png"><link rel="apple-touch-icon" href="/c.png"></head></html>`;
    const files = new Map([["https://example.com/favicon.ico", ICO]]);

    const read = yield* readLinkPreview(PAGE_URL, serving(page, files));

    expect("preview" in read && read.preview.icon?.type).toBe(PICTURE_TYPE.ICO);
  }),
);

it.effect("an X post previews its author, words, and day from X's public embed", () =>
  Effect.gen(function* () {
    const post = "https://x.com/relayhq/status/1867001234567890123";

    const embed = JSON.stringify({
      author_name: "Relay",
      author_url: "https://twitter.com/relayhq",
      html: '<blockquote class="twitter-tweet" data-dnt="true"><p lang="en" dir="ltr">Invites are here &amp; they expire after a week.<br><br>Read more: <a href="https://t.co/abc">relay.example.com/changelog</a> <a href="https://t.co/def">pic.twitter.com/xyz</a></p>&mdash; Relay (@relayhq) <a href="https://twitter.com/relayhq/status/1867001234567890123?ref_src=twsrc%5Etfw">December 14, 2026</a></blockquote>\n',
    });

    const read = yield* readEmbedPreview(post, EMBED_SITE.X, ({ url }) =>
      Effect.succeed(
        url.hostname === "publish.twitter.com" && url.searchParams.get("url") === post
          ? answer("application/json", new TextEncoder().encode(embed))
          : { status: 404, headers: {}, bytes: new Uint8Array(), cut: false },
      ),
    );

    expect(read).toEqual({
      preview: {
        url: post,
        title: "Relay",
        description:
          "Invites are here & they expire after a week.\n\nRead more: relay.example.com/changelog",
        facts: ["@relayhq"],
        at: Date.UTC(2026, 11, 14, 12),
      },
    });
  }),
);
