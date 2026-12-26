import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { openIntegrationInstallIntent } from "@repo/database/models/integration-installation-store";
import { hostedOperations } from "@repo/features/contract";
import type { WorkspaceLinear } from "@repo/features/linear-install-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { workspaceAs } from "../../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../../http/http-effect.js";
import { accountMiddleware, hosted } from "../../orpc/base.js";
import { handle } from "../../orpc/handle.js";
import { activeInstallations, disconnectActiveInstallation } from "../integration-installations.js";
import { LinearApp } from "./linear-app-config.js";
import { linearAuthorizeUrl, linearInstallCallback } from "./linear-install-app.js";

export interface LinearInstallProcedureSeams {
  resolveUserId: UserIdResolver;
}

const workspaceLinear = Effect.fn("web/workspaceLinear")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceLinear, HostedRefusal, DatabaseServices | LinearApp> {
  const configured = yield* (yield* LinearApp).configured(workspaceId);
  const rows = yield* activeInstallations(db, workspaceId, TRIGGER_PROVIDER.LINEAR);

  const organizations = rows.map((row) =>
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
  return yield* disconnectActiveInstallation(
    db,
    workspaceId,
    TRIGGER_PROVIDER.LINEAR,
    organizationId,
    (id) => workspaceLinear(db, id),
  );
});

export function linearInstallProcedures(seams: LinearInstallProcedureSeams) {
  const resource = hosted.workspaceLinear.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    install: handle(
      hostedOperations["workspaceLinear.install"],
      function* ({ input, db, request }) {
        const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.ADMIN);

        const settings = yield* Effect.flatMap(LinearApp, (app) =>
          app
            .workspaceSettings(workspace.id)
            .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE)),
        );

        const state = yield* hostedStoreOrUnavailable(
          openIntegrationInstallIntent(db, TRIGGER_PROVIDER.LINEAR, workspace.id),
        );

        const { origin } = new URL(request.url);

        return { url: linearAuthorizeUrl(settings.clientId, state, linearInstallCallback(origin)) };
      },
    ),
    installations: handle(
      hostedOperations["workspaceLinear.installations"],
      function* ({ input, db }) {
        const { workspace } = yield* workspaceAs(db, input.workspaceId, WORKSPACE_ROLE.MEMBER);

        return yield* workspaceLinear(db, workspace.id);
      },
    ),
    disconnect: handle(hostedOperations["workspaceLinear.disconnect"], function* ({ input, db }) {
      return yield* disconnectWorkspaceLinear(db, input.workspaceId, input.organizationId);
    }),
  });
}
