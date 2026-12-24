import { AUTOMATION_SCOPE } from "@repo/features/automation-wire";
import { and, eq, inArray, isNotNull, notInArray, or, type SQL } from "drizzle-orm";
import { queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member, user } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";

export function formerOf(organizationId: string): SQL | undefined {
  const tasks = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(eq(task.organizationId, organizationId));

  return and(
    or(
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.userId })
          .from(task)
          .where(eq(task.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: task.assigneeId })
          .from(task)
          .where(and(eq(task.organizationId, organizationId), isNotNull(task.assigneeId))),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: agentTable.userId })
          .from(agentTable)
          .where(eq(agentTable.organizationId, organizationId)),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: automation.userId })
          .from(automation)
          .where(
            and(
              eq(automation.organizationId, organizationId),
              eq(automation.scope, AUTOMATION_SCOPE.WORKSPACE),
            ),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: descriptionRevision.userId })
          .from(descriptionRevision)
          .where(
            and(inArray(descriptionRevision.taskId, tasks), isNotNull(descriptionRevision.userId)),
          ),
      ),
      inArray(
        user.id,
        queryBuilder
          .select({ id: inboxItem.answeredBy })
          .from(inboxItem)
          .where(
            and(eq(inboxItem.organizationId, organizationId), isNotNull(inboxItem.answeredBy)),
          ),
      ),
    ),
    notInArray(
      user.id,
      queryBuilder
        .select({ id: member.userId })
        .from(member)
        .where(eq(member.organizationId, organizationId)),
    ),
  );
}
