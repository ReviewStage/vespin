import {
  PROPOSAL_SETUP_KEY,
  SETUP_PROPOSAL_KIND,
  setupProposalOf,
} from "@repo/features/setup-proposal-wire";
import { Effect, Schema } from "effect";
import { startManager } from "../agents/coder-host/manager-start.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { createAutomationAs } from "../automations/automation-writes.js";
import { wireUuidSchema } from "../core.js";
import { SERVER_AUTOMATION_SOURCE } from "../events/server-events.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import type { SetupConfirm } from "./setup-confirm.js";

const isProposalId = Schema.is(wireUuidSchema);

const proposalConfirmed: SetupConfirm = (reach, ask) => {
  const proposal = setupProposalOf(ask);
  const id = ask.subject;

  if (proposal === undefined || id === undefined || !isProposalId(id)) {
    return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (proposal.kind === SETUP_PROPOSAL_KIND.AUTOMATION) {
    return Effect.succeed(
      Effect.asVoid(
        createAutomationAs(
          reach.userId,
          { ...proposal.request, id, workspaceId: reach.workspaceId },
          SERVER_AUTOMATION_SOURCE.MEMBER,
          proposal.runsOn,
        ),
      ),
    );
  }

  return Effect.succeed(
    Effect.asVoid(
      startManager(routedSessions<TypedTurn>(reach.userId), reach.userId, {
        ...proposal.request,
        id,
        idempotencyKey: id,
        workspaceId: reach.workspaceId,
      }),
    ),
  );
};

export const PROPOSAL_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [PROPOSAL_SETUP_KEY.AUTOMATION, proposalConfirmed],
  [PROPOSAL_SETUP_KEY.MANAGER, proposalConfirmed],
]);
