import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { selfScope } from "@repo/database/core/scope";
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
  repositoryPinSync,
  taskSectionEntrySync,
  taskSectionSync,
  taskSync,
} from "@repo/database/sync/tables";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import type { Viewer } from "@repo/wire";
import { and, eq, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

interface SidebarNarrowed {
  readonly sections?: SQL;
  readonly entries?: SQL;
  readonly agentEntries?: SQL;
  readonly pins?: SQL;
}

function sidebarStatements(userId: string, viewer: Viewer, narrowed: SidebarNarrowed = {}) {
  return {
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
        queryBuilder
          .select(selection)
          .from(taskSection)
          .where(and(sectionReadableBy(userId), narrowed.sections)),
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
          .where(and(entryReadableBy(SECTION_ENTRY_KIND.TASK, userId), narrowed.entries)),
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
          .where(and(entryReadableBy(SECTION_ENTRY_KIND.AGENT, userId), narrowed.agentEntries)),
    ),
    pins: liveRowsStatement(
      SIDEBAR_READ.parts.pins,
      {
        ordered: false,
        columns: { repository: repositoryPin.repository },
        instants: { pinnedAt: repositoryPin.pinnedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(repositoryPin)
          .where(and(selfScope(viewer, repositoryPin.userId), narrowed.pins)),
    ),
  };
}

function movedSidebar(moved: SyncMoved): SidebarNarrowed {
  const sections = moved.keys(taskSectionSync, taskSection.id);

  return {
    sections: liveKeysIn(taskSection.id, sections),
    entries:
      or(
        liveKeysIn(
          taskSectionEntry.taskId,
          moved.keys(taskSectionEntrySync, taskSectionEntry.taskId),
        ),
        liveKeysIn(taskSectionEntry.sectionId, sections),
      ) ?? sql`false`,
    agentEntries:
      or(
        liveKeysIn(
          agentSectionEntry.agentId,
          moved.keys(agentSectionEntrySync, agentSectionEntry.agentId),
        ),
        liveKeysIn(agentSectionEntry.sectionId, sections),
      ) ?? sql`false`,
    pins: liveKeysIn(
      repositoryPin.repository,
      moved.keys(repositoryPinSync, repositoryPin.repository),
    ),
  };
}

export const sidebarRead = bindLiveRead(SIDEBAR_READ, {
  scope: { of: LIVE_SCOPE.SELF },
  reads: [
    taskSectionSync,
    taskSectionEntrySync,
    agentSectionEntrySync,
    repositoryPinSync,
    taskSync,
    agentSync,
  ],
  topics: ({ userId }) => [[TOPIC.ACCOUNT, userId]],
  statements: ({ userId }, viewer) => sidebarStatements(userId, viewer),
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [],
    own: {
      sections: taskSectionSync,
      entries: { table: taskSectionEntrySync, column: taskSectionEntry.taskId },
      agentEntries: { table: agentSectionEntrySync, column: agentSectionEntry.agentId },
      pins: { table: repositoryPinSync, column: repositoryPin.repository },
    },
    statements: ({ userId }, moved, viewer) =>
      sidebarStatements(userId, viewer, movedSidebar(moved)),
  },
});
