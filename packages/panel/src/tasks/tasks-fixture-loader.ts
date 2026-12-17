import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import type { PortActKind, PortActPayload } from "@repo/host/contract";
import type {
  PostedComments,
  PullRequestMoves,
  ThreadResolves,
  TopLanding,
} from "@repo/host/fixture-inbox";
import { applyFixtureStage } from "@repo/host/fixture-stage";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fixtureMoved } from "./fixture-moves.js";

type TasksModule = typeof import("./tasks-fixture.js");

type InboxModule = typeof import("@repo/host/fixture-inbox");

type TasksFixture = {
  readonly fixtureReader: (run: { readonly profile: string }) => string | undefined;
} & Pick<
  TasksModule,
  | "fixtureTasksView"
  | "fixtureSidePanel"
  | "fixtureColumnTab"
  | "fixtureActAnswer"
  | "fixtureAppState"
  | "fixturePlace"
  | "fixtureOpensTasks"
>;

const readMarks = new Map<string, boolean>();

const NO_LANDINGS: ReadonlySet<TopLanding> = new Set();

interface PullRequestWork {
  readonly moves: PullRequestMoves;
  readonly resolves: ThreadResolves;
  readonly comments: PostedComments;
}

let pullRequestWork: PullRequestWork = {
  moves: new Map(),
  resolves: new Map(),
  comments: new Map(),
};

function keepPullRequestWork(
  inbox: InboxModule,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): void {
  if (kind !== ACT_KIND.PULL_REQUESTS_ACTION) return;
  // SAFETY: the act port pairs each kind with its own payload, and the kind is the pull request action's.
  const { number, request } = payload as PortActPayload<typeof ACT_KIND.PULL_REQUESTS_ACTION>;
  const moved = inbox.pullRequestMovedBy(pullRequestWork.moves.get(number), request);
  const resolve = inbox.threadResolveOf(request);
  const posted = inbox.postedCommentOf(request, Date.now());
  const { moves, resolves, comments } = pullRequestWork;

  pullRequestWork = {
    moves: moved === undefined ? moves : new Map(moves).set(number, moved),
    resolves:
      resolve === undefined ? resolves : new Map(resolves).set(resolve.threadId, resolve.resolved),
    comments:
      posted === undefined
        ? comments
        : new Map(comments).set(number, [...(comments.get(number) ?? []), posted]),
  };
  fixtureMoved();
}

function keepReadMarks(kind: PortActKind, payload: PortActPayload<PortActKind>): boolean {
  if (kind === ACT_KIND.AGENTS_INBOX_READ_STATE) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is the read mark's.
    const { itemId, unread } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_READ_STATE>;
    readMarks.set(itemId, unread);

    return true;
  }

  if (kind !== ACT_KIND.AGENTS_INBOX_READ_ALL) return false;
  // SAFETY: as above, the kind is the mark of every item.
  const { itemIds } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_READ_ALL>;

  for (const itemId of itemIds) readMarks.set(itemId, false);

  return true;
}

type StagedList = NonNullable<ReturnType<TasksFixture["fixtureTasksView"]>>;

let landed: TasksFixture | undefined;
let loading: Promise<void> | undefined;

let documentClient: QueryClient | undefined;

