import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentEnvironmentVariable } from "../schemas/agent-environment-variable.js";
import { customMcpServer } from "../schemas/custom-mcp-server.js";
import { slackConfigToken } from "../schemas/slack-config-token.js";
import { slackInstallation, slackMember } from "../schemas/slack-installation.js";
import { slackManagerApp } from "../schemas/slack-manager-app.js";
import { workspaceEnvironmentVariable } from "../schemas/workspace-environment-variable.js";
import {
  type AgentVariableOwner,
  type CustomMcpCredentialOwner,
  SLACK_CONFIG_TOKEN,
  SLACK_MANAGER_SECRET,
  type SlackBotTokenOwner,
  type SlackConfigTokenKind,
  type SlackConfigTokenOwner,
  type SlackManagerAppOwner,
  type SlackManagerSecret,
  type SlackMemberTokenOwner,
  type WorkspaceVariableOwner,
  type WrappedDataKey,
} from "./provider-key-seal.js";
import type { TaskStoreEffect } from "./task-store.js";

export type WrappedRow<Owner> = Owner & WrappedDataKey;

export type CustomMcpCredentialRow = WrappedRow<CustomMcpCredentialOwner> & { readonly id: string };

export type SealedColumnRow<Owner> = Owner & { readonly column: string };

const WROTE = { wrote: sql<number>`1` };

function wroteAny(rows: readonly unknown[]): boolean {
  return rows.length > 0;
}

export function listEveryWorkspaceVariable(): TaskStoreEffect<
  readonly WrappedRow<WorkspaceVariableOwner>[]
> {
  const variable = workspaceEnvironmentVariable;

  return Database.use((db) =>
    db
      .select({
        organizationId: variable.organizationId,
        name: variable.name,
        keyVersion: variable.keyVersion,
        sealedDataKey: variable.sealedDataKey,
      })
      .from(variable)
      .where(isNull(variable.agentId)),
  );
}

