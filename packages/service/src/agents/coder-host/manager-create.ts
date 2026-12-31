import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { deviceReachedBy } from "@repo/database/models/device-store";
import { isWorkspaceMember, readAccountNames } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentRunsOnRequest,
  managerInstructionsSchema,
  managerPersonalNameSchema,
} from "@repo/features/agent-wire";
import { managerFacePickSchema } from "@repo/features/manager-face";
import { managerPrivateToWords } from "@repo/features/manager-members-view";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import { MANAGER_BOUNDS, managerCreateRequestSchema } from "@repo/features/manager-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { SETUP_PROPOSAL_KIND } from "@repo/features/setup-proposal-wire";
import { isRecord, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { API_KEY_LOOKUP } from "../../accounts/own-api-key.js";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../../core.js";
import { ModelChoiceRefused } from "../../providers/model-catalog.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentCall,
  type AgentToolServices,
  agentToolRejected,
  callerAgent,
  callerUserId,
  callerWorkspace,
  callerWorkspaceId,
  FROM_MESSAGE_INPUT,
  modelChoiceRefusalWords,
  orStoreRefusal,
  runsOnOfStart,
  START_RUNS_ON,
  startRefusalWords,
} from "../agent-tools.js";
import { viewerOf } from "../answer-reach.js";
import { calledId } from "../called-id.js";
import { PROPOSE_INPUT, proposalAddresseeOf, proposalCardPosted } from "../proposal-cards.js";
import { assigneeIdOf, memberLinkWrittenSchema } from "../task-assignee.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { causeOfCall } from "./from-message.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { REUSE_FIRST_WORDS } from "./manager-match.js";
import { startManager } from "./manager-start.js";
import { acceptedAgentChoice } from "./start.js";

export const CREATE_MANAGER_REFUSAL = {
  UNREADABLE:
    "Not made: pass a name or a template, and optionally a personalName, a face, " +
    "instructions, a model with its effort, runsOn, and sharedWith; nothing else is read.",
  NOT_MANAGER: "Not made: only a Manager makes another Manager.",
  MESSAGE_GONE: `Not made: ${AGENT_TOOL.CREATE_MANAGER} takes no message. Make the Manager without it, with what it should own as its instructions, then hand it the work with ${AGENT_TOOL.MESSAGE_AGENT}.`,
  NOT_IN_WORKSPACE:
    "Not made: sharedWith names someone who is not a member of the workspace; " +
    `${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} names its members.`,
  SHARED_CALLER:
    "Not made: the whole workspace reads your chat, so you make no Manager with limited access. " +
    "The member can make it in New Manager or ask their Chief of Staff.",
  NOT_OWN_DEVICE:
    "Not made: runsOn names no device of the member's own, and a manager runs on its owner's " +
    `machines or in the cloud. ${AGENT_TOOL.LIST_MACHINES} lists them.`,
  NO_DEFAULT: `Not made: the member's default model is not offered to them; name a model and effort ${AGENT_TOOL.LIST_MODELS} lists.`,
} as const;

function templateWords(template: ManagerTemplate): string {
  return `${template} (${MANAGER_TEMPLATE_DRAFT[template].name})`;
}

const CREATE_MANAGER_INPUT = Schema.Struct({
  name: Schema.optionalKey(
    describeWire(
      managerCreateRequestSchema.fields.name,
      "The new Manager's name, its title from the start; left out, the template's.",
    ),
  ),
  personalName: Schema.optionalKey(
    describeWire(
      managerPersonalNameSchema,
      "A personal name for it, such as Ada, beside its name, which says its role; left out, null, or empty, it has none.",
    ),
  ),
  template: Schema.optionalKey(
    describeWire(
      Schema.Literals(MANAGER_TEMPLATES),
      `A starter template to make it from, which fills in its name, face, and instructions: ${MANAGER_TEMPLATES.map(templateWords).join(", ")}. Each of those you pass overrides the template's.`,
    ),
  ),
  face: Schema.optionalKey(
    describeWire(
      managerFacePickSchema,
      "The face it wears: a color, and one Lucide icon, by its kebab-case name, or one emoji, drawn in place of its character; left out, the template's, or an emoji is picked.",
    ),
  ),
  instructions: Schema.optionalKey(
    describeWire(
      managerInstructionsSchema,
      "Its standing instructions, carried on its every turn: what it owns and how it works; left out, the template's, or none. An empty string makes it with none, the template's included.",
    ),
  ),
  model: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.model,
      `The model it runs on, by its catalog id, as ${AGENT_TOOL.LIST_MODELS} lists it; left out with effort, the default of the member who started you.`,
    ),
  ),
  effort: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.effort,
      "The reasoning effort, as the model lists it; given with the model or not at all.",
    ),
  ),
  runsOn: Schema.optionalKey(
    describeWire(
      START_RUNS_ON,
      "Where it runs: vercel is the cloud, and device one of the member's own machines, by its " +
        `name or id, which must be online. ${AGENT_TOOL.LIST_MACHINES} lists them. Left out, the cloud.`,
    ),
  ),
  sharedWith: Schema.optionalKey(
    describeWire(
      Schema.Array(memberLinkWrittenSchema).check(Schema.isMaxLength(MANAGER_BOUNDS.MAX_MEMBERS)),
      "Limits its access: the workspace members who can open it beside the member who started you, " +
        `each by their mention link or userId as ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers it; ` +
        "empty for that member alone. Left out, everyone in the workspace can open it.",
    ),
  ),
  fromMessage: FROM_MESSAGE_INPUT,
  propose: PROPOSE_INPUT,
});

