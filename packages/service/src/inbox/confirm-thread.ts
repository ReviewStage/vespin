import { randomUUID } from "node:crypto";
import type { Agent } from "@repo/database/models/agent-store";
import type { StoreWriter } from "@repo/database/models/writer";
import type { ApprovalStatus } from "@repo/features/agent-approval-wire";
import { INBOX_REPLY, openAskOf } from "@repo/features/inbox-wire";
import { Effect, Option } from "effect";
import {
  confirmLabelOfStatus,
  confirmThreadKey,
} from "../integrations/connection-confirm-inbox.js";
import { agentInboxItemOfKey } from "./inbox-store.js";
import { answeredAsMember } from "./member-answer.js";

export function lapsedConfirmAnswered(
  writer: Effect.Effect<StoreWriter>,
  userId: string,
  agent: Pick<Agent, "id" | "userId">,
  approvalId: string,
  status: ApprovalStatus,
) {
  const label = confirmLabelOfStatus(status);

  if (label === undefined) return Effect.void;

  return Effect.gen(function* () {
    const item = yield* agentInboxItemOfKey(
      { userId: agent.userId, agentId: agent.id },
      confirmThreadKey(approvalId),
    );

    if (Option.isNone(item)) return;
    const asking = openAskOf(item.value.thread ?? []);

    if (asking === undefined) return;

    yield* answeredAsMember(writer, userId, item.value.id, {
      text: "",
      clientKey: randomUUID(),
      attachments: [],
      answers: { ask: asking.message.id, reply: INBOX_REPLY.CHOSE, choices: [label] },
    });
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning("a confirmation's Inbox thread was not answered", {
        failure: "_tag" in failure ? failure._tag : failure.error,
      }),
    ),
  );
}
