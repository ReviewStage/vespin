import path from "node:path";

import { type RepositoryGuard, readText } from "./guard.ts";
import { packageDoors } from "./import-cycles.ts";
import { readModule, resolveRelative } from "./module-graph.ts";

interface BrowserDoor {
  readonly name: string;
  readonly root: string;
  readonly entries: readonly string[];
  readonly forbidden: RegExp;
  readonly globals?: RegExp;
  readonly follows?: readonly string[];
  readonly confined?: true;
}

const NODE_GLOBALS = /\b(?:Buffer|process)\.\w+/u;

const DOORS: readonly BrowserDoor[] = [
  {
    name: "@repo/runtime/vocabulary",
    root: "packages/runtime/src",
    entries: ["vocabulary.ts"],
    forbidden: /^(?:node:|@effect\/platform-node|effect\/sql)/u,
  },
  {
    name: "@repo/host and the doors of it a browser loads",
    root: "packages/host/src",
    entries: [
      "index.ts",
      "effect/index.ts",
      "client/index.ts",
      "act-port/index.ts",
      "service-layer.ts",
      "agent-notices.ts",
      "acts.ts",
      "app-state.ts",
      "bridge.ts",
      "contract/index.ts",
      "task-code.ts",
      "app-state-reads.ts",
      "inbox-rows.ts",
      "pool-rows.ts",
      "task-list-windows.ts",
      "open-task-count.ts",
      "fixture-stage.ts",
      "fixture-inbox.ts",
      "follow-stream.ts",
      "task-code-remote.ts",
      "kept-sqlite.ts",
    ],
    forbidden:
      /^(?:node:|ws$|electron$|@effect\/platform-node|@repo\/host\/node|@repo\/features\/node)/u,
    globals: NODE_GLOBALS,
    follows: ["packages/credentials", "packages/sync", "packages/wire"],
  },
  {
    name: "@repo/durable-agent, which imports nothing outside itself",
    root: "packages/durable-agent/src",
    entries: ["index.ts", "in-process/index.ts", "testing/index.ts"],
    forbidden: /^[^.]/u,
    confined: true,
    globals: NODE_GLOBALS,
  },
  {
    name: "@repo/durable-agent/vercel-workflow, which imports only the workflow peer",
    root: "packages/durable-agent/src",
    entries: ["vercel-workflow/index.ts"],
    forbidden: /^(?!workflow(?:\/|$))[^.]/u,
    confined: true,
    globals: NODE_GLOBALS,
  },
  {
    name: "@repo/features relay doors the host composes",
    root: "packages/features/src",
    entries: ["relay-socket.ts", "relay-credential.ts", "port-forward-tunnel.ts"],
    forbidden: /^(?:node:|ws$|electron$|@effect\/platform-node|@repo\/features\/node)/u,
    globals: NODE_GLOBALS,
  },
];

export function browserDoorProblems(root: string, door: BrowserDoor): readonly string[] {
  const followed = packageDoors(
    root,
    (door.follows ?? []).map((directory) => `${directory}/package.json`),
  );
  const problems: string[] = [];
  const reached = new Set(door.entries.map((entry) => path.join(root, door.root, entry)));
  for (const file of reached) {
    const named = path.relative(root, file).split(path.sep).join("/");
    const global = door.globals?.exec(readText(root, named));
    if (global) problems.push(`${door.name}: ${named} uses ${global[0]}`);
    const module = readModule(file);
    const specifiers = [...module.imports, ...module.reexports].map((edge) => edge.specifier);
    for (const specifier of new Set(specifiers)) {
      if (door.forbidden.test(specifier)) {
        problems.push(`${door.name}: ${named} imports ${specifier}`);
        continue;
      }
      const target = resolveRelative(file, specifier) ?? followed.get(specifier);
      if (
        door.confined &&
        target !== undefined &&
        !target.startsWith(path.join(root, door.root, path.sep))
      )
        problems.push(`${door.name}: ${named} imports ${specifier}, outside ${door.root}`);
      else if (target !== undefined) reached.add(target);
      else if (specifier.startsWith("."))
        problems.push(`${door.name}: ${named} imports ${specifier}, which names no module`);
    }
  }
  return problems;
}

export const browserDoorsGuard: RepositoryGuard = {
  holds: "a package door a browser loads reaches no Node-only import or global",
  problems: async (root) => DOORS.flatMap((door) => browserDoorProblems(root, door)),
};
