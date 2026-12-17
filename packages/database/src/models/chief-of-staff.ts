import { randomUUID } from "node:crypto";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { and, eq, isNotNull, notExists, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import type { ConversationRuntime } from "../storage-vocabulary.js";
import { createAgent } from "./agent-store.js";

const CHIEF_OF_STAFF_NAME = "Chief of Staff";

const CHIEF_OF_STAFF_FACE: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.GHOST,
  color: MANAGER_FACE_COLOR.BLUE,
  emoji: "👨‍💼",
};

export interface ChiefOfStaffChoice {
  readonly model: string;
  readonly effort: string;
  readonly runtime: ConversationRuntime;
  readonly permissionMode: AgentPermissionMode;
}

export interface WorkspaceMembership {
  readonly userId: string;
  readonly workspaceId: string;
}

const CHIEF_OF_STAFF_ROW = sql`${agentTable.managerRole} = ${literal(MANAGER_ROLE.CHIEF_OF_STAFF)}`;

const MembershipRowSchema = Schema.Struct({ userId: Schema.String, workspaceId: Schema.String });

const findChiefOfStaffId = SqlSchema.findOneOption({
  Request: MembershipRowSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, workspaceId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.organizationId, workspaceId),
            eq(agentTable.servesUserId, userId),
            CHIEF_OF_STAFF_ROW,
          ),
        )
        .limit(1),
    ),
});

const findAnyChiefOfStaffId = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.servesUserId, userId), CHIEF_OF_STAFF_ROW))
        .limit(1),
    ),
});

const findChiefsOfStaffServing = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String, workspaceId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, workspaceId: agentTable.organizationId })
        .from(member)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.organizationId, member.organizationId),
            eq(agentTable.servesUserId, member.userId),
            CHIEF_OF_STAFF_ROW,
          ),
        )
        .where(eq(member.userId, userId)),
    ),
});

const findWorkspacesWithoutChiefOfStaff = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(
          and(
            eq(member.userId, userId),
            notExists(
              db
                .select({ id: agentTable.id })
                .from(agentTable)
                .where(
                  and(
                    eq(agentTable.organizationId, member.organizationId),
                    eq(agentTable.servesUserId, userId),
                    CHIEF_OF_STAFF_ROW,
                  ),
                ),
            ),
          ),
        ),
    ),
});

const findChiefOfStaffServing = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: MembershipRowSchema,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ userId: agentTable.servesUserId, workspaceId: agentTable.organizationId })
        .from(agentTable)
        .where(
          and(eq(agentTable.id, agentId), isNotNull(agentTable.servesUserId), CHIEF_OF_STAFF_ROW),
        )
        .limit(1),
    ),
});

export function chiefOfStaffOf(
  membership: WorkspaceMembership,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findChiefOfStaffId(membership),
    Option.map((row) => row.id),
  );
}

export function chiefsOfStaffServing(
  userId: string,
): Effect.Effect<ReadonlyMap<string, string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findChiefsOfStaffServing(userId),
    (rows) => new Map(rows.map((row) => [row.workspaceId, row.id])),
  );
}

export function membershipServedBy(
  agentId: string,
): Effect.Effect<Option.Option<WorkspaceMembership>, StoreFailure, DatabaseServices> {
  return findChiefOfStaffServing(agentId);
}

export function workspacesWithoutChiefOfStaff(
  userId: string,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(findWorkspacesWithoutChiefOfStaff(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

export function hasChiefOfStaff(
  userId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findAnyChiefOfStaffId(userId), Option.isSome);
}

export function ensureChiefOfStaff(
  membership: WorkspaceMembership,
  choice: ChiefOfStaffChoice,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { userId, workspaceId } = membership;

    if (Option.isSome(yield* findChiefOfStaffId(membership))) return Option.none();

    const made = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      title: CHIEF_OF_STAFF_NAME,
      kind: AGENT_KIND.MANAGER,
      face: CHIEF_OF_STAFF_FACE,
      managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      model: choice.model,
      effort: choice.effort,
      runtime: choice.runtime,
      permissionMode: choice.permissionMode,
      machine: AGENT_MACHINE.VERCEL,
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
    }).pipe(
      Effect.catch((failure) =>
        Effect.flatMap(findChiefOfStaffId(membership), (standing) =>
          Option.isSome(standing) ? Effect.succeed(Option.none()) : Effect.fail(failure),
        ),
      ),
    );

    return Option.isSome(made) && made.value.created
      ? Option.some(made.value.agent.id)
      : Option.none();
  });
}
