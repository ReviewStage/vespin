import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { Schema } from "effect";
import { parse } from "yaml";

const WORKSPACE_LINK = "link:";

const ImporterDependencies = Schema.optional(
  Schema.Record(Schema.String, Schema.Struct({ version: Schema.String })),
);

const SnapshotDependencies = Schema.optional(Schema.Record(Schema.String, Schema.String));

const LockfileSchema = Schema.Struct({
  patchedDependencies: Schema.Record(
    Schema.String,
    Schema.Struct({ hash: Schema.String, path: Schema.String }),
  ),
  importers: Schema.Record(
    Schema.String,
    Schema.Struct({
      dependencies: ImporterDependencies,
      devDependencies: ImporterDependencies,
      optionalDependencies: ImporterDependencies,
    }),
  ),
  snapshots: Schema.Record(
    Schema.String,
    Schema.Struct({
      dependencies: SnapshotDependencies,
      optionalDependencies: SnapshotDependencies,
    }),
  ),
});

type Lockfile = typeof LockfileSchema.Type;

function requireEntry<Entry>(entries: Readonly<Record<string, Entry>>, id: string): Entry {
  const entry = entries[id];

  if (entry === undefined) throw new Error(`pnpm-lock.yaml has no entry for ${id}`);

  return entry;
}

function collectWorkspaces(lockfile: Lockfile, app: string): ReadonlySet<string> {
  const workspaces = new Set([app]);

  for (const workspace of workspaces) {
    const { dependencies, optionalDependencies } = requireEntry(lockfile.importers, workspace);

    for (const { version } of Object.values({ ...dependencies, ...optionalDependencies })) {
      if (version.startsWith(WORKSPACE_LINK)) {
        workspaces.add(posix.join(workspace, version.slice(WORKSPACE_LINK.length)));
      }
    }
  }

  return workspaces;
}

function snapshotId(lockfile: Lockfile, name: string, version: string): string {
  return version in lockfile.snapshots ? version : `${name}@${version}`;
}

function collectSnapshots(lockfile: Lockfile, app: string): ReadonlySet<string> {
  const snapshots = new Set<string>();

  for (const workspace of collectWorkspaces(lockfile, app)) {
    const importer = requireEntry(lockfile.importers, workspace);
    const buildTools = workspace === app ? importer.devDependencies : undefined;

    const installed = {
      ...buildTools,
      ...importer.dependencies,
      ...importer.optionalDependencies,
    };

    for (const [name, { version }] of Object.entries(installed)) {
      if (!version.startsWith(WORKSPACE_LINK)) snapshots.add(snapshotId(lockfile, name, version));
    }
  }

  for (const snapshot of snapshots) {
    const { dependencies, optionalDependencies } = requireEntry(lockfile.snapshots, snapshot);

    for (const [name, version] of Object.entries({ ...dependencies, ...optionalDependencies })) {
      snapshots.add(snapshotId(lockfile, name, version));
    }
  }

  return snapshots;
}

export function installedPatches(repositoryRoot: string, app: string): readonly string[] {
  const lockfile = Schema.decodeUnknownSync(LockfileSchema)(
    parse(readFileSync(join(repositoryRoot, "pnpm-lock.yaml"), "utf8")),
  );

  const snapshots = [...collectSnapshots(lockfile, app)];

  return Object.values(lockfile.patchedDependencies)
    .filter(({ hash }) => snapshots.some((snapshot) => snapshot.includes(`(patch_hash=${hash})`)))
    .map(({ path }) => path)
    .sort();
}
