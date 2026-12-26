import type { TaskSections, TaskSectionWrite } from "./task-section-wire.js";
import { applySectionWrite } from "./task-section-writes.js";

export interface PendingSectionWrites {
  readonly writes: readonly TaskSectionWrite[];
  readonly at: number;
}

export function sectionsWithWrites(
  sections: TaskSections,
  pending: readonly PendingSectionWrites[],
): TaskSections {
  return pending.reduce(
    (held, { writes, at }) =>
      writes.reduce<TaskSections>((each, write) => applySectionWrite(each, write, at), held),
    sections,
  );
}
