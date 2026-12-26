import { readPageVersion } from "@repo/database/models/task-pages";
import { hostedOperations } from "@repo/features/contract";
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
import { handle } from "../orpc/handle.js";
import { pageFrameAnswer, pageVersionOf } from "../pages/page-frame.js";

export interface AgentPagesProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function agentPagesProcedures(seams: AgentPagesProcedureSeams) {
  const resource = hosted.agentPages.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    list: handle(hostedOperations["agentPages.list"], function* ({ input, userId }) {
      const asked = { userId, input: yield* pathUuid(input.id) };

      return { pages: yield* hostedStoreOrUnavailable(agentPagesServed.read(asked)) };
    }),
    version: handle(hostedOperations["agentPages.version"], function* ({ input, db }) {
      const owner = agentPageOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      const page = yield* hostedStoreOrUnavailable(readPageVersion(db, owner, pageId, version));

      if (Option.isNone(page)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { page: page.value };
    }),
    frame: handle(hostedOperations["agentPages.frame"], function* ({ input, db, request }) {
      const owner = agentPageOwner(yield* pathUuid(input.id));
      const pageId = yield* pathUuid(input.page);
      const version = yield* pageVersionOf(input.version);

      return yield* pageFrameAnswer(request, db, owner, pageId, version);
    }),
  });
}
