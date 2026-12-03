/**
 * workspace-sandbox.ts -- each workspace's sandbox setup and size the windows hold, fetched whole and asked again as the service says either moved, each kept on the account's disk, and their writes drawn at once.
 *
 * The setup and the size are each read through the GETs every released
 * build reads (`heldFetch`), by the workspace, and asked again on a window
 * coming forward and on Try again, as every fetched read is. While a window
 * holds either, the host follows the workspace's sandbox moved read
 * (`WORKSPACE_SANDBOX_MOVED_READ`), which carries the size and when each
 * script and run action was last saved, never a script, and asks the half
 * that moved again, so a teammate's save draws on every open page within
 * the service's coalesce window: both halves on its first answer, which may
 * carry a save the read's own first ask missed, and a half whose ask did
 * not answer again until one does (`fetchedOf`). With Instant surfaces on, each answer is
 * kept by the workspace (`keptWorkspaceRead`), as the service answered it to
 * a member, so a cold launch draws it before the read answers.
 *
 * A write's send lays the service's answer on its read before it answers
 * (`HeldFetch.answered`), and stands beside the pool while it is out
 * (`sandbox-writes.ts`), held to the account that asked it, so a refusal
 * takes back only what it drew and one asked under another account is
 * never carried under this one's credential.
 */

import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type WorkspaceSandboxMoved,
  type WorkspaceSandboxMovedLiveAnswer,
  workspaceSandboxMovedOfLive,
} from "@repo/features/workspace-sandbox-moved-live";
import type { WorkspaceSandboxSetupAnswer } from "@repo/features/workspace-sandbox-setup-wire";
import type { WorkspaceSandboxSizeAnswer } from "@repo/features/workspace-sandbox-size-wire";
import { declaredWrite, type EntityPool, type WriteDeclaration } from "@repo/sync";
import { Duration, Effect, FiberMap, MutableHashMap, Option, type Scope } from "effect";
import { type AppSandboxSetups, type AppSandboxSizes, NO_KEYS_HELD } from "./app-state.js";
import { besidePoolByKey } from "./fetch-beside.js";
import { type HeldFetch, heldFetch, unfetched } from "./held-fetch.js";
import type { HeldKeeping } from "./held-kept.js";
import type { LiveFailure } from "./live-follow.js";
import { pushedFailure, pushLive } from "./live-push.js";
import {
  type InstallScriptPut,
  type RepositorySetupPut,
  type RunActionsPut,
  SANDBOX_SETUP_KIND,
  SANDBOX_SIZE_KIND,
  type SandboxSizePut,
  type SandboxWritten,
  sandboxWrites,
} from "./sandbox-writes.js";
import { type AskedAs, heldToAccount } from "./settings-writes.js";
import type { WindowFocus } from "./window-focus.js";

