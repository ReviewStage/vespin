import { Effect } from "effect";
import { isGitHubAddress } from "../acts.js";
import {
  ACCOUNT_ASK_ACT_KIND,
  ACCOUNT_ASK_ACTS,
  WORKSPACE_ACT_KIND,
  WORKSPACE_ACTS,
} from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import { actPort } from "./base.js";
import { declaredAnswer } from "./declared-acts.js";

export interface WorkspaceProceduresDependencies {
  openExternal: (url: string, landing?: string) => Promise<void>;
  githubLanding?: string;
}

const SENTRY_ORIGIN = "https://sentry.io";

function isSentryAddress(url: string): boolean {
  return URL.canParse(url) && new URL(url).origin === SENTRY_ORIGIN;
}

const LINEAR_ORIGIN = "https://linear.app";

function isLinearAddress(url: string): boolean {
  return URL.canParse(url) && new URL(url).origin === LINEAR_ORIGIN;
}

const SLACK_ORIGIN = "https://slack.com";

function isSlackAddress(url: string): boolean {
  return URL.canParse(url) && new URL(url).origin === SLACK_ORIGIN;
}

const STRIPE_ORIGINS: readonly string[] = [
  "https://checkout.stripe.com",
  "https://billing.stripe.com",
];

function isStripeAddress(url: string): boolean {
  return URL.canParse(url) && STRIPE_ORIGINS.includes(new URL(url).origin);
}

type ConnectActs = Pick<
  HostActTable,
  | "WORKSPACE_GITHUB_CONNECT"
  | "WORKSPACE_LINEAR_INSTALL"
  | "WORKSPACE_SENTRY_INSTALL"
  | "WORKSPACE_SLACK_BOT_INSTALL"
  | "SLACK_MANAGER_APP_INSTALL_URL"
  | "SLACK_MEMBER_TOKEN_CONNECT"
  | "WORKSPACE_BILLING_SETUP"
  | "WORKSPACE_BILLING_PORTAL"
>;

export function workspaceProcedures(
  dependencies: WorkspaceProceduresDependencies,
  acts: ConnectActs,
) {
  const { openExternal, githubLanding } = dependencies;

  return {
    [WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_GITHUB_CONNECT,
        acts.WORKSPACE_GITHUB_CONNECT,
        input,
      );

      if (!isGitHubAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({
        try: () => openExternal(url, githubLanding),
        catch: () => errors.REFUSED(),
      });
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_LINEAR_INSTALL,
        acts.WORKSPACE_LINEAR_INSTALL,
        input,
      );

      if (!isLinearAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_SENTRY_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_SENTRY_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_SENTRY_INSTALL,
        acts.WORKSPACE_SENTRY_INSTALL,
        input,
      );

      if (!isSentryAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_BILLING_SETUP,
        acts.WORKSPACE_BILLING_SETUP,
        input,
      );

      if (!isStripeAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_BILLING_PORTAL,
        acts.WORKSPACE_BILLING_PORTAL,
        input,
      );

      if (!isStripeAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_SLACK_BOT_INSTALL,
        acts.WORKSPACE_SLACK_BOT_INSTALL,
        input,
      );

      if (!isSlackAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });
    }),
    [ACCOUNT_ASK_ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: actPort[
      ACCOUNT_ASK_ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL
    ].effect(function* ({ input, errors }) {
      const answer = yield* declaredAnswer(
        ACCOUNT_ASK_ACTS.SLACK_MANAGER_APP_INSTALL_URL,
        acts.SLACK_MANAGER_APP_INSTALL_URL,
        input,
      );

      if (!("url" in answer)) return yield* Effect.fail(errors.REFUSED());
      const { url, ...refused } = answer;

      if (url === null) return refused;

      if (!isSlackAddress(url)) return yield* Effect.fail(errors.REFUSED());
      yield* Effect.tryPromise({ try: () => openExternal(url), catch: () => errors.REFUSED() });

      return {};
    }),
    [ACCOUNT_ASK_ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: actPort[
      ACCOUNT_ASK_ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT
    ].effect(function* ({ input, errors }) {
      const answer = yield* declaredAnswer(
        ACCOUNT_ASK_ACTS.SLACK_MEMBER_TOKEN_CONNECT,
        acts.SLACK_MEMBER_TOKEN_CONNECT,
        input,
      );

      if (!("url" in answer) || !isSlackAddress(answer.url)) {
        return yield* Effect.fail(errors.REFUSED());
      }

      yield* Effect.tryPromise({
        try: () => openExternal(answer.url),
        catch: () => errors.REFUSED(),
      });
    }),
  };
}
