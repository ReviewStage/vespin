import { type PendingSectionWrites, sectionsWithWrites } from "@repo/features/sidebar-writes-drawn";
import type { TaskSections, TaskSectionWrite } from "@repo/features/task-section-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useMemo } from "react";
import type { useHostActs } from "../host/host-provider.js";

type HostActs = ReturnType<typeof useHostActs>;

const PENDING_SECTIONS = heldValue<readonly PendingSectionWrites[]>([]);

export function useDrawnSections(sections: TaskSections): TaskSections {
  const pending = useHeldValue(PENDING_SECTIONS);

  return useMemo(() => sectionsWithWrites(sections, pending), [sections, pending]);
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