const readCreate = Schema.decodeUnknownResult(CREATE_MANAGER_INPUT);

export function withSharedWithNamed(input: WireRecord): WireRecord {
  if (!("privateTo" in input) || "sharedWith" in input) return input;
  const { privateTo: sharedWith, ...rest } = input;

  return { ...rest, sharedWith };
}

export const CREATE_MANAGER_TOOL = {
  name: AGENT_TOOL.CREATE_MANAGER,
  description:
    "Make a new Manager in your workspace, owned by the member who started you, only when a member asks you for one. " +
    "A Manager such as the Chief of Staff may make one from a starter template, as when it suggests a team; the template fills in what you leave out. " +
    "Pass sharedWith for a Manager with limited access, which only a member's Chief of Staff makes. " +
    "To suggest one they didn't ask for, pass propose: true, which sends them a card to approve it or edit it first. " +
    "It introduces itself to the member when made; to hand it work, message it with message_agent after. " +
    `${REUSE_FIRST_WORDS} ` +
    "It answers the new Manager's id and mention link.",
  inputSchema: CREATE_MANAGER_INPUT,
} as const;

const acceptedAgentChoiceOf = (
  userId: string,
  workspaceId: string,
  named: ModelChoice | undefined,
) =>
  acceptedAgentChoice(userId, workspaceId, named, true, API_KEY_LOOKUP.ACCOUNT_ONLY).pipe(
    Effect.map((choice) => Result.succeed(choice)),
    Effect.catch((refusal) =>
      Effect.succeed(
        Result.fail(
          !(refusal instanceof ModelChoiceRefused)
            ? startRefusalWords(refusal)
            : named === undefined
              ? CREATE_MANAGER_REFUSAL.NO_DEFAULT
              : modelChoiceRefusalWords(named, refusal, "Not made"),
        ),
      ),
    ),
  );

function filledFromTemplate(asked: typeof CREATE_MANAGER_INPUT.Type) {
  const draft = asked.template === undefined ? undefined : MANAGER_TEMPLATE_DRAFT[asked.template];
  const name = asked.name ?? draft?.name;
  const face = asked.face ?? draft?.face;
  const instructions = asked.instructions ?? draft?.instructions;

  if (name === undefined) return undefined;

  return {
    ...asked,
    name,
    ...(face === undefined ? undefined : { face }),
    ...(instructions === undefined ? undefined : { instructions }),
  };
}

type ManagerMade = NonNullable<ReturnType<typeof filledFromTemplate>>;

function managerAskedOf(
  call: AgentCall,
  input: UnparsedWireValue,
): Result.Result<ManagerMade, WireRecord> {
  if (isRecord(input) && "message" in input) {
    return Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.MESSAGE_GONE));
  }

  const asked = readCreate(input);

  if (
    Result.isFailure(asked) ||
    (asked.success.model === undefined) !== (asked.success.effort === undefined)
  ) {
    return Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.UNREADABLE));
  }

  const made = filledFromTemplate(asked.success);

  if (made === undefined) return Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.UNREADABLE));

  const calling = callerAgent(call.caller);

  if (calling !== undefined && calling.kind !== AGENT_KIND.MANAGER) {
    return Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.NOT_MANAGER));
  }

  return made.sharedWith !== undefined && viewerOf(calling)?.side.seesPrivate === false
    ? Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.SHARED_CALLER))
    : Result.succeed(made);
}

const sharedWithOf = (userId: string, workspaceId: string, made: ManagerMade) =>
  Effect.gen(function* () {
    if (made.sharedWith === undefined) return Result.succeed(undefined);

    const named = new Set(made.sharedWith.map((written) => assigneeIdOf(written) ?? written));

    const others = [...named].filter((memberId) => memberId !== userId);

    for (const memberId of others) {
      if (!(yield* isWorkspaceMember(memberId, workspaceId))) {
        return Result.fail(CREATE_MANAGER_REFUSAL.NOT_IN_WORKSPACE);
      }
    }

    return Result.succeed(others);
  });

