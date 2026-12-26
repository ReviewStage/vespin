import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import {
  disconnectIntegrationInstallation,
  workspaceIntegrationInstallations,
} from "@repo/database/models/integration-installation-store";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect, Option, Result } from "effect";
import { workspaceAs } from "../../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import { SentryApp } from "./sentry-app-config.js";

const workspaceSentry = Effect.fn("web/workspaceSentry")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSentry, HostedRefusal, DatabaseServices | SentryApp> {
  const app = yield* SentryApp;
  const configured = Result.isSuccess(yield* Effect.result(app.workspaceSettings(workspaceId)));
  const rows = yield* hostedStoreOrUnavailable(workspaceIntegrationInstallations(db, workspaceId));

  const installations = rows
    .filter(
      (row) =>
        row.provider === TRIGGER_PROVIDER.SENTRY &&
        row.status === INTEGRATION_INSTALLATION_STATUS.ACTIVE,
    )
    .map((row) =>
      row.accountLabel === null
        ? { installationId: row.externalId }
        : { installationId: row.externalId, account: row.accountLabel },
    );

  return { configured, installations };
});

export const readWorkspaceSentry = Effect.fn("web/readWorkspaceSentry")(function* (
  db: MemberDatabase,
  workspaceId: string,
) {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return yield* workspaceSentry(db, workspace.id);
});

export const disconnectWorkspaceSentry = Effect.fn("web/disconnectWorkspaceSentry")(function* (
  db: MemberDatabase,
  workspaceId: string,
  installationId: string,
): Effect.fn.Return<
  WorkspaceSentry & { readonly txid?: string },
  HostedRefusal,
  DatabaseServices | SentryApp
> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const before = yield* workspaceSentry(db, workspace.id);

  if (!before.installations.some((one) => one.installationId === installationId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const marked = yield* hostedStoreOrUnavailable(
    disconnectIntegrationInstallation(db, TRIGGER_PROVIDER.SENTRY, installationId, workspace.id),
  );

  const sentry = yield* workspaceSentry(db, workspace.id);

  return Option.match(marked, {
    onNone: () => sentry,
    onSome: (txid) => ({ ...sentry, txid }),
  });
});
