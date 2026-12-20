import type { DatabaseServices } from "@repo/database/core/query";
import { INTEGRATION_ROW_STATUS } from "@repo/database/integration-vocabulary";
import { readAgentHeaderOfConversation } from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_NAME,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { causeKind } from "@repo/runtime/effect";
import { Effect, Option, Redacted, Result } from "effect";
import type { HttpClient } from "effect/http";
import type { AdmittedConversation } from "../agents/sessions/admitted-conversation.js";
import type { GitHubApp } from "../github/github-app.js";
import { GITHUB_GRANT_REFUSAL, githubSignInGrant } from "./github-integration.js";
import {
  accountIntegrationConnect,
  INTEGRATION_CONNECT_FAILURE,
  type IntegrationConnect,
} from "./integration-connect.js";
import { purgeConnectionResults, RESULTS_PURGED_ON } from "./integration-result-purge.js";
import {
  expireIntegrationConnection,
  type IntegrationOwner,
  readIntegrationConnection,
} from "./integration-store.js";

interface UnavailableSentences {
  readonly NOT_CONNECTED: string;
  readonly EXPIRED: string;
  readonly NOT_CONFIGURED: string;
  readonly UNREACHABLE: string;
}

export function integrationUnavailable(provider: IntegrationProvider): UnavailableSentences {
  const name = INTEGRATION_NAME[provider];
  const signedIn = INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN;
  const card = ` A Manager offers them a Connect card with ${AGENT_TOOL.SETTINGS} set, key ${provider}.`;

  return {
    NOT_CONNECTED: signedIn
      ? `${name} is not connected for this account. The developer can sign in with GitHub in ${PRODUCT_NAME}'s Settings › Integrations; carry on without it.${card}`
      : `${name} is not connected for this account. The developer can connect it in ${PRODUCT_NAME}'s Settings › Integrations; carry on without it.${card}`,
    EXPIRED: `${name}'s sign-in for this account has expired. The developer can connect it again in ${PRODUCT_NAME}'s Settings › Integrations; carry on without it.${card}`,
    NOT_CONFIGURED: `${name} is not set up on this deployment of ${PRODUCT_NAME}; carry on without it.`,
    UNREACHABLE: `${name}'s sign-in service could not be reached just now. Try once more later, or carry on without it.`,
  };
}

interface IntegrationTokenResult {
  readonly token: string;
  readonly expiresAt: number;
}

export type IntegrationTokenAnswer = Result.Result<IntegrationTokenResult, string>;

const signedInToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  provider: IntegrationProvider,
  userId: string,
) {
  const sentences = integrationUnavailable(provider);
  const grant = yield* githubSignInGrant(userId);

  if (Result.isSuccess(grant)) {
    return Result.succeed({
      token: Redacted.value(grant.success.token),
      expiresAt: grant.success.expiresAt,
    });
  }

  switch (grant.failure) {
    case GITHUB_GRANT_REFUSAL.NOT_CONFIGURED:
      return Result.fail(sentences.NOT_CONFIGURED);
    case GITHUB_GRANT_REFUSAL.SIGN_IN_REQUIRED:
      return Result.fail(sentences.NOT_CONNECTED);
    case GITHUB_GRANT_REFUSAL.UNREACHABLE:
      return Result.fail(sentences.UNREACHABLE);
  }
});

export interface IntegrationAccountRef {
  readonly provider: IntegrationProvider;
  readonly connectionName: string;
  readonly connectSubject?: string;
}

export const INTEGRATION_GRANT_HOLDER = {
  ACCOUNT: "account",
  SIGN_IN: "sign-in",
} as const;

export type IntegrationGrantRef =
  | {
      readonly holder: typeof INTEGRATION_GRANT_HOLDER.ACCOUNT;
      readonly provider: IntegrationProvider;
      readonly organizationId: string;
      readonly userId: string;
      readonly connectionName: string;
      readonly connectSubject: string;
    }
  | {
      readonly holder: typeof INTEGRATION_GRANT_HOLDER.SIGN_IN;
      readonly provider: IntegrationProvider;
      readonly userId: string;
    };

export type IntegrationGrantAnswer = Result.Result<IntegrationGrantRef, string>;

type IntegrationTokenServices =
  | DatabaseServices
  | IntegrationConnect
  | GitHubApp
  | HttpClient.HttpClient;

const accountGrant = /* @__PURE__ */ Effect.fnUntraced(function* (
  { provider, connectionName, connectSubject }: IntegrationAccountRef,
  owner: IntegrationOwner,
) {
  const { userId } = owner;

  if (INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN) {
    return Result.succeed<IntegrationGrantRef>({
      holder: INTEGRATION_GRANT_HOLDER.SIGN_IN,
      provider,
      userId,
    });
  }

  const sentences = integrationUnavailable(provider);
  const read = yield* readIntegrationConnection(owner, connectionName);

  const row =
    connectSubject === undefined || read?.connectSubject === connectSubject ? read : undefined;

  if (row?.status !== INTEGRATION_ROW_STATUS.CONNECTED) {
    return Result.fail(
      row?.status === INTEGRATION_ROW_STATUS.EXPIRED ? sentences.EXPIRED : sentences.NOT_CONNECTED,
    );
  }

  if (!(yield* accountIntegrationConnect(userId))[provider].configured) {
    return Result.fail(sentences.NOT_CONFIGURED);
  }

  return Result.succeed<IntegrationGrantRef>({
    holder: INTEGRATION_GRANT_HOLDER.ACCOUNT,
    provider,
    organizationId: owner.organizationId,
    userId,
    connectionName,
    connectSubject: row.connectSubject,
  });
});

