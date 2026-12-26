import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { INTEGRATION_INSTALLATION_STATUS } from "@repo/database/integration-vocabulary";
import {
  disconnectIntegrationInstallation,
  type IntegrationInstallation,
  workspaceIntegrationInstallations,
} from "@repo/database/models/integration-installation-store";
import type { TriggerProvider } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Effect, Option } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

export const activeInstallations = Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  provider: TriggerProvider,
): Effect.fn.Return<readonly IntegrationInstallation[], HostedRefusal, DatabaseServices> {
  const rows = yield* hostedStoreOrUnavailable(workspaceIntegrationInstallations(db, workspaceId));

  return rows.filter(
    (row) => row.provider === provider && row.status === INTEGRATION_INSTALLATION_STATUS.ACTIVE,
  );
});

export const disconnectActiveInstallation = Effect.fnUntraced(function* <Read, R>(
  db: MemberDatabase,
  workspaceId: string,
  provider: TriggerProvider,
  externalId: string,
  read: (workspaceId: string) => Effect.Effect<Read, HostedRefusal, R>,
): Effect.fn.Return<
  Read | (Read & { readonly txid: string }),
  HostedRefusal,
  DatabaseServices | R
> {
  const { workspace } = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);
  const before = yield* activeInstallations(db, workspace.id, provider);

  if (!before.some((row) => row.externalId === externalId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const marked = yield* hostedStoreOrUnavailable(
    disconnectIntegrationInstallation(db, provider, externalId, workspace.id),
  );

  const after = yield* read(workspace.id);

  return Option.match(marked, {
    onNone: () => after,
    onSome: (txid) => ({ ...after, txid }),
  });
});
