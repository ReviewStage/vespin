import { isTestOrSupportFile } from "./test-guard.ts";

export const IMPORT_BOUNDARY_GUARD_RULE = "vespin/import-boundary";

interface ImportBoundary {
  readonly within: RegExp;
  readonly refuses: RegExp;
  readonly outside?: RegExp;
  readonly instead: string;
}

const PANEL_AND_RENDERER = /^(?:packages\/panel|apps\/desktop\/src\/renderer)\//u;

const IMPORT_BOUNDARIES: readonly ImportBoundary[] = [
  {
    within: /^packages\//u,
    refuses: /^electron(?:\/|$)/u,
    instead:
      "Electron stays in `apps/desktop`: take what it answers as a seam the desktop's composition hands in.",
  },
  {
    within: /^packages\//u,
    outside: /^packages\/(?:panel|ui)\//u,
    refuses: /^react-dom(?:\/|$)/u,
    instead: "Only `packages/ui` and `packages/panel` draw with the DOM.",
  },
  {
    within: /^packages\/(?:features|gateway|host|service|sync|wire)\//u,
    refuses: /^react(?:\/|$)/u,
    instead:
      "This package draws nothing: keep the logic here and the component in a package that draws.",
  },
  {
    within: PANEL_AND_RENDERER,
    refuses: /^@repo\/host$/u,
    instead:
      "`@repo/host`'s root resolves its whole graph, `node:http` included, into the window's bundle: import one of its doors, such as `@repo/host/acts`.",
  },
  {
    within: /^packages\/sync\/src\//u,
    refuses: /^@repo\//u,
    instead:
      "The sync engine names no entity kind and depends on `effect` and `@tanstack/db` alone: declare the kind or the write in its client, in `packages/host`.",
  },
];

export function crossedBoundary(file: string, source: string): string | undefined {
  if (isTestOrSupportFile(file)) return undefined;
  return IMPORT_BOUNDARIES.find(
    ({ within, outside, refuses }) =>
      within.test(file) && outside?.test(file) !== true && refuses.test(source),
  )?.instead;
}

export function isBounded(file: string): boolean {
  return (
    !isTestOrSupportFile(file) &&
    !GENERATED.test(file) &&
    IMPORT_BOUNDARIES.some(
      ({ within, outside }) => within.test(file) && outside?.test(file) !== true,
    )
  );
}

const GENERATED = /^packages\/agent-runner\/src\/codex-protocol\//u;

const HOST_SOURCE = /^packages\/host\/src\//u;
const HOST_EDGE = /^packages\/host\/src\/(?:node\/|fixture-)/u;

const AMBIENT_READS: ReadonlySet<string> = new Set(["Date.now", "process.cwd", "process.env"]);

export function readsHostSeams(file: string): boolean {
  return HOST_SOURCE.test(file) && !HOST_EDGE.test(file) && !isTestOrSupportFile(file);
}

export function isAmbientRead(name: string): boolean {
  return AMBIENT_READS.has(name);
}
