import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "../github-repository.js";
import { taskAssigneeIdSchema, workspaceIdSchema } from "../tasks/task-wire.js";
import { trimmedText } from "../text-schema.js";
import { chosenIdSchema, wireUuidSchema } from "../wire-uuid.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";
import { agentRunsOnRequestSchema } from "./agent-machine.js";
import { managerFacePickSchema } from "./manager-face.js";

export const managerInstructionsSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS),
);

export const managerPersonalNameSchema = EffectSchema.NullOr(
  EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
);

export const MANAGER_BOUNDS = {
  MAX_REPOSITORIES: 10,
  MAX_MEMBERS: 100,
} as const;

export const managerCreateRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  idempotencyKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  workspaceId: workspaceIdSchema,
  name: trimmedText(AGENT_BOUNDS.MAX_TITLE_CHARS),
  personalName: EffectSchema.optionalKey(managerPersonalNameSchema),
  repositories: EffectSchema.optionalKey(
    EffectSchema.Array(githubRepositoryFullNameSchema).check(
      EffectSchema.isMaxLength(MANAGER_BOUNDS.MAX_REPOSITORIES),
      EffectSchema.isUnique(),
    ),
  ),
  runsOn: agentRunsOnRequestSchema,
  model: trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS),
  effort: trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS),
  face: EffectSchema.optionalKey(managerFacePickSchema),
  instructions: EffectSchema.optionalKey(managerInstructionsSchema),
  proposal: EffectSchema.optionalKey(wireUuidSchema),
  privateTo: EffectSchema.optionalKey(
    EffectSchema.Array(taskAssigneeIdSchema).check(
      EffectSchema.isMaxLength(MANAGER_BOUNDS.MAX_MEMBERS),
      EffectSchema.isUnique(),
    ),
  ),
});

export type ManagerCreateRequest = typeof managerCreateRequestSchema.Type;

export const MANAGER_CREATE_BODY_BYTES =
  6 * (4_096 + 200 * MANAGER_BOUNDS.MAX_MEMBERS + AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS);
