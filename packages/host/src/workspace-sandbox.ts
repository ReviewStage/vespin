import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import type { FailureFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  WORKSPACE_SANDBOX_MOVED_READ,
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
  readonly gate: () => boolean;
  readonly accountId: () => string | undefined;
  readonly now: () => number;
  readonly calls: WorkspaceSandboxCalls;
  readonly kept: {
    readonly setup: HeldKeeping<string, WorkspaceSandboxSetupAnswer>;
    readonly size: HeldKeeping<string, WorkspaceSandboxSizeAnswer>;
  };
  readonly tell: {
    readonly setup: (slice: AppSandboxSetups) => void;
    readonly size: (slice: AppSandboxSizes) => void;
  };
}

interface SandboxFollow {
  readonly hold: (workspaceId: string) => Effect.Effect<void, never, Scope.Scope>;
  readonly retry: (workspaceId: string) => Effect.Effect<void>;
}

type AtOnce<Input, Answer> = (input: Input) => Effect.Effect<SandboxWritten<Answer>>;

export interface WorkspaceSandbox {
  readonly setup: SandboxFollow;
  readonly size: SandboxFollow;
  readonly installScript: AtOnce<InstallScriptPut, WorkspaceSandboxSetupAnswer>;
  readonly repositorySetup: AtOnce<RepositorySetupPut, WorkspaceSandboxSetupAnswer>;
  readonly runActions: AtOnce<RunActionsPut, WorkspaceSandboxSetupAnswer>;
  readonly chosenSize: AtOnce<SandboxSizePut, WorkspaceSandboxSizeAnswer>;
  readonly open: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
}

const UNANSWERED_CALL = { ok: false, failure: WORKSPACE_CALL_FAILURE.UNANSWERED } as const;

const OWED_AGAIN = Duration.seconds(5);

type Owed = MutableHashMap.MutableHashMap<string, number>;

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

export function workspaceSandbox(
  dependencies: WorkspaceSandboxDependencies,
): Effect.Effect<WorkspaceSandbox, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool, gate, accountId, calls } = dependencies;
    const scope = yield* Effect.scope;
    const owedSetups: Owed = MutableHashMap.empty();
    const owedSizes: Owed = MutableHashMap.empty();
    let moves = 0;

    let setupsBuilt: Pick<HeldFetch<string, unknown>, "wake"> | undefined;
    let sizesBuilt: Pick<HeldFetch<string, unknown>, "wake"> | undefined;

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

    const moved = <Rows>(read: HeldFetch<string, Rows>, owed: Owed, workspaceId: string) =>
      Effect.suspend(() => {
        moves += 1;
        MutableHashMap.set(owed, workspaceId, moves);

        return read.wake((other) => other === workspaceId);
      });

    const follows = yield* FiberMap.make<string>();
    const holders = MutableHashMap.empty<string, number>();

    const holdersOf = (workspaceId: string) =>
      Option.getOrElse(MutableHashMap.get(holders, workspaceId), () => 0);

    const followMoved = (workspaceId: string): Effect.Effect<void> => {
      const userId = accountId();
      const stands = () => gate() && accountId() === userId;
      let last: WorkspaceSandboxMoved | undefined;

      return pushLive({
        seal: (poll, after): Effect.Effect<WorkspaceSandboxMovedLiveAnswer | LiveFailure> =>
          gate() && userId !== undefined
            ? Effect.map(calls.moved(workspaceId, userId, poll, after), (sealed) =>
                "failure" in sealed ? pushedFailure(sealed, stands()) : sealed,
              )
            : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
        rows: WORKSPACE_SANDBOX_MOVED_READ.rows,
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

    const atOnce = <Row extends object, Change, Input, Answer>(
      declaration: WriteDeclaration<Row, Change, Input, SandboxWritten<Answer>>,
    ): AtOnce<Input, Answer> => {
      const held = heldToAccount(declaration, accountId, UNANSWERED_CALL);

      return declaredWrite(pool, held, {
        read: (input: Input) =>
          Effect.sync((): AskedAs<Input> => ({ input, accountId: accountId() })),
      });
    };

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
