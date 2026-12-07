export interface OverlayKind<Row, Change> {
  readonly key: (change: Change) => string;
  readonly settledBy: (row: Row | undefined, change: Change) => boolean;
  readonly lay: (row: Row, changes: readonly Change[]) => Row;
}

interface LaidChange<Change> {
  readonly owner: string;
  readonly change: Change;
}

export type Overlay<Change> = ReadonlyMap<string, readonly LaidChange<Change>[]>;

type OverlayStep<Change> = (overlay: Overlay<Change>) => Overlay<Change>;

const NOTHING_LAID: readonly never[] = [];

function withChanges<Change>(
  overlay: Overlay<Change>,
  id: string,
  laid: readonly LaidChange<Change>[],
): Overlay<Change> {
  const next = new Map(overlay);

  if (laid.length === 0) next.delete(id);
  else next.set(id, laid);

  return next;
}

export function emptyOverlay<Change>(): Overlay<Change> {
  return new Map();
}

export function layOverlay<Row, Change>(
  owner: string,
  kind: OverlayKind<Row, Change>,
  id: string,
  change: Change,
): OverlayStep<Change> {
  const key = kind.key(change);

  return (overlay) => {
    const standing = overlay.get(id) ?? NOTHING_LAID;
    const laid = { owner, change };
    const at = standing.findIndex((each) => kind.key(each.change) === key);

    return withChanges(overlay, id, at === -1 ? [...standing, laid] : standing.with(at, laid));
  };
}

export function takeOverlay<Row, Change>(
  kind: OverlayKind<Row, Change>,
  id: string,
  keys: ReadonlySet<string>,
): OverlayStep<Change> {
  return (overlay) => {
    const standing = overlay.get(id);

    if (standing === undefined) return overlay;
    const kept = standing.filter((each) => !keys.has(kind.key(each.change)));

    return kept.length === standing.length ? overlay : withChanges(overlay, id, kept);
  };
}

export function settleOverlay<Row, Change>(
  kind: OverlayKind<Row, Change>,
  rows: ReadonlyMap<string, Row>,
  gone: ReadonlySet<string>,
): OverlayStep<Change> {
  return (overlay) => {
    let settled = overlay;

    for (const [id, standing] of overlay) {
      const row = rows.get(id);

      if (row === undefined && !gone.has(id)) continue;
      const kept = standing.filter((each) => !kind.settledBy(row, each.change));

      if (kept.length !== standing.length) settled = withChanges(settled, id, kept);
    }

    return settled;
  };
}

export function changesOn<Change>(overlay: Overlay<Change>, id: string): readonly Change[] {
  return (overlay.get(id) ?? NOTHING_LAID).map((each) => each.change);
}

export function overlaid<Row, Change>(
  kind: OverlayKind<Row, Change>,
  overlay: Overlay<Change>,
  rows: readonly Row[],
  idOf: (row: Row) => string,
): readonly Row[] {
  if (overlay.size === 0) return rows;
  let moved = false;

  const drawn = rows.map((row) => {
    const changes = changesOn(overlay, idOf(row));

    if (changes.length === 0) return row;
    const laid = kind.lay(row, changes);

    if (laid !== row) moved = true;

    return laid;
  });

  return moved ? drawn : rows;
}
