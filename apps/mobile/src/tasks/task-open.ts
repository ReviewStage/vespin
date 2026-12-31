import { SURFACE_FAMILY, SURFACE_KIND } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import type { SurfaceOpenTiming } from "../surface-open-span.js";

const TASK_OPEN = {
  family: SURFACE_FAMILY.TASKS,
  kind: SURFACE_KIND.TASK,
  sync: SYNC_FAMILY.TASKS.switch,
} as const;

interface TaskOpen {
  readonly routeId: string;
  readonly taskId: string | undefined;
  readonly handed: boolean;
  readonly document: { readonly live: boolean } | undefined;
}

export function taskOpenTiming({
  routeId,
  taskId,
  handed,
  document,
}: TaskOpen): Pick<SurfaceOpenTiming, "of" | "held" | "timed" | "draw"> {
  const live = document?.live === true;

  return {
    of: routeId,
    held: { heldSome: document !== undefined, heldNewest: live },
    timed: handed || taskId === undefined ? undefined : TASK_OPEN,
    draw: document === undefined ? undefined : { newest: live, rows: 1 },
  };
}
