import { Effect } from "effect";
import { isGitHubAddress } from "../acts.js";
import {
  ACCOUNT_ASK_ACT_KIND,
  ACCOUNT_ASK_ACTS,
  WORKSPACE_ACT_KIND,
  WORKSPACE_ACTS,
} from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import type { OpenExternal } from "../host-kernel.js";
import { openAddress } from "../open-address.js";
import { actPort } from "./base.js";
import { declaredAnswer } from "./declared-acts.js";

export interface WorkspaceProceduresDependencies {
  openExternal: OpenExternal;
  githubLanding?: string;
  integrationLanding?: string;
}

const SENTRY_ORIGINS: readonly string[] = ["https://sentry.io"];

const LINEAR_ORIGINS: readonly string[] = ["https://linear.app"];

const SLACK_ORIGINS: readonly string[] = ["https://slack.com"];

const STRIPE_ORIGINS: readonly string[] = [
  "https://checkout.stripe.com",
  "https://billing.stripe.com",
];

function isAt(origins: readonly string[], url: string): boolean {
  return URL.canParse(url) && origins.includes(new URL(url).origin);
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
  const { openExternal, githubLanding, integrationLanding } = dependencies;

  const opened = <E>(url: string, allowed: boolean, refused: () => E, landing?: string) =>
    allowed
      ? Effect.mapError(openAddress(openExternal, url, landing), () => refused())
      : Effect.fail(refused());

  return {
    [WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_GITHUB_CONNECT
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_GITHUB_CONNECT,
        acts.WORKSPACE_GITHUB_CONNECT,
        input,
      );

      yield* opened(url, isGitHubAddress(url), () => errors.REFUSED(), githubLanding);
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_LINEAR_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_LINEAR_INSTALL,
        acts.WORKSPACE_LINEAR_INSTALL,
        input,
      );

      yield* opened(url, isAt(LINEAR_ORIGINS, url), () => errors.REFUSED(), integrationLanding);
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_SENTRY_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_SENTRY_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_SENTRY_INSTALL,
        acts.WORKSPACE_SENTRY_INSTALL,
        input,
      );

      yield* opened(url, isAt(SENTRY_ORIGINS, url), () => errors.REFUSED(), integrationLanding);
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_BILLING_SETUP
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_BILLING_SETUP,
        acts.WORKSPACE_BILLING_SETUP,
        input,
      );

      yield* opened(url, isAt(STRIPE_ORIGINS, url), () => errors.REFUSED());
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_BILLING_PORTAL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_BILLING_PORTAL,
        acts.WORKSPACE_BILLING_PORTAL,
        input,
      );

      yield* opened(url, isAt(STRIPE_ORIGINS, url), () => errors.REFUSED());
    }),
    [WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL]: actPort[
      WORKSPACE_ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL
    ].effect(function* ({ input, errors }) {
      const url = yield* declaredAnswer(
        WORKSPACE_ACTS.WORKSPACE_SLACK_BOT_INSTALL,
        acts.WORKSPACE_SLACK_BOT_INSTALL,
        input,
      );

      yield* opened(url, isAt(SLACK_ORIGINS, url), () => errors.REFUSED(), integrationLanding);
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

      yield* opened(url, isAt(SLACK_ORIGINS, url), () => errors.REFUSED());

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

      if (!("url" in answer)) return yield* Effect.fail(errors.REFUSED());
      yield* opened(
        answer.url,
        isAt(SLACK_ORIGINS, answer.url),
        () => errors.REFUSED(),
        integrationLanding,
      );
    }),
  };
}
