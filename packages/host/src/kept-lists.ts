import { AUTOMATIONS_READ } from "@repo/features/automation-live";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import {
  agentSectionEntrySchema,
  taskSectionEntrySchema,
  taskSectionSchema,
} from "@repo/features/task-section-wire";
import { WORKSPACE_INVITATIONS_READ, WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { workspaceSchema } from "@repo/features/workspace-wire";
import { Schema } from "effect";
import { INBOX_KEPT_READ, TASK_KEPT_READ } from "./device-stored.js";
import { placedInboxItemSchema } from "./inbox-collections.js";

export const KEPT_KIND = {
  PLAN: "plan",
  AGENT: "agent",
  TASK_SECTIONS: "taskSections",
  WORKSPACE: "workspace",
  WORKSPACE_MEMBER: "workspaceMember",
  WORKSPACE_FORMER: "workspaceFormer",
  WORKSPACE_INVITATION: "workspaceInvitation",
  AUTOMATION: "automation",
  INBOX_ITEM: "inboxItem",
} as const;

export const keptRowSchemas = Schema.Struct({
  [KEPT_KIND.PLAN]: TASK_LIST_READ.parts.tasks.row,
  [KEPT_KIND.AGENT]: TASK_LIST_READ.parts.agents.row,
  [KEPT_KIND.TASK_SECTIONS]: Schema.Struct({
    sections: Schema.Array(taskSectionSchema),
    entries: Schema.Array(taskSectionEntrySchema),
    agentEntries: Schema.Array(agentSectionEntrySchema),
    ownerId: Schema.String,
  }),
  [KEPT_KIND.WORKSPACE]: workspaceSchema,
  [KEPT_KIND.WORKSPACE_MEMBER]: WORKSPACE_MEMBERS_READ.parts.members.row,
  [KEPT_KIND.WORKSPACE_FORMER]: WORKSPACE_MEMBERS_READ.parts.former.row,
  [KEPT_KIND.WORKSPACE_INVITATION]: Schema.Struct({
    ...WORKSPACE_INVITATIONS_READ.parts.invitations.row.fields,
    workspaceId: Schema.String,
  }),
  [KEPT_KIND.AUTOMATION]: AUTOMATIONS_READ.parts.automations.row,
  [KEPT_KIND.INBOX_ITEM]: placedInboxItemSchema,
});

const KEPT_ROW = keptRowSchemas.fields;

export const KEPT_LIST = {
  TASK_LIST_PLANS: {
    name: TASK_KEPT_READ.PLANS,
    kind: KEPT_KIND.PLAN,
    row: KEPT_ROW[KEPT_KIND.PLAN],
  },
  TASK_LIST_AGENTS: {
    name: TASK_KEPT_READ.AGENTS,
    kind: KEPT_KIND.AGENT,
    row: KEPT_ROW[KEPT_KIND.AGENT],
  },
  COLD_PLANS: {
    name: TASK_KEPT_READ.COLD_PLANS,
    kind: KEPT_KIND.PLAN,
    row: KEPT_ROW[KEPT_KIND.PLAN],
  },
  COLD_AGENTS: {
    name: TASK_KEPT_READ.COLD_AGENTS,
    kind: KEPT_KIND.AGENT,
    row: KEPT_ROW[KEPT_KIND.AGENT],
  },
  SIDEBAR_SECTIONS: {
    name: "sidebar.sections",
    kind: KEPT_KIND.TASK_SECTIONS,
    row: KEPT_ROW[KEPT_KIND.TASK_SECTIONS],
  },
  WORKSPACES: { name: "workspaces", kind: KEPT_KIND.WORKSPACE, row: KEPT_ROW[KEPT_KIND.WORKSPACE] },
  MEMBERS: {
    name: "workspaceMembers",
    kind: KEPT_KIND.WORKSPACE_MEMBER,
    row: KEPT_ROW[KEPT_KIND.WORKSPACE_MEMBER],
  },
  FORMER: {
    name: "workspaceFormer",
    kind: KEPT_KIND.WORKSPACE_FORMER,
    row: KEPT_ROW[KEPT_KIND.WORKSPACE_FORMER],
  },
  INVITATIONS: {
    name: "invitations",
    kind: KEPT_KIND.WORKSPACE_INVITATION,
    row: KEPT_ROW[KEPT_KIND.WORKSPACE_INVITATION],
  },
  AUTOMATIONS: {
    name: "automations",
    kind: KEPT_KIND.AUTOMATION,
    row: KEPT_ROW[KEPT_KIND.AUTOMATION],
  },
  INBOX: { name: INBOX_KEPT_READ, kind: KEPT_KIND.INBOX_ITEM, row: KEPT_ROW[KEPT_KIND.INBOX_ITEM] },
} as const;
