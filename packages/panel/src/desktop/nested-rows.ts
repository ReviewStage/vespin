import type { DrawnTaskRow } from "@repo/features/task-list-model";
import type { ListRowNest } from "@repo/ui";

type Depth = Pick<DrawnTaskRow, "depth">;

function parentsOf(nested: readonly Depth[]): number[] {
  const above: number[] = [];

  return nested.map(({ depth }, at) => {
    const parent = depth === 0 ? -1 : (above[depth - 1] ?? -1);
    above[depth] = at;
    above.length = depth + 1;

    return parent;
  });
}

function siblingsAt(nested: readonly Depth[], at: number): number[] {
  const parents = parentsOf(nested);
  const parent = parents[at];

  return nested.flatMap((_, each) => (parents[each] === parent ? [each] : []));
}

export function nestsOf(nested: readonly Depth[]): (ListRowNest | undefined)[] {
  if (nested.every(({ depth }) => depth === 0)) return nested.map(() => undefined);
  const parents = parentsOf(nested);
  const sizes = new Map<number, number>();

  const positions = parents.map((parent) => {
    const position = (sizes.get(parent) ?? 0) + 1;
    sizes.set(parent, position);

    return position;
  });

  const last = parents.map((parent, at) => (positions[at] ?? 1) >= (sizes.get(parent) ?? 1));

  const railsOf = (at: number): boolean[] => {
    const depth = nested[at]?.depth ?? 0;
    const rails: boolean[] = [];
    let ancestor = parents[at] ?? -1;

    while (ancestor >= 0) {
      const level = nested[ancestor]?.depth ?? 0;

      if (level > 0 && level < depth) rails[level - 1] = !(last[ancestor] ?? true);
      ancestor = parents[ancestor] ?? -1;
    }

    return Array.from({ length: Math.max(depth - 1, 0) }, (_, level) => rails[level] ?? false);
  };

  return parents.map((parent, at) => ({
    position: positions[at] ?? 1,
    size: sizes.get(parent) ?? 1,
    rails: railsOf(at),
  }));
}

export function movedBeside(
  nested: readonly Depth[],
  from: number,
  to: number,
): number | undefined {
  const siblings = siblingsAt(nested, from);
  const own = siblings.indexOf(from);
  const reached = siblings.findLastIndex((each) => each <= to);

  if (reached < 0) return undefined;
  const beside = reached === own && to > from ? own + 1 : reached;

  return beside === own ? undefined : siblings[beside];
}
