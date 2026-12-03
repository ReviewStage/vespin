import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { Effect } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";

export const admitWorkspaceMember = /* @__PURE__ */ Effect.fnUntraced(function* ({
  userId,
  workspaceId,
}: {
  readonly userId: string;
  readonly workspaceId: string;
}) {
  const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId));

  if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
});
