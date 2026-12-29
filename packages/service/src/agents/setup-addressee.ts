import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readReachedAgent } from "@repo/database/models/agent-store";
import { managesAs } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import type { ManagingRole } from "@repo/settings/settings-anchors";
import { Effect, Option, Result } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import { workspaceMembersRead } from "../accounts/workspace-operations.js";
import { HOSTED_API_ERROR } from "../core.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { requesterOfCall } from "./coder-host/from-message.js";

export interface SetupAddressee {
  readonly userId: string;
  readonly standsIn: boolean;
  readonly fromMessage?: string | undefined;
}

const takesCard = /* @__PURE__ */ Effect.fnUntraced(function* (
  manager: Agent,
  userId: string,
  role: ManagingRole | undefined,
) {
  const db = yield* memberDb(userId);

  const holds = yield* workspaceAs(db, manager.organizationId, role ?? WORKSPACE_ROLE.MEMBER).pipe(
    Effect.as(true),
    Effect.catch((refusal) =>
      refusal.error === HOSTED_API_ERROR.NOT_FOUND ||
      refusal.error === HOSTED_API_ERROR.NOT_PERMITTED
        ? Effect.succeed(false)
        : Effect.fail(refusal),
    ),
  );

  return holds && Option.isSome(yield* hostedStoreOrUnavailable(readReachedAgent(db, manager.id)));
});

const managingMembers = /* @__PURE__ */ Effect.fnUntraced(function* (
  manager: Agent,
  readers: readonly string[],
) {
  for (const reader of readers) {
    if (yield* takesCard(manager, reader, undefined)) {
      const { members } = yield* workspaceMembersRead(
        yield* memberDb(reader),
        manager.organizationId,
      );

      return members.filter(({ role }) => managesAs(role)).map(({ userId }) => userId);
    }
  }

  return [];
});

export const setupAddresseeOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  manager: Agent,
  fromMessage: string | undefined,
  role?: ManagingRole,
) {
  const asked = yield* hostedStoreOrUnavailable(requesterOfCall(manager, fromMessage));

  if (Result.isFailure(asked)) return Result.fail(asked.failure);
  const requester = Option.getOrUndefined(asked.success);
  const near = [...new Set([...(requester === undefined ? [] : [requester]), manager.userId])];

  const addressed = (userId: string): SetupAddressee => ({
    userId,
    standsIn: role !== undefined && requester !== undefined && userId !== requester,
    fromMessage,
  });

  for (const userId of near) {
    if (yield* takesCard(manager, userId, role)) return Result.succeed(addressed(userId));
  }

  if (role === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  for (const userId of yield* managingMembers(manager, near)) {
    if (yield* takesCard(manager, userId, role)) return Result.succeed(addressed(userId));
  }

  return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
});
