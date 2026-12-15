import { mediaTypeOf } from "@repo/features/conversation-picture-wire";
import { sniffPictureType } from "@repo/features/image-signature";
import { EMBED_SITE, type EmbedSite } from "@repo/features/link-preview-route";
import {
  LINK_PREVIEW_BOUNDS,
  LINK_PREVIEW_REFUSAL,
  type LinkPreview,
  type LinkPreviewAnswer,
  type LinkPreviewPicture,
} from "@repo/features/link-preview-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Duration, Effect, Option, Schema } from "effect";
import { webPageAddressOf } from "./link-address.js";
import {
  charsetOf,
  embeddedPostOf,
  HEAD_MAX_BYTES,
  pageHeadOf,
  plainWords,
} from "./link-preview-html.js";

interface HopRequest {
  readonly url: URL;
  readonly headers: Readonly<Record<string, string>>;
  readonly maxBytes: number;
}

export interface HopAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly bytes: Uint8Array;
  readonly cut: boolean;
}

export const HOP_FAILURE = {
  REFUSED: "refused",
  UNREAD: "unread",
} as const;

type HopFailure = (typeof HOP_FAILURE)[keyof typeof HOP_FAILURE];

export type HopTransport = (request: HopRequest) => Effect.Effect<HopAnswer | HopFailure>;

const LINK_PREVIEW_READ = {
  MAX_REDIRECTS: 3,
  PAGE_DEADLINE: Duration.seconds(5),
  PICTURE_DEADLINE: Duration.seconds(3),
  USER_AGENT: `${PRODUCT_NAME} link preview (+https://vespin.dev)`,
} as const;

const ACCEPT = {
  EMBED: "application/json",
  PAGE: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
  PICTURE:
    "image/png,image/jpeg,image/webp,image/gif,image/x-icon,image/vnd.microsoft.icon,image/*;q=0.5",
} as const;

const HTML_TYPES: ReadonlySet<string> = new Set(["text/html", "application/xhtml+xml"]);

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const READ_OUTCOME = {
  ANSWERED: "answered",
  REFUSED: "refused",
  UNREAD: "unread",
} as const;

type Reached =
  | {
      readonly outcome: typeof READ_OUTCOME.ANSWERED;
      readonly url: URL;
      readonly answer: HopAnswer;
    }
  | { readonly outcome: typeof READ_OUTCOME.REFUSED }
  | { readonly outcome: typeof READ_OUTCOME.UNREAD };

const REFUSED = { outcome: READ_OUTCOME.REFUSED } as const;
const UNREAD = { outcome: READ_OUTCOME.UNREAD } as const;

