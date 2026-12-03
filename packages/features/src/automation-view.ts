import { Schema as EffectSchema, Struct } from "effect";
import {
  automationChangeRequestSchema,
  automationCreateRequestSchema,
  automationDeletedAnswerSchema,
  automationRunAnswerSchema,
} from "./automation-wire.js";
import { automationsContract } from "./contract/automations.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import { HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";

export const AUTOMATION_RENAMES = {
  [HOSTED_API_ERROR.INVALID_REQUEST]: "invalid",
  [HOSTED_API_ERROR.GITHUB_UNANSWERED]: "unanswered",
} as const;

export const AUTOMATION_CALL_FAILURE = failureSetOf(automationsContract, {
  as: AUTOMATION_RENAMES,
});

export type AutomationCallFailure =
  (typeof AUTOMATION_CALL_FAILURE)[keyof typeof AUTOMATION_CALL_FAILURE];

const automationListParamsSchema = EffectSchema.Struct({
  taskId: EffectSchema.optionalKey(wireUuidSchema),
  workspaceId: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AutomationListParams = typeof automationListParamsSchema.Type;

export const automationCreateParamsSchema = automationCreateRequestSchema;

export type AutomationCreateParams = typeof automationCreateParamsSchema.Type;

export const automationChangeParamsSchema = EffectSchema.Struct({
  automationId: wireUuidSchema,
  change: automationChangeRequestSchema.mapFields(Struct.omit(["webhookSecretHash"])),
});

export type AutomationChangeParams = typeof automationChangeParamsSchema.Type;

export const automationIdParamsSchema = EffectSchema.Struct({ automationId: wireUuidSchema });

export type AutomationIdParams = typeof automationIdParamsSchema.Type;

export const automationRunParamsSchema = EffectSchema.Struct({
  automationId: wireUuidSchema,
  idempotencyKey: wireUuidSchema,
});

export type AutomationRunParams = typeof automationRunParamsSchema.Type;

const automationListViewSchema = answerView(automationsContract.list, {
  as: AUTOMATION_RENAMES,
});

export type AutomationListView = typeof automationListViewSchema.Type;

export const automationViewSchema = answerView(automationsContract.change, {
  as: AUTOMATION_RENAMES,
});

export type AutomationView = typeof automationViewSchema.Type;

export const automationDeletedViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    deleted: EffectSchema.Literal(true),
    txid: automationDeletedAnswerSchema.fields.txid,
  }),
  answerView(automationsContract.remove, { as: AUTOMATION_RENAMES }).members[1],
]);

export type AutomationDeletedView = typeof automationDeletedViewSchema.Type;

export const automationRunViewSchema = EffectSchema.Union([
  automationRunAnswerSchema,
  answerView(automationsContract.run, { as: AUTOMATION_RENAMES }).members[1],
]);

export type AutomationRunView = typeof automationRunViewSchema.Type;

const automationRunsViewSchema = answerView(automationsContract.runs, {
  as: AUTOMATION_RENAMES,
});

export type AutomationRunsView = typeof automationRunsViewSchema.Type;

/** An automation's runs older than its window holds, asked of the host as a reader scrolls past them, in the workspace the automation stands in, whose Instant surfaces gates it. */
export const automationRunsOlderParamsSchema = EffectSchema.Struct({
  automationId: wireUuidSchema,
  workspaceId: EffectSchema.NonEmptyString,
});

export type AutomationRunsOlderParams = typeof automationRunsOlderParamsSchema.Type;

/** What an older page of runs came to: whether older runs still stand to be read, none once the history's start is held, or why it was not read. */
export const automationRunsOlderViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ more: EffectSchema.Boolean }),
  automationRunsViewSchema.members[1],
]);

export type AutomationRunsOlderView = typeof automationRunsOlderViewSchema.Type;

const automationWorkspaceRunsViewSchema = answerView(automationsContract.workspaceRuns, {
  as: AUTOMATION_RENAMES,
});

export type AutomationWorkspaceRunsView = typeof automationWorkspaceRunsViewSchema.Type;

/** A workspace's runs older than its Runs tab holds, asked of the host as a reader scrolls past them, gated by the workspace's own Instant surfaces. */
export const automationWorkspaceRunsOlderParamsSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
});

export type AutomationWorkspaceRunsOlderParams =
  typeof automationWorkspaceRunsOlderParamsSchema.Type;

/** What an older page of a workspace's runs came to, as an automation's does (`automationRunsOlderViewSchema`). */
export const automationWorkspaceRunsOlderViewSchema = EffectSchema.Union([
  EffectSchema.Struct({ more: EffectSchema.Boolean }),
  automationWorkspaceRunsViewSchema.members[1],
]);

export type AutomationWorkspaceRunsOlderView = typeof automationWorkspaceRunsOlderViewSchema.Type;

export const AUTOMATION_FOLLOW = {
  WORKSPACE: "workspace",
  RUNS: "runs",
  WORKSPACE_RUNS: "workspaceRuns",
} as const;

const workspaceFollowSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_FOLLOW.WORKSPACE),
  id: EffectSchema.NonEmptyString,
});

const runsFollowSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_FOLLOW.RUNS),
  id: wireUuidSchema,
});

const workspaceRunsFollowSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(AUTOMATION_FOLLOW.WORKSPACE_RUNS),
  id: EffectSchema.NonEmptyString,
});

export const automationFollowSchema = EffectSchema.Union([
  workspaceFollowSchema,
  runsFollowSchema,
  workspaceRunsFollowSchema,
]);

export type AutomationFollow = typeof automationFollowSchema.Type;