/** The service's calls the sandbox reads and writes make, each answering what the service said or why it did not. */
interface WorkspaceSandboxCalls {
  readonly setup: (
    workspaceId: string,
  ) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;
  readonly size: (workspaceId: string) => Effect.Effect<SandboxWritten<WorkspaceSandboxSizeAnswer>>;
  readonly putInstallScript: (
    put: InstallScriptPut,
  ) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;
  readonly putRepositorySetup: (
    put: RepositorySetupPut,
  ) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;
  readonly putRunActions: (
    put: RunActionsPut,
  ) => Effect.Effect<SandboxWritten<WorkspaceSandboxSetupAnswer>>;
  readonly putSize: (
    put: SandboxSizePut,
  ) => Effect.Effect<SandboxWritten<WorkspaceSandboxSizeAnswer>>;
  /** The workspace's sandbox moved read sealed for `userId`, or polled past `after`; why not where the service did not answer. */
  readonly moved: (
    workspaceId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<
    WorkspaceSandboxMovedLiveAnswer | { readonly failure: string; readonly cause?: FailureFacts }
  >;
}

export interface WorkspaceSandboxDependencies {
  readonly pool: EntityPool;
  readonly focus: WindowFocus;
  /** Whether the account gate stands open, so a read may be asked. */
  readonly gate: () => boolean;
  /** The account signed in, which every moved read names and every write is held to. */
  readonly accountId: () => string | undefined;
  readonly now: () => number;
  readonly calls: WorkspaceSandboxCalls;
  /** What each read keeps across a launch, by the workspace. */
  readonly kept: {
    readonly setup: HeldKeeping<string, WorkspaceSandboxSetupAnswer>;
    readonly size: HeldKeeping<string, WorkspaceSandboxSizeAnswer>;
  };
  readonly tell: {
    readonly setup: (slice: AppSandboxSetups) => void;
    readonly size: (slice: AppSandboxSizes) => void;
  };
}

/** A read the windows hold by the workspace, and its Try again. */
interface SandboxFollow {
  readonly hold: (workspaceId: string) => Effect.Effect<void, never, Scope.Scope>;
  readonly retry: (workspaceId: string) => Effect.Effect<void>;
}

/** A write drawn at once, answering the service's answer or why it refused. */
type AtOnce<Input, Answer> = (input: Input) => Effect.Effect<SandboxWritten<Answer>>;

export interface WorkspaceSandbox {
  readonly setup: SandboxFollow;
  readonly size: SandboxFollow;
  readonly installScript: AtOnce<InstallScriptPut, WorkspaceSandboxSetupAnswer>;
  readonly repositorySetup: AtOnce<RepositorySetupPut, WorkspaceSandboxSetupAnswer>;
  readonly runActions: AtOnce<RunActionsPut, WorkspaceSandboxSetupAnswer>;
  readonly chosenSize: AtOnce<SandboxSizePut, WorkspaceSandboxSizeAnswer>;
  /** Follows every held key anew, as the account gate opening asks. */
  readonly open: Effect.Effect<void>;
  /** Lets every key go: the session ended. */
  readonly end: Effect.Effect<void>;
}

/** A call refused as unanswered, as a write's send is while the account gate stands closed or another account asked it. */
const UNANSWERED_CALL = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

/** How long a read the moved read said moved waits before it is asked again, where the ask its move made did not answer. */
const OWED_AGAIN = Duration.seconds(5);

/** The moves each workspace's read is owed an answer for: the latest the moved read said, by the workspace, gone once an ask begun after it answers. */
type Owed = MutableHashMap.MutableHashMap<string, number>;

/**
 * A fetched read of `call`, by the workspace: its answer, or none where the
 * service refused it. Note that a workspace in `owed`, whose read the moved
 * read said moved, stays owed until an ask begun since that move answers,
 * since one begun before it may answer from before the save; each ask that
 * leaves it owed and does not answer asks again after `OWED_AGAIN` through
 * `again`, since the moved read has already moved past it and would not ask
 * it again of its own.
 */
function fetchedOf<Answer>(
  call: (workspaceId: string) => Effect.Effect<SandboxWritten<Answer>>,
  owed: Owed,
  again: (workspaceId: string) => Effect.Effect<void>,
): (workspaceId: string) => Effect.Effect<Option.Option<Answer>, FailureFacts> {
  return (workspaceId) =>
    Effect.suspend(() => {
      const begun = Option.getOrUndefined(MutableHashMap.get(owed, workspaceId));

      return Effect.flatMap(call(workspaceId), (read) => {
        const standing = Option.getOrUndefined(MutableHashMap.get(owed, workspaceId));

        if (read.ok) {
          if (standing !== undefined && standing === begun)
            MutableHashMap.remove(owed, workspaceId);

          return Effect.succeed(Option.some(read.answer));
        }

        const asked = standing === undefined ? Effect.void : again(workspaceId);

        return Effect.andThen(asked, unfetched(read.cause));
      });
    });
}

/** The workspaces' sandbox setup and size for the caller's scope. */
export function workspaceSandbox(
  dependencies: WorkspaceSandboxDependencies,
): Effect.Effect<WorkspaceSandbox, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool, gate, accountId, calls } = dependencies;
    const scope = yield* Effect.scope;
    /** The workspaces each read is owed an answer for since the moved read said it moved (`fetchedOf`). */
    const owedSetups: Owed = MutableHashMap.empty();
    const owedSizes: Owed = MutableHashMap.empty();
    /** How many moves the moved read has said, each owed its own answer. */
    let moves = 0;

    // Note that each read is named once it is built, which its own fetch asks again through.
    let setupsBuilt: Pick<HeldFetch<string, unknown>, "wake"> | undefined;
    let sizesBuilt: Pick<HeldFetch<string, unknown>, "wake"> | undefined;

    /** `read` asked again for `workspaceId` after `OWED_AGAIN`, on a fiber of the composer's own. */
    const askedLater =
      (read: () => Pick<HeldFetch<string, unknown>, "wake"> | undefined) => (workspaceId: string) =>
        Effect.asVoid(
          Effect.forkIn(
            Effect.andThen(
              Effect.sleep(OWED_AGAIN),
              Effect.suspend(() => read()?.wake((other) => other === workspaceId) ?? Effect.void),
            ),
            scope,
          ),
        );

    const setups: HeldFetch<string, WorkspaceSandboxSetupAnswer> = yield* heldFetch<
      typeof LIVE_READ.WORKSPACE_SANDBOX_SETUP,
      string
    >({
      kept: dependencies.kept.setup,
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate,
      focus: dependencies.focus,
      fetch: fetchedOf(
        calls.setup,
        owedSetups,
        askedLater(() => setupsBuilt),
      ),
      tell: yield* besidePoolByKey(pool, SANDBOX_SETUP_KIND, dependencies.tell.setup),
    });

    const sizes: HeldFetch<string, WorkspaceSandboxSizeAnswer> = yield* heldFetch<
      typeof LIVE_READ.WORKSPACE_SANDBOX_SIZE,
      string
    >({
      kept: dependencies.kept.size,
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate,
      focus: dependencies.focus,
      fetch: fetchedOf(
        calls.size,
        owedSizes,
        askedLater(() => sizesBuilt),
      ),
      tell: yield* besidePoolByKey(pool, SANDBOX_SIZE_KIND, dependencies.tell.size),
    });

    setupsBuilt = setups;
    sizesBuilt = sizes;

    /** `read` asked again for the workspace `named` picks, owed an answer until one lands. */
    const moved = <Rows>(read: HeldFetch<string, Rows>, owed: Owed, workspaceId: string) =>
      Effect.suspend(() => {
        moves += 1;
        MutableHashMap.set(owed, workspaceId, moves);

        return read.wake((other) => other === workspaceId);
      });

    const follows = yield* FiberMap.make<string>();
    /** How many of the windows' holds of either read stand on each workspace, which its moved follow stands for. */
    const holders = MutableHashMap.empty<string, number>();

    const holdersOf = (workspaceId: string) =>
      Option.getOrElse(MutableHashMap.get(holders, workspaceId), () => 0);

    /** `workspaceId`'s moves followed until let go, the half that moved asked again as each lands. */
    const followMoved = (workspaceId: string): Effect.Effect<void> => {
      const userId = accountId();
      const stands = () => gate() && accountId() === userId;
      // Note that the first answer asks both reads again, since each was asked as it was held and that ask may have read before a save this answer carries; it stands across a seal again, so a move made meanwhile is asked once.
      let last: WorkspaceSandboxMoved | undefined;

      return pushLive({
        seal: (poll, after): Effect.Effect<WorkspaceSandboxMovedLiveAnswer | LiveFailure> =>
          gate() && userId !== undefined
            ? Effect.map(calls.moved(workspaceId, userId, poll, after), (sealed) =>
                "failure" in sealed ? pushedFailure(sealed, stands()) : sealed,
              )
            : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
        decode: workspaceSandboxMovedOfLive,
        publish: (now) =>
          Effect.suspend(() => {
            if (now === undefined) return Effect.void;
            const was = last;
            last = now;

            return Effect.andThen(
              was?.setup === now.setup ? Effect.void : moved(setups, owedSetups, workspaceId),
              was?.size === now.size ? Effect.void : moved(sizes, owedSizes, workspaceId),
            );
          }),
      });
    };

    /** Holds `workspaceId`'s moves for the caller's scope, following them unless they stand; let go with the last hold. */
    const holdMoved = (workspaceId: string) =>
      Effect.gen(function* () {
        MutableHashMap.set(holders, workspaceId, holdersOf(workspaceId) + 1);
        yield* FiberMap.run(follows, workspaceId, followMoved(workspaceId), {
          onlyIfMissing: true,
        });
        yield* Effect.addFinalizer(() =>
          Effect.suspend(() => {
            const left = holdersOf(workspaceId) - 1;

            if (left > 0) {
              MutableHashMap.set(holders, workspaceId, left);

              return Effect.void;
            }

            MutableHashMap.remove(holders, workspaceId);

            return FiberMap.remove(follows, workspaceId);
          }),
        );
      });

    const followOf = (read: Pick<HeldFetch<string, unknown>, "hold" | "retry">): SandboxFollow => ({
      hold: (workspaceId) => Effect.andThen(holdMoved(workspaceId), read.hold(workspaceId)),
      retry: read.retry,
    });

    /** `declaration` written on the pool, held to the account signed in as it was asked. */
    const atOnce = <Row extends object, Change, Input, Answer>(
      declaration: WriteDeclaration<Row, Change, Input, SandboxWritten<Answer>>,
    ): AtOnce<Input, Answer> => {
      const held = heldToAccount(declaration, accountId, UNANSWERED_CALL);

      return declaredWrite(pool, held, {
        read: (input: Input) =>
          Effect.sync((): AskedAs<Input> => ({ input, accountId: accountId() })),
      });
    };

    /** `call` sent while the gate stands open, its answer laid on `read` before it answers. */
    const laid =
      <Input extends { readonly workspaceId: string }, Answer>(
        read: HeldFetch<string, Answer>,
        call: (input: Input) => Effect.Effect<SandboxWritten<Answer>>,
      ) =>
      (input: Input): Effect.Effect<SandboxWritten<Answer>> =>
        Effect.suspend(() =>
          gate()
            ? Effect.tap(call(input), (written) =>
                written.ok ? read.answered(input.workspaceId, written.answer) : Effect.void,
              )
            : Effect.succeed<SandboxWritten<Answer>>(UNANSWERED_CALL),
        );

    const writes = sandboxWrites(dependencies.now);

    return {
      setup: followOf(setups),
      size: followOf(sizes),
      installScript: atOnce(writes.installScript(laid(setups, calls.putInstallScript))),
      repositorySetup: atOnce(writes.repositorySetup(laid(setups, calls.putRepositorySetup))),
      runActions: atOnce(writes.runActions(laid(setups, calls.putRunActions))),
      chosenSize: atOnce(writes.size(laid(sizes, calls.putSize))),
      open: Effect.andThen(
        Effect.all([setups.open, sizes.open], { discard: true }),
        Effect.forEach(
          [...MutableHashMap.keys(holders)],
          (workspaceId) => FiberMap.run(follows, workspaceId, followMoved(workspaceId)),
          { discard: true },
        ),
      ),
      end: Effect.all(
        [
          setups.end,
          sizes.end,
          FiberMap.clear(follows),
          Effect.sync(() => {
            MutableHashMap.clear(owedSetups);
            MutableHashMap.clear(owedSizes);
          }),
        ],
        { discard: true },
      ),
    };
  });
}
