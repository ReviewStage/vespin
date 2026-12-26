import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import {
  disconnectIntegrationInstallation,
  openIntegrationInstallIntent,
  workspaceIntegrationInstallations,
} from "@repo/database/models/integration-installation-store";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect, Option, Result } from "effect";
import { workspaceAs } from "../../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../../http/http-effect.js";
import { accountMiddleware, hosted } from "../../orpc/base.js";
import { LinearApp } from "./linear-app-config.js";
import { linearAuthorizeUrl, linearInstallCallback } from "./linear-install-app.js";

export interface LinearInstallProcedureSeams {
  resolveUserId: UserIdResolver;
}

const workspaceLinear = Effect.fn("web/workspaceLinear")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceLinear, HostedRefusal, DatabaseServices | LinearApp> {
  const app = yield* LinearApp;
  const configured = Result.isSuccess(yield* Effect.result(app.workspaceSettings(workspaceId)));
  const rows = yield* hostedStoreOrUnavailable(workspaceIntegrationInstallations(db, workspaceId));

  const organizations = rows
    .filter(
      (row) =>
        row.provider === TRIGGER_PROVIDER.LINEAR &&
        row.status === INTEGRATION_INSTALLATION_STATUS.ACTIVE,
    )
    .map((row) =>
      row.accountLabel === null
        ? { organizationId: row.externalId }
        : { organizationId: row.externalId, name: row.accountLabel },
    );

  return { configured, organizations };
});

const disconnectWorkspaceLinear = Effect.fn("web/disconnectWorkspaceLinear")(function* (
  db: MemberDatabase,
  workspaceId: string,
  organizationId: string,
): Effect.fn.Return<
  WorkspaceLinear & { readonly txid?: string },
  HostedRefusal,
  DatabaseServices | LinearApp
> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const before = yield* workspaceLinear(db, workspace.id);

  if (!before.organizations.some((one) => one.organizationId === organizationId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const marked = yield* hostedStoreOrUnavailable(
    disconnectIntegrationInstallation(db, TRIGGER_PROVIDER.LINEAR, organizationId, workspace.id),
  );

  const linear = yield* workspaceLinear(db, workspace.id);

  return Option.match(marked, {
    onNone: () => linear,
    onSome: (txid) => ({ ...linear, txid }),
  });
});

export function linearInstallProcedures(seams: LinearInstallProcedureSeams) {
  const resource = hosted.workspaceLinear.use(accountMiddleware(seams.resolveUserId));

  return {
    install: resource.install.effect(function* ({ input, context }) {
      const { workspace } = yield* workspaceAs(context.db, input.workspaceId, WORKSPACE_ROLE.ADMIN);

      const settings = yield* Effect.flatMap(LinearApp, (app) =>
        app.workspaceSettings(workspace.id).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE)),
      );

      const state = yield* hostedStoreOrUnavailable(
        openIntegrationInstallIntent(context.db, TRIGGER_PROVIDER.LINEAR, workspace.id),
      );

      const { origin } = new URL(context.request.url);

      return { url: linearAuthorizeUrl(settings.clientId, state, linearInstallCallback(origin)) };
    }),
    installations: resource.installations.effect(function* ({ input, context }) {
      const { workspace } = yield* workspaceAs(
        context.db,
        input.workspaceId,
        WORKSPACE_ROLE.MEMBER,
      );

      return yield* workspaceLinear(context.db, workspace.id);
    }),
    disconnect: resource.disconnect.effect(function* ({ input, context }) {
      return yield* disconnectWorkspaceLinear(context.db, input.workspaceId, input.organizationId);
    }),
  };
}
