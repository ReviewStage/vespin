import { countWords, TERM } from "@repo/features/words";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import { repositoryParts } from "@repo/wire";

export interface CloudRepository {
  readonly repository: string;
  readonly name: string;
  readonly setupScript: boolean;
  readonly runActions: number;
}

export interface CloudRepositoryOwner {
  readonly login: string;
  readonly repositories: readonly CloudRepository[];
  readonly configured: number;
}

type CloudSetup = Pick<WorkspaceSandboxSetupAnswer, "setups" | "runActions">;

const RUN_ACTION = { one: "run action", many: "run actions" } as const;

function keyOf(repository: string): string {
  return repository.toLowerCase();
}

function configured(repository: CloudRepository): boolean {
  return repository.setupScript || repository.runActions > 0;
}

function byName(one: string, other: string): number {
  return one.localeCompare(other, undefined, { sensitivity: "base" });
}

function configuredFirst(one: CloudRepository, other: CloudRepository): number {
  const ahead = Number(configured(other)) - Number(configured(one));

  return ahead !== 0 ? ahead : byName(one.name, other.name);
}

export function cloudRepositoryOwners(
  listed: readonly string[],
  setup: CloudSetup | undefined,
): readonly CloudRepositoryOwner[] {
  const scripts = new Set(
    (setup?.setups ?? [])
      .filter((each) => each.script.trim() !== "")
      .map((each) => keyOf(each.repository)),
  );

  const actions = new Map(
    (setup?.runActions ?? []).map((each) => [keyOf(each.repository), each.actions.length]),
  );

  const named = new Map<string, string>();

  for (const repository of [
    ...listed,
    ...(setup?.setups ?? []).map((each) => each.repository),
    ...(setup?.runActions ?? []).map((each) => each.repository),
  ]) {
    if (!named.has(keyOf(repository))) named.set(keyOf(repository), repository);
  }

  const owners = new Map<string, { login: string; repositories: CloudRepository[] }>();

  for (const [key, repository] of named) {
    const { owner, repo } = repositoryParts(repository);

    const shown: CloudRepository = {
      repository,
      name: repo,
      setupScript: scripts.has(key),
      runActions: actions.get(key) ?? 0,
    };

    const held = owners.get(keyOf(owner));

    if (held === undefined) owners.set(keyOf(owner), { login: owner, repositories: [shown] });
    else held.repositories.push(shown);
  }

  return [...owners.values()]
    .map(({ login, repositories }) => ({
      login,
      repositories: repositories.toSorted(configuredFirst),
      configured: repositories.filter(configured).length,
    }))
    .toSorted((one, other) => byName(one.login, other.login));
}

export function cloudRepositoryLine(repository: CloudRepository): string | undefined {
  const parts = [
    ...(repository.setupScript ? ["Setup script"] : []),
    ...(repository.runActions > 0 ? [countWords(repository.runActions, RUN_ACTION)] : []),
  ];

  return parts.length === 0 ? undefined : parts.join(", ");
}

export function cloudOwnerLine(owner: CloudRepositoryOwner): string {
  const count = countWords(owner.repositories.length, TERM.REPOSITORY);

  return owner.configured === 0 ? count : `${count}, ${owner.configured} set up`;
}
