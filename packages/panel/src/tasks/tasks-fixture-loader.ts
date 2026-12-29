import { ACT_KIND } from "@repo/host/acts";
import type { PortActCall, PortActKind, PortActPayload } from "@repo/host/contract";
import type { AgentChoices, StagedThreadMark } from "@repo/host/fixture-inbox";
import { applyFixtureStage, fixtureStageTasksView } from "@repo/host/fixture-stage";
import type { QueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { useEffect, useState } from "react";
import { fixtureMoved } from "./fixture-moves.js";

type TasksModule = typeof import("./tasks-fixture.js");

type InboxModule = typeof import("@repo/host/fixture-inbox");

type DeviceTurnsModule = typeof import("@repo/host/fixture-device-turns");

type LivedInModule = typeof import("./lived-in-fixture.js");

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

const NO_LANDINGS: ReadonlySet<never> = new Set();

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

type StagedList = NonNullable<ReturnType<TasksFixture["fixtureTasksView"]>>;

let landed: TasksFixture | undefined;
let loading: Promise<void> | undefined;

let documentClient: QueryClient | undefined;

function laidOver(
  tasks: TasksModule,
  inbox: InboxModule,
  livedIn: LivedInModule,
  device: DeviceTurnsModule,
): TasksFixture {
  const laid = new WeakMap<StagedList, { readonly profile: string; readonly view: StagedList }>();

  const chosen = new WeakMap<
    StagedList,
    { readonly choices: AgentChoices; readonly view: StagedList }
  >();

  const chosenView = (view: StagedList): StagedList => {
    const kept = chosen.get(view);

    if (kept?.choices === agentChoices) return kept.view;
    const next = inbox.chosenTasksView(view, agentChoices);
    chosen.set(view, { choices: agentChoices, view: next });

    return next;
  };

  const unstagedTasksView: TasksFixture["fixtureTasksView"] = (run) => {
    const view = tasks.fixtureTasksView(run);

    if (view === undefined) return undefined;
    const kept = laid.get(view);

    if (kept?.profile === run.profile) {
      return chosenView(livedIn.livedInTasksView(run.profile, kept.view));
    }

    const staged = inbox.inboxTasksView(run.profile, view);
    laid.set(view, { profile: run.profile, view: staged });

    return chosenView(livedIn.livedInTasksView(run.profile, staged));
  };

  const fixtureTasksView: TasksFixture["fixtureTasksView"] = (run) => {
    const view = unstagedTasksView(run);

    return view === undefined ? undefined : fixtureStageTasksView(run, view);
  };

  return {
    fixtureSidePanel: tasks.fixtureSidePanel,
    fixtureColumnTab: tasks.fixtureColumnTab,
    fixturePlace: tasks.fixturePlace,
    fixtureOpensTasks: (run) =>
      tasks.fixtureOpensTasks(run) || (run.fixtureMode && livedIn.drawsCast(run.profile)),
    fixtureTasksView,
    fixtureActAnswer: (run, kind, payload) => {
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
          kind === ACT_KIND.AGENTS_INBOX_CLOSE ||
          kind === ACT_KIND.AGENTS_INBOX_ANSWER ||
          kind === ACT_KIND.AGENTS_INBOX_TAKE_BACK ||
          kind === ACT_KIND.LATER_PUT ||
          kind === ACT_KIND.LATER_CHANGE ||
          kind === ACT_KIND.LATER_REMOVE ||
          kind === ACT_KIND.CUSTOM_MCP_SERVERS_ADD ||
          kind === ACT_KIND.CUSTOM_MCP_SERVERS_UPDATE ||
          kind === ACT_KIND.CUSTOM_MCP_SERVERS_REMOVE ||
          kind === ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN ||
          kind === ACT_KIND.TASKS_COMMENT_START ||
          kind === ACT_KIND.TASKS_COMMENT_ACT)
      ) {
        fixtureMoved();
      }

      return staged ?? tasks.fixtureActAnswer(run, kind, payload);
    },
    fixtureAppState: (state) =>
      device.deviceTurnsAppState(
        applyFixtureStage(
          inbox.threadMarksAppState(
            inbox.inboxReadMarksAppState(
              livedIn.livedInAppState(
                inbox.managerChatThreadsAppState(
                  inbox.inboxAppState(tasks.fixtureAppState(state), tasks.FIXTURE_WORKSPACE_IDS),
                  NO_LANDINGS,
                ),
              ),
              readMarks,
            ),
            threadMarks,
          ),
        ),
      ),
    fixtureReader: (run) => livedIn.livedInReader(run.profile) ?? inbox.inboxReader(run.profile),
  };
}

export function loadTasksFixture(): Promise<void> {
  loading ??= Promise.all([
    import("./tasks-fixture.js"),
    import("@repo/host/fixture-inbox"),
    import("./lived-in-fixture.js"),
    import("@repo/host/fixture-device-turns"),
  ]).then(
    ([tasks, inbox, livedIn, device]) => {
      landed = laidOver(tasks, inbox, livedIn, device);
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
