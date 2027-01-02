import { Schema as EffectSchema, Result } from "effect";
import { readEither, wireKeys } from "../effect/json-schema.js";
import { trimmedText } from "../text-schema.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";
import { agentPermissionModeSchema } from "./agent-approval.js";
import {
  carriesFiles,
  MAXIMUM_ATTACHMENTS_BODY_BYTES,
  type MessageAttachment,
  messageAttachmentsSchema,
  messageWordsSchema,
} from "./agent-attachments.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";
import { agentRunsOnRequestSchema } from "./agent-machine.js";
import { disabledServersSchema } from "./agent-servers.js";
import { contextWindowSchema } from "./model-choice.js";

export const MAXIMUM_START_BODY_BYTES =
  6 * AGENT_BOUNDS.MAX_MESSAGE_CHARS + MAXIMUM_ATTACHMENTS_BODY_BYTES + 4_096;

const agentStartFromSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  messageId: EffectSchema.optionalKey(wireUuidSchema),
  messageSteps: EffectSchema.optionalKey(EffectSchema.Number),
  messageStepParts: EffectSchema.optionalKey(EffectSchema.Number),
});

export type AgentStartFrom = typeof agentStartFromSchema.Type;

export const startBranchSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_BRANCH_CHARS),
  EffectSchema.isPattern(/^[^\s~^:?*\[\\]+$/u),
);

export const agentStartRequestFields = {
  id: EffectSchema.optionalKey(chosenIdSchema),
  idempotencyKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  model: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS)),
  effort: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS)),
  contextWindow: EffectSchema.optionalKey(contextWindowSchema),
  prompt: EffectSchema.optionalKey(messageWordsSchema),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  disabledServers: EffectSchema.optionalKey(disabledServersSchema),
  from: EffectSchema.optionalKey(agentStartFromSchema),
  note: EffectSchema.optionalKey(messageWordsSchema),
  blank: EffectSchema.optionalKey(EffectSchema.Boolean),
  call: EffectSchema.optionalKey(EffectSchema.Boolean),
  runsOn: EffectSchema.optionalKey(agentRunsOnRequestSchema),
  branch: EffectSchema.optionalKey(startBranchSchema),
  title: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_TITLE_CHARS)),
  permissionMode: EffectSchema.optionalKey(agentPermissionModeSchema),
};

export const startBrief = EffectSchema.makeFilter(
  ({
    prompt,
    attachments,
    from,
    note,
    blank,
  }: {
    readonly prompt?: string;
    readonly attachments?: readonly MessageAttachment[];
    readonly from?: AgentStartFrom;
    readonly note?: string;
    readonly blank?: boolean;
  }) => {
    if (blank === true) {
      return [prompt, attachments, from, note].every((each) => each === undefined);
    }

    return from === undefined
      ? note === undefined && carriesFiles(prompt, attachments)
      : prompt === undefined && carriesFiles(note, attachments);
  },
);

const startBranchAfresh = EffectSchema.makeFilter(
  ({ from, branch }: { readonly from?: AgentStartFrom; readonly branch?: string }) =>
    from === undefined || branch === undefined,
);

const agentStartRequestValueSchema = EffectSchema.Struct(agentStartRequestFields).check(
  startBrief,
  startBranchAfresh,
);

export const agentStartRequestSchema = EffectSchema.Struct(agentStartRequestFields)
  .pipe(wireKeys({ prompt: "task" }))
  .check(startBrief, startBranchAfresh);

export type AgentStartRequest = typeof agentStartRequestSchema.Type;

export const agentStartRequestOnWire = (request: AgentStartRequest) =>
  Result.flatMap(
    readEither(agentStartRequestValueSchema)(request),
    EffectSchema.encodeUnknownResult(agentStartRequestSchema),
  );
