import { queryBuilder } from "@repo/database/core/query";
import { agentVisibleTo, workspaceReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { workspaceRule as rule } from "@repo/database/schemas/workspace-rule";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
  userSync,
  workspaceRuleSync,
} from "@repo/database/sync/tables";
import { WORKSPACE_RULES_READ } from "@repo/features/workspace-rules-live";
import { and, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  bindLiveRead,
  liveRowsStatement,
  outerJoined,
  WHOLE_ON_MOVE,
} from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

const adder = alias(user, "adder");
const editor = alias(user, "editor");

export const workspaceRulesRead = bindLiveRead(WORKSPACE_RULES_READ, {
  reads: [
    workspaceRuleSync,
    memberSync,
    userSync,
    agentSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE_RULES, workspaceId],
    [TOPIC.WORKSPACE_PEOPLE, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  delta: WHOLE_ON_MOVE,
  statements: ({ userId, workspaceId }) => ({
    rules: liveRowsStatement(
      WORKSPACE_RULES_READ.parts.rules,
      {
        ordered: false,
        columns: {
          id: sql<string>`${rule.id}::text`,
          text: rule.text,
          state: rule.state,
          addedById: outerJoined(adder.id),
          addedByName: outerJoined(adder.name),
          editedById: outerJoined(editor.id),
          editedByName: outerJoined(editor.name),
          sourceAgentId: sql<string | null>`${agentTable.id}::text`,
          sourceAgentName: sql<
            string | null
          >`case when ${agentTable.id} is not null then coalesce(${agentTable.title}, ${agentTable.model}) end`,
          sourceTaskId: sql<string | null>`${task.id}::text`,
          sourceTaskName: outerJoined(task.name),
        },
        instants: {
          pinnedAt: rule.pinnedAt,
          editedAt: rule.editedAt,
          createdAt: rule.createdAt,
          updatedAt: rule.updatedAt,
        },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(rule)
          .leftJoin(adder, eq(adder.id, rule.addedByUserId))
          .leftJoin(editor, eq(editor.id, rule.editedByUserId))
          .leftJoin(
            agentTable,
            and(
              eq(agentTable.id, rule.agentId),
              eq(agentTable.organizationId, rule.organizationId),
              agentVisibleTo(userId),
            ),
          )
          .leftJoin(task, eq(task.id, agentTable.taskId))
          .where(
            and(eq(rule.organizationId, workspaceId), workspaceReachableBy(userId, workspaceId)),
          ),
    ),
  }),
  admit: admitWorkspaceMember,
});
