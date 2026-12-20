import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { RUN_PROFILE } from "@repo/host/app-state";
import type { PortActCall, PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import type {
  AgentChoices,
  PostedComments,
  PullRequestMoves,
  StagedThreadMark,
  ThreadResolves,
  TopLanding,
} from "@repo/host/fixture-inbox";
import { applyFixtureStage } from "@repo/host/fixture-stage";
import type { QueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useEffect, useState } from "react";
import { QUERY_ROOT } from "../query-keys.js";
import {
  chosenDemoAppState,
  chosenDemoTasks,
  type DemoChoices,
  demoChoiceOf,
  NO_DEMO_CHOICES,
} from "./demo-choices.js";
import { fixtureMoved } from "./fixture-moves.js";

type TasksModule = typeof import("./tasks-fixture.js");

type InboxModule = typeof import("@repo/host/fixture-inbox");

type LivedInModule = typeof import("./lived-in-fixture.js");

type DemoScreensModule = typeof import("./demo-screens-fixture.js");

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

const threadMarks = new Map<string, Map<string, StagedThreadMark>>();

let agentChoices: AgentChoices = new Map();

function keepAgentChoice(
  inbox: InboxModule,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): boolean {
  // SAFETY: the act port pairs each kind with its own payload, so the pair is one act call.
  const changed = inbox.agentChangeOf({ kind, payload } as PortActCall);

  if (changed === undefined) return false;
  const change = { ...agentChoices.get(changed.agentId), ...changed.change };
  agentChoices = new Map(agentChoices).set(changed.agentId, change);

  return true;
}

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

  if (kind === ACT_KIND.AGENTS_MARK_READ) {
    // SAFETY: as above, the kind is an agent's or thread's read mark.
    const press = payload as PortActPayload<typeof ACT_KIND.AGENTS_MARK_READ>;

    if (press.thread === undefined) return false;
    const byRoot = threadMarks.get(press.agentId) ?? new Map<string, StagedThreadMark>();
    byRoot.set(press.thread, { press, at: Date.now() });
    threadMarks.set(press.agentId, byRoot);

    return true;
  }

  if (kind !== ACT_KIND.AGENTS_INBOX_READ_ALL) return false;
  // SAFETY: as above, the kind is the mark of every item.
  const { itemIds } = payload as PortActPayload<typeof ACT_KIND.AGENTS_INBOX_READ_ALL>;

  for (const itemId of itemIds) readMarks.set(itemId, false);

  return true;
}

let demoOpened: string | undefined;

let demoChoices: DemoChoices = NO_DEMO_CHOICES;

function demoChoiceAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  const settings = documentClient?.getQueryData<AppStateSnapshot>([QUERY_ROOT.APP_STATE])?.settings;
  const chosen = demoChoiceOf(kind, payload, demoChoices, settings);

  if (chosen === undefined) return undefined;
  demoChoices = chosen.choices;
  fixtureMoved();

  return { answer: chosen.answer };
}

function demoSelectAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (kind === ACT_KIND.TASKS_SELECT) {
    // SAFETY: a select carries the task it names (`TASKS_SELECT`'s input).
    demoOpened = (payload as PortActPayload<typeof ACT_KIND.TASKS_SELECT>).taskId;
    fixtureMoved();

    return { answer: true };
  }

  if (kind !== ACT_KIND.TASKS_CLOSE) return undefined;
  demoOpened = undefined;
  fixtureMoved();

  return { answer: undefined };
}

function demoOpenedView(view: StagedList): StagedList {
  const { activeTaskId: _open, ...rest } = view;

  return demoOpened === undefined ? rest : { ...rest, activeTaskId: demoOpened };
}

const RUN_TICK_MS = 250;

let ticking: ReturnType<typeof setInterval> | undefined;

let changesRule: unknown;

function tickWhileRunMoves(inbox: InboxModule): void {
  if (ticking !== undefined || !inbox.demoRunTicking(Date.now())) return;

  ticking = setInterval(() => {
    fixtureMoved();
    const { rule } = inbox.demoRunStanding(Date.now());

    if (rule !== changesRule) {
      changesRule = rule;
      void documentClient?.invalidateQueries({ queryKey: [QUERY_ROOT.PULL_REQUEST_CHANGES] });
    }

    if (inbox.demoRunTicking(Date.now())) return;
    clearInterval(ticking);
    ticking = undefined;
  }, RUN_TICK_MS);
}

