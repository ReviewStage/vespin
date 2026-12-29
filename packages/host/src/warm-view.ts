import { sentListParamsSchema } from "@repo/features/agent-view";
import { repositoryPullRequestParamsSchema } from "@repo/features/pull-request-view";
import { SETTINGS_PAGE } from "@repo/settings";
import { Schema } from "effect";

export const WARM_VIEW = {
  PULL_REQUEST: "pullRequest",
  SENT: "sent",
  SETTINGS: "settings",
} as const;

const warmViewSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.PULL_REQUEST),
    ...repositoryPullRequestParamsSchema.fields,
  }),
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.SENT),
    ...sentListParamsSchema.fields,
  }),
  Schema.Struct({
    kind: Schema.Literal(WARM_VIEW.SETTINGS),
    page: Schema.Literals(Object.values(SETTINGS_PAGE)),
    ...sentListParamsSchema.fields,
  }),
]);

export type WarmView = typeof warmViewSchema.Type;

export const viewPointedSchema = Schema.Struct({ view: Schema.optionalKey(warmViewSchema) });

export type ViewPointed = typeof viewPointedSchema.Type;
