import type { TaskSections, TaskSectionWrite } from "./task-section-wire.js";
import { applySectionWrite } from "./task-section-writes.js";
import type { RepositoryPin } from "./task-wire.js";

export interface PendingSectionWrites {
  readonly writes: readonly TaskSectionWrite[];
  readonly at: number;
}

export interface PendingRepositoryPin {
  readonly pinned: boolean;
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

function byPinned(a: RepositoryPin, b: RepositoryPin): number {
  return b.pinnedAt - a.pinnedAt || (a.repository < b.repository ? -1 : 1);
}

export function repositoryPinsWith(
  pins: readonly RepositoryPin[],
  pending: ReadonlyMap<string, PendingRepositoryPin>,
): readonly RepositoryPin[] {
  if (pending.size === 0) return pins;
  const left = pins.filter(({ repository }) => !pending.has(repository));

  const kept = [...pending].flatMap(([repository, { pinned, at }]) =>
    pinned
      ? [pins.find((pin) => pin.repository === repository) ?? { repository, pinnedAt: at }]
      : [],
  );

  return [...left, ...kept].toSorted(byPinned);
}
