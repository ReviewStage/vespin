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

const PENDING_SECTIONS = heldValue<readonly PendingSectionWrites[]>([]);

const PENDING_PINS = heldValue<ReadonlyMap<string, PendingRepositoryPin>>(new Map());

export function useDrawnSections(sections: TaskSections): TaskSections {
  const pending = useHeldValue(PENDING_SECTIONS);

  return useMemo(() => sectionsWithWrites(sections, pending), [sections, pending]);
}

export function useDrawnRepositoryPins(pins: readonly RepositoryPin[]): readonly RepositoryPin[] {
  const pending = useHeldValue(PENDING_PINS);

  return useMemo(() => repositoryPinsWith(pins, pending), [pins, pending]);
}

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
