import { pageVersionNumberSchema } from "@repo/features/page-wire";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";

export interface AgentPagesProcedureSeams {
  resolveUserId: UserIdResolver;
}

function pageVersionOf(version: string): Effect.Effect<number, HostedRefusal> {
  const read = readEither(pageVersionNumberSchema)(unparsedWire(Number(version)));

  return Result.isFailure(read)
    ? Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST)
    : Effect.succeed(read.success);
}

export function agentPagesProcedures(seams: AgentPagesProcedureSeams) {
  const member = hosted.agentPages.use(accountMiddleware(seams.resolveUserId));

  return {
    list: member.list.effect(function* ({ input }) {
      yield* pathUuid(input.id);

      return { pages: [] };
    }),
    version: member.version.effect(function* ({ input }) {
      yield* pathUuid(input.id);
      yield* pathUuid(input.page);
      yield* pageVersionOf(input.version);

      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }),
    frame: member.frame.effect(function* ({ input }) {
      yield* pathUuid(input.id);
      yield* pathUuid(input.page);
      yield* pageVersionOf(input.version);

      return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    }),
  };
}
