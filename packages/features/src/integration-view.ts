import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { failureFactsSchema } from "./failure-facts.js";
import { answerView, failureSetOf } from "./hosted-failure.js";
import {
  INTEGRATION_LABEL_MAX,
  integrationConnectionNameSchema,
  integrationConnectionOf,
  integrationProviderSchema,
} from "./integration-wire.js";
import { HOSTED_API_ERROR } from "./service-wire.js";

export const INTEGRATION_RENAMES = {
  [HOSTED_API_ERROR.UNAVAILABLE]: "unavailable",
} as const;

export const INTEGRATION_CALL_FAILURE = {
  ...failureSetOf(operationsContract.integrations, { as: INTEGRATION_RENAMES }),
  NOT_OPENED: "not-opened",
} as const;

export const integrationProviderParamsSchema = EffectSchema.Struct({
  provider: integrationProviderSchema,
  connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  add: EffectSchema.optionalKey(EffectSchema.Boolean),
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
});

export type IntegrationProviderParams = typeof integrationProviderParamsSchema.Type;

type IntegrationServer = Pick<IntegrationProviderParams, "provider" | "connection">;

export function integrationServerOf(name: string): IntegrationServer | undefined {
  const provider = integrationConnectionOf(name)?.provider;

  if (provider === undefined) return undefined;

  return name === provider ? { provider } : { provider, connection: name };
}

export const integrationRenameParamsSchema = EffectSchema.Struct({
  provider: integrationProviderSchema,
  connection: integrationConnectionNameSchema,
  label: EffectSchema.String.check(EffectSchema.isMaxLength(INTEGRATION_LABEL_MAX)),
  workspaceId: EffectSchema.optionalKey(EffectSchema.String),
});

export type IntegrationRenameParams = typeof integrationRenameParamsSchema.Type;

export const integrationStatusViewSchema = answerView(operationsContract.integrations.disconnect, {
  as: INTEGRATION_RENAMES,
});

export type IntegrationStatusView = typeof integrationStatusViewSchema.Type;

const githubSignInViewSchema = answerView(operationsContract.integrations.github, {
  as: INTEGRATION_RENAMES,
});

export type GitHubSignInView = typeof githubSignInViewSchema.Type;

const integrationToolsViewSchema = answerView(operationsContract.integrations.tools, {
  as: INTEGRATION_RENAMES,
});

export type IntegrationToolsView = typeof integrationToolsViewSchema.Type;

export const integrationConnectViewSchema = EffectSchema.Union([
  EffectSchema.Struct({
    opened: EffectSchema.Literal(true),
    connection: EffectSchema.optionalKey(integrationConnectionNameSchema),
  }),
  EffectSchema.Struct({
    failure: EffectSchema.Literals(Object.values(INTEGRATION_CALL_FAILURE)),
    cause: EffectSchema.optionalKey(failureFactsSchema),
  }),
]);

export type IntegrationConnectView = typeof integrationConnectViewSchema.Type;

export const integrationAccountViewSchema = answerView(operationsContract.integrations.rename, {
  as: INTEGRATION_RENAMES,
});

export type IntegrationAccountView = typeof integrationAccountViewSchema.Type;
