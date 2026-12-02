import {
  LINK_PREVIEW_BOUNDS,
  LINK_PREVIEW_PICTURE_TYPE,
  LINK_PREVIEW_REFUSAL,
  type LinkPreview,
  type LinkPreviewAnswer,
  type LinkPreviewPicture,
  type LinkPreviewPictureType,
} from "@repo/features/link-preview-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Duration, Effect, Option } from "effect";
import { webPageAddressOf } from "./link-address.js";
import { charsetOf, HEAD_MAX_BYTES, pageHeadOf } from "./link-preview-html.js";

export interface HopRequest {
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

export type HopFailure = (typeof HOP_FAILURE)[keyof typeof HOP_FAILURE];

export type HopTransport = (request: HopRequest) => Effect.Effect<HopAnswer | HopFailure>;

const LINK_PREVIEW_READ = {
  MAX_REDIRECTS: 3,
  PAGE_DEADLINE: Duration.seconds(5),
  PICTURE_DEADLINE: Duration.seconds(3),
  USER_AGENT: `${PRODUCT_NAME} link preview (+https://vespin.dev)`,
} as const;

const ACCEPT = {
  PAGE: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
  PICTURE:
    "image/png,image/jpeg,image/webp,image/gif,image/x-icon,image/vnd.microsoft.icon,image/*;q=0.5",
} as const;

const HTML_TYPES: ReadonlySet<string> = new Set(["text/html", "application/xhtml+xml"]);

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const ASCII = new TextEncoder();

const SIGNATURES: readonly (readonly [LinkPreviewPictureType, (bytes: Uint8Array) => boolean])[] = [
  [LINK_PREVIEW_PICTURE_TYPE.PNG, (bytes) => opensWith(bytes, [0x89, 0x50, 0x4e, 0x47])],
  [LINK_PREVIEW_PICTURE_TYPE.JPEG, (bytes) => opensWith(bytes, [0xff, 0xd8, 0xff])],
  [LINK_PREVIEW_PICTURE_TYPE.GIF, (bytes) => opensWith(bytes, [...ASCII.encode("GIF8")])],
  [
    LINK_PREVIEW_PICTURE_TYPE.WEBP,
    (bytes) =>
      opensWith(bytes, [...ASCII.encode("RIFF")]) &&
      opensWith(bytes.subarray(8), [...ASCII.encode("WEBP")]),
  ],
  [LINK_PREVIEW_PICTURE_TYPE.ICO, (bytes) => opensWith(bytes, [0x00, 0x00, 0x01, 0x00])],
];

function opensWith(bytes: Uint8Array, opening: readonly number[]): boolean {
  return opening.every((byte, at) => bytes[at] === byte);
}

function pictureTypeOf(bytes: Uint8Array): LinkPreviewPictureType | undefined {
  return SIGNATURES.find(([, opens]) => opens(bytes))?.[0];
}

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

function mediaTypeOf(header: string | undefined): string | undefined {
  return header?.split(";")[0]?.trim().toLowerCase();
}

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

function pictureAt(
  address: string | undefined,
  maxBytes: number,
  connect: HopTransport,
): Effect.Effect<LinkPreviewPicture | undefined> {
  const url = address === undefined ? undefined : webPageAddressOf(address);

  if (url === undefined) return Effect.succeed(undefined);

  const read = Effect.map(
    reached(url, ACCEPT.PICTURE, maxBytes, connect),
    (reach): LinkPreviewPicture | undefined => {
      if (reach.outcome !== READ_OUTCOME.ANSWERED || reach.answer.cut) return undefined;
      const { status, bytes } = reach.answer;

      if (status < 200 || status >= 300 || bytes.byteLength === 0) return undefined;
      const type = pictureTypeOf(bytes);

      return type === undefined
        ? undefined
        : { type, base64: Buffer.from(bytes).toString("base64") };
    },
  );

  return Effect.map(Effect.timeoutOption(read, LINK_PREVIEW_READ.PICTURE_DEADLINE), (picture) =>
    Option.getOrUndefined(picture),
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
      pictureAt(head.iconUrl, LINK_PREVIEW_BOUNDS.MAX_ICON_BYTES, connect),
      pictureAt(head.imageUrl, LINK_PREVIEW_BOUNDS.MAX_IMAGE_BYTES, connect),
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
