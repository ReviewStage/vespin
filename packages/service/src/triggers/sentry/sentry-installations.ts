import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import { TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect } from "effect";
import { workspaceAs } from "../../accounts/workspace-access.js";
import type { HostedRefusal } from "../../http/http-effect.js";
import { activeInstallations, disconnectActiveInstallation } from "../integration-installations.js";
import { SentryApp } from "./sentry-app-config.js";

const workspaceSentry = Effect.fn("web/workspaceSentry")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<WorkspaceSentry, HostedRefusal, DatabaseServices | SentryApp> {
  const configured = yield* (yield* SentryApp).configured(workspaceId);
  const rows = yield* activeInstallations(db, workspaceId, TRIGGER_PROVIDER.SENTRY);

  const installations = rows.map((row) =>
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
  return yield* disconnectActiveInstallation(
    db,
    workspaceId,
    TRIGGER_PROVIDER.SENTRY,
    installationId,
    (id) => workspaceSentry(db, id),
  );
});