function charsetParameterOf(header: string | undefined): string | undefined {
  return /;\s*charset\s*=\s*["']?([\w-]+)/iu.exec(header ?? "")?.[1]?.toLowerCase();
}

const reached = Effect.fnUntraced(function* (
  start: URL,
  accept: string,
  maxBytes: number,
  connect: HopTransport,
): Effect.fn.Return<Reached> {
  let url = start;

  for (let hop = 0; hop <= LINK_PREVIEW_READ.MAX_REDIRECTS; hop += 1) {
    const answer = yield* connect({
      url,
      headers: {
        "user-agent": LINK_PREVIEW_READ.USER_AGENT,
        accept,
        "accept-language": "en",
      },
      maxBytes,
    });

    if (answer === HOP_FAILURE.REFUSED) return REFUSED;

    if (answer === HOP_FAILURE.UNREAD) return UNREAD;
    const location = answer.headers.location;

    if (REDIRECT_STATUSES.has(answer.status) && location !== undefined) {
      const next = URL.canParse(location, url)
        ? webPageAddressOf(new URL(location, url).href)
        : undefined;

      if (next === undefined) return REFUSED;
      url = next;
      continue;
    }

    return { outcome: READ_OUTCOME.ANSWERED, url, answer };
  }

  return UNREAD;
});

function decoded(bytes: Uint8Array, contentType: string | undefined): string {
  const label = charsetParameterOf(contentType) ?? charsetOf(bytes) ?? "utf-8";

  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function pictureRead(
  address: string,
  maxBytes: number,
  connect: HopTransport,
): Effect.Effect<LinkPreviewPicture | undefined> {
  const url = webPageAddressOf(address);

  if (url === undefined) return Effect.succeed(undefined);

  return Effect.map(
    reached(url, ACCEPT.PICTURE, maxBytes, connect),
    (reach): LinkPreviewPicture | undefined => {
      if (reach.outcome !== READ_OUTCOME.ANSWERED || reach.answer.cut) return undefined;
      const { status, bytes } = reach.answer;

      if (status < 200 || status >= 300 || bytes.byteLength === 0) return undefined;
      const type = sniffPictureType(bytes);

      return type === undefined
        ? undefined
        : { type, base64: Buffer.from(bytes).toString("base64") };
    },
  );
}

const firstPictureOf = Effect.fnUntraced(function* (
  addresses: readonly string[],
  maxBytes: number,
  connect: HopTransport,
): Effect.fn.Return<LinkPreviewPicture | undefined> {
  const attempt = Duration.divideUnsafe(
    LINK_PREVIEW_READ.PICTURE_DEADLINE,
    Math.max(addresses.length, 1),
  );

  for (const address of addresses) {
    const picture = Option.getOrUndefined(
      yield* Effect.timeoutOption(pictureRead(address, maxBytes, connect), attempt),
    );

    if (picture !== undefined) return picture;
  }

  return undefined;
});

function pictureAt(
  addresses: readonly string[],
  maxBytes: number,
  connect: HopTransport,
): Effect.Effect<LinkPreviewPicture | undefined> {
  return Effect.map(
    Effect.timeoutOption(
      firstPictureOf(addresses, maxBytes, connect),
      LINK_PREVIEW_READ.PICTURE_DEADLINE,
    ),
    (picture) => Option.getOrUndefined(picture),
  );
}

export const readLinkPreview = /* @__PURE__ */ Effect.fn("web/linkPreview")(function* (
  href: string,
  connect: HopTransport,
): Effect.fn.Return<LinkPreviewAnswer> {
  const url = webPageAddressOf(href);

  if (url === undefined) return { refused: LINK_PREVIEW_REFUSAL.ADDRESS };

  const page = yield* Effect.timeoutOption(
    reached(url, ACCEPT.PAGE, HEAD_MAX_BYTES, connect),
    LINK_PREVIEW_READ.PAGE_DEADLINE,
  );

  if (Option.isNone(page)) return { refused: LINK_PREVIEW_REFUSAL.UNREAD };
  const read = page.value;

  if (read.outcome === READ_OUTCOME.REFUSED) return { refused: LINK_PREVIEW_REFUSAL.ADDRESS };

  if (read.outcome === READ_OUTCOME.UNREAD) return { refused: LINK_PREVIEW_REFUSAL.UNREAD };
  const { status, headers, bytes } = read.answer;
  const html = mediaTypeOf(headers["content-type"]);

  if (status < 200 || status >= 300 || html === undefined || !HTML_TYPES.has(html)) {
    return { refused: LINK_PREVIEW_REFUSAL.UNREAD };
  }

  const head = pageHeadOf(decoded(bytes, headers["content-type"]), read.url);

  const [icon, image] = yield* Effect.all(
    [
      pictureAt(head.iconUrls, LINK_PREVIEW_BOUNDS.MAX_ICON_BYTES, connect),
      pictureAt(
        head.imageUrl === undefined ? [] : [head.imageUrl],
        LINK_PREVIEW_BOUNDS.MAX_IMAGE_BYTES,
        connect,
      ),
    ],
    { concurrency: "unbounded" },
  );

  const preview: LinkPreview = {
    url: href,
    ...(head.title === undefined ? undefined : { title: head.title }),
    ...(head.description === undefined ? undefined : { description: head.description }),
    ...(head.siteName === undefined ? undefined : { siteName: head.siteName }),
    ...(icon === undefined ? undefined : { icon }),
    ...(image === undefined ? undefined : { image }),
  };

  return { preview };
});

const EMBED_MAX_BYTES = 64_000;

const EMBED_ENDPOINT = {
  [EMBED_SITE.X]: {
    ADDRESS: "https://publish.twitter.com/oembed",
    QUERY: { omit_script: "1", dnt: "true" },
  },
  [EMBED_SITE.YOUTUBE]: {
    ADDRESS: "https://www.youtube.com/oembed",
    QUERY: { format: "json" },
  },
} as const satisfies Record<
  EmbedSite,
  { readonly ADDRESS: string; readonly QUERY: Readonly<Record<string, string>> }
>;

const X_HANDLE = /\/(\w{1,15})\/?$/u;

const decodeXEmbed = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ author_name: Schema.String, author_url: Schema.String, html: Schema.String }),
  ),
);