const managerRunsOnOf = Effect.fnUntraced(function* (
  userId: string,
  workspaceId: string,
  made: ManagerMade,
): Effect.fn.Return<Result.Result<AgentRunsOnRequest, string>, StoreFailure, DatabaseServices> {
  const named = yield* runsOnOfStart(userId, workspaceId, made.runsOn);

  if (Result.isFailure(named)) return Result.fail(named.failure);
  const runsOn: AgentRunsOnRequest = named.success ?? { machine: AGENT_MACHINE.VERCEL };

  if (runsOn.machine !== AGENT_MACHINE.DEVICE) return Result.succeed(runsOn);
  const device = yield* deviceReachedBy(userId, runsOn.deviceId);

  return Option.isSome(device) && device.value.userId === userId
    ? Result.succeed(runsOn)
    : Result.fail(CREATE_MANAGER_REFUSAL.NOT_OWN_DEVICE);
});

const managerChoiceOf = (userId: string, workspaceId: string, made: ManagerMade) =>
  acceptedAgentChoiceOf(
    userId,
    workspaceId,
    made.model === undefined || made.effort === undefined
      ? undefined
      : { model: made.model, effort: made.effort },
  );

export function runCreateManager(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  const asked = managerAskedOf(call, input);

  if (Result.isFailure(asked)) return Effect.succeed(asked.failure);
  const made = asked.success;
  const calling = callerAgent(call.caller);

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);

      const userId = callerUserId(call.caller);
      const choice = yield* managerChoiceOf(userId, workspace.value, made);

      if (Result.isFailure(choice)) return agentToolRejected(choice.failure);
      const cause = yield* causeOfCall(calling, made.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);

      const sharedWith = yield* sharedWithOf(userId, workspace.value, made);

      if (Result.isFailure(sharedWith)) return agentToolRejected(sharedWith.failure);
      const runsOn = yield* managerRunsOnOf(userId, workspace.value, made);

      if (Result.isFailure(runsOn)) return agentToolRejected(runsOn.failure);

      const started = yield* startManager(
        Effect.succeed(call.agentSessions),
        userId,
        {
          idempotencyKey: call.clientKey,
          workspaceId: workspace.value,
          name: made.name,
          ...(made.personalName === undefined ? undefined : { personalName: made.personalName }),
          runsOn: runsOn.success,
          model: choice.success.model,
          effort: choice.success.effort,
          ...(made.face === undefined ? undefined : { face: made.face }),
          ...(made.instructions === undefined ? undefined : { instructions: made.instructions }),
          ...(sharedWith.success === undefined ? undefined : { privateTo: sharedWith.success }),
        },
        cause.success,
      ).pipe(Effect.result);

      if (Result.isFailure(started)) {
        return agentToolRejected(startRefusalWords(started.failure));
      }

      const { id } = started.success.agent;
      const step = yield* workspaceStepOf(userId, workspace.value);

      const manager = {
        id,
        title: made.name,
        mention: writtenMention({ kind: MENTION_KIND.AGENT, agentId: id }, made.name, step),
      };

      return { status: ACTION_RESULT_STATUS.ACCEPTED, agent: manager };
    }),
  );
}

export function runCreateOrProposeManager(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
) {
  if (!isRecord(input) || input.propose !== true) return runCreateManager(call, input);
  const asked = managerAskedOf(call, input);

  if (Result.isFailure(asked)) return Effect.succeed(asked.failure);
  const made = asked.success;

  return orStoreRefusal(
    Effect.gen(function* () {
      const addressed = yield* proposalAddresseeOf(call, made.fromMessage);

      if (Result.isFailure(addressed)) return agentToolRejected(addressed.failure);
      const { userId } = addressed.success;
      const choice = yield* managerChoiceOf(userId, callerWorkspaceId(call.caller), made);

      if (Result.isFailure(choice)) return agentToolRejected(choice.failure);
      const cause = yield* causeOfCall(callerAgent(call.caller), made.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);
      const asked = yield* sharedWithOf(userId, workspace.value, made);

      if (Result.isFailure(asked)) return agentToolRejected(asked.failure);
      const sharedWith = asked.success;
      const runsOn = yield* managerRunsOnOf(userId, workspace.value, made);

      if (Result.isFailure(runsOn)) return agentToolRejected(runsOn.failure);
      const names = yield* readAccountNames(sharedWith ?? []);
      const { model, effort } = choice.success;

      const request = {
        name: made.name,
        ...(made.personalName === undefined ? undefined : { personalName: made.personalName }),
        runsOn: runsOn.success,
        model,
        effort,
        ...(made.face === undefined ? undefined : { face: made.face }),
        ...(made.instructions === undefined ? undefined : { instructions: made.instructions }),
        ...(sharedWith === undefined ? undefined : { privateTo: sharedWith }),
      };

      return yield* proposalCardPosted(call, addressed.success, sandbox, {
        subject: calledId(callerUserId(call.caller), call.clientKey),
        name: made.name,
        detail:
          sharedWith === undefined
            ? undefined
            : managerPrivateToWords(sharedWith.map((memberId) => names.get(memberId) ?? memberId)),
        proposal: { kind: SETUP_PROPOSAL_KIND.MANAGER, request },
      });
    }),
  );
}
