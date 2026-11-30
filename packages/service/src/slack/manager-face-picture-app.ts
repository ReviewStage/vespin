/**
 * manager-face-picture-app.ts -- a Manager's face as a PNG anyone may fetch: the picture Slack shows beside a Manager's post.
 *
 * `GET /api/slack/manager-face` answers the face its query names, its
 * character, its color, and the emoji or Lucide glyph it wears if any, as
 * the agent's row keeps them (`@repo/features/manager-face`), drawn as the
 * window draws it at rest. The query names a face and nothing else: no
 * agent, workspace, or name, so the address says nothing of whose face it
 * is, and every Manager wearing one face shares one picture. That is why it
 * asks no bearer: Slack fetches it through its own image proxy, which holds
 * none. A face it cannot read is not found.
 *
 * An emoji is drawn from Twemoji's SVG of it, fetched from jsDelivr at a
 * pinned release, since a picture drawn off a screen has no emoji font; the
 * address carries only the emoji's code points. Where it cannot be fetched
 * the face is drawn as its character, which every face keeps, and answered
 * for a few minutes alone, so a later fetch draws the emoji. Otherwise a
 * picture never changes for its address, so it is cached a year by Slack and
 * the CDN alike; a change to how a face is drawn moves
 * `MANAGER_FACE_PICTURE_VERSION`, which every address names.
 *
 * The drawing and the rasterizing are the route's seams
 * (`@repo/ui/manager-face-picture` and resvg), so this module holds what
 * the picture's address means and nothing of how it is drawn.
 */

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

/** The path the picture answers on. */
export const MANAGER_FACE_PICTURE_PATH = "/api/slack/manager-face";

/** The query a face is named under, one key to each of its parts, and the drawing's version. */
const FACE_QUERY = {
  CHARACTER: "character",
  COLOR: "color",
  EMOJI: "emoji",
  GLYPH: "glyph",
  VERSION: "v",
} as const;

/** How the picture is drawn, which every address names so a change to it reaches Slack past its cache. */
const MANAGER_FACE_PICTURE_VERSION = "2";

/** Twemoji's SVGs at the release drawn from; one emoji's file is its code points in hex. */
const TWEMOJI_SVG_BASE = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/";

/** How long an emoji's SVG is waited on before the face is drawn as its character. */
const TWEMOJI_TIMEOUT = Duration.seconds(3);

/** The most an emoji's SVG may be; Twemoji's largest is a few kilobytes. */
const TWEMOJI_MAX_CHARS = 256 * 1024;

/** The variation selector Twemoji leaves out of a file's name, but in a sequence joined by a zero-width joiner. */
const VARIATION_SELECTOR = 0xfe0f;

const ZERO_WIDTH_JOINER = 0x200d;

const HTTP_METHOD_GET = "GET";

const PNG_TYPE = "image/png";

/** A picture that will never change for its address, cached by Slack, the CDN, and any reader for a year. */
const LASTING_CACHE = "public, max-age=31536000, s-maxage=31536000, immutable";

/** A face drawn without the emoji it wears, cached a few minutes, so a later fetch draws the emoji. */
const PASSING_CACHE = "public, max-age=300, s-maxage=300";

/** The picture's headers but its cache: read as an image alone, and fetched from any origin. */
const PICTURE_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
  "cross-origin-resource-policy": "cross-origin",
} as const;

/** What the route draws with: the face as an SVG, its emoji drawn from the SVG handed in, and an SVG as a PNG's bytes. */
export interface ManagerFacePictureSeams {
  readonly draw: (face: ManagerFace, emojiSvg?: string) => string;
  readonly rasterize: (svg: string) => Uint8Array;
}

/** The address of a face's picture on the deployment at `origin`. */
export function managerFacePictureUrl(origin: string, face: ManagerFace): string {
  const url = new URL(MANAGER_FACE_PICTURE_PATH, origin);

  url.searchParams.set(FACE_QUERY.CHARACTER, face.character);
  url.searchParams.set(FACE_QUERY.COLOR, face.color);

  if (face.emoji !== undefined) url.searchParams.set(FACE_QUERY.EMOJI, face.emoji);

  if (face.glyph !== undefined) url.searchParams.set(FACE_QUERY.GLYPH, face.glyph);

  url.searchParams.set(FACE_QUERY.VERSION, MANAGER_FACE_PICTURE_VERSION);

  return url.toString();
}

/** The face a query names, each part at most once, or nothing where it names none a Manager may wear. */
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

/** Twemoji's file name for an emoji: its code points in lowercase hex, the variation selector left out but in a joined sequence. */
function twemojiName(emoji: string): string {
  const points = Array.from(emoji, (character) => character.codePointAt(0) ?? 0);
  const joined = points.includes(ZERO_WIDTH_JOINER);
  const kept = joined ? points : points.filter((point) => point !== VARIATION_SELECTOR);

  return kept.map((point) => point.toString(16)).join("-");
}

/** An SVG's text as its address answers it, or nothing where it answers no success. */
async function fetchedText(address: string, signal: AbortSignal): Promise<string | undefined> {
  const answer = await fetch(address, { signal });

  return answer.ok ? await answer.text() : undefined;
}

/** Twemoji's SVG of an emoji, or nothing where it cannot be fetched, its body read in, in time. */
const twemojiSvg = Effect.fn("web/twemojiSvg")(function* (emoji: string) {
  const address = `${TWEMOJI_SVG_BASE}${twemojiName(emoji)}.svg`;

  // Note that the one timeout holds the body's read as well, which a slow answer would otherwise hold past it.
  const svg = yield* Effect.tryPromise((signal) => fetchedText(address, signal)).pipe(
    Effect.timeout(TWEMOJI_TIMEOUT),
    Effect.option,
  );

  return Option.filter(
    Option.flatMap(svg, Option.fromNullishOr),
    (text) => text.length <= TWEMOJI_MAX_CHARS,
  );
});

/** GET: the face its query names, as a PNG; any other method refused, and a face not read not found. */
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

  // Note that a face drawn without the emoji it wears is cached briefly, so the emoji is drawn once it can be fetched.
  const drawnWhole = face.value.emoji === undefined || Option.isSome(emojiSvg);
  const svg = seams.draw(face.value, Option.getOrUndefined(emojiSvg));
  const png = yield* Effect.orDie(Effect.try(() => seams.rasterize(svg)));

  return HttpServerResponse.uint8Array(png, {
    status: HOSTED_HTTP_STATUS.OK,
    contentType: PNG_TYPE,
    headers: { ...PICTURE_HEADERS, "cache-control": drawnWhole ? LASTING_CACHE : PASSING_CACHE },
  });
});

/** The group: a face's picture, and the hosted vocabulary's own refusal for any other path. */
export function managerFacePictureApp(seams: ManagerFacePictureSeams): WebRoutes<never> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, MANAGER_FACE_PICTURE_PATH, hostedRefusing(pictureEndpoint(seams))),
    hostedNotFoundRoute,
  );
}
