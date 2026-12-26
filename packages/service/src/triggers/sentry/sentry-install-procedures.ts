import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import { hostedOperations } from "@repo/features/contract";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { workspaceAs } from "../../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../../http/http-effect.js";
import { accountMiddleware, hosted } from "../../orpc/base.js";
import { handle } from "../../orpc/handle.js";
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

  return resource.router({
    install: handle(hostedOperations["workspaceSentry.install"], function* ({ input, db }) {
      const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.ADMIN);
      const settings = yield* settingsOrUnavailable(workspace.id);

      const state = yield* hostedStoreOrUnavailable(
        openIntegrationInstallIntent(db, TRIGGER_PROVIDER.SENTRY, workspace.id),
      );

      return { url: installUrl(settings, state) };
    }),
    installations: handle(
      hostedOperations["workspaceSentry.installations"],
      function* ({ input, db }) {
        return yield* readWorkspaceSentry(db, input.workspaceId);
      },
    ),
    disconnect: handle(hostedOperations["workspaceSentry.disconnect"], function* ({ input, db }) {
      return yield* disconnectWorkspaceSentry(db, input.workspaceId, input.installationId);
    }),
  });
}
