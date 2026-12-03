/**
 * agent-pages-procedures.ts -- the pages a Manager showed in its chat, as the hosted oRPC router answers them under the agent.
 *
 * `GET /api/agents/{id}/pages` is the Manager's pages, each by its newest
 * version, `/api/agents/{id}/pages/{page}/versions/{version}` one version's
 * HTML, answered inside JSON so no page is ever a document of this origin
 * (`@repo/database/models/task-pages`), and `…/versions/{version}/frame` a
 * browser's frame of it, sent on to the sandbox's own site
 * (`../pages/page-frame.ts`). Each reads as a task's pages read under the
 * task (`../tasks/task-files-procedures.ts`), gated on the Manager's rule of
 * who may read it, its chat's: a Manager the account does not reach, or an
 * agent that is no Manager, as a released desktop still names one for an
 * agent page tab a restored window holds, lists no pages and answers a
 * version as not found, exactly as one that names nothing, and an id that is
 * no UUID names none.
 */

import { listPages, readPageVersion } from "@repo/database/models/task-pages";
import { PAGE_OWNER, type PageOwner, pageVersionNumberSchema } from "@repo/features/page-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Option, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { pageFrameAnswer } from "../pages/page-frame.js";

export interface AgentPagesProcedureSeams {
  resolveUserId: UserIdResolver;
}

function pageVersionOf(version: string): Effect.Effect<number, HostedRefusal> {
  const read = readEither(pageVersionNumberSchema)(unparsedWire(Number(version)));

  return Result.isFailure(read)
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed(read.success);
}

/** The Manager a path names, as what its pages stand on. */
function managerOwner(managerId: string): PageOwner {
  return { kind: PAGE_OWNER.MANAGER, managerId };
}

export function agentPagesProcedures(seams: AgentPagesProcedureSeams) {
  const member = hosted.agentPages.use(accountMiddleware(seams.resolveUserId));

  return {
    list: member.list.effect(function* ({ input, context }) {
      const owner = managerOwner(yield* pathUuid(input.id));

      return { pages: yield* hostedStoreOrUnavailable(listPages(context.userId, owner)) };
    }),
    version: member.version.effect(function* ({ input, context }) {
      const owner = managerOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      const page = yield* hostedStoreOrUnavailable(
        readPageVersion(context.userId, owner, pageId, version),
      );

      if (Option.isNone(page)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { page: page.value };
    }),
    frame: member.frame.effect(function* ({ input, context }) {
      const owner = managerOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      return yield* pageFrameAnswer(context.request, context.userId, owner, pageId, version);
    }),
  };
}
