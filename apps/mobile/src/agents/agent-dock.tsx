import type { ComputerApp } from "@repo/features/agent-parts";
import type { AgentPullRequest } from "@repo/features/agent-wire";
import type { AppsInUse } from "@repo/features/apps-in-use";
import type { AgentThreadsLine } from "@repo/features/inbox-list-model";
import {
  archivedChip,
  type DockChip,
  DockChips,
  GLYPH,
  HeldCallBanner,
  pullRequestChipLook,
  QueuedLines,
  type TitleMark,
  usePicturesView,
} from "@repo/ui-native";
import { type ReactNode, useState } from "react";
import type { AgentApprovals } from "./use-agent-approvals.js";
import type { AgentComposer } from "./use-agent-composer.js";

const DOCK_WORDS = {
  approvals: (count: number) => (count === 1 ? "Approval" : "Approvals"),
  queued: (count: number) => `${count} queued`,
  PAUSED: "Queue paused",
  INBOX: "Inbox",
  APPROVAL_SHOW_HINT: "Shows the call waiting",
  APPROVAL_OPEN_HINT: "Shows or hides the call waiting in the box",
  DENIES: "Sending a message denies it",
  INBOX_HINT: "Opens its threads in the Inbox",
  PULL_REQUEST_HINT: "Opens the pull request",
  QUEUE_HINT: "Shows or hides the queued messages",
  APP_HINT: "Opens its newest window",
  ON_MACHINE: " on ",
} as const;

export interface AgentThreadsDock {
  readonly line: AgentThreadsLine;
  readonly onOpenInbox: () => void;
}

export interface AppsDock {
  readonly inUse: AppsInUse;
  readonly source: (pictureId: string) => string | null | undefined;
  readonly mark?: TitleMark | undefined;
}

export function appsDockMediaIds(inUse: AppsInUse | undefined): readonly string[] {
  return (inUse?.apps ?? []).flatMap((app) => [
    ...(app.icon === undefined ? [] : [app.icon]),
    ...(app.window === undefined ? [] : [app.window.id]),
  ]);
}

function appWords(app: ComputerApp, apps: readonly ComputerApp[]): string {
  const folded = app.name.toLowerCase();

  const twinned = apps.some(
    (other) =>
      other !== app && other.name.toLowerCase() === folded && other.machine?.id !== app.machine?.id,
  );

  return twinned && app.machine !== undefined
    ? `${app.name}${DOCK_WORDS.ON_MACHINE}${app.machine.name}`
    : app.name;
}

export interface AgentDockReading {
  readonly composer: AgentComposer;
  readonly approvals: Pick<AgentApprovals, "waiting" | "banner">;
  readonly denies: boolean;
  readonly onShowWaiting: (() => void) | undefined;
  readonly threads: AgentThreadsDock | undefined;
  readonly pullRequest: AgentPullRequest | undefined;
  readonly onOpenPullRequest: (url: string) => void;
  readonly apps: AppsDock | undefined;
  readonly onUnarchive: (() => void) | undefined;
}

type PicturesView = ReturnType<typeof usePicturesView>;

function appChips(apps: AppsDock | undefined, view: PicturesView): readonly DockChip[] {
  if (apps === undefined) return [];
  const { inUse, source } = apps;

  const windows = inUse.apps.flatMap((app) => {
    const drawn = app.window === undefined ? undefined : source(app.window.id);

    return drawn == null
      ? []
      : [
          {
            app: app.id,
            source: drawn,
            title: appWords(app, inUse.apps),
            subtitle: undefined,
            caption: undefined,
            mark: apps.mark,
          },
        ];
  });

  return inUse.apps.map((app, at) => {
    const index = windows.findIndex((each) => each.app === app.id);

    return {
      id: app.id,
      glyph: GLYPH.COMPUTER_USE,
      icon: app.icon === undefined ? undefined : (source(app.icon) ?? undefined),
      words: appWords(app, inUse.apps),
      active: inUse.using && at === 0,
      hint: DOCK_WORDS.APP_HINT,
      onPress: () => (index < 0 ? undefined : view?.(windows, index)),
    };
  });
}

