import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { ScopedDatabase } from "@repo/database/core/scoped-db";
import { FORMER_SLUGS } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { organization } from "@repo/database/schemas/auth";
import { automation } from "@repo/database/schemas/automation";
import { task } from "@repo/database/schemas/task";
import { taskPageVersion } from "@repo/database/schemas/task-page";
import { taskSection } from "@repo/database/schemas/task-section";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { formerSlugsOf, workspaceOfSlug } from "@repo/features/workspace-wire";
import { eq } from "drizzle-orm";
import { Array as Arr, Effect, Option, Result } from "effect";
import { listWorkspaces } from "../live/reads/workspaces.js";
import type { AdmittedMemberValues } from "./admission.js";

export const MEMBER_WORKSPACE_REFUSAL = {
  NONE: "Not run: the member belongs to no workspace yet.",
  UNKNOWN: (choices: string) =>
    `Not run: the member belongs to no workspace of that slug; name one of theirs in workspace ` +
    `by the slug ${MEMBER_MCP_TOOL.LIST_WORKSPACES} answered: ${choices}.`,
  MISSING: (mode: string) =>
    `Not run: ${mode} names its workspace, so pass workspace by the slug ` +
    `${MEMBER_MCP_TOOL.LIST_WORKSPACES} answered.`,
} as const;

export type WorkspaceOfRow = (
  db: ScopedDatabase,
) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;

const heldIn = <E, R>(
  rows: Effect.Effect<readonly { readonly workspaceId: string }[], E, R>,
): Effect.Effect<Option.Option<string>, E, R> =>
  Effect.map(rows, (found) => Option.map(Arr.head(found), ({ workspaceId }) => workspaceId));

export const workspaceOfTask =
  (taskId: string): WorkspaceOfRow =>
  (db) =>
    heldIn(db.selectTasks({ workspaceId: task.organizationId }, eq(task.id, taskId)));

export const workspaceOfAgent =
  (agentId: string): WorkspaceOfRow =>
  (db) =>
    heldIn(db.selectAgents({ workspaceId: agentTable.organizationId }, eq(agentTable.id, agentId)));

export const workspaceOfPage =
  (pageId: string): WorkspaceOfRow =>
  (db) =>
    heldIn(
      db
        .selectPages(
          { workspaceId: taskPageVersion.organizationId },
          eq(taskPageVersion.pageId, pageId),
        )
        .limit(1),
    );

export const workspaceOfSection =
  (sectionId: string): WorkspaceOfRow =>
  (db) =>
    heldIn(
      db.selectTaskSections(
        { workspaceId: taskSection.organizationId },
        eq(taskSection.id, sectionId),
      ),
    );

export const workspaceOfAutomation =
  (automationId: string): WorkspaceOfRow =>
  (db) =>
    heldIn(
      db.selectAutomations(
        { workspaceId: automation.organizationId },
        eq(automation.id, automationId),
      ),
    );

const workspaceRefusal = (userId: string) =>
  Effect.map(listWorkspaces(userId), (workspaces) =>
    workspaces.length === 0
      ? MEMBER_WORKSPACE_REFUSAL.NONE
      : MEMBER_WORKSPACE_REFUSAL.UNKNOWN(
          workspaces.map((one) => `${one.slug ?? one.id} (${one.name})`).join(", "),
        ),
  );

export const workspaceNamed = (
  { db, userId }: AdmittedMemberValues,
  slug: string,
): Effect.Effect<Result.Result<string, string>, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const reached = yield* db.selectWorkspaces({
      id: organization.id,
      slug: organization.slug,
      formerSlugs: FORMER_SLUGS,
    });

    const named = workspaceOfSlug(
      reached.map(({ formerSlugs, ...one }) => ({ ...one, ...formerSlugsOf(formerSlugs) })),
      slug,
    );

    return named === undefined
      ? Result.fail(yield* workspaceRefusal(userId))
      : Result.succeed(named.id);
  });
