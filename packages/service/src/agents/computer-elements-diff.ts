export const ELEMENTS_DIFF_LIMITS = {
  MAX_SCOPES: 256,
  MAX_APPS_PER_SCOPE: 16,
  MAX_AGE_MS: 10 * 60 * 1000,
  MAX_RATIO: 0.7,
} as const;

export const ELEMENTS_DIFF_HEADER = {
  UNCHANGED: "(unchanged from previous get_app_state; previous element indices remain valid)",
  CHANGED:
    "(diff from previous get_app_state; unchanged lines and their element indices still hold; pass full: true for the complete tree)",
} as const;

interface ElementsSnapshot {
  readonly machineId: string;
  readonly windowTitle: string;
  readonly elements: string;
  readonly atMs: number;
}

export interface ElementsSnapshotInput {
  readonly scope: string;
  readonly machineId: string;
  readonly app: string;
  readonly windowTitle: string;
  readonly elements: string;
  readonly full?: boolean;
  readonly nowMs: number;
}

export interface ElementsDiffResult {
  readonly elements: string;
  readonly diff: boolean;
}

export interface ElementsSnapshotCache {
  readonly record: (input: ElementsSnapshotInput) => ElementsDiffResult;
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  map.delete(key);
  map.set(key, value);

  while (map.size > maxSize) {
    const oldest = map.keys().next().value;

    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function diffElementsTree(previous: string, current: string): string | undefined {
  if (previous === current) {
    return ELEMENTS_DIFF_HEADER.UNCHANGED.length < current.length * ELEMENTS_DIFF_LIMITS.MAX_RATIO
      ? ELEMENTS_DIFF_HEADER.UNCHANGED
      : undefined;
  }

  const prevLines = previous === "" ? [] : previous.split("\n");
  const currLines = current === "" ? [] : current.split("\n");
  const limit = Math.max(prevLines.length, currLines.length);
  const changed: string[] = [];

  for (let i = 0; i < limit; i += 1) {
    const prevLine = prevLines[i];
    const currLine = currLines[i];

    if (prevLine === currLine) continue;

    if (prevLine !== undefined) changed.push(`- ${prevLine}`);

    if (currLine !== undefined) changed.push(`+ ${currLine}`);
  }

  const rendered = `${ELEMENTS_DIFF_HEADER.CHANGED}\n${changed.join("\n")}`;

  return rendered.length < current.length * ELEMENTS_DIFF_LIMITS.MAX_RATIO ? rendered : undefined;
}

export function createElementsSnapshotCache(): ElementsSnapshotCache {
  const scopes = new Map<string, Map<string, ElementsSnapshot>>();

  return {
    record(input) {
      const apps = scopes.get(input.scope);
      const previous = apps?.get(input.app);
      const nextApps = apps ?? new Map<string, ElementsSnapshot>();

      setBounded(
        nextApps,
        input.app,
        {
          machineId: input.machineId,
          windowTitle: input.windowTitle,
          elements: input.elements,
          atMs: input.nowMs,
        },
        ELEMENTS_DIFF_LIMITS.MAX_APPS_PER_SCOPE,
      );
      setBounded(scopes, input.scope, nextApps, ELEMENTS_DIFF_LIMITS.MAX_SCOPES);

      if (
        input.full === true ||
        previous === undefined ||
        previous.machineId !== input.machineId ||
        previous.windowTitle !== input.windowTitle ||
        input.nowMs < previous.atMs ||
        input.nowMs - previous.atMs > ELEMENTS_DIFF_LIMITS.MAX_AGE_MS
      ) {
        return { elements: input.elements, diff: false };
      }

      const diff = diffElementsTree(previous.elements, input.elements);

      return diff === undefined
        ? { elements: input.elements, diff: false }
        : { elements: diff, diff: true };
    },
  };
}
