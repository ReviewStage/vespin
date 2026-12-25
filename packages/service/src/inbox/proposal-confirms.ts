import { memberDb } from "@repo/database/core/scoped-db";
import { readAgentByKey } from "@repo/database/models/agent-store";
import { devicesSeenSince } from "@repo/database/models/device-store";
import { AGENT_MACHINE, type AgentRunsOnRequest } from "@repo/features/agent-wire";
import { AUTOMATION_TRIGGER } from "@repo/features/automation-wire";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import {
  PROPOSAL_SETUP_KEY,
  type ProposalSetupKey,
  SETUP_PROPOSAL_KIND,
  setupProposalOf,
} from "@repo/features/setup-proposal-wire";
import { Effect, Option, Schema } from "effect";
import { startManager } from "../agents/coder-host/manager-start.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { createAutomationAs } from "../automations/automation-writes.js";
import { wireUuidSchema } from "../core.js";
import { SERVER_AUTOMATION_SOURCE } from "../events/server-events.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import { readOpenAsk, readOpenSetupAsks } from "./inbox-store.js";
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
        null,
      ),
      ({ automation }) =>
        automation.name === request.name ? Effect.void : Effect.fail(HOSTED_REFUSAL.ID_TAKEN),
    );
  });
};

const ownsRunsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  runsOn: AgentRunsOnRequest | null,
) {
  if (runsOn === null || runsOn.machine !== AGENT_MACHINE.DEVICE) return true;
  const devices = yield* hostedStoreOrUnavailable(devicesSeenSince(userId, new Date(0)));

  return devices.some((device) => device.id === runsOn.deviceId);
});

const ownRunsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  runsOn: AgentRunsOnRequest | null,
) {
  if (!(yield* ownsRunsOn(userId, runsOn))) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }
});

const openProposalOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string | undefined,
  key: ProposalSetupKey,
  subject: string,
) {
  const open = yield* hostedStoreOrUnavailable(
    readOpenSetupAsks(userId, key, workspaceId ?? null, null, subject),
  );

  const [only] = open;

  if (only === undefined || open.length > 1) return undefined;

  const read = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(readOpenAsk(yield* memberDb(userId), only.itemId)),
  );

  const ask = read?.id === only.askId ? read.ask : undefined;

  return ask?.type === INBOX_ASK.SETUP && ask.subject === subject
    ? setupProposalOf(ask)
    : undefined;
});

export const proposedPrivateTo = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  subject: string,
  idempotencyKey: string,
) {
  const proposal = yield* openProposalOf(userId, workspaceId, PROPOSAL_SETUP_KEY.MANAGER, subject);

  if (proposal?.kind === SETUP_PROPOSAL_KIND.MANAGER) return proposal.request.privateTo;
  const made = yield* hostedStoreOrUnavailable(readAgentByKey(userId, idempotencyKey));

  return Option.isSome(made) ? undefined : yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
});

export const proposedRunsOn = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string | undefined,
  subject: string,
) {
  const proposal = yield* openProposalOf(
    userId,
    workspaceId,
    PROPOSAL_SETUP_KEY.AUTOMATION,
    subject,
  );

  const runsOn = proposal?.kind === SETUP_PROPOSAL_KIND.AUTOMATION ? proposal.runsOn : null;

  return (yield* ownsRunsOn(userId, runsOn)) ? runsOn : null;
});

export const PROPOSAL_CONFIRMS: ReadonlyMap<string, SetupConfirm> = new Map([
  [PROPOSAL_SETUP_KEY.AUTOMATION, proposalConfirmed],
  [PROPOSAL_SETUP_KEY.MANAGER, proposalConfirmed],
]);
