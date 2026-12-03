import {
  type ADDRESS,
  type Address,
  beside,
  NOTHING,
  type Route,
  THING,
} from "./pressed-address.js";

export interface Holding {
  readonly taskId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly repository: string | null | undefined;
  readonly agentIds: readonly string[] | undefined;
  readonly heldIds: readonly string[] | undefined;
}

export function ofRepository(named: string, repository: string | null | undefined): boolean {
  return (
    repository !== null &&
    repository !== undefined &&
    named.toLowerCase() === repository.toLowerCase()
  );
}

export function pullRequestBeside(
  address: Extract<Address, { readonly kind: typeof ADDRESS.PULL_REQUEST }>,
  here: Pick<Holding, "taskId" | "workspaceId">,
): Route {
  if (address.onGitHub === true || here.workspaceId === undefined) return NOTHING;

  if (
    here.taskId !== undefined &&
    address.listed !== undefined &&
    address.listed.taskId !== here.taskId
  ) {
    return NOTHING;
  }

  return beside({
    kind: THING.PULL_REQUEST,
    pullRequest: { repository: address.repository, number: address.number },
  });
}
