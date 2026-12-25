import { itemKind, optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { githubRepositoryFullNameSchema } from "./link-grammar.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";
import { looseTaskSectionIconSchema, taskSectionIconSchema } from "./task-section-wire.js";
import { workspaceIdSchema } from "./task-wire.js";

export const WORKSPACE_SANDBOX_SETUP_QUERY = { WORKSPACE_ID: "workspaceId" } as const;

export const TASKLESS_SCRIPT_RUN_API_VERSION = 25;

export const WORKSPACE_SANDBOX_SETUP_BOUNDS = {
  MAX_SCRIPT_CHARS: 64 * 1024,
  MAX_RUN_ACTIONS: 20,
  MAX_RUN_ACTION_LABEL_CHARS: 40,
  MAX_RUN_ACTION_COMMAND_CHARS: 4 * 1024,
} as const;

export const REPOSITORY_SCRIPT_KIND = {
  SETUP: "setup",
  ARCHIVE: "archive",
} as const;

export type RepositoryScriptKind =
  (typeof REPOSITORY_SCRIPT_KIND)[keyof typeof REPOSITORY_SCRIPT_KIND];

export const CLOUD_SETUP_SCRIPT = {
  INSTALL: "install",
  ...REPOSITORY_SCRIPT_KIND,
} as const;

export type CloudSetupScript = (typeof CLOUD_SETUP_SCRIPT)[keyof typeof CLOUD_SETUP_SCRIPT];

const scriptSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_SCRIPT_CHARS),
);

const scriptRunSchema = EffectSchema.Struct({
  ranAt: countedNumber,
  exitCode: EffectSchema.Int,
  agent: EffectSchema.Struct({
    id: EffectSchema.String,
    taskId: EffectSchema.NullOr(EffectSchema.String),
    name: EffectSchema.String,
  }),
});

export type CloudSetupScriptRun = typeof scriptRunSchema.Type;

const savedScriptSchema = EffectSchema.Struct({
  script: EffectSchema.String,
  updatedAt: countedNumber,
  lastRun: EffectSchema.optionalKey(scriptRunSchema),
});

const repositorySetupSchema = EffectSchema.Struct({
  ...savedScriptSchema.fields,
  repository: EffectSchema.String,
});

export const SETUP_SCRIPT_TARGET = {
  INSTALL: "install",
  SETUP: "setup",
} as const;

export type SetupScriptTarget = (typeof SETUP_SCRIPT_TARGET)[keyof typeof SETUP_SCRIPT_TARGET];

export const RUN_ACTION_PLACE = {
  CLOUD: "cloud",
  LOCAL: "local",
} as const;

export type RunActionPlace = (typeof RUN_ACTION_PLACE)[keyof typeof RUN_ACTION_PLACE];

export const RUN_ACTION_AVAILABILITY = {
  BOTH: "both",
  ...RUN_ACTION_PLACE,
} as const;

export type RunActionAvailability =
  (typeof RUN_ACTION_AVAILABILITY)[keyof typeof RUN_ACTION_AVAILABILITY];

const runActionAvailabilitySchema = EffectSchema.Literals(Object.values(RUN_ACTION_AVAILABILITY));

export function runActionAvailability(action: {
  readonly availableIn?: RunActionAvailability | undefined;
}): RunActionAvailability {
  return action.availableIn ?? RUN_ACTION_AVAILABILITY.BOTH;
}

export function runActionRunsIn(
  action: { readonly availableIn?: RunActionAvailability | undefined },
  place: RunActionPlace,
): boolean {
  const availability = runActionAvailability(action);

  return availability === RUN_ACTION_AVAILABILITY.BOTH || availability === place;
}

export function runActionsIn<
  Action extends { readonly availableIn?: RunActionAvailability | undefined },
>(actions: readonly Action[], place: RunActionPlace): Action[] {
  return actions.filter((action) => runActionRunsIn(action, place));
}

const runActionLabelSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_LABEL_CHARS),
);

const runActionCommandSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTION_COMMAND_CHARS),
  EffectSchema.isPattern(/\S/u),
);

const runActionSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  label: EffectSchema.String,
  command: EffectSchema.String,
  icon: EffectSchema.optionalKey(looseTaskSectionIconSchema),
  isDefault: EffectSchema.optionalKey(EffectSchema.Boolean),
  availableIn: EffectSchema.optionalKey(runActionAvailabilitySchema),
});

export type RunAction = typeof runActionSchema.Type;

const repositoryRunActionsSchema = EffectSchema.Struct({
  repository: EffectSchema.String,
  actions: EffectSchema.Array(
    EffectSchema.Struct({
      ...runActionSchema.fields,
      icon: itemKind(runActionSchema.fields.icon),
      availableIn: itemKind(runActionSchema.fields.availableIn),
    }),
  ),
  updatedAt: countedNumber,
});

export type RepositoryRunActions = typeof repositoryRunActionsSchema.Type;

export const workspaceSandboxSetupAnswerSchema = EffectSchema.Struct({
  install: EffectSchema.NullOr(savedScriptSchema),
  setups: EffectSchema.Array(repositorySetupSchema),
  archives: EffectSchema.Array(repositorySetupSchema),
  runActions: optionalReadingUnknown(EffectSchema.Array(repositoryRunActionsSchema)),
});

export type WorkspaceSandboxSetupAnswer = typeof workspaceSandboxSetupAnswerSchema.Type;

export const workspaceInstallScriptPutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  script: scriptSchema,
});

export const workspaceRepositorySetupPutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  script: scriptSchema,
  kind: EffectSchema.optionalKey(EffectSchema.Literals(Object.values(REPOSITORY_SCRIPT_KIND))),
});

const runActionPutSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(wireUuidSchema),
  label: runActionLabelSchema,
  command: runActionCommandSchema,
  icon: EffectSchema.optionalKey(taskSectionIconSchema),
  isDefault: EffectSchema.optionalKey(EffectSchema.Boolean),
  availableIn: EffectSchema.optionalKey(runActionAvailabilitySchema),
});

export const workspaceRunActionsPutRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  actions: EffectSchema.Array(runActionPutSchema).check(
    EffectSchema.isMaxLength(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS),
  ),
});

export type RunActionPut = typeof runActionPutSchema.Type;

export const workspaceRunActionEditRequestSchema = EffectSchema.Struct({
  workspaceId: workspaceIdSchema,
  repository: githubRepositoryFullNameSchema,
  actionId: EffectSchema.optionalKey(wireUuidSchema),
  remove: EffectSchema.optionalKey(EffectSchema.Boolean),
  label: EffectSchema.optionalKey(runActionLabelSchema),
  command: EffectSchema.optionalKey(runActionCommandSchema),
  icon: EffectSchema.optionalKey(EffectSchema.NullOr(taskSectionIconSchema)),
  isDefault: EffectSchema.optionalKey(EffectSchema.Boolean),
  position: EffectSchema.optionalKey(
    EffectSchema.Int.check(
      EffectSchema.isGreaterThanOrEqualTo(0),
      EffectSchema.isLessThanOrEqualTo(WORKSPACE_SANDBOX_SETUP_BOUNDS.MAX_RUN_ACTIONS - 1),
    ),
  ),
});

export type WorkspaceRunActionEdit = typeof workspaceRunActionEditRequestSchema.Type;

export const workspaceRunActionEditAnswerSchema = EffectSchema.Struct({
  ...workspaceSandboxSetupAnswerSchema.fields,
  actionId: EffectSchema.optionalKey(EffectSchema.String),
});

export type WorkspaceRunActionEditAnswer = typeof workspaceRunActionEditAnswerSchema.Type;
