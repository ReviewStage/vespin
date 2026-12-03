import type { DescriptionEditor } from "./task-wire.js";

export function teammateStarter(
  startedBy: DescriptionEditor | undefined,
  readerId: string | undefined,
): string | undefined {
  return teammateRef(startedBy, readerId)?.name;
}

export function teammateRef(
  startedBy: DescriptionEditor | undefined,
  readerId: string | undefined,
): DescriptionEditor | undefined {
  if (startedBy === undefined || readerId === undefined || startedBy.userId === readerId) {
    return undefined;
  }

  return startedBy;
}
