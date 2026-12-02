/**
 * chief-of-staff.ts -- a member's Chief of Staff made where they have none, and the members of every workspace still without one.
 *
 * Every member of a workspace has one Chief of Staff there: a Manager on
 * no task, theirs alone, made under their own account, which it serves
 * (`MANAGER_ROLE`, `agent_chief_of_staff`). It is made blank, as New
 * Manager makes one, so making it opens no session and costs nothing until
 * its member writes to it. Making one is idempotent: where the member
 * already has one, archived or not, nothing is made, and of two makes at
 * once the one index lets a single row stand, the other answered as made
 * by its twin. A member's membership is read in the make's own transaction
 * (`createAgent`), so an account that is not a member is made none.
 */

import { randomUUID } from "node:crypto";
import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import type { ConversationRuntime } from "../storage-vocabulary.js";
import { createAgent } from "./agent-store.js";

/** The name every Chief of Staff goes by, which no one may change. */
export const CHIEF_OF_STAFF_NAME = "Chief of Staff";

/** What a Chief of Staff is made on: the model and effort it runs on, and the runtime that model's conversation is answered by. */
export interface ChiefOfStaffChoice {
  readonly model: string;
  readonly effort: string;
  readonly runtime: ConversationRuntime;
}

/** A member of a workspace, by their account and the workspace. */
export interface WorkspaceMembership {
  readonly userId: string;
  readonly workspaceId: string;
}

/**
 * An agent row that is a Chief of Staff, its role written as SQL rather than
 * a parameter, as the `agent_chief_of_staff` index's predicate is, so a
 * plan made once for every run may still read that partial index.
 */
const CHIEF_OF_STAFF_ROW = sql`${agentTable.managerRole} = ${literal(MANAGER_ROLE.CHIEF_OF_STAFF)}`;

const MembershipRowSchema = Schema.Struct({ userId: Schema.String, workspaceId: Schema.String });

/** The member's Chief of Staff in the workspace, archived or not, by id; none where they have none. */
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

/**
 * Up to `limit` members, of any workspace, who have no Chief of Staff there.
 * Note that each member is probed on the `agent_chief_of_staff` index, the
 * same columns it is unique on, so once every member has one this reads
 * the member rows and no agent row.
 */
const findMembersWithoutChiefOfStaff = SqlSchema.findAll({
  Request: Schema.Struct({ limit: Schema.Number }),
  Result: MembershipRowSchema,
  execute: ({ limit }) =>
    Database.use((db) =>
      db
        .select({ userId: member.userId, workspaceId: member.organizationId })
        .from(member)
        .where(
          sql`not exists (select 1 from ${agentTable} where ${agentTable.organizationId} = ${member.organizationId} and ${agentTable.servesUserId} = ${member.userId} and ${CHIEF_OF_STAFF_ROW})`,
        )
        .limit(limit),
    ),
});

/**
 * The member's Chief of Staff in the workspace, made blank on the choice
 * given where they have none yet: whether this call made it. Nothing is
 * made for an account that is not a member, nor where they already have
 * one; a make that lost a race to its twin answers that it made none.
 */
export function ensureChiefOfStaff(
  membership: WorkspaceMembership,
  choice: ChiefOfStaffChoice,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { userId, workspaceId } = membership;

    if (Option.isSome(yield* findChiefOfStaffId(membership))) return false;

    const made = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      title: CHIEF_OF_STAFF_NAME,
      kind: AGENT_KIND.MANAGER,
      managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      model: choice.model,
      effort: choice.effort,
      runtime: choice.runtime,
      machine: AGENT_MACHINE.VERCEL,
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
    }).pipe(
      // Note that a make that failed because its twin's row now stands lost a race, not the store.
      Effect.catch((failure) =>
        Effect.flatMap(findChiefOfStaffId(membership), (standing) =>
          Option.isSome(standing) ? Effect.succeed(Option.none()) : Effect.fail(failure),
        ),
      ),
    );

    return Option.isSome(made) && made.value.created;
  });
}

/** Up to `limit` members, of any workspace, who have no Chief of Staff there yet, in no order. */
export function membersWithoutChiefOfStaff(
  limit: number,
): Effect.Effect<readonly WorkspaceMembership[], StoreFailure, DatabaseServices> {
  return findMembersWithoutChiefOfStaff({ limit });
}
