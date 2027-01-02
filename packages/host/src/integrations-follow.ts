import {
  type IntegrationLiveRow,
  type IntegrationStatusesAnswer,
  type IntegrationStatusesLiveAnswer,
  integrationLiveRowsOf,
  integrationStatusesOfLive,
} from "@repo/features/integration-live";
import type {
  GitHubSignInView,
  IntegrationAccountView,
  IntegrationRenameParams,
} from "@repo/features/integration-view";
import {
  type GitHubSignInStanding,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  integrationLabelUnread,
  integrationStatusesAnswerSchema,
} from "@repo/features/integration-wire";
import { LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type EntityPool,
  ephemeral,
  type FieldChange,
  fieldKind,
  type HeldRows,
  NOT_KEPT,
  type WriteDeclaration,
} from "@repo/sync";
import { Effect, Queue, Schema, type Scope, Stream } from "effect";
import { type AppIntegrations, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import {
  confirmationOf,
  confirmWrite,
  firstRead,
  followTakingRows,
  restarting,
  type TxWait,
} from "./live-follow.js";
import type { LiveReadUnanswered } from "./live-read-follow.js";
import type { WindowFocus } from "./window-focus.js";

const INTEGRATION = fieldKind((row: IntegrationLiveRow) => row.id);

export interface IntegrationsFollowDependencies {
  readonly seal: (
    workspaceId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<IntegrationStatusesLiveAnswer | LiveReadUnanswered>;
  readonly github: Effect.Effect<GitHubSignInView>;
  readonly settle: (workspaceId: string) => Effect.Effect<void>;
  readonly gate: () => boolean;
  readonly focus: WindowFocus;
  readonly pool: EntityPool;
  readonly tell: (held: AppIntegrations) => void;
  readonly held?: HeldKeptStore | undefined;
}

const KEPT_WORKSPACES = 8;

function keptIntegrations(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, IntegrationStatusesAnswer> {
  return keptAsIs(store, {
    read: "integrations",
    version: 2,
    entries: KEPT_WORKSPACES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: integrationStatusesAnswerSchema,
  });
}

export interface HeldIntegrations extends HeldSlice<string> {
  readonly githubMoved: Effect.Effect<void>;
  readonly confirmed: (
    workspaceId: string,
    connection: string,
    txid: string | undefined,
    moves: (row: IntegrationLiveRow | undefined) => boolean,
  ) => Effect.Effect<void>;
  readonly synced: (workspaceId: string, connection: string) => IntegrationLiveRow | undefined;
}

interface Followed {
  readonly rows: () => readonly IntegrationLiveRow[];
  readonly synced: () => readonly IntegrationLiveRow[];
  readonly txWait: () => TxWait | undefined;
  readonly github: Effect.Effect<void>;
}

interface Beside {
  readonly offered: readonly string[];
  readonly multiple: readonly string[];
}

function sameBeside(held: Beside | undefined, next: Beside): boolean {
  return (
    held !== undefined &&
    held.offered.join() === next.offered.join() &&
    held.multiple.join() === next.multiple.join()
  );
}

const LiveRowsSchema = Schema.Struct({ connections: Schema.Array(Schema.Unknown) }).annotate({
  title: LIVE_READ.INTEGRATIONS,
});

function followIntegrations(
  dependencies: IntegrationsFollowDependencies,
  workspaceId: string,
  answers: HeldAnswers<IntegrationStatusesAnswer>,
  followed: (follow: Followed) => void,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const settleAsked = yield* Queue.sliding<void>(1);
    const labelAsked = new Set<string>();
    let pendingDrawn = new Set<string>();
    let beside: Beside | undefined;
    let github: GitHubSignInStanding | undefined;
    let taken = false;
    let txWait: TxWait | undefined;

    const askLabels = () => {
      const unnamed = connections
        .rows()
        .filter(
          (row) =>
            row.status === INTEGRATION_STATUS.CONNECTED &&
            integrationLabelUnread(row.provider, row.label) &&
            !labelAsked.has(row.id),
        );

      for (const row of unnamed) labelAsked.add(row.id);

      if (unnamed.length > 0) Queue.offerUnsafe(settleAsked, undefined);
    };

    const githubUnnamed = () =>
      github?.status === INTEGRATION_STATUS.CONNECTED && github.login === undefined;

    const askGithubLogin = () => {
      if (!githubUnnamed() || labelAsked.has(INTEGRATION_PROVIDER.GITHUB)) return;
      labelAsked.add(INTEGRATION_PROVIDER.GITHUB);
      Queue.offerUnsafe(settleAsked, undefined);
    };

    const askPending = () => {
      const pending = connections
        .rows()
        .filter((row) => row.status === INTEGRATION_STATUS.PENDING)
        .map((row) => row.id);

      const fresh = pending.some((id) => !pendingDrawn.has(id));
      pendingDrawn = new Set(pending);

      if (fresh) Queue.offerUnsafe(settleAsked, undefined);
    };

    const draw = () => {
      if (!taken || beside === undefined || github === undefined) return;
      const { offered, multiple } = beside;
      const githubNow = github;

      const drawnWith = (rows: readonly IntegrationLiveRow[]) =>
        integrationStatusesOfLive(rows, offered, multiple, githubNow);

      answers.answered(drawnWith(connections.rows()), () => drawnWith(connections.synced()));
      askPending();
      askLabels();
    };

    const connections: HeldRows<IntegrationLiveRow> = yield* dependencies.pool.stand(INTEGRATION, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.sync(draw),
      confirmation: () => confirmationOf(txWait),
    });

    const askGithub = Effect.map(dependencies.github, (answer) => {
      if ("status" in answer) {
        github = answer;
        draw();
        askGithubLogin();
      } else if (github === undefined) answers.unanswered();
    });

    followed({
      rows: () => connections.rows(),
      synced: () => connections.synced(),
      txWait: () => txWait,
      github: askGithub,
    });

    const askAgain = Effect.sync(() => {
      labelAsked.clear();

      if (!taken) return;

      if (pendingDrawn.size > 0) Queue.offerUnsafe(settleAsked, undefined);
      askLabels();
    });

    yield* Effect.forkScoped(
      Stream.make(undefined).pipe(
        Stream.concat(yield* dependencies.focus.heard),
        Stream.runForEach(() => Effect.andThen(askAgain, askGithub)),
      ),
    );
    yield* Effect.forkScoped(
      Stream.fromQueue(settleAsked).pipe(
        Stream.runForEach(() =>
          Effect.andThen(
            dependencies.settle(workspaceId),
            Effect.suspend(() => (githubUnnamed() ? askGithub : Effect.void)),
          ),
        ),
      ),
    );
    let gone = false;

    const sealed = (poll: boolean, after?: string) =>
      dependencies.gate()
        ? Effect.map(dependencies.seal(workspaceId, poll, after), (answer) => {
            if ("failure" in answer) {
              gone ||= answer.failure === LIVE_SIGNED_OUT.failure;

              const { failure, cause } = answer;

              return cause === undefined ? { failure, gone } : { failure, cause, gone };
            }

            const next = { offered: answer.offered, multiple: answer.multiple };

            if (!sameBeside(beside, next)) {
              beside = next;
              draw();
            }

            return answer;
          })
        : Effect.sync(() => {
            gone = true;

            return { ...LIVE_SIGNED_OUT, gone };
          });

    const take = (parts: typeof LiveRowsSchema.Type) =>
      Effect.andThen(
        connections.answer(integrationLiveRowsOf(parts.connections)),
        Effect.sync(() => {
          taken = true;
          draw();
        }),
      );

    yield* restarting(
      Effect.gen(function* () {
        const first = yield* firstRead(sealed(false));

        if ("failure" in first) {
          answers.unanswered("cause" in first ? first.cause : undefined);

          return !gone;
        }

        yield* followTakingRows(
          {
            poll: (after) => sealed(true, after),
            onTxWait: (wait) => {
              txWait = wait;
            },
          },
          first,
          LiveRowsSchema,
          take,
        ).pipe(Effect.catch(() => Effect.void));

        return !gone;
      }),
    );
  });
}

