import { queryBuilder } from "@repo/database/core/query";
import {
  entryReadableBy,
  SECTION_ENTRY_KIND,
  sectionReadableBy,
} from "@repo/database/models/task-section-store";
import { agentTable } from "@repo/database/schemas/agent";
import { repositoryPin } from "@repo/database/schemas/repository-pin";
import { task } from "@repo/database/schemas/task";
import {
  agentSectionEntry,
  taskSection,
  taskSectionEntry,
} from "@repo/database/schemas/task-section";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSectionEntrySync,
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  repositoryPinSync,
  taskSectionEntrySync,
  taskSectionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import { eq } from "drizzle-orm";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";

export const sidebarRead = bindLiveRead(SIDEBAR_READ, {
  reads: [
    taskSectionSync,
    taskSectionEntrySync,
    agentSectionEntrySync,
    repositoryPinSync,
    taskSync,
    agentSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }) => ({
    sections: liveRowsStatement(
      SIDEBAR_READ.parts.sections,
      {
        ordered: false,
        columns: {
          id: taskSection.id,
          workspaceId: taskSection.organizationId,
          title: taskSection.title,
          icon: taskSection.icon,
          position: taskSection.position,
        },
        instants: { createdAt: taskSection.createdAt },
      },
      (selection) =>
        queryBuilder.select(selection).from(taskSection).where(sectionReadableBy(userId)),
    ),
    entries: liveRowsStatement(
      SIDEBAR_READ.parts.entries,
      {
        ordered: false,
        columns: {
          taskId: taskSectionEntry.taskId,
          sectionId: taskSectionEntry.sectionId,
          position: taskSectionEntry.position,
        },
        instants: { addedAt: taskSectionEntry.addedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(taskSectionEntry)
          .innerJoin(taskSection, eq(taskSection.id, taskSectionEntry.sectionId))
          .innerJoin(task, eq(task.id, taskSectionEntry.taskId))
          .where(entryReadableBy(SECTION_ENTRY_KIND.TASK, userId)),
    ),
    agentEntries: liveRowsStatement(
      SIDEBAR_READ.parts.agentEntries,
      {
        ordered: false,
        columns: {
          agentId: agentSectionEntry.agentId,
          sectionId: agentSectionEntry.sectionId,
          position: agentSectionEntry.position,
        },
        instants: { addedAt: agentSectionEntry.addedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(agentSectionEntry)
          .innerJoin(taskSection, eq(taskSection.id, agentSectionEntry.sectionId))
          .innerJoin(agentTable, eq(agentTable.id, agentSectionEntry.agentId))
          .where(entryReadableBy(SECTION_ENTRY_KIND.AGENT, userId)),
    ),
    pins: liveRowsStatement(
      SIDEBAR_READ.parts.pins,
      {
        ordered: false,
        columns: { repository: repositoryPin.repository },
        instants: { pinnedAt: repositoryPin.pinnedAt },
      },
      (selection) =>
        queryBuilder.select(selection).from(repositoryPin).where(eq(repositoryPin.userId, userId)),
    ),
  }),
});
