import { repositoryPullRequestParamsSchema } from "@repo/features/pull-request-view";
import { heldTaskFollowSchema } from "@repo/features/tasks-view";
import { SETTINGS_PAGE } from "@repo/settings";
import { Schema } from "effect";

export const WARM_VIEW = {
  PULL_REQUEST: "pullRequest",
  SETTINGS: "settings",
  TASK: "task",
} as const;

const warmViewSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.PULL_REQUEST),
    ...repositoryPullRequestParamsSchema.fields,
  }),
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.SETTINGS),
    page: Schema.Literals(Object.values(SETTINGS_PAGE)),
    workspaceId: repositoryPullRequestParamsSchema.fields.workspaceId,
  }),
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.TASK),
    ...heldTaskFollowSchema.fields,
  }),
]);

export type WarmView = typeof warmViewSchema.Type;

export const viewPointedSchema = Schema.Struct({ view: Schema.optionalKey(warmViewSchema) });

export type ViewPointed = typeof viewPointedSchema.Type;
