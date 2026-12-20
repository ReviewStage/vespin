import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_MACHINE, managerInstructionsSchema } from "@repo/features/agent-wire";
import { managerFacePickSchema } from "@repo/features/manager-face";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import { type ManagerCreateRequest, managerCreateRequestSchema } from "@repo/features/manager-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { SETUP_PROPOSAL_KIND } from "@repo/features/setup-proposal-wire";
import { isRecord, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR, type UnparsedWireValue } from "../../core.js";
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
  startRefusalWords,
} from "../agent-tools.js";
import { calledId } from "../called-id.js";
import { PROPOSE_INPUT, proposalCardPosted } from "../proposal-cards.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { causeOfCall } from "./from-message.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { REUSE_FIRST_WORDS } from "./manager-match.js";
import { startManager } from "./manager-start.js";
import { acceptedAgentChoice } from "./start.js";

const CREATE_MANAGER_REFUSAL = {
  UNREADABLE:
    "Not made: pass a name or a template, and optionally a face, " +
    "instructions, and a model with its effort; nothing else is read.",
  NOT_MANAGER: "Not made: only a Manager makes another Manager.",
  MESSAGE_GONE: `Not made: ${AGENT_TOOL.CREATE_MANAGER} takes no message. Make the Manager without it, with what it should own as its instructions, then hand it the work with ${AGENT_TOOL.MESSAGE_AGENT}.`,
  NOT_IN_WORKSPACE:
    "Not made: privateTo names someone who is not a member of the workspace; " +
    `${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} names its members.`,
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
  template: Schema.optionalKey(
    describeWire(
      Schema.Literals(MANAGER_TEMPLATES),
      `A starter template to make it from, which fills in its name, face, and instructions: ${MANAGER_TEMPLATES.map(templateWords).join(", ")}. Each of those you pass overrides the template's.`,
    ),
  ),
  face: Schema.optionalKey(
    describeWire(
      managerFacePickSchema,
      "The face it wears: a character and a color, and one emoji or one Lucide icon, by its kebab-case name, in the character's place if you like; left out, one is picked.",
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
  fromMessage: FROM_MESSAGE_INPUT,
  propose: PROPOSE_INPUT,
});

const readCreate = Schema.decodeUnknownResult(CREATE_MANAGER_INPUT);

export const CREATE_MANAGER_TOOL = {
  name: AGENT_TOOL.CREATE_MANAGER,
  description:
    "Make a new Manager in your workspace, owned by the member who started you, only when a member asks you for one. " +
    "A Manager such as the Chief of Staff may make one from a starter template, as when it suggests a team; the template fills in what you leave out. " +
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
  acceptedAgentChoice(userId, workspaceId, named, true).pipe(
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

  return calling !== undefined && calling.kind !== AGENT_KIND.MANAGER
    ? Result.fail(agentToolRejected(CREATE_MANAGER_REFUSAL.NOT_MANAGER))
    : Result.succeed(made);
}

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
  privateTo?: ManagerCreateRequest["privateTo"],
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
      const choice = yield* managerChoiceOf(userId, callerWorkspaceId(call.caller), made);

      if (Result.isFailure(choice)) return agentToolRejected(choice.failure);
      const cause = yield* causeOfCall(calling, made.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);

      const started = yield* startManager(
        Effect.succeed(call.agentSessions),
        userId,
        {
          idempotencyKey: call.clientKey,
          workspaceId: workspace.value,
          name: made.name,
          runsOn: { machine: AGENT_MACHINE.VERCEL },
          model: choice.success.model,
          effort: choice.success.effort,
          ...(made.face === undefined ? undefined : { face: made.face }),
          ...(made.instructions === undefined ? undefined : { instructions: made.instructions }),
          ...(privateTo === undefined ? undefined : { privateTo }),
        },
        cause.success,
      ).pipe(Effect.result);

      if (Result.isFailure(started)) {
        return agentToolRejected(
          privateTo !== undefined && started.failure.error === HOSTED_API_ERROR.NOT_FOUND
            ? CREATE_MANAGER_REFUSAL.NOT_IN_WORKSPACE
            : startRefusalWords(started.failure),
        );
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
      const userId = callerUserId(call.caller);
      const choice = yield* managerChoiceOf(userId, callerWorkspaceId(call.caller), made);

      if (Result.isFailure(choice)) return agentToolRejected(choice.failure);
      const cause = yield* causeOfCall(callerAgent(call.caller), made.fromMessage);

      if (Result.isFailure(cause)) return agentToolRejected(cause.failure);
      const { model, effort } = choice.success;

      const request = {
        name: made.name,
        runsOn: { machine: AGENT_MACHINE.VERCEL },
        model,
        effort,
        ...(made.face === undefined ? undefined : { face: made.face }),
        ...(made.instructions === undefined ? undefined : { instructions: made.instructions }),
      };

      return yield* proposalCardPosted(call, sandbox, {
        subject: calledId(userId, call.clientKey),
        name: made.name,
        proposal: { kind: SETUP_PROPOSAL_KIND.MANAGER, request },
      });
    }),
  );
}
