import { queryBuilder } from "@repo/database/core/query";
import { selfScope, workspaceScope } from "@repo/database/core/scope";
import { integrationConnection } from "@repo/database/schemas/integration";
import { TOPIC } from "@repo/database/sync/notification";
import { integrationConnectionSync, memberSync } from "@repo/database/sync/tables";
import { INTEGRATION_STATUSES_READ } from "@repo/features/integration-live";
import { INTEGRATION_PROVIDER_LIST } from "@repo/features/integration-wire";
import { and, eq, sql } from "drizzle-orm";
import { Clock, Effect } from "effect";
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { accountIntegrationConnect } from "../../integrations/integration-connect.js";
import { storedStatusWord } from "../../integrations/integration-store.js";
import { signInIssuedSince } from "../../integrations/integrations-app.js";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, QUIET_LOOK } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

export const integrationStatusesRead = bindLiveRead(INTEGRATION_STATUSES_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [integrationConnectionSync, memberSync],
  look: QUIET_LOOK,
  topics: ({ userId }) => [[TOPIC.ACCOUNT_INTEGRATIONS, userId]],
  statements: ({ userId, workspaceId, issuedSince }, viewer) => ({
    connections: liveRowsStatement(
      INTEGRATION_STATUSES_READ.parts.connections,
      {
        ordered: false,
        columns: {
          id: integrationConnection.id,
          connection: integrationConnection.connectionName,
          provider: integrationConnection.provider,
          label: integrationConnection.label,
          status: storedStatusWord(instantParam(issuedSince)),
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(integrationConnection)
          .where(
            workspaceId === ""
              ? and(
                  selfScope(viewer, integrationConnection.userId),
                  sql`${integrationConnection.organizationId} = home_workspace_of(${userId})`,
                )
              : and(
                  eq(integrationConnection.organizationId, workspaceId),
                  selfScope(viewer, integrationConnection.userId),
                  workspaceScope(viewer, workspaceId),
                ),
          ),
    ),
  }),
  serve: () =>
    Effect.map(Clock.currentTimeMillis, (now) => ({ issuedSince: String(signInIssuedSince(now)) })),
  beside: ({ params }) =>
    Effect.map(hostedStoreOrUnavailable(accountIntegrationConnect(params.userId)), (connect) => {
      const offered = INTEGRATION_PROVIDER_LIST.filter((provider) => connect[provider].configured);

      return {
        offered,
        multiple: offered.filter((provider) => connect[provider].multipleAccounts),
      };
    }),
});