interface GrantTokenAsk {
  readonly fresh: boolean;
}

export const expiredAfterPurge = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: IntegrationOwner,
  connectionName: string,
) {
  const standing = yield* readIntegrationConnection(owner, connectionName);

  if (standing?.status === INTEGRATION_ROW_STATUS.CONNECTED) {
    yield* purgeConnectionResults(owner, connectionName, RESULTS_PURGED_ON.ACCESS_ENDED);
  }

  yield* expireIntegrationConnection(owner, connectionName);
});

const accountToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  grant: Extract<IntegrationGrantRef, { holder: typeof INTEGRATION_GRANT_HOLDER.ACCOUNT }>,
  { fresh }: GrantTokenAsk,
) {
  const { provider, organizationId, userId, connectionName, connectSubject } = grant;
  const owner = { organizationId, userId };
  const sentences = integrationUnavailable(provider);
  const connector = (yield* accountIntegrationConnect(userId))[provider];
  const issued = yield* Effect.result(connector.token(connectSubject, { fresh }));

  if (Result.isFailure(issued)) {
    switch (issued.failure.reason) {
      case INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED:
        yield* expiredAfterPurge(owner, connectionName);

        return Result.fail(sentences.EXPIRED);
      case INTEGRATION_CONNECT_FAILURE.NOT_CONFIGURED:
        return Result.fail(sentences.NOT_CONFIGURED);
      case INTEGRATION_CONNECT_FAILURE.UNAVAILABLE:
        yield* Effect.logWarning(
          `Vercel Connect gave no ${INTEGRATION_NAME[provider]} token`,
          issued.failure.message,
        );

        return Result.fail(sentences.UNREACHABLE);
    }
  }

  const standing = yield* readIntegrationConnection(owner, connectionName);

  if (
    standing?.status !== INTEGRATION_ROW_STATUS.CONNECTED ||
    standing.connectSubject !== connectSubject
  ) {
    return Result.fail(sentences.NOT_CONNECTED);
  }

  return Result.succeed({
    token: Redacted.value(issued.success.token),
    expiresAt: issued.success.expiresAt,
  });
});

function orUnreachable<A>(
  provider: IntegrationProvider,
  read: Effect.Effect<A, unknown, IntegrationTokenServices>,
): Effect.Effect<A | Result.Result<never, string>, never, IntegrationTokenServices> {
  return read.pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(
          `the ${INTEGRATION_NAME[provider]} connection could not be read: ${causeKind(cause)}`,
        ),
        Result.fail(integrationUnavailable(provider).UNREACHABLE),
      ),
    ),
  );
}

export function admittedIntegrationOwner(
  admitted: AdmittedConversation,
): Effect.Effect<Option.Option<IntegrationOwner>, unknown, DatabaseServices> {
  const { userId, conversationId } = admitted.target;

  return Effect.map(
    readAgentHeaderOfConversation(userId, conversationId),
    Option.map((agent) => ({ organizationId: agent.organizationId, userId: admitted.caller })),
  );
}

const admittedGrant = /* @__PURE__ */ Effect.fnUntraced(function* (
  account: IntegrationAccountRef,
  admitted: AdmittedConversation,
) {
  const owner = yield* admittedIntegrationOwner(admitted);

  if (Option.isNone(owner)) {
    return Result.fail(integrationUnavailable(account.provider).NOT_CONNECTED);
  }

  return yield* accountGrant(account, owner.value);
});

export function integrationGrant(
  account: IntegrationAccountRef,
  admitted: AdmittedConversation,
): Effect.Effect<IntegrationGrantAnswer, never, IntegrationTokenServices> {
  return orUnreachable(account.provider, admittedGrant(account, admitted));
}

export function memberIntegrationGrant(
  account: IntegrationAccountRef,
  owner: IntegrationOwner,
): Effect.Effect<IntegrationGrantAnswer, never, IntegrationTokenServices> {
  return orUnreachable(account.provider, accountGrant(account, owner));
}

export function grantAccessToken(
  grant: IntegrationGrantRef,
  ask: GrantTokenAsk,
): Effect.Effect<IntegrationTokenAnswer, never, IntegrationTokenServices> {
  switch (grant.holder) {
    case INTEGRATION_GRANT_HOLDER.ACCOUNT:
      return orUnreachable(grant.provider, accountToken(grant, ask));
    case INTEGRATION_GRANT_HOLDER.SIGN_IN:
      return orUnreachable(grant.provider, signedInToken(grant.provider, grant.userId));
  }
}
