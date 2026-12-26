import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { InboxSetupAsk } from "@repo/features/inbox-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import type { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import type { HostedRefusal } from "../http/http-effect.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { SlackBot } from "../slack/slack-bot.js";
import type { LinearApp } from "../triggers/linear/linear-app-config.js";
import type { SentryApp } from "../triggers/sentry/sentry-app-config.js";

interface SetupConfirmReach {
  readonly db: MemberDatabase;
  readonly workspaceId: string;
}

type SetupConfirmServices =
  | DatabaseServices
  | GitHubApp
  | HostedEnvironment
  | HttpClient.HttpClient
  | ModelCatalog
  | SandboxRegistry
  | IntegrationConnect
  | LinearApp
  | SentryApp
  | SlackBot;

export type SetupConfirmWrite = Effect.Effect<void, HostedRefusal, SetupConfirmServices>;

export type SetupConfirm = (
  reach: SetupConfirmReach,
  ask: InboxSetupAsk,
) => Effect.Effect<SetupConfirmWrite, HostedRefusal, SetupConfirmServices>;