const decodeYoutubeEmbed = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      title: Schema.String,
      author_name: Schema.String,
      thumbnail_url: Schema.optionalKey(Schema.String),
    }),
  ),
);

function embedAddress(site: EmbedSite, href: string): URL {
  const endpoint = EMBED_ENDPOINT[site];
  const url = new URL(endpoint.ADDRESS);
  url.searchParams.set("url", href);

  for (const [name, value] of Object.entries(endpoint.QUERY)) url.searchParams.set(name, value);

  return url;
}

function factsOf(...facts: readonly (string | undefined)[]): { facts?: readonly string[] } {
  const said = facts.flatMap((fact) => {
    const words = plainWords(fact, LINK_PREVIEW_BOUNDS.MAX_FACT_CHARS);

    return words === undefined ? [] : [words];
  });

  return said.length === 0 ? {} : { facts: said.slice(0, LINK_PREVIEW_BOUNDS.MAX_FACTS) };
}

function titled(words: string | undefined): { title?: string } {
  const title = plainWords(words, LINK_PREVIEW_BOUNDS.MAX_TITLE_CHARS);

  return title === undefined ? {} : { title };
}

function xPreview(href: string, json: string): LinkPreview | undefined {
  const read = Option.getOrUndefined(decodeXEmbed(json));

  if (read === undefined) return undefined;
  const post = embeddedPostOf(read.html);
  const handle = X_HANDLE.exec(read.author_url)?.[1];

  if (post.text === undefined) return undefined;

  return {
    url: href,
    ...titled(read.author_name),
    description: post.text,
    ...factsOf(handle === undefined ? undefined : `@${handle}`),
    ...(post.at === undefined ? undefined : { at: post.at }),
  };
}

const youtubePreview = Effect.fnUntraced(function* (
  href: string,
  json: string,
  connect: HopTransport,
): Effect.fn.Return<LinkPreview | undefined> {
  const read = Option.getOrUndefined(decodeYoutubeEmbed(json));

  if (read === undefined) return undefined;

  const image = yield* pictureAt(
    read.thumbnail_url === undefined ? [] : [read.thumbnail_url],
    LINK_PREVIEW_BOUNDS.MAX_IMAGE_BYTES,
    connect,
  );

  return {
    url: href,
    ...titled(read.title),
    ...factsOf(read.author_name),
    ...(image === undefined ? undefined : { image }),
  };
});

export const readEmbedPreview = /* @__PURE__ */ Effect.fn("web/embedPreview")(function* (
  href: string,
  site: EmbedSite,
  connect: HopTransport,
): Effect.fn.Return<LinkPreviewAnswer> {
  const page = yield* Effect.timeoutOption(
    reached(embedAddress(site, href), ACCEPT.EMBED, EMBED_MAX_BYTES, connect),
    LINK_PREVIEW_READ.PAGE_DEADLINE,
  );

  if (Option.isNone(page) || page.value.outcome !== READ_OUTCOME.ANSWERED) {
    return { refused: LINK_PREVIEW_REFUSAL.UNREAD };
  }

  const { status, headers, bytes, cut } = page.value.answer;

  if (status < 200 || status >= 300 || cut) return { refused: LINK_PREVIEW_REFUSAL.UNREAD };
  const json = decoded(bytes, headers["content-type"]);

  const preview =
    site === EMBED_SITE.X ? xPreview(href, json) : yield* youtubePreview(href, json, connect);

  return preview === undefined ? { refused: LINK_PREVIEW_REFUSAL.UNREAD } : { preview };
});
