import { LINK_PREVIEW_SOURCE, linkPreviewRouteOf } from "@repo/features/link-preview-route";
import { LINK_PREVIEW_REFUSAL, type LinkPreviewAnswer } from "@repo/features/link-preview-wire";
import { Cache, Duration, Effect, Exit, Option, Semaphore } from "effect";
import { HOSTED_REFUSAL, type UserIdResolver } from "../http/http-effect.js";
import { createRateBrake } from "../http/rate-brake.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { webPageAddressOf } from "./link-address.js";
import { readConnectionPreview, readThroughOwnConnections } from "./link-connection-read.js";
import { type HopTransport, readEmbedPreview, readLinkPreview } from "./link-preview-read.js";

export interface LinkPreviewsProcedureSeams {
  resolveUserId: UserIdResolver;
  linkReach: HopTransport;
}

const PREVIEWS_KEPT = {
  CAPACITY: 128,
  ANSWERED: Duration.minutes(10),
  UNANSWERED: Duration.minutes(1),
  CONCURRENT_READS: 8,
  CONCURRENT_CONNECTION_READS: 8,
  ASK_DEADLINE: Duration.seconds(9),
} as const;

const UNREAD_ANSWER: LinkPreviewAnswer = { refused: LINK_PREVIEW_REFUSAL.UNREAD };

function withinDeadline<R>(
  read: Effect.Effect<LinkPreviewAnswer, never, R>,
  permits: Semaphore.Semaphore,
): Effect.Effect<LinkPreviewAnswer, never, R> {
  return Effect.map(
    Effect.timeoutOption(permits.withPermits(1)(read), PREVIEWS_KEPT.ASK_DEADLINE),
    Option.getOrElse(() => UNREAD_ANSWER),
  );
}

const ASK_BRAKE = {
  windowMs: Duration.toMillis(Duration.minutes(1)),
  maxRequestsPerWindow: 60,
  maxTrackedUsers: 10_000,
} as const;

type LinkPreviewCache = Cache.Cache<string, LinkPreviewAnswer>;

function previewKept(exit: Exit.Exit<LinkPreviewAnswer>): Duration.Duration {
  return Exit.isSuccess(exit) && "preview" in exit.value
    ? PREVIEWS_KEPT.ANSWERED
    : PREVIEWS_KEPT.UNANSWERED;
}

function publicPreview(address: string, connect: HopTransport): Effect.Effect<LinkPreviewAnswer> {
  const route = linkPreviewRouteOf(address);

  if (route?.source !== LINK_PREVIEW_SOURCE.EMBED) return readLinkPreview(address, connect);

  return Effect.flatMap(readEmbedPreview(address, route.site, connect), (answer) =>
    "preview" in answer ? Effect.succeed(answer) : readLinkPreview(address, connect),
  );
}

function instanceLinkPreviewCache(connect: HopTransport): Effect.Effect<LinkPreviewCache> {
  const reads = Semaphore.makeUnsafe(PREVIEWS_KEPT.CONCURRENT_READS);

  const made = Cache.makeWith(
    (address: string): Effect.Effect<LinkPreviewAnswer> =>
      withinDeadline(publicPreview(address, connect), reads),
    {
      capacity: PREVIEWS_KEPT.CAPACITY,
      timeToLive: previewKept,
    },
  );

  let kept: LinkPreviewCache | undefined;

  return Effect.suspend(() =>
    kept === undefined ? Effect.map(made, (cache) => (kept ??= cache)) : Effect.succeed(kept),
  );
}

export function linkPreviewsProcedures(seams: LinkPreviewsProcedureSeams) {
  const previews = instanceLinkPreviewCache(seams.linkReach);
  const connectionReads = Semaphore.makeUnsafe(PREVIEWS_KEPT.CONCURRENT_CONNECTION_READS);
  const brake = createRateBrake(ASK_BRAKE);
  const signedIn = hosted.linkPreviews.use(accountMiddleware(seams.resolveUserId));

  return {
    read: signedIn.read.effect(function* ({ input, context }) {
      if (!(yield* brake.check(context.userId))) {
        return yield* Effect.fail(HOSTED_REFUSAL.QUOTA_EXHAUSTED);
      }

      const url = webPageAddressOf(input.url);

      if (url === undefined) return { refused: LINK_PREVIEW_REFUSAL.ADDRESS };
      url.hash = "";
      const route = linkPreviewRouteOf(url.href);

      if (route?.source === LINK_PREVIEW_SOURCE.CONNECTION) {
        const own = yield* withinDeadline(
          readConnectionPreview(context.userId, input.url, route, readThroughOwnConnections),
          connectionReads,
        );

        if ("preview" in own) return own;
      }

      const cache = yield* previews;
      const answer = yield* Cache.get(cache, url.href);

      return "preview" in answer ? { preview: { ...answer.preview, url: input.url } } : answer;
    }),
  };
}
