import { Database } from "@repo/database/core/query";
import {
  agentRunnerRecord,
  baseSnapshotTable,
  sandboxOwnerTable,
  workspaceSeedTable,
} from "@repo/database/schemas";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentTable } from "@repo/database/schemas/agent";
import { agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { agentSessionSandboxTable } from "@repo/database/schemas/agent-session-sandbox";
import { attachment } from "@repo/database/schemas/attachment";
import { member, organization, user } from "@repo/database/schemas/auth";
import { device } from "@repo/database/schemas/device";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { pushDevice } from "@repo/database/schemas/push-device";
import { slackInstallation } from "@repo/database/schemas/slack-installation";
import { messages } from "@repo/database/schemas/storage";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, count, desc, eq, inArray, like, or } from "drizzle-orm";
import { DateTime, Effect } from "effect";
import { USER_ROLE } from "../admin/admin-access.js";

export const SCRATCH = {
  USER_ID: "0b6c6f63-5e1a-4f0e-9c7e-5a4e2e2d7a11",
  WORKSPACE_ID: "0b6c6f63-5e1a-4f0e-9c7e-5a4e2e2d7a12",
  MEMBER_ID: "0b6c6f63-5e1a-4f0e-9c7e-5a4e2e2d7a13",
  NAME: "Sandbox path check",
  EMAIL: "sandbox-path-check@vespin.invalid",
  SLUG: "sandbox-path-check",
} as const;

const IMAGE_TYPE = "image/%";

export const scratchAccountOpened = Effect.gen(function* () {
  const db = yield* Database;
  const now = yield* DateTime.nowAsDate;

  yield* db
    .insert(user)
    .values({
      id: SCRATCH.USER_ID,
      name: SCRATCH.NAME,
      email: SCRATCH.EMAIL,
      emailVerified: true,
      role: USER_ROLE.ADMIN,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  yield* db
    .insert(organization)
    .values({ id: SCRATCH.WORKSPACE_ID, name: SCRATCH.NAME, slug: SCRATCH.SLUG, createdAt: now })
    .onConflictDoNothing();
  yield* db
    .insert(member)
    .values({
      id: SCRATCH.MEMBER_ID,
      organizationId: SCRATCH.WORKSPACE_ID,
      userId: SCRATCH.USER_ID,
      role: WORKSPACE_ROLE.OWNER,
      createdAt: now,
    })
    .onConflictDoNothing();
});

export const scratchAccountDeleted = Effect.gen(function* () {
  const db = yield* Database;

  yield* db.delete(organization).where(eq(organization.id, SCRATCH.WORKSPACE_ID));
  yield* db.delete(user).where(eq(user.id, SCRATCH.USER_ID));
});

const countOf = (rows: readonly { readonly n: number }[]) => rows[0]?.n ?? 0;

export const scratchReach = Effect.gen(function* () {
  const db = yield* Database;
  const byUser = eq(pushDevice.userId, SCRATCH.USER_ID);

  return {
    pushDevices: countOf(yield* db.select({ n: count() }).from(pushDevice).where(byUser)),
    devices: countOf(
      yield* db.select({ n: count() }).from(device).where(eq(device.userId, SCRATCH.USER_ID)),
    ),
    providerKeys: countOf(
      yield* db
        .select({ n: count() })
        .from(accountProviderKey)
        .where(eq(accountProviderKey.userId, SCRATCH.USER_ID)),
    ),
    slackInstallations: countOf(
      yield* db
        .select({ n: count() })
        .from(slackInstallation)
        .where(eq(slackInstallation.organizationId, SCRATCH.WORKSPACE_ID)),
    ),
    githubInstallations: countOf(
      yield* db
        .select({ n: count() })
        .from(githubInstallation)
        .where(eq(githubInstallation.organizationId, SCRATCH.WORKSPACE_ID)),
    ),
  };
});

export const agentPayerOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ payer: agentTable.payer, model: agentTable.model })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    return row;
  });

export const latestPictureOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ id: attachment.id })
      .from(attachment)
      .where(
        and(
          eq(attachment.conversationId, conversationId),
          like(attachment.contentType, IMAGE_TYPE),
        ),
      )
      .orderBy(desc(attachment.createdAt))
      .limit(1);

    return row?.id;
  });

export const finalMessageOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ parts: messages.parts })
      .from(messages)
      .where(
        and(eq(messages.conversationId, conversationId), eq(messages.role, MESSAGE_ROLE.ASSISTANT)),
      )
      .orderBy(desc(messages.seq))
      .limit(1);

    return (row?.parts ?? [])
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n");
  });

export interface SyntheticSessionRow {
  readonly sessionId: string;
  readonly agentId: string;
  readonly provider: string;
  readonly instanceId: string;
}

export const syntheticSessionPlanted = (row: SyntheticSessionRow) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* DateTime.nowAsDate;

    yield* db
      .insert(agentSessionSandboxTable)
      .values({ ...row, namespace: "", recordedAt: now })
      .onConflictDoNothing();
  });

export const sessionRowOf = (sessionId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({
        namespace: agentSessionSandboxTable.namespace,
        instanceId: agentSessionSandboxTable.instanceId,
        snapshotId: agentSessionSandboxTable.snapshotId,
        snapshotAt: agentSessionSandboxTable.snapshotAt,
      })
      .from(agentSessionSandboxTable)
      .where(eq(agentSessionSandboxTable.sessionId, sessionId));

    return row;
  });

export const syntheticSessionDeleted = (sessionId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    yield* db
      .delete(agentSessionSandboxTable)
      .where(
        and(
          eq(agentSessionSandboxTable.sessionId, sessionId),
          eq(agentSessionSandboxTable.namespace, ""),
        ),
      );
  });