function laidOver(tasks: TasksModule, inbox: InboxModule): TasksFixture {
  const laid = new WeakMap<
    StagedList,
    {
      readonly profile: string;
      readonly moves: PullRequestMoves;
      readonly view: StagedList;
    }
  >();

  const fixtureTasksView: TasksFixture["fixtureTasksView"] = (run) => {
    const view = tasks.fixtureTasksView(run);

    if (view === undefined) return undefined;
    const { moves } = pullRequestWork;
    const kept = laid.get(view);

    if (kept?.profile === run.profile && kept.moves === moves) return kept.view;
    const staged = inbox.inboxTasksView(run.profile, view);

    const laidView =
      run.profile === RUN_PROFILE.DEMO ? inbox.pullRequestMovesTasksView(staged, moves) : staged;

    laid.set(view, { profile: run.profile, moves, view: laidView });

    return laidView;
  };

  return {
    fixtureSidePanel: tasks.fixtureSidePanel,
    fixtureColumnTab: tasks.fixtureColumnTab,
    fixturePlace: tasks.fixturePlace,
    fixtureOpensTasks: tasks.fixtureOpensTasks,
    fixtureTasksView,
    fixtureActAnswer: (run, kind, payload) => {
      if (run.profile === RUN_PROFILE.DEMO && inbox.demoRefuses(kind, payload)) return undefined;

      const staged = inbox.inboxActAnswer(run.profile, kind, payload);

      if (staged !== undefined && keepReadMarks(kind, payload)) fixtureMoved();

      if (
        staged !== undefined &&
        (kind === ACT_KIND.AGENTS_CHAT_REACT ||
          kind === ACT_KIND.AGENTS_CHAT_PIN ||
          kind === ACT_KIND.AGENTS_CHAT_EDIT ||
          kind === ACT_KIND.AGENTS_INBOX_OLDER_PAGE ||
          kind === ACT_KIND.AGENTS_INBOX_SEARCH ||
          kind === ACT_KIND.AGENTS_INBOX_RANK_NOW ||
          kind === ACT_KIND.LATER_PUT ||
          kind === ACT_KIND.LATER_CHANGE ||
          kind === ACT_KIND.LATER_REMOVE ||
          kind === ACT_KIND.TASKS_COMMENT_START ||
          kind === ACT_KIND.TASKS_COMMENT_ACT)
      ) {
        fixtureMoved();
      }

      if (staged !== undefined && run.profile === RUN_PROFILE.DEMO) {
        keepPullRequestWork(inbox, kind, payload);
      }

      if (
        staged !== undefined &&
        kind === ACT_KIND.AGENTS_CHAT_SEND &&
        run.profile === RUN_PROFILE.DEMO
      ) {
        // SAFETY: the kind is the chat send's, so its payload is the send's.
        const { clientKey } = payload as PortActPayload<typeof ACT_KIND.AGENTS_CHAT_SEND>;

        fixtureMoved();
        setTimeout(() => {
          inbox.demoReplyLands(clientKey);
          fixtureMoved();
        }, inbox.DEMO_REPLY_AFTER_MS);
      }

      return staged ?? tasks.fixtureActAnswer(run, kind, payload);
    },
    fixtureAppState: (state) => {
      const staged = applyFixtureStage(
        inbox.inboxReadMarksAppState(
          inbox.inboxAppState(tasks.fixtureAppState(state), tasks.FIXTURE_WORKSPACE_IDS),
          readMarks,
        ),
      );

      return staged.run.profile === RUN_PROFILE.DEMO
        ? inbox.managerChatThreadsAppState(
            inbox.pullRequestPartsAppState(
              staged,
              pullRequestWork.moves,
              pullRequestWork.resolves,
              pullRequestWork.comments,
            ),
            NO_LANDINGS,
          )
        : staged;
    },
    fixtureReader: (run) => inbox.inboxReader(run.profile),
  };
}

export function loadTasksFixture(): Promise<void> {
  loading ??= Promise.all([import("./tasks-fixture.js"), import("@repo/host/fixture-inbox")]).then(
    ([tasks, inbox]) => {
      landed = laidOver(tasks, inbox);
    },
    () => undefined,
  );

  return loading;
}

export function handFixtureClient(client: QueryClient): () => void {
  documentClient = client;

  return () => {
    if (documentClient === client) documentClient = undefined;
  };
}

export function fixtureClient(): QueryClient | undefined {
  return documentClient;
}

export function loadedTasksFixture(): TasksFixture | undefined {
  return landed;
}

export function useTasksFixtureLanded(fixtureMode: boolean): boolean {
  const [settled, setSettled] = useState(landed !== undefined);
  useEffect(() => {
    if (!fixtureMode) return;
    let live = true;
    loadTasksFixture().then(() => {
      if (live) setSettled(true);
    });

    return () => {
      live = false;
    };
  }, [fixtureMode]);

  return !fixtureMode || settled;
}
