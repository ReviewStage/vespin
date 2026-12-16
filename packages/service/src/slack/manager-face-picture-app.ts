import { type ManagerFace, managerFacePickSchema } from "@repo/features/manager-face";
import { readEither } from "@repo/wire/effect";
import { Duration, Effect, Layer, Option, Result } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { unparsedWire } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedNotFoundRoute,
  hostedRefusing,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";

export const MANAGER_FACE_PICTURE_PATH = "/api/slack/manager-face";

const FACE_QUERY = {
  CHARACTER: "character",
  COLOR: "color",
  EMOJI: "emoji",
  GLYPH: "glyph",
  VERSION: "v",
} as const;

const MANAGER_FACE_PICTURE_VERSION = "3";

const TWEMOJI_SVG_BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/";

const TWEMOJI_TIMEOUT = Duration.seconds(3);

const TWEMOJI_MAX_CHARS = 256 * 1024;

const VARIATION_SELECTOR = 0xfe0f;

const ZERO_WIDTH_JOINER = 0x200d;

const HTTP_METHOD_GET = "GET";

const PNG_TYPE = "image/png";

const LASTING_CACHE = "public, max-age=31536000, s-maxage=31536000, immutable";

const PASSING_CACHE = "public, max-age=300, s-maxage=300";

const PICTURE_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
  "cross-origin-resource-policy": "cross-origin",
} as const;

export interface ManagerFacePictureSeams {
  readonly draw: (face: ManagerFace, emojiSvg?: string) => string;
  readonly rasterize: (svg: string) => Uint8Array;
}

export function managerFacePictureUrl(origin: string, face: ManagerFace): string {
  const url = new URL(MANAGER_FACE_PICTURE_PATH, origin);

  url.searchParams.set(FACE_QUERY.CHARACTER, face.character);
  url.searchParams.set(FACE_QUERY.COLOR, face.color);

  if (face.emoji !== undefined) url.searchParams.set(FACE_QUERY.EMOJI, face.emoji);

  if (face.glyph !== undefined) url.searchParams.set(FACE_QUERY.GLYPH, face.glyph);

  url.searchParams.set(FACE_QUERY.VERSION, MANAGER_FACE_PICTURE_VERSION);

  return url.toString();
}

function faceOfQuery(query: URLSearchParams): Option.Option<ManagerFace> {
  const parts = [FACE_QUERY.CHARACTER, FACE_QUERY.COLOR, FACE_QUERY.EMOJI, FACE_QUERY.GLYPH];

  if (parts.some((part) => query.getAll(part).length > 1)) return Option.none();
  const asked: Record<string, string> = {};

  for (const part of parts) {
    const value = query.get(part);

    if (value !== null) asked[part] = value;
  }

  const face = readEither(managerFacePickSchema)(unparsedWire(asked));

  return Result.isSuccess(face) ? Option.some(face.success) : Option.none();
}

function twemojiName(emoji: string): string {
  const points = Array.from(emoji, (character) => character.codePointAt(0) ?? 0);
  const joined = points.includes(ZERO_WIDTH_JOINER);
  const kept = joined ? points : points.filter((point) => point !== VARIATION_SELECTOR);

  return kept.map((point) => point.toString(16)).join("-");
}

async function fetchedText(address: string, signal: AbortSignal): Promise<string | undefined> {
  const answer = await fetch(address, { signal });

  return answer.ok ? await answer.text() : undefined;
}

const twemojiSvg = Effect.fn("web/twemojiSvg")(function* (emoji: string) {
  const address = `${TWEMOJI_SVG_BASE}${twemojiName(emoji)}.svg`;

  const svg = yield* Effect.tryPromise((signal) => fetchedText(address, signal)).pipe(
    Effect.timeout(TWEMOJI_TIMEOUT),
    Effect.option,
  );

  return Option.filter(
    Option.flatMap(svg, Option.fromNullishOr),
    (text) => text.length <= TWEMOJI_MAX_CHARS,
  );
});

const pictureEndpoint = Effect.fn("web/managerFacePicture")(function* (
  seams: ManagerFacePictureSeams,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  HostedRefusal,
  HttpServerRequest.HttpServerRequest
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD_GET) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const face = faceOfQuery(new URL(request.url).searchParams);

  if (Option.isNone(face)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  const emojiSvg =
    face.value.emoji === undefined ? Option.none<string>() : yield* twemojiSvg(face.value.emoji);

  const drawnWhole = face.value.emoji === undefined || Option.isSome(emojiSvg);
  const svg = seams.draw(face.value, Option.getOrUndefined(emojiSvg));
  const png = yield* Effect.orDie(Effect.try(() => seams.rasterize(svg)));

  return HttpServerResponse.uint8Array(png, {
    status: HOSTED_HTTP_STATUS.OK,
    contentType: PNG_TYPE,
    headers: { ...PICTURE_HEADERS, "cache-control": drawnWhole ? LASTING_CACHE : PASSING_CACHE },
  });
});

export function managerFacePictureApp(seams: ManagerFacePictureSeams): WebRoutes<never> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, MANAGER_FACE_PICTURE_PATH, hostedRefusing(pictureEndpoint(seams))),
    hostedNotFoundRoute,
  );
}