function approvalChip(
  { approvals, denies, onShowWaiting }: AgentDockReading,
  shown: boolean,
  toggle: () => void,
): readonly DockChip[] {
  const { waiting, banner } = approvals;

  if (waiting === undefined) return [];

  const opensInPlace = banner !== undefined;
  const hint = opensInPlace ? DOCK_WORDS.APPROVAL_OPEN_HINT : DOCK_WORDS.APPROVAL_SHOW_HINT;

  return [
    {
      id: "approval",
      glyph: GLYPH.ASK_FIRST,
      words: DOCK_WORDS.approvals(waiting.count),
      waiting: waiting.count,
      hint: denies ? `${hint}. ${DOCK_WORDS.DENIES}` : hint,
      open: opensInPlace ? shown : undefined,
      onPress: () => (opensInPlace ? toggle() : onShowWaiting?.()),
    },
  ];
}

function placeChips({ threads, pullRequest, onOpenPullRequest }: AgentDockReading): DockChip[] {
  const chips: DockChip[] = [];

  if (threads !== undefined) {
    const { line } = threads;

    chips.push({
      id: "inbox",
      glyph: GLYPH.INBOX,
      words: line.waiting > 0 ? DOCK_WORDS.INBOX : line.words,
      waiting: line.waiting,
      hint: DOCK_WORDS.INBOX_HINT,
      onPress: threads.onOpenInbox,
    });
  }

  if (pullRequest !== undefined) {
    chips.push({
      id: "pull-request",
      ...pullRequestChipLook(pullRequest),
      hint: DOCK_WORDS.PULL_REQUEST_HINT,
      onPress: () => onOpenPullRequest(pullRequest.url),
    });
  }

  return chips;
}

function queueChip(
  { composer }: AgentDockReading,
  open: boolean,
  toggle: () => void,
): readonly DockChip[] {
  const count = composer.queued.length;

  if (count === 0 && composer.paused === undefined) return [];

  return [
    {
      id: "queue",
      glyph: GLYPH.QUEUED,
      words: count === 0 ? DOCK_WORDS.PAUSED : DOCK_WORDS.queued(count),
      hint: DOCK_WORDS.QUEUE_HINT,
      open,
      onPress: toggle,
    },
  ];
}

export interface AgentDock {
  readonly above: ReactNode;
  readonly held: ReactNode;
}

export function useAgentDock(reading: AgentDockReading): AgentDock {
  const [queueOpened, setQueueOpened] = useState(false);
  const [heldFolded, setHeldFolded] = useState(false);
  const { composer, approvals } = reading;
  const editing = composer.queued.some((line) => line.editing === true);
  const queues = composer.queued.length > 0 || composer.paused !== undefined;
  const queueOpen = (queueOpened && queues) || editing;

  if (heldFolded && approvals.banner === undefined) setHeldFolded(false);

  const heldShown = approvals.banner !== undefined && !heldFolded;
  const view = usePicturesView();

  const chips = [
    ...(reading.onUnarchive === undefined ? [] : [archivedChip(reading.onUnarchive)]),
    ...approvalChip(reading, heldShown, () => setHeldFolded((was) => !was)),
    ...appChips(reading.apps, view),
    ...placeChips(reading),
    ...queueChip(reading, queueOpen, () => setQueueOpened((was) => !was)),
  ];

  const opened = queueOpen ? (
    <QueuedLines
      lines={composer.queued}
      paused={composer.paused}
      onSteer={composer.steer}
      onDelete={composer.remove}
      onMove={composer.move}
      onResume={composer.resume}
      onEdit={composer.edit}
      onCancelEdit={composer.cancelEdit}
    />
  ) : undefined;

  const held =
    heldShown && approvals.banner !== undefined ? (
      <HeldCallBanner {...approvals.banner} />
    ) : undefined;

  return { above: <DockChips chips={chips} opened={opened} />, held };
}