export const namespaceInstanceIds = (namespace: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const rows = yield* db
      .select({ instanceId: agentSessionSandboxTable.instanceId })
      .from(agentSessionSandboxTable)
      .where(eq(agentSessionSandboxTable.namespace, namespace));

    return rows.map((row) => row.instanceId);
  });

export const scratchOwnedInstanceIds = Effect.gen(function* () {
  const db = yield* Database;

  const agents = db
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(
      or(
        eq(agentTable.userId, SCRATCH.USER_ID),
        eq(agentTable.organizationId, SCRATCH.WORKSPACE_ID),
      ),
    );

  const owned = yield* db
    .select({ id: sandboxOwnerTable.sandboxName })
    .from(sandboxOwnerTable)
    .where(
      or(
        eq(sandboxOwnerTable.userId, SCRATCH.USER_ID),
        eq(sandboxOwnerTable.organizationId, SCRATCH.WORKSPACE_ID),
        inArray(sandboxOwnerTable.agentId, agents),
      ),
    );

  const sessions = yield* db
    .select({ id: agentSessionSandboxTable.instanceId })
    .from(agentSessionSandboxTable)
    .where(inArray(agentSessionSandboxTable.agentId, agents));

  const held = yield* db
    .select({ id: agentSandboxTable.sandboxName })
    .from(agentSandboxTable)
    .where(inArray(agentSandboxTable.agentId, agents));

  return [...new Set([...owned, ...sessions, ...held].map((row) => row.id))];
});

export const rowsNaming = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [session] = yield* db
      .select({ n: count() })
      .from(agentSessionSandboxTable)
      .where(
        or(
          eq(agentSessionSandboxTable.instanceId, id),
          eq(agentSessionSandboxTable.snapshotId, id),
        ),
      );

    const [seed] = yield* db
      .select({ n: count() })
      .from(workspaceSeedTable)
      .where(or(eq(workspaceSeedTable.snapshotId, id), eq(workspaceSeedTable.baseSnapshotId, id)));

    const [base] = yield* db
      .select({ n: count() })
      .from(baseSnapshotTable)
      .where(eq(baseSnapshotTable.snapshotId, id));

    const owners = yield* db
      .select({
        organizationId: sandboxOwnerTable.organizationId,
        agentId: sandboxOwnerTable.agentId,
        createdAt: sandboxOwnerTable.createdAt,
      })
      .from(sandboxOwnerTable)
      .where(eq(sandboxOwnerTable.sandboxName, id));

    const holds = yield* db
      .select({
        agentId: agentSandboxTable.agentId,
        state: agentSandboxTable.state,
        usedAt: agentSandboxTable.usedAt,
      })
      .from(agentSandboxTable)
      .where(eq(agentSandboxTable.sandboxName, id));

    const [runners] = yield* db
      .select({ n: count() })
      .from(agentRunnerRecord)
      .where(eq(agentRunnerRecord.sandboxName, id));

    return {
      blocking: {
        agentSessionSandbox: session?.n ?? 0,
        workspaceSeed: seed?.n ?? 0,
        baseSnapshot: base?.n ?? 0,
      },
      evidence: {
        sandboxOwner: owners.map((row) => ({
          organizationId: row.organizationId,
          agentId: row.agentId ?? "none: a workspace seed builder's",
          createdAt: row.createdAt.toISOString(),
        })),
        agentSandbox: holds.map((row) => ({
          agentId: row.agentId,
          state: row.state,
          usedAt: row.usedAt.toISOString(),
        })),
        agentRunnerRecords: runners?.n ?? 0,
      },
    };
  });

export interface SnapshotScope {
  readonly namespace: string;
  readonly provider: string;
  readonly snapshotId: string;
}

const sessionsNamingIn = (scope: SnapshotScope) =>
  and(
    eq(agentSessionSandboxTable.snapshotId, scope.snapshotId),
    eq(agentSessionSandboxTable.namespace, scope.namespace),
    eq(agentSessionSandboxTable.provider, scope.provider),
  );

const seedsNamingIn = (scope: SnapshotScope) =>
  and(
    eq(workspaceSeedTable.snapshotId, scope.snapshotId),
    eq(workspaceSeedTable.namespace, scope.namespace),
    eq(workspaceSeedTable.provider, scope.provider),
  );

export const baseRowsNaming = (snapshotId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({
        provider: baseSnapshotTable.provider,
        namespace: baseSnapshotTable.namespace,
        snapshotId: baseSnapshotTable.snapshotId,
      })
      .from(baseSnapshotTable)
      .where(eq(baseSnapshotTable.snapshotId, snapshotId)),
  );

export const snapshotRowsIn = (scope: SnapshotScope) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const sessions = yield* db
      .select({
        sessionId: agentSessionSandboxTable.sessionId,
        agentId: agentSessionSandboxTable.agentId,
        instanceId: agentSessionSandboxTable.instanceId,
        snapshotAt: agentSessionSandboxTable.snapshotAt,
      })
      .from(agentSessionSandboxTable)
      .where(sessionsNamingIn(scope));

    const seeds = yield* db
      .select({
        organizationId: workspaceSeedTable.organizationId,
        builtAt: workspaceSeedTable.builtAt,
      })
      .from(workspaceSeedTable)
      .where(seedsNamingIn(scope));

    return { sessions, seeds };
  });

export const snapshotRowsForgotten = (scope: SnapshotScope) =>
  Effect.gen(function* () {
    const db = yield* Database;

    yield* db.delete(agentSessionSandboxTable).where(sessionsNamingIn(scope));
    yield* db.delete(workspaceSeedTable).where(seedsNamingIn(scope));
  });
