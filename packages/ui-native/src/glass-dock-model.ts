export const DEFAULT_DOCK_ROOM = 72;

export function afterFirstFrame(run: () => void): () => void {
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(run);
  });

  return () => cancelAnimationFrame(frame);
}

export interface MeasuredDockRoom<Kind> {
  readonly kind: Kind;
  readonly room: number;
}

export function resolvedDockRoom<Kind>(
  kept: ReadonlyMap<Kind, number>,
  measured: MeasuredDockRoom<Kind> | undefined,
  kind: Kind,
  hasBar: boolean,
  defaultRoom: number = DEFAULT_DOCK_ROOM,
): number {
  if (!hasBar) return 0;

  if (measured !== undefined && measured.kind === kind) return measured.room;

  return kept.get(kind) ?? defaultRoom;
}

export function heldDockRoom<Kind>(
  kept: ReadonlyMap<Kind, number>,
  measured: MeasuredDockRoom<Kind> | undefined,
  kind: Kind,
  hasBar: boolean,
  gap: number,
): number {
  if (!hasBar || (measured !== undefined && measured.kind === kind)) return 0;

  return resolvedDockRoom(kept, measured, kind, hasBar) - gap;
}
