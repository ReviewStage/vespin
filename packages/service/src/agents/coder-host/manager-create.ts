/**
 * manager-create.ts -- `create_manager`: a Manager a Manager makes for the member who asked it for one, on the app's own New Manager path.
 *
 * The Manager is made by `startManager`, the one function the app's
 * `createManager` runs, so it is refused and kept as one made at New
 * Manager is: in the calling Manager's own workspace, as the member who
 * asked for the turn under way (`askingMember`, its owner standing in only
 * where no member asked), who owns it and pays for it, in the cloud, under
 * the call's own key, so a call run again makes one. Its model and effort
 * are the ones named or else that member's own default, as New Manager
 * draws it (`acceptedAgentChoice`); like every Manager, it works in the
 * workspace's repositories. A starter template (`MANAGER_TEMPLATE`), where
 * one is named, fills in its name, face, and instructions, as picking it
 * at New Manager does, and each of them passed overrides the template's.
 * It is handed no first message: like one made at New Manager, it
 * introduces itself to the member as it is made, and a caller with work for
 * it messages it after (`message_agent`). The answer names the new Manager
 * by its id and its mention link.
 */

import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_MACHINE, managerInstructionsSchema } from "@repo/features/agent-wire";
import { managerFacePickSchema } from "@repo/features/manager-face";
import {
  MANAGER_TEMPLATE_DRAFT,
  MANAGER_TEMPLATES,
  type ManagerTemplate,
} from "@repo/features/manager-templates";
import { managerCreateRequestSchema } from "@repo/features/manager-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { type ModelChoice, modelChoiceSchema } from "@repo/features/models-wire";
import { isRecord, type WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../../core.js";
import { ModelChoiceRefused } from "../../providers/model-catalog.js";
import {
  AGENT_TOOL_REFUSAL,
  type AgentCall,
  type AgentToolServices,
  agentToolRejected,
  askingMember,
  callerAgent,
  callerWorkspace,
  choiceRefusal,
  orStoreRefusal,
  startRefusalWords,
} from "../agent-tools.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { startManager } from "./manager-start.js";
import { acceptedAgentChoice } from "./start.js";

/** Why `create_manager` made nothing, in words the model can act on. */
const CREATE_MANAGER_REFUSAL = {
  UNREADABLE:
    "Not made: pass a name or a template, and optionally a face, " +
    "instructions, and a model with its effort; nothing else is read.",
  NOT_MANAGER: "Not made: only a Manager makes another Manager.",
  MESSAGE_GONE: `Not made: ${AGENT_TOOL.CREATE_MANAGER} takes no message. Make the Manager without it, with what it should own as its instructions, then hand it the work with ${AGENT_TOOL.MESSAGE_AGENT}.`,
  NO_DEFAULT: `Not made: the default model of the member who asked is not offered to them; name a model and effort ${AGENT_TOOL.LIST_MODELS} lists.`,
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
      `The model it runs on, by its catalog id, as ${AGENT_TOOL.LIST_MODELS} lists it; left out with effort, the asking member's default.`,
    ),
  ),
  effort: Schema.optionalKey(
    describeWire(
      modelChoiceSchema.fields.effort,
      "The reasoning effort, as the model lists it; given with the model or not at all.",
    ),
  ),
});

const readCreate = Schema.decodeUnknownResult(CREATE_MANAGER_INPUT);

/** `create_manager` as a Manager is offered it: its name, its words, and its input. */
export const CREATE_MANAGER_TOOL = {
  name: AGENT_TOOL.CREATE_MANAGER,
  description:
    "Make a new Manager in your workspace, owned by the member who asked this turn, only when a member asks you for one. " +
    "A Manager such as the Chief of Staff may make one from a starter template, as when it suggests a team; the template fills in what you leave out. " +
    "It introduces itself to the member when made; to hand it work, message it with message_agent after. " +
    "It answers the new Manager's id and mention link.",
  inputSchema: CREATE_MANAGER_INPUT,
} as const;

/**
 * The choice the Manager runs on, read as the asking member's: the one
 * named, or their own default, either checked against the models they are
 * offered; or why it is refused, with every model offered where the
 * catalog refused it.
 */
const acceptedAgentChoiceOf = (asker: string, named: ModelChoice | undefined) =>
  acceptedAgentChoice(asker, named).pipe(
    Effect.map((choice) => Result.succeed(choice)),
    Effect.catch((refusal) =>
      Effect.succeed(
        Result.fail(
          !(refusal instanceof ModelChoiceRefused)
            ? startRefusalWords(refusal)
            : named === undefined
              ? CREATE_MANAGER_REFUSAL.NO_DEFAULT
              : choiceRefusal(named, refusal.offered, "Not made"),
        ),
      ),
    ),
  );

/** What the call asks, each field it left out filled in from the template it names, if any; none where it names neither a name nor a template. */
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

/** One call of `create_manager`: a Manager made in the caller's workspace as the member who asked, or why nothing was made. */
export function runCreateManager(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, AgentToolServices> {
  // Note that a session still holding the schema that took a first message is refused, rather than made a Manager that never hears it.
  if (isRecord(input) && "message" in input) {
    return Effect.succeed(agentToolRejected(CREATE_MANAGER_REFUSAL.MESSAGE_GONE));
  }

  const asked = readCreate(input);

  // A choice is one thing: a model without its effort, or the reverse, names nothing to run on.
  if (
    Result.isFailure(asked) ||
    (asked.success.model === undefined) !== (asked.success.effort === undefined)
  ) {
    return Effect.succeed(agentToolRejected(CREATE_MANAGER_REFUSAL.UNREADABLE));
  }

  const made = filledFromTemplate(asked.success);

  if (made === undefined) {
    return Effect.succeed(agentToolRejected(CREATE_MANAGER_REFUSAL.UNREADABLE));
  }

  const calling = callerAgent(call.caller);

  if (calling?.kind !== AGENT_KIND.MANAGER) {
    return Effect.succeed(agentToolRejected(CREATE_MANAGER_REFUSAL.NOT_MANAGER));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const workspace = yield* callerWorkspace(call.caller);

      if (Option.isNone(workspace)) return agentToolRejected(AGENT_TOOL_REFUSAL.NO_WORKSPACE);

      // The Manager is the asking member's, as one they made at New Manager would be.
      const asker = yield* askingMember(call.caller);

      const named =
        made.model === undefined || made.effort === undefined
          ? undefined
          : { model: made.model, effort: made.effort };

      // Note that the choice is read as the asker's, so one left out is their own default, as New Manager draws it.
      const choice = yield* acceptedAgentChoiceOf(asker, named);

      if (Result.isFailure(choice)) return agentToolRejected(choice.failure);

      const started = yield* startManager(Effect.succeed(call.agentSessionsAs(asker)), asker, {
        idempotencyKey: call.clientKey,
        workspaceId: workspace.value,
        name: made.name,
        runsOn: { machine: AGENT_MACHINE.VERCEL },
        model: choice.success.model,
        effort: choice.success.effort,
        ...(made.face === undefined ? undefined : { face: made.face }),
        ...(made.instructions === undefined ? undefined : { instructions: made.instructions }),
      }).pipe(Effect.result);

      if (Result.isFailure(started)) return agentToolRejected(startRefusalWords(started.failure));
      const { id } = started.success.agent;
      const step = yield* workspaceStepOf(asker, workspace.value);

      const manager = {
        id,
        title: made.name,
        mention: writtenMention({ kind: MENTION_KIND.AGENT, agentId: id }, made.name, step),
      };

      return { status: ACTION_RESULT_STATUS.ACCEPTED, agent: manager };
    }),
  );
}