export function heldIntegrations(
  dependencies: IntegrationsFollowDependencies,
): Effect.Effect<HeldIntegrations, never, Scope.Scope> {
  return Effect.gen(function* () {
    const follows = new Map<string, Followed>();

    const slice = yield* heldSlice<typeof LIVE_READ.INTEGRATIONS, string>({
      slice: LIVE_READ.INTEGRATIONS,
      empty: NO_KEYS_HELD,
      path: (workspaceId) => [workspaceId],
      gate: dependencies.gate,
      follow: (workspaceId, answers) =>
        Effect.scoped(
          Effect.gen(function* () {
            let standing: Followed | undefined;
            yield* Effect.addFinalizer(() =>
              Effect.sync(() => {
                if (follows.get(workspaceId) === standing) follows.delete(workspaceId);
              }),
            );
            yield* followIntegrations(dependencies, workspaceId, answers, (follow) => {
              standing = follow;
              follows.set(workspaceId, follow);
            });
          }),
        ),
      tell: dependencies.tell,
      kept: keptIntegrations(dependencies.held),
    });

    return {
      ...slice,
      githubMoved: Effect.suspend(() =>
        Effect.forEach([...follows.values()], (follow) => follow.github, {
          concurrency: "unbounded",
          discard: true,
        }),
      ),
      confirmed: (workspaceId, connection, txid, moves) =>
        Effect.suspend(() => {
          const follow = follows.get(workspaceId);

          if (follow === undefined || txid === undefined) return Effect.void;
          const row = follow.rows().find((each) => each.connection === connection);

          return moves(row) ? confirmWrite(follow.txWait(), txid) : Effect.void;
        }),
      synced: (workspaceId, connection) =>
        follows
          .get(workspaceId)
          ?.synced()
          .find((each) => each.connection === connection),
    };
  });
}

export interface IntegrationRename extends IntegrationRenameParams {
  readonly id: string | undefined;
}

export function integrationRename(
  send: (rename: IntegrationRename) => Effect.Effect<IntegrationAccountView>,
  carries: (rename: IntegrationRename, label: string | undefined) => boolean,
): WriteDeclaration<
  IntegrationLiveRow,
  FieldChange<IntegrationLiveRow>,
  IntegrationRename,
  IntegrationAccountView
> {
  return {
    kind: INTEGRATION,
    keys: (rename) => (rename.id === undefined ? [] : [rename.id]),
    change: (rename) => () => ({ label: rename.label }),
    send: (rename) =>
      Effect.map(send(rename), (answer) => {
        if ("failure" in answer) return { refused: answer };
        const kept = answer.account?.label;

        return {
          answer,
          txid: carries(rename, kept) ? undefined : answer.txid,
          ...(kept === undefined ? undefined : { standsAs: () => ({ label: kept }) }),
        };
      }),
  };
}
