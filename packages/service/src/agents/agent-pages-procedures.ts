import { readPageVersion } from "@repo/database/models/task-pages";
import { agentPageOwner } from "@repo/features/page-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { agentPagesServed } from "../live/reads/pages.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { pageFrameAnswer, pageVersionOf } from "../pages/page-frame.js";

export interface AgentPagesProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentPagesProcedures(seams: AgentPagesProcedureSeams) {
  const member = hosted.agentPages.use(accountMiddleware(seams.resolveUserId));

  return {
    list: member.list.effect(function* ({ input, context }) {
      const asked = { userId: context.userId, input: yield* pathUuid(input.id) };

      return { pages: yield* hostedStoreOrUnavailable(agentPagesServed.read(asked)) };
    }),
    version: member.version.effect(function* ({ input, context }) {
      const owner = agentPageOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      const page = yield* hostedStoreOrUnavailable(
        readPageVersion(context.db, owner, pageId, version),
      );

      if (Option.isNone(page)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { page: page.value };
    }),
    frame: member.frame.effect(function* ({ input, context }) {
      const owner = agentPageOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      return yield* pageFrameAnswer(context.request, context.db, owner, pageId, version);
    }),
  };
}
