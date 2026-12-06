import { spawnSync } from "node:child_process";
import path from "node:path";

import { type RepositoryGuard, readJson, record, texts } from "./guard.ts";
import { readModule, resolveRelative } from "./module-graph.ts";

const BASELINE_FILE = "tools/oxlint/vespin/import-cycle-baseline.json";

const SOURCE_PATTERNS = ["*.ts", "*.tsx", "*.mts"] as const;

const DECLARATION = /\.d\.[cm]?ts$/u;

type ImportGraph = ReadonlyMap<string, readonly string[]>;

type CycleBaseline = ReadonlyMap<string, ReadonlySet<string>>;

interface Visit {
  readonly node: string;
  next: number;
}

function stronglyConnected(graph: ImportGraph): readonly ReadonlySet<string>[] {
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: ReadonlySet<string>[] = [];
  for (const root of graph.keys()) {
    if (order.has(root)) continue;
    const visits: Visit[] = [{ node: root, next: 0 }];
    order.set(root, order.size);
    low.set(root, order.get(root) ?? 0);
    stack.push(root);
    onStack.add(root);
    while (visits.length > 0) {
      const visit = visits[visits.length - 1];
      if (visit === undefined) break;
      const targets = graph.get(visit.node) ?? [];
      const target = targets[visit.next];
      visit.next += 1;
      if (target !== undefined) {
        if (!order.has(target)) {
          order.set(target, order.size);
          low.set(target, order.get(target) ?? 0);
          stack.push(target);
          onStack.add(target);
          visits.push({ node: target, next: 0 });
        } else if (onStack.has(target)) {
          low.set(visit.node, Math.min(low.get(visit.node) ?? 0, order.get(target) ?? 0));
        }
        continue;
      }
      visits.pop();
      const parent = visits[visits.length - 1];
      if (parent !== undefined)
        low.set(parent.node, Math.min(low.get(parent.node) ?? 0, low.get(visit.node) ?? 0));
      if (low.get(visit.node) !== order.get(visit.node)) continue;
      const component = new Set<string>();
      for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
        onStack.delete(member);
        component.add(member);
        if (member === visit.node) break;
      }
      components.push(component);
    }
  }
  return components;
}

function cycleEdges(graph: ImportGraph): CycleBaseline {
  const edges = new Map<string, Set<string>>();
  for (const component of stronglyConnected(graph)) {
    for (const from of component) {
      for (const to of graph.get(from) ?? []) {
        if (!component.has(to) || (component.size === 1 && from !== to)) continue;
        const targets = edges.get(from) ?? new Set<string>();
        targets.add(to);
        edges.set(from, targets);
      }
    }
  }
  return edges;
}

export function cycleProblems(graph: ImportGraph, baseline: CycleBaseline): readonly string[] {
  const standing = cycleEdges(graph);
  const problems: string[] = [];
  for (const [from, targets] of standing) {
    for (const to of targets) {
      if (baseline.get(from)?.has(to) === true) continue;
      problems.push(`${from} imports ${to}, which closes a new import cycle`);
    }
  }
  for (const [from, targets] of baseline) {
    for (const to of targets) {
      if (standing.get(from)?.has(to) === true) continue;
      problems.push(
        `${BASELINE_FILE} names ${from} → ${to}, which no longer closes a cycle: delete it`,
      );
    }
  }
  return problems.sort();
}

const WORKSPACE_MANIFEST =
  /^(?:(?:apps|packages|tools)\/[^/]+|tools\/oxlint\/vespin)\/package\.json$/u;

type PackageDoors = ReadonlyMap<string, string>;

function trackedFiles(root: string, patterns: readonly string[]): readonly string[] {
  const listed = spawnSync("git", ["ls-files", "-z", "--", ...patterns], {
    cwd: root,
    encoding: "utf8",
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  return listed.stdout.split("\0").filter((file) => file !== "");
}

function exportTarget(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return undefined;
  const conditions = value as Record<string, unknown>;
  return exportTarget(conditions.default ?? conditions.import ?? conditions.types);
}

export function packageDoors(root: string, manifests: readonly string[]): PackageDoors {
  const doors = new Map<string, string>();
  for (const manifest of manifests) {
    const { name, exports } = readJson(root, manifest);
    if (typeof name !== "string" || exports === undefined) continue;
    const entries = typeof exports === "string" ? { ".": exports } : record(exports, manifest);
    for (const [subpath, value] of Object.entries(entries)) {
      const target = exportTarget(value);
      const resolved =
        target === undefined ? undefined : resolveRelative(path.join(root, manifest), target);
      if (resolved === undefined) continue;
      doors.set(subpath === "." ? name : `${name}${subpath.slice(1)}`, resolved);
    }
  }
  return doors;
}

export function importGraph(
  root: string,
  files: readonly string[],
  doors: PackageDoors,
): ImportGraph {
  const tracked = new Set(files);
  const graph = new Map<string, readonly string[]>();
  for (const file of files) {
    const absolute = path.join(root, file);
    const parsed = readModule(absolute);
    const targets = [...parsed.imports, ...parsed.reexports]
      .filter((edge) => !edge.typeOnly)
      .flatMap((edge) => {
        const resolved = resolveRelative(absolute, edge.specifier) ?? doors.get(edge.specifier);
        if (resolved === undefined) return [];
        const target = path.relative(root, resolved).split(path.sep).join("/");
        return tracked.has(target) ? [target] : [];
      });
    graph.set(file, [...new Set(targets)]);
  }
  return graph;
}

function repositoryGraph(root: string): ImportGraph {
  const files = trackedFiles(root, SOURCE_PATTERNS).filter((file) => !DECLARATION.test(file));
  const manifests = trackedFiles(root, ["*package.json"]).filter((file) =>
    WORKSPACE_MANIFEST.test(file),
  );
  return importGraph(root, files, packageDoors(root, manifests));
}

function baselineOf(root: string): CycleBaseline {
  const rows = readJson(root, BASELINE_FILE);
  return new Map(
    Object.entries(rows).map(([from, targets]) => [from, new Set(texts(targets, from))]),
  );
}

export const importCyclesGuard: RepositoryGuard = {
  holds: `no value import closes an import cycle that ${BASELINE_FILE} does not already name, and every cycle it names still stands: move what the import needs into a module of its own rather than add a row, and delete a row once its cycle is cut`,
  problems: async (root) => cycleProblems(repositoryGraph(root), baselineOf(root)),
};
