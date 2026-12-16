import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { Effect } from "effect";
import { managedWorkspace } from "../../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../../http/http-effect.js";
import { accountMiddleware, hosted } from "../../orpc/base.js";
import { SentryApp, type SentryAppSettings } from "./sentry-app-config.js";
import { SENTRY_ORIGIN } from "./sentry-install-app.js";
import { disconnectWorkspaceSentry, readWorkspaceSentry } from "./sentry-installations.js";

const INSTALL_STATE_QUERY = "state";

export interface SentryInstallProcedureSeams {
  resolveUserId: UserIdResolver;
}

const settingsOrUnavailable = (workspaceId: string) =>
  Effect.flatMap(SentryApp, (app) =>
    app.workspaceSettings(workspaceId).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE)),
  );

function installUrl(settings: SentryAppSettings, state: string): string {
  const url = new URL(
    `/sentry-apps/${encodeURIComponent(settings.slug)}/external-install/`,
    SENTRY_ORIGIN,
  );

  url.searchParams.set(INSTALL_STATE_QUERY, state);

  return url.toString();
}

export function sentryInstallProcedures(seams: SentryInstallProcedureSeams) {
  const resource = hosted.workspaceSentry.use(accountMiddleware(seams.resolveUserId));

  return {
    install: resource.install.effect(function* ({ input, context }) {
      const workspace = yield* managedWorkspace(context.userId, input.workspaceId);
      const settings = yield* settingsOrUnavailable(workspace.id);

      const state = yield* hostedStoreOrUnavailable(
        openIntegrationInstallIntent(TRIGGER_PROVIDER.SENTRY, context.userId, workspace.id),
      );

      return { url: installUrl(settings, state) };
    }),
    installations: resource.installations.effect(function* ({ input, context }) {
      return yield* readWorkspaceSentry(context.userId, input.workspaceId);
    }),
    disconnect: resource.disconnect.effect(function* ({ input, context }) {
      return yield* disconnectWorkspaceSentry(
        context.userId,
        input.workspaceId,
        input.installationId,
      );
    }),
  };
}
