import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { and, desc, eq, isNull } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { GITHUB_INSTALLATION_STATUS } from "../github-installation-vocabulary.js";
import { account, member } from "../schemas/auth.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubMentionAgent } from "../schemas/github-mention.js";
import type { TaskStoreEffect } from "./task-store.js";

const MentionPlaceSchema = Schema.Struct({
  repository: Schema.String,
  number: Schema.Number,
});

export type GitHubMentionPlace = typeof MentionPlaceSchema.Type;

const findInstallationWorkspace = SqlSchema.findOneOption({
  Request: Schema.Number,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (installationId) =>
    Database.use((db) =>
      db
        .select({ organizationId: githubInstallation.organizationId })
        .from(githubInstallation)
        .where(
          and(
            eq(githubInstallation.installationId, installationId),
            eq(githubInstallation.status, GITHUB_INSTALLATION_STATUS.ACTIVE),
          ),
        ),
    ),
});

const findMentionMember = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, githubUserId: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ organizationId, githubUserId }) =>
    Database.use((db) =>
      db
        .select({ userId: member.userId })
        .from(member)
        .innerJoin(account, eq(account.userId, member.userId))
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(account.providerId, SOCIAL_PROVIDER.GITHUB),
            eq(account.accountId, githubUserId),
          ),
        )
        .orderBy(desc(account.updatedAt))
        .limit(1),
    ),
});

const insertMentionAgent = SqlSchema.void({
  Request: Schema.Struct({
    agentId: Schema.String,
    userId: Schema.String,
    repository: Schema.String,
    number: Schema.Number,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(githubMentionAgent)
        .values({
          agentId: row.agentId,
          userId: row.userId,
          repository: row.repository,
          number: row.number,
          createdAt: row.now,
        })
        .onConflictDoNothing(),
    ),
});

const claimMentionTurn = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, turnId: Schema.String }),
  Result: MentionPlaceSchema,
  execute: ({ agentId, turnId }) =>
    Database.use((db) =>
      db
        .update(githubMentionAgent)
        .set({ postedTurnId: turnId })
        .where(
          and(eq(githubMentionAgent.agentId, agentId), isNull(githubMentionAgent.postedTurnId)),
        )
        .returning({
          repository: githubMentionAgent.repository,
          number: githubMentionAgent.number,
        }),
    ),
});

const releaseMentionTurn = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, turnId: Schema.String }),
  execute: ({ agentId, turnId }) =>
    Database.use((db) =>
      db
        .update(githubMentionAgent)
        .set({ postedTurnId: null })
        .where(
          and(eq(githubMentionAgent.agentId, agentId), eq(githubMentionAgent.postedTurnId, turnId)),
        ),
    ),
});

export function githubMentionWorkspace(
  installationId: number,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(findInstallationWorkspace(installationId), (found) =>
    Option.map(found, (row) => row.organizationId),
  );
}

export function githubMentionMember(
  organizationId: string,
  githubUserId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(findMentionMember({ organizationId, githubUserId }), (found) =>
    Option.map(found, (row) => row.userId),
  );
}

export function recordGitHubMentionAgent(
  started: { readonly agentId: string; readonly userId: string } & GitHubMentionPlace,
): TaskStoreEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => insertMentionAgent({ ...started, now }));
}

export function claimGitHubMentionTurn(
  agentId: string,
  turnId: string,
): TaskStoreEffect<Option.Option<GitHubMentionPlace>> {
  return claimMentionTurn({ agentId, turnId });
}

export function releaseGitHubMentionTurn(claimed: {
  readonly agentId: string;
  readonly turnId: string;
}): TaskStoreEffect<void> {
  return releaseMentionTurn(claimed);
}
