import { devicesSeenSince } from "@repo/database/models/device-store";
import { AGENT_MACHINE, type AgentRunsOnRequest } from "@repo/features/agent-wire";
import { AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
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
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import type { SetupConfirm } from "./setup-confirm.js";

const isProposalId = Schema.is(wireUuidSchema);

const proposalConfirmed: SetupConfirm = (reach, ask) => {
  const proposal = setupProposalOf(ask);
  const id = ask.subject;

  if (proposal === undefined || id === undefined || !isProposalId(id)) {
    return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  if (proposal.kind === SETUP_PROPOSAL_KIND.MANAGER) {
    const { name } = proposal.request;

    return Effect.succeed(
      startManager(routedSessions<TypedTurn>(reach.userId), reach.userId, {
        ...proposal.request,
        id,
        idempotencyKey: id,
        workspaceId: reach.workspaceId,
      }).pipe(
        Effect.flatMap(({ agent, created }) =>
          created || agent.title === name ? Effect.void : Effect.fail(HOSTED_REFUSAL.ID_TAKEN),
        ),
      ),
    );
  }

  const { request, runsOn } = proposal;

  if (request.trigger.kind === AUTOMATION_TRIGGER.WEBHOOK) {
    return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return Effect.gen(function* () {
    yield* ownRunsOn(reach.userId, runsOn);

    return Effect.flatMap(
      createAutomationAs(
        reach.userId,
        { ...request, id, workspaceId: reach.workspaceId },
        SERVER_AUTOMATION_SOURCE.MEMBER,
        runsOn,
      ),
      ({ automation }) =>
        automation.name === request.name ? Effect.void : Effect.fail(HOSTED_REFUSAL.ID_TAKEN),
    );
  });
};

const ownRunsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  runsOn: AgentRunsOnRequest | null,
) {
  if (runsOn === null || runsOn.machine !== AGENT_MACHINE.DEVICE) return;
  const devices = yield* hostedStoreOrUnavailable(devicesSeenSince(userId, new Date(0)));

  if (!devices.some((device) => device.id === runsOn.deviceId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }
});

export const PROPOSAL_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [PROPOSAL_SETUP_KEY.AUTOMATION, proposalConfirmed],
  [PROPOSAL_SETUP_KEY.MANAGER, proposalConfirmed],
]);
