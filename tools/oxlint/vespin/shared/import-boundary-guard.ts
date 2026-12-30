import { isTestOrSupportFile } from "./test-guard.ts";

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
    within: /^packages\/(?:device|features|gateway|host|service|sync|wire)\//u,
    outside: /^packages\/(?:sync\/src\/operation-hooks\.ts$|host\/src\/react\/)/u,
    refuses: /^react(?:\/|$)/u,
    instead:
      "This package draws nothing: keep the logic here and the component in a package that draws.",
  },
  {
    within: /^packages\/host\/src\//u,
    outside: /^packages\/host\/src\/react\//u,
    refuses: /^(?:@tanstack\/react-|(?:\.{1,2}\/)+react\/)/u,
    instead:
      "The host's core runs without React: keep a hook behind the `@repo/host/react` door, in `packages/host/src/react/`, which reads the core and never the other way.",
  },
  {
    within: PANEL_AND_RENDERER,
    refuses: /^@repo\/host$/u,
    instead:
      "`@repo/host`'s root resolves its whole graph, `node:http` included, into the window's bundle: import one of its doors, such as `@repo/host/acts`.",
  },
  {
    within: /^packages\/sync\/src\//u,
    refuses: /^@repo\/(?!wire(?:\/|$))/u,
    instead:
      "The sync engine names no entity kind and imports no workspace package but `@repo/wire`: declare the kind or the write in its client, in `packages/host`.",
  },
];

export function crossedBoundary(file: string, source: string): string | undefined {
  if (isTestOrSupportFile(file)) return undefined;
  return IMPORT_BOUNDARIES.find(
    ({ within, outside, refuses }) =>
      within.test(file) && outside?.test(file) !== true && refuses.test(source),
  )?.instead;
}

const HOST_SOURCE = /^packages\/(?:device|host)\/src\//u;
const HOST_EDGE = /^packages\/(?:device|host)\/src\/(?:node\/|fixture-)/u;

const AMBIENT_READS: ReadonlySet<string> = new Set(["Date.now", "process.cwd", "process.env"]);

export function readsHostSeams(file: string): boolean {
  return HOST_SOURCE.test(file) && !HOST_EDGE.test(file) && !isTestOrSupportFile(file);
}

export function isAmbientRead(name: string): boolean {
  return AMBIENT_READS.has(name);
}
