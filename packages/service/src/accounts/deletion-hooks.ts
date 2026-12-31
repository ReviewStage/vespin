import { AsyncLocalStorage } from "node:async_hooks";
import { claimSoleWorkspace } from "@repo/database/models/workspace-store";
import { Cause, type Context, Effect, Exit } from "effect";
import {
  type AccountDeletionPending,
  accountAgentsLeft,
  afterAccountDeletion,
  beforeAccountDeletion,
  sharedWorkspaceLeft,
} from "./account-deletion.js";
import {
  afterWorkspaceDeletion,
  beforeWorkspaceDeletion,
  type WorkspaceDeletionPending,
} from "./workspace-deletion.js";

type ServicesOf<T> = T extends Effect.Effect<infer _A, infer _E, infer R> ? R : never;

export type DeletionServices =
  | ServicesOf<ReturnType<typeof beforeAccountDeletion>>
  | ServicesOf<ReturnType<typeof afterAccountDeletion>>
  | ServicesOf<ReturnType<typeof sharedWorkspaceLeft>>
  | ServicesOf<ReturnType<typeof accountAgentsLeft>>
  | ServicesOf<ReturnType<typeof beforeWorkspaceDeletion>>
  | ServicesOf<ReturnType<typeof afterWorkspaceDeletion>>;

const handed = new AsyncLocalStorage<Context.Context<DeletionServices>>();

export function withDeletionServices<A>(
  services: Context.Context<DeletionServices>,
  handle: () => Promise<A>,
): Promise<A> {
  return handed.run(services, handle);
}

async function run<A, E>(effect: Effect.Effect<A, E, DeletionServices>): Promise<A> {
  const services = handed.getStore();

  if (services === undefined) throw new Error("A deletion's services were not handed to it.");
  const exit = await Effect.runPromiseExitWith(services)(effect);

  if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);

  return exit.value;
}

function settled(effect: Effect.Effect<void, unknown, DeletionServices>): Promise<void> {
  return run(
    Effect.catchCause(effect, (cause) =>
      Effect.logError("A deletion's settling failed after its row was deleted", cause),
    ),
  );
}

export const accountDeletionSteps = {
  before: (userId: string) => run(beforeAccountDeletion(userId)),
  claim: (userId: string, organizationId: string) =>
    run(claimSoleWorkspace(userId, organizationId)),
  leaveShared: (userId: string, organizationId: string) =>
    run(sharedWorkspaceLeft(userId, organizationId)),
  leaveAgents: (userId: string) => run(accountAgentsLeft(userId)),
  after: (userId: string, pending: AccountDeletionPending) =>
    settled(afterAccountDeletion(userId, pending)),
};

export const workspaceDeletionSteps = {
  before: (organizationId: string) => run(beforeWorkspaceDeletion(organizationId)),
  after: (pending: WorkspaceDeletionPending) => settled(afterWorkspaceDeletion(pending)),
};
