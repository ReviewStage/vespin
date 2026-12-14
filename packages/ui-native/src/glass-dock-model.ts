export const DEFAULT_DOCK_ROOM = 72;

export function initialDockRoom<Kind>(
  kept: ReadonlyMap<Kind, number>,
  kind: Kind,
  hasBar: boolean,
  defaultRoom: number = DEFAULT_DOCK_ROOM,
): number {
  if (!hasBar) return 0;

  return kept.get(kind) ?? defaultRoom;
}