type StagedList = NonNullable<ReturnType<TasksFixture["fixtureTasksView"]>>;

let landed: TasksFixture | undefined;
let loading: Promise<void> | undefined;

let documentClient: QueryClient | undefined;

function laidOver(
  tasks: TasksModule,
  inbox: InboxModule,
  livedIn: LivedInModule,
  demoScreens: DemoScreensModule,
): TasksFixture {
  const laid = new WeakMap<
    StagedList,
    {
      readonly profile: string;
      readonly moves: PullRequestMoves;
      readonly moment: unknown;
      readonly opened: string | undefined;
      readonly view: StagedList;
    }
  >();

  const chosen = new WeakMap<
    StagedList,
    {
      readonly choices: AgentChoices;
      readonly demo: DemoChoices | undefined;
      readonly view: StagedList;
    }
  >();

  const chosenView = (view: StagedList, demo: DemoChoices | undefined): StagedList => {
    const kept = chosen.get(view);

    if (kept?.choices === agentChoices && kept.demo === demo) return kept.view;
    const agents = inbox.chosenTasksView(view, agentChoices);
    const next = demo === undefined ? agents : chosenDemoTasks(agents, demo);
    chosen.set(view, { choices: agentChoices, demo, view: next });

    return next;
  };

  const fixtureTasksView: TasksFixture["fixtureTasksView"] = (run) => {
    const view = tasks.fixtureTasksView(run);

    if (view === undefined) return undefined;
    const { moves } = pullRequestWork;
    const now = Date.now();
    const moment = run.profile === RUN_PROFILE.DEMO ? inbox.demoRunMoment(now) : undefined;
    const kept = laid.get(view);

    const opened = run.profile === RUN_PROFILE.DEMO ? demoOpened : undefined;
    const demo = run.profile === RUN_PROFILE.DEMO ? demoChoices : undefined;

    if (
      kept?.profile === run.profile &&
      kept.moves === moves &&
      kept.moment === moment &&
      kept.opened === opened
    ) {
      return chosenView(livedIn.livedInTasksView(run.profile, kept.view), demo);
    }

    const staged = inbox.inboxTasksView(run.profile, view);

    const laidView =
      run.profile === RUN_PROFILE.DEMO
        ? demoOpenedView(
            inbox.demoRunTasksView(inbox.pullRequestMovesTasksView(staged, moves), now),
          )
        : staged;

    laid.set(view, { profile: run.profile, moves, moment, opened, view: laidView });

    return chosenView(livedIn.livedInTasksView(run.profile, laidView), demo);
  };

  const fixture: TasksFixture = {
    fixtureSidePanel: tasks.fixtureSidePanel,
    fixtureColumnTab: tasks.fixtureColumnTab,
    fixturePlace: tasks.fixturePlace,
    fixtureOpensTasks: (run) =>
      (run.fixtureMode && run.profile === RUN_PROFILE.DEMO) ||
      tasks.fixtureOpensTasks(run) ||
      (run.fixtureMode && livedIn.isLivedIn(run.profile)),
    fixtureTasksView,
    fixtureActAnswer: (run, kind, payload) => {
      const selected =
        run.profile === RUN_PROFILE.DEMO
          ? (demoSelectAnswer(kind, payload) ?? demoChoiceAnswer(kind, payload))
          : undefined;

      if (selected !== undefined) return selected;

      if (run.profile === RUN_PROFILE.DEMO && inbox.demoRefuses(kind, payload)) return undefined;

      const staged =
        livedIn.livedInActAnswer(run.profile, kind, payload) ??
        inbox.inboxActAnswer(run.profile, kind, payload);

      if (staged !== undefined && keepReadMarks(kind, payload)) fixtureMoved();

      const accepted =
        staged !== undefined && !(Predicate.isObject(staged.answer) && "failure" in staged.answer);

      if (accepted && keepAgentChoice(inbox, kind, payload)) fixtureMoved();

      if (
        staged !== undefined &&
        (kind === ACT_KIND.AGENTS_CHAT_REACT ||
          kind === ACT_KIND.AGENTS_CHAT_PIN ||
          kind === ACT_KIND.AGENTS_CHAT_EDIT ||
          kind === ACT_KIND.AGENTS_INBOX_OLDER_PAGE ||
          kind === ACT_KIND.AGENTS_INBOX_SEARCH ||
          kind === ACT_KIND.AGENTS_INBOX_RANK_NOW ||
          kind === ACT_KIND.AGENTS_INBOX_CLOSE ||
          kind === ACT_KIND.AGENTS_INBOX_ANSWER ||
          kind === ACT_KIND.AGENTS_INBOX_TAKE_BACK ||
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

      if (staged !== undefined && run.profile === RUN_PROFILE.DEMO) tickWhileRunMoves(inbox);

      if (
        staged !== undefined &&
        (kind === ACT_KIND.AGENTS_STOP || kind === ACT_KIND.AGENTS_MESSAGE) &&
        run.profile === RUN_PROFILE.DEMO
      ) {
        fixtureMoved();
      }

      if (
        staged !== undefined &&
        kind === ACT_KIND.AGENTS_MESSAGE &&
        run.profile === RUN_PROFILE.DEMO
      ) {
        // SAFETY: the kind is the message's, so its payload is the message's.
        const { clientKey } = payload as PortActPayload<typeof ACT_KIND.AGENTS_MESSAGE>;

        setTimeout(() => {
          inbox.demoWorkerReplyLands(clientKey);
          fixtureMoved();
        }, inbox.DEMO_REPLY_AFTER_MS);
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

      return (
        staged ??
        demoScreens.demoScreensActAnswer(run.profile, kind, payload) ??
        tasks.fixtureActAnswer(run, kind, payload)
      );
    },
    fixtureAppState: (state) => {
      const staged = applyFixtureStage(
        inbox.threadMarksAppState(
          inbox.inboxReadMarksAppState(
            livedIn.livedInAppState(
              inbox.inboxAppState(tasks.fixtureAppState(state), tasks.FIXTURE_WORKSPACE_IDS),
            ),
            readMarks,
          ),
          threadMarks,
        ),
      );

      return staged.run.profile === RUN_PROFILE.DEMO
        ? chosenDemoAppState(
            demoScreens.demoScreensAppState(
              inbox.managerChatThreadsAppState(
                inbox.pullRequestPartsAppState(
                  staged,
                  pullRequestWork.moves,
                  pullRequestWork.resolves,
                  pullRequestWork.comments,
                  inbox.demoRunStanding(Date.now()),
                ),
                NO_LANDINGS,
              ),
            ),
            demoChoices,
          )
        : staged;
    },
    fixtureReader: (run) => inbox.inboxReader(run.profile),
  };

  return {
    ...fixture,
    fixtureTasksView: (run) => {
      const view = fixture.fixtureTasksView(run);

      if (run.profile !== RUN_PROFILE.DEMO || view === undefined) return view;

      return inbox.demoPersona(inbox.demoWorkersTasksView(view));
    },
    fixtureActAnswer: (run, kind, payload) =>
      run.profile === RUN_PROFILE.DEMO
        ? inbox.demoPersona(fixture.fixtureActAnswer(run, kind, inbox.demoPersonaBack(payload)))
        : fixture.fixtureActAnswer(run, kind, payload),
    fixtureAppState: (state) => {
      const staged = fixture.fixtureAppState(state);

      return staged.run.profile === RUN_PROFILE.DEMO ? inbox.demoPersona(staged) : staged;
    },
  };
}

export function loadTasksFixture(): Promise<void> {
  loading ??= Promise.all([
    import("./tasks-fixture.js"),
    import("@repo/host/fixture-inbox"),
    import("./lived-in-fixture.js"),
    import("./demo-screens-fixture.js"),
  ]).then(
    ([tasks, inbox, livedIn, demoScreens]) => {
      landed = laidOver(tasks, inbox, livedIn, demoScreens);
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
