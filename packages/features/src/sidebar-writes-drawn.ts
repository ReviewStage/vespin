/**
 * sidebar-writes-drawn.ts -- the sidebar's sections and kept-at-top repositories as a window draws them while its own writes are out: what the account's read holds, with each write pressed laid over it until the service answers.
 *
 * The host draws these writes over its own read at once, but a window that
 * reads the sidebar off the document sees that only on the host's next
 * delivery. So a window keeps the writes it sent and lays them over what it
 * reads, through the same pure steps the host draws them with
 * (`applySectionWrite`), letting each go once the service answers it.
 */

import type { TaskSections, TaskSectionWrite } from "./task-section-wire.js";
import { applySectionWrite } from "./task-section-writes.js";
import type { RepositoryPin } from "./task-wire.js";

/** A batch of section writes this window sent, and when, which the service has not answered. */
export interface PendingSectionWrites {
  readonly writes: readonly TaskSectionWrite[];
  readonly at: number;
}

/** A repository this window kept at the top or let go, and when, which the service has not answered. */
export interface PendingRepositoryPin {
  readonly pinned: boolean;
  readonly at: number;
}

/** `sections` with each batch still out laid over them, oldest first; the same object where none is out. */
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

/** Newest kept first, as the account's read orders them, then by name. */
function byPinned(a: RepositoryPin, b: RepositoryPin): number {
  return b.pinnedAt - a.pinnedAt || (a.repository < b.repository ? -1 : 1);
}

/** `pins` with each repository still out kept at the top or let go, in the read's order; the same array where none is out. */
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
