import { ACT_KIND } from "@repo/host/acts";
import type { PortActKind, PortActPayload } from "@repo/host/contract";
import { applyFixtureStage } from "@repo/host/fixture-stage";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { fixtureMoved } from "./fixture-moves.js";

type TasksModule = typeof import("./tasks-fixture.js");

type InboxModule = typeof import("@repo/host/fixture-inbox");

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

const readMarks = new Map<string, boolean>();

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

function laidOver(tasks: TasksModule, inbox: InboxModule, livedIn: LivedInModule): TasksFixture {
  const laid = new WeakMap<StagedList, { readonly profile: string; readonly view: StagedList }>();

  const fixtureTasksView: TasksFixture["fixtureTasksView"] = (run) => {
    const view = tasks.fixtureTasksView(run);

    if (view === undefined) return undefined;
    const kept = laid.get(view);

    const inboxView =
      kept?.profile === run.profile ? kept.view : inbox.inboxTasksView(run.profile, view);

    if (kept?.profile !== run.profile) laid.set(view, { profile: run.profile, view: inboxView });

    return livedIn.livedInTasksView(run.profile, inboxView);
  };

  return {
    fixtureSidePanel: tasks.fixtureSidePanel,
    fixtureColumnTab: tasks.fixtureColumnTab,
    fixturePlace: tasks.fixturePlace,
    fixtureOpensTasks: (run) =>
      tasks.fixtureOpensTasks(run) || (run.fixtureMode && livedIn.isLivedIn(run.profile)),
    fixtureTasksView,
    fixtureActAnswer: (run, kind, payload) => {
      const staged =
        livedIn.livedInActAnswer(run.profile, kind, payload) ??
        inbox.inboxActAnswer(run.profile, kind, payload);

      if (staged !== undefined && keepReadMarks(kind, payload)) fixtureMoved();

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

      return staged ?? tasks.fixtureActAnswer(run, kind, payload);
    },
    fixtureAppState: (state) =>
      applyFixtureStage(
        inbox.inboxReadMarksAppState(
          livedIn.livedInAppState(
            inbox.inboxAppState(tasks.fixtureAppState(state), tasks.FIXTURE_WORKSPACE_IDS),
          ),
          readMarks,
        ),
      ),
    fixtureReader: (run) => inbox.inboxReader(run.profile),
  };
}

export function loadTasksFixture(): Promise<void> {
  loading ??= Promise.all([
    import("./tasks-fixture.js"),
    import("@repo/host/fixture-inbox"),
    import("./lived-in-fixture.js"),
  ]).then(
    ([tasks, inbox, livedIn]) => {
      landed = laidOver(tasks, inbox, livedIn);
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
