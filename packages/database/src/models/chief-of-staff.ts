/**
 * chief-of-staff.ts -- a member's Chief of Staff made where they have none.
 *
 * Every member of a workspace has one Chief of Staff there: a Manager on
 * no task, theirs alone, made under their own account, which it serves
 * (`MANAGER_ROLE`, `agent_chief_of_staff`). It is made blank, as New
 * Manager makes one, so making it opens no session and costs nothing until
 * its member writes to it, its instructions the starter ones
 * (`chiefOfStaffStarterInstructions`), its member's name written into them,
 * which its member may change, and its face a man office worker on blue
 * (`CHIEF_OF_STAFF_FACE`), which they may change too. Making one is
 * idempotent: where the member already has one, archived or not,
 * nothing is made, and of two makes at once the one index lets a single
 * row stand, the other answered as made by its twin. A member's
 * membership is read in the make's own transaction (`createAgent`), so an
 * account that is not a member is made none.
 */

import { randomUUID } from "node:crypto";
import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { and, eq, notExists, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import type { ConversationRuntime } from "../storage-vocabulary.js";
import { createAgent } from "./agent-store.js";

/** The name every Chief of Staff goes by, which no one may change. */
const CHIEF_OF_STAFF_NAME = "Chief of Staff";

/** The face a new Chief of Staff wears, picked rather than walked, so every member's looks alike. */
const CHIEF_OF_STAFF_FACE: ManagerFace = {
  character: MANAGER_FACE_CHARACTER.GHOST,
  color: MANAGER_FACE_COLOR.BLUE,
  emoji: "👨‍💼",
};

/** Who a Chief of Staff's starter instructions name where its member's name is blank. */
const UNNAMED_MEMBER = "this member";

/**
 * The instructions a Chief of Staff is made with, its member's name written
 * in. Note that those made before keep what they were made or backfilled
 * with (`20261202184548_manager_instructions`), because a member may have
 * changed theirs since.
 */
function chiefOfStaffStarterInstructions(memberName: string): string {
  const name = memberName.trim() === "" ? UNNAMED_MEMBER : memberName.trim();

  return [
    `You're ${name}'s Chief of Staff: their point person for getting work done.`,
    "- Hand each request to the Manager that owns it, or start agents on it directly, and see it through.",
    "- Set up new Managers when an area of work would benefit from an owner.",
    `- Check in on progress and bring ${name} only what needs their call.`,
  ].join("\n");
}

/** What a Chief of Staff is made on: the model and effort it runs on, the runtime that model's conversation is answered by, and how its tool calls are answered. */
export interface ChiefOfStaffChoice {
  readonly model: string;
  readonly effort: string;
  readonly runtime: ConversationRuntime;
  readonly permissionMode: AgentPermissionMode;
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

/** Any Chief of Staff serving the member, in whichever workspace. */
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

/** The workspaces the member is in where no Chief of Staff serves them yet. */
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

/** The ids of the workspaces the member is in where they have no Chief of Staff yet, in no order. */
export function workspacesWithoutChiefOfStaff(
  userId: string,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(findWorkspacesWithoutChiefOfStaff(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

/** Whether a Chief of Staff serves the member in any workspace. */
export function hasChiefOfStaff(
  userId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findAnyChiefOfStaffId(userId), Option.isSome);
}

/** The member's name, as their starter instructions name them; none for an account that is gone. */
const findMemberName = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ name: user.name }).from(user).where(eq(user.id, userId)).limit(1),
    ),
});

/**
 * The member's Chief of Staff in the workspace, made blank on the choice
 * given where they have none yet: its id where this call made it. Nothing is
 * made for an account that is not a member, nor where they already have
 * one; a make that lost a race to its twin answers that it made none.
 */
export function ensureChiefOfStaff(
  membership: WorkspaceMembership,
  choice: ChiefOfStaffChoice,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const { userId, workspaceId } = membership;

    if (Option.isSome(yield* findChiefOfStaffId(membership))) return Option.none();
    const member = yield* findMemberName(userId);

    const made = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      title: CHIEF_OF_STAFF_NAME,
      kind: AGENT_KIND.MANAGER,
      face: CHIEF_OF_STAFF_FACE,
      managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
      instructions: chiefOfStaffStarterInstructions(
        Option.match(member, {
          onNone: () => "",
          onSome: ({ name }) => name,
        }),
      ),
      model: choice.model,
      effort: choice.effort,
      runtime: choice.runtime,
      permissionMode: choice.permissionMode,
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

    return Option.isSome(made) && made.value.created
      ? Option.some(made.value.agent.id)
      : Option.none();
  });
}
