import { readingUnknownAs } from "@repo/wire";
import { Schema } from "effect";
import { LIVE_MODE, LIVE_PARAM, liveRead, liveRows, ORDER } from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import {
  type AgentSectionEntry,
  agentSectionEntrySchema,
  type TaskSection,
  type TaskSectionEntry,
  type TaskSections,
  taskSectionEntrySchema,
  taskSectionIconReadSchema,
  taskSectionSchema,
} from "./task-section-wire.js";
import { type RepositoryPin, repositoryPinSchema } from "./task-wire.js";

export const SIDEBAR_READ = liveRead({
  name: "sidebar",
  path: HOSTED_SERVICE_PATH.LIVE_SIDEBAR,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    sections: liveRows({
      row: Schema.Struct({
        ...taskSectionSchema.fields,
        icon: readingUnknownAs(Schema.NullOr(taskSectionIconReadSchema), null),
        position: Schema.NullOr(taskSectionSchema.fields.position),
      }),
      key: "id",
      order: [
        ["createdAt", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
    entries: liveRows({
      row: Schema.Struct({
        ...taskSectionEntrySchema.fields,
        position: Schema.NullOr(taskSectionEntrySchema.fields.position),
      }),
      key: "taskId",
      order: [
        ["addedAt", ORDER.ASC],
        ["taskId", ORDER.ASC],
      ],
    }),
    agentEntries: liveRows({
      row: Schema.Struct({
        ...agentSectionEntrySchema.fields,
        position: Schema.NullOr(agentSectionEntrySchema.fields.position),
      }),
      key: "agentId",
      order: [
        ["addedAt", ORDER.ASC],
        ["agentId", ORDER.ASC],
      ],
    }),
    pins: liveRows({
      row: repositoryPinSchema,
      key: "repository",
      order: [
        ["pinnedAt", ORDER.DESC],
        ["repository", ORDER.ASC],
      ],
    }),
  },
});

export interface SidebarRead {
  readonly taskSections: TaskSections;
  readonly repositoryPins: readonly RepositoryPin[];
}

export interface SidebarRows {
  readonly sections: readonly TaskSection[];
  readonly entries: readonly TaskSectionEntry[];
  readonly agentEntries: readonly AgentSectionEntry[];
  readonly pins: readonly RepositoryPin[];
}

export function sidebarRowsOfLive(rows: typeof SIDEBAR_READ.rows.Type): SidebarRows {
  return {
    sections: rows.sections.map(({ icon, position, ...section }) => ({
      ...section,
      ...(icon === null ? undefined : { icon }),
      ...(position === null ? undefined : { position }),
    })),
    entries: rows.entries.map(({ position, ...entry }) => ({
      ...entry,
      ...(position === null ? undefined : { position }),
    })),
    agentEntries: rows.agentEntries.map(({ position, ...entry }) => ({
      ...entry,
      ...(position === null ? undefined : { position }),
    })),
    pins: rows.pins,
  };
}
