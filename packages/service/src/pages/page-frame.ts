import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readPageVersion } from "@repo/database/models/task-pages";
import { PAGE_IN_MAC_APP_PATH } from "@repo/features/page-frame";
import { PAGE_FRAME_STATUS, type PageFrameAnswer } from "@repo/features/page-frame-answer";
import { type PageOwner, pageVersionNumberSchema } from "@repo/features/page-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, Effect, Option, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { loadsAFrame, mintPageLink, PageLinks } from "./page-links.js";

export const pageFrameAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  request: Request,
  db: MemberDatabase,
  owner: PageOwner,
  pageId: string,
  version: number,
): Effect.fn.Return<PageFrameAnswer, HostedRefusal, DatabaseServices | PageLinks> {
  if (!loadsAFrame(request)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const page = yield* hostedStoreOrUnavailable(readPageVersion(db, owner, pageId, version));

  if (Option.isNone(page)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { sandbox } = yield* PageLinks;

  const location =
    sandbox === undefined
      ? PAGE_IN_MAC_APP_PATH
      : mintPageLink(
          sandbox,
          { userId: db.userId, owner, pageId, version },
          yield* Clock.currentTimeMillis,
        );

  return { status: PAGE_FRAME_STATUS, headers: { location, "referrer-policy": "no-referrer" } };
});

export function pageVersionOf(version: string): Effect.Effect<number, HostedRefusal> {
  const read = readEither(pageVersionNumberSchema)(unparsedWire(Number(version)));

  return Result.isFailure(read)
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed(read.success);
}
