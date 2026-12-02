/**
 * sidebar-drawn.ts -- the sidebar's sections and kept-at-top repositories as the phone draws them: the document's, with the writes pressed here laid over until the service answers, so a section made, renamed, deleted, or moved into, and a repository kept at the top, stand in the press's own frame.
 *
 * The host draws each of these writes over its read before it sends it, but
 * the Tasks tab reads the sidebar off the document, which carries the draw
 * only on the host's next delivery, behind whatever else the host draws on
 * the one JavaScript thread. So every screen reads them through
 * `useDrawnSections` and `useDrawnRepositoryPins`, over one book of the
 * writes still out, which the acts here keep (`@repo/features/sidebar-writes-drawn`).
 */

import {
  type PendingRepositoryPin,
  type PendingSectionWrites,
  repositoryPinsWith,
  sectionsWithWrites,
} from "@repo/features/sidebar-writes-drawn";
import type { TaskSections, TaskSectionWrite } from "@repo/features/task-section-wire";
import type { RepositoryPin } from "@repo/features/task-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useMemo } from "react";
import type { useHostActs } from "../host/host-provider.js";

type HostActs = ReturnType<typeof useHostActs>;

/** The section writes sent and not yet answered, oldest first, one book for every screen. */
const PENDING_SECTIONS = heldValue<readonly PendingSectionWrites[]>([]);

/** The repositories kept at the top or let go and not yet answered, by name, one book for every screen. */
const PENDING_PINS = heldValue<ReadonlyMap<string, PendingRepositoryPin>>(new Map());

/** `sections`, the document's, with the writes still out laid over them. */
export function useDrawnSections(sections: TaskSections): TaskSections {
  const pending = useHeldValue(PENDING_SECTIONS);

  return useMemo(() => sectionsWithWrites(sections, pending), [sections, pending]);
}

/** `pins`, the document's, with the repositories still out kept at the top or let go. */
export function useDrawnRepositoryPins(pins: readonly RepositoryPin[]): readonly RepositoryPin[] {
  const pending = useHeldValue(PENDING_PINS);

  return useMemo(() => repositoryPinsWith(pins, pending), [pins, pending]);
}

/** Sends `writes` (`TASKS_WRITE_SECTION`), drawn at once and let go once the service answers, kept or refused, by when the document carries the host's own draw or has taken it back. */
export function sendSectionWrites(
  acts: HostActs,
  writes: readonly [TaskSectionWrite, ...TaskSectionWrite[]],
): Promise<boolean> {
  const batch: PendingSectionWrites = { writes, at: Date.now() };
  PENDING_SECTIONS.set([...PENDING_SECTIONS.read(), batch]);

  return Promise.resolve(acts[ACT_KIND.TASKS_WRITE_SECTION]({ writes })).finally(() =>
    PENDING_SECTIONS.set(PENDING_SECTIONS.read().filter((each) => each !== batch)),
  );
}

/** Keeps `repository` at the top or lets it go (`TASKS_PIN_REPOSITORY`), drawn at once and let go once the service answers, unless a newer press on it was made since. */
export function sendRepositoryPin(
  acts: HostActs,
  repository: string,
  pinned: boolean,
): Promise<boolean> {
  const pressed: PendingRepositoryPin = { pinned, at: Date.now() };
  PENDING_PINS.set(new Map(PENDING_PINS.read()).set(repository, pressed));

  return Promise.resolve(acts[ACT_KIND.TASKS_PIN_REPOSITORY]({ repository, pinned })).finally(
    () => {
      const held = PENDING_PINS.read();

      if (held.get(repository) !== pressed) return;
      const left = new Map(held);
      left.delete(repository);
      PENDING_PINS.set(left);
    },
  );
}