export function rewrapWorkspaceVariableRow(
  row: WrappedRow<WorkspaceVariableOwner>,
  wrapped: WrappedDataKey,
): TaskStoreEffect<boolean> {
  const variable = workspaceEnvironmentVariable;

  return Effect.map(
    Database.use((db) =>
      db
        .update(variable)
        .set(wrapped)
        .where(
          and(
            eq(variable.organizationId, row.organizationId),
            isNull(variable.agentId),
            eq(variable.name, row.name),
            eq(variable.sealedDataKey, row.sealedDataKey),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

export function listEveryAgentVariable(): TaskStoreEffect<
  readonly WrappedRow<AgentVariableOwner>[]
> {
  const variable = agentEnvironmentVariable;

  return Database.use((db) =>
    db
      .select({
        organizationId: agentTable.organizationId,
        agentId: variable.agentId,
        name: variable.name,
        keyVersion: variable.keyVersion,
        sealedDataKey: variable.sealedDataKey,
      })
      .from(variable)
      .innerJoin(agentTable, eq(agentTable.id, variable.agentId)),
  );
}

export function rewrapAgentVariableRow(
  row: WrappedRow<AgentVariableOwner>,
  wrapped: WrappedDataKey,
): TaskStoreEffect<boolean> {
  const variable = agentEnvironmentVariable;

  return Effect.map(
    Database.use((db) =>
      db
        .update(variable)
        .set(wrapped)
        .where(
          and(
            eq(variable.agentId, row.agentId),
            eq(variable.name, row.name),
            eq(variable.sealedDataKey, row.sealedDataKey),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

export function listEveryCustomMcpCredential(): TaskStoreEffect<readonly CustomMcpCredentialRow[]> {
  return Database.use((db) =>
    db
      .select({
        id: customMcpServer.id,
        userId: customMcpServer.userId,
        serverId: customMcpServer.sealedServerId,
        keyVersion: sql<number>`${customMcpServer.keyVersion}`,
        sealedDataKey: sql<string>`${customMcpServer.sealedDataKey}`,
      })
      .from(customMcpServer)
      .where(isNotNull(customMcpServer.sealedCredential)),
  );
}

export function rewrapCustomMcpCredentialRow(
  row: CustomMcpCredentialRow,
  wrapped: WrappedDataKey,
): TaskStoreEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .update(customMcpServer)
        .set(wrapped)
        .where(
          and(eq(customMcpServer.id, row.id), eq(customMcpServer.sealedDataKey, row.sealedDataKey)),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

export function listEverySlackBotToken(): TaskStoreEffect<
  readonly WrappedRow<SlackBotTokenOwner>[]
> {
  return Database.use((db) =>
    db
      .select({
        organizationId: slackInstallation.organizationId,
        teamId: slackInstallation.teamId,
        keyVersion: sql<number>`${slackInstallation.botKeyVersion}`,
        sealedDataKey: sql<string>`${slackInstallation.botSealedDataKey}`,
      })
      .from(slackInstallation)
      .where(isNotNull(slackInstallation.botSealedToken)),
  );
}

export function rewrapSlackBotTokenRow(
  row: WrappedRow<SlackBotTokenOwner>,
  wrapped: WrappedDataKey,
): TaskStoreEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .update(slackInstallation)
        .set({ botKeyVersion: wrapped.keyVersion, botSealedDataKey: wrapped.sealedDataKey })
        .where(
          and(
            eq(slackInstallation.organizationId, row.organizationId),
            eq(slackInstallation.botSealedDataKey, row.sealedDataKey),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

const MANAGER_COLUMN = {
  [SLACK_MANAGER_SECRET.CLIENT_SECRET]: "sealedClientSecret",
  [SLACK_MANAGER_SECRET.SIGNING_SECRET]: "sealedSigningSecret",
  [SLACK_MANAGER_SECRET.BOT_TOKEN]: "sealedBotToken",
} as const satisfies Record<SlackManagerSecret, keyof typeof slackManagerApp.$inferSelect>;

export function listEverySlackManagerSecret(
  which: SlackManagerSecret,
): TaskStoreEffect<readonly SealedColumnRow<SlackManagerAppOwner>[]> {
  const column = slackManagerApp[MANAGER_COLUMN[which]];

  return Database.use((db) =>
    db
      .select({
        organizationId: slackManagerApp.organizationId,
        agentId: slackManagerApp.agentId,
        appId: slackManagerApp.appId,
        column: sql<string>`${column}`,
      })
      .from(slackManagerApp)
      .where(isNotNull(column)),
  );
}

export function rewrapSlackManagerSecretRow(
  which: SlackManagerSecret,
  row: SealedColumnRow<SlackManagerAppOwner>,
  rewrapped: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .update(slackManagerApp)
        .set({ [MANAGER_COLUMN[which]]: rewrapped })
        .where(
          and(
            eq(slackManagerApp.agentId, row.agentId),
            eq(slackManagerApp[MANAGER_COLUMN[which]], row.column),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

const CONFIG_COLUMN = {
  [SLACK_CONFIG_TOKEN.ACCESS]: "sealedAccessToken",
  [SLACK_CONFIG_TOKEN.REFRESH]: "sealedRefreshToken",
} as const satisfies Record<SlackConfigTokenKind, keyof typeof slackConfigToken.$inferSelect>;

export function listEverySlackConfigToken(
  which: SlackConfigTokenKind,
): TaskStoreEffect<readonly SealedColumnRow<SlackConfigTokenOwner>[]> {
  return Database.use((db) =>
    db
      .select({
        organizationId: slackConfigToken.organizationId,
        userId: slackConfigToken.userId,
        teamId: slackConfigToken.teamId,
        column: slackConfigToken[CONFIG_COLUMN[which]],
      })
      .from(slackConfigToken),
  );
}

export function rewrapSlackConfigTokenRow(
  which: SlackConfigTokenKind,
  row: SealedColumnRow<SlackConfigTokenOwner>,
  rewrapped: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .update(slackConfigToken)
        .set({ [CONFIG_COLUMN[which]]: rewrapped })
        .where(
          and(
            eq(slackConfigToken.organizationId, row.organizationId),
            eq(slackConfigToken.userId, row.userId),
            eq(slackConfigToken[CONFIG_COLUMN[which]], row.column),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}

export function listEverySlackMemberToken(): TaskStoreEffect<
  readonly SealedColumnRow<SlackMemberTokenOwner>[]
> {
  return Database.use((db) =>
    db
      .select({
        organizationId: slackMember.organizationId,
        userId: slackMember.userId,
        teamId: slackInstallation.teamId,
        column: sql<string>`${slackMember.sealedUserToken}`,
      })
      .from(slackMember)
      .innerJoin(
        slackInstallation,
        eq(slackInstallation.organizationId, slackMember.organizationId),
      )
      .where(isNotNull(slackMember.sealedUserToken)),
  );
}

export function rewrapSlackMemberTokenRow(
  row: SealedColumnRow<SlackMemberTokenOwner>,
  rewrapped: string,
): TaskStoreEffect<boolean> {
  return Effect.map(
    Database.use((db) =>
      db
        .update(slackMember)
        .set({ sealedUserToken: rewrapped })
        .where(
          and(
            eq(slackMember.organizationId, row.organizationId),
            eq(slackMember.userId, row.userId),
            eq(slackMember.sealedUserToken, row.column),
          ),
        )
        .returning(WROTE),
    ),
    wroteAny,
  );
}
