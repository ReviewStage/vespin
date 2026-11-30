import type { AgentFork } from "@repo/features/agent-fork-model";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_SOURCE,
  type AgentAttachment,
  type AgentBrief,
  type AgentSummary,
} from "@repo/features/agent-wire";
import { MANAGER_FACE_FAILED, type ManagerFace } from "@repo/features/manager-face";
import type { ModelChoice } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { DraftSuggestion } from "@repo/features/suggestion-model";
import {
  agentTranscript,
  readWholeTranscript,
  TRANSCRIPT_COPY,
  type TranscriptCopy,
} from "@repo/features/transcript-copy";
import { ACT_KIND } from "@repo/host/acts";
import { HOST_CAPABILITY } from "@repo/settings";
import { POPOVER_WIDTH, STATUS_TONE } from "@repo/ui";
import { GLYPH, SmileIcon } from "@repo/ui/icons";
import { type InlineRename, useInlineRename } from "@repo/ui/use-inline-rename";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { pressMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { agentPlace, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { useThisMac } from "../machine-name.js";
import { renameWrite } from "../rename-write.js";
import {
  SHORTCUT_SUBJECT,
  type ShortcutSubject,
  shortcutSubject,
  useShortcutTargetOn,
} from "../shortcut-target.js";
import { useSteadyDoor } from "../steady-door.js";
import type { SuggestDoor } from "../tasks/fork-action.js";
import { useMoveToEntry } from "../tasks/move-agent.js";
import { useOpenTerminal } from "../tasks/terminal-commands.js";
import { TERMINAL_ASK } from "../tasks/terminal-entry.js";
import type { HeldAction } from "../tasks/terminal-held.js";
import { TERMINAL_KIND, type TerminalKind } from "../tasks/terminal-session.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { SidePanelControl } from "../tasks/use-side-panel.js";
import { useOpenTerminalTab, useShowShellTab } from "../tasks/use-terminal-session.js";
import { useToast } from "../toast.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";
import { type MenuAction, type MenuEntry, type MenuSubmenu, rowMenuGroups } from "./action-menu.js";
import { useAgentArchive, useAgentUnarchive } from "./agent-archive.js";
import { useAgentDelete } from "./agent-delete.js";
import { RecentManagerFaceMenuPanel } from "./manager-face-recent.js";
import {
  type ManagerSettingsSubject,
  useManagerSettingsDialog,
} from "./manager-settings-dialog.js";
import { MOVE_TO } from "./sidebar-sections.js";
import { type TranscriptRead, useTranscriptCopier } from "./transcript-copier.js";

/**
 * agent-actions.tsx -- one coding agent's menu, built once (`agentMenuGroups`) and drawn the same wherever the agent is drawn: its tab's right-click and its column's ⋯ on a task, and its rows in the sidebar, a task's summary, a person's page, the sidebar's pins, and the summary's Archived.
 *
 * Every surface that draws an agent offers what `useAgentActions` answers,
 * laid out by `agentMenuGroups` in the one order every menu of the window
 * keeps, Copy, then name, then open elsewhere, then lifecycle, and Delete
 * last and alone: Copy link and Copy transcript ›, Concise or Full, read
 * whole from the service; Rename, which opens its name's field where the
 * surface draws its name, while neither it nor what it stands under is
 * archived (its tab keeps Pin tab among its tab's keeping), and for a
 * Manager beside it, on the same terms, Change face, which opens the name's
 * field with the face beside it as a well, its picker open, where the
 * surface draws its face there (`FACE_IN.EDITOR`, `AgentFaceEdit`), or the
 * app's icon picker over every face beside the item where it draws none
 * (`FACE_IN.PANEL`), a pick saved at once either way, and Settings…, its card that changes its model and effort too
 * (`manager-settings-dialog.tsx`); Show terminal,
 * where the platform runs one, and none for an archived agent, whose sandbox
 * takes no shell, which for a local agent opens the Mac's own Terminal in
 * its worktree instead of the relayed tab; Open in Slack, for an agent
 * started from a Slack message, which opens that message; Move to ›, the
 * cloud or another of the member's devices, while the agent may be
 * continued there (`move-agent.tsx`); Archive, asked
 * first while a teammate's agent works (`agent-archive.tsx`), or Unarchive once it is
 * archived; and last and alone, Permanently delete, always asked first
 * (`agent-delete.tsx`), which closes the surface once it landed. A row
 * leaves out only what `NOT_ON_A_ROW` names, and nothing of its own is
 * added beside the menu but what the row's kind keeps, a pinned tab's Unpin
 * before it.
 * The doors that open a terminal are the column's, from where it stands
 * (`useAgentTerminalDoors`), and so are those that open a fork of one of its
 * messages or a continue of it as a draft (`useAgentDraftDoors`): the
 * task's draft tab, started through the same control.
 */

/** What a Manager's menu calls the act its face is picked by. */
const CHANGE_FACE = "Change face";

/**
 * Where a surface's Change face picks a Manager's face: in the name's field
 * it opens, the face beside it drawn as a well with its picker open, where
 * the surface draws the face beside the name (a sidebar row, the page's
 * bar); or in a panel beside the menu's item, where it draws no face there
 * to stand the well in (a phone's head, a pinned tab).
 */
export const FACE_IN = {
  EDITOR: "editor",
  PANEL: "panel",
} as const;

export type FaceIn = (typeof FACE_IN)[keyof typeof FACE_IN];

/** What the agent menu's one copy of its words is called, and the two ways it copies them. */
const COPY_TRANSCRIPT = "Copy transcript";
const TRANSCRIPT_WAY = { CONCISE: "Concise", FULL: "Full" } as const;

/**
 * What an agent's menu is built from: each door none where the surface, or
 * the agent, offers no such act, which leaves its item out. A tab's doors
 * (`strip-tabs.tsx`'s `TabDoors`) hold the first six, and so does every
 * other tab's, whose menu is these same groups over the few doors it has.
 */
export interface AgentMenuDoors {
  /** What the menu acts on as it is drawn, the agent's tab or its sidebar row, whose keys its items print (`shortcut-target.ts`); none where no key reaches it. */
  subject?: ShortcutSubject | undefined;
  /** Copy link, and Open in new tab where the window opens tabs, for what the menu is about (`copy-link-item.tsx`'s `linkItems`). */
  links?: readonly MenuAction[] | undefined;
  /** Copies the agent's transcript, concise or full. */
  onCopy?: ((copy: TranscriptCopy) => void) | undefined;
  /** Opens the agent's name's field where the surface draws its name. */
  onRename?: (() => void) | undefined;
  /** Change face, a Manager's: the name's field opened with the face's picker beside it (`FACE_IN.EDITOR`, `AgentFaceEdit`), or the picker in a panel beside its item (`FACE_IN.PANEL`, `@repo/ui`'s `ManagerFaceMenuPanel`), a pick saved at once. */
  changeFace?: MenuEntry | undefined;
  /** Opens the agent's Settings card, a Manager's, where its model and effort are changed too (`manager-settings-dialog.tsx`). */
  onSettings?: (() => void) | undefined;
  /** Opens the agent's own Terminal tab in the side panel, adding no shell. */
  onOpenTerminal?: (() => void) | undefined;
  /** Shows the cloud agent's Local tab viewed last in the side panel, opening no new terminal. */
  onOpenLocal?: (() => void) | undefined;
  /** Opens a new tab of the agent's cloud browser in the side panel: a phone's, which lists the panel's tabs nowhere else (`task-pane-switcher.tsx`). */
  onOpenBrowser?: (() => void) | undefined;
  /** Run ›, the agent's run actions: a phone's, which has no room for the Run button the tab row stands (`run-actions-button.tsx`). */
  run?: MenuSubmenu | undefined;
  /** Opens the agent in its full place, its tab on its task, from where it stands apart from it: beside the Inbox. */
  onOpenInTask?: (() => void) | undefined;
  /** Opens the Slack message the agent was started from, for an agent started from Slack whose link Slack answered. */
  onOpenInSlack?: (() => void) | undefined;
  /** Move to ›, the places the agent may be continued at (`move-agent.tsx`). */
  moveTo?: MenuEntry | undefined;
  /** Archives the agent, or Unarchive once it is archived (`agent-archive.tsx`). */
  archive?: MenuAction | undefined;
  /** Deletes the agent for good, asked first (`agent-delete.tsx`). */
  deletion?: MenuAction | undefined;
}

/**
 * The agent's menu, built once for every surface that draws it, in the
 * groups every menu of the window keeps: Copy link, Open in new tab in a
 * browser, and the transcript's two
 * copies; Rename, and Change face and Settings… for a Manager; Show terminal,
 * Show browser and Run › where a phone offers them, Open in task, for an agent drawn
 * apart from its task, and Open in Slack, for one started from Slack;
 * Move to ›, and Archive or Unarchive; and last and alone, Permanently delete. The copies, Show
 * terminal, Open in task, and Permanently delete print ⌥⌘C, ⇧⌥⌘C, ⌘J, ⌘O,
 * and ⌘⌫ only where the chord acts on what the menu acts on (`subject`):
 * the chosen tab or a sidebar row. A group with nothing in it is left
 * out, so a surface with few doors draws the few groups it has in the same
 * order.
 */
export function agentMenuGroups(doors: AgentMenuDoors): MenuEntry[][] {
  const { links, onCopy, onRename, changeFace, onSettings, onOpenTerminal, onOpenLocal } = doors;
  const { onOpenInTask } = doors;
  const { onOpenBrowser, onOpenInSlack, run } = doors;
  const { moveTo, archive, deletion, subject } = doors;

  const copies: MenuEntry[] = [
    ...(links ?? []),
    // Note that the two copies share one Copy transcript beside Copy link, so the menu leads with one copy of the agent's words rather than two.
    ...(onCopy === undefined
      ? []
      : [
          {
            label: COPY_TRANSCRIPT,
            icon: <GLYPH.COPY />,
            items: [
              {
                ...commandAction(
                  PANEL_COMMAND.COPY_CONCISE_TRANSCRIPT,
                  () => onCopy(TRANSCRIPT_COPY.CONCISE),
                  subject,
                ),
                label: TRANSCRIPT_WAY.CONCISE,
              },
              {
                ...commandAction(
                  PANEL_COMMAND.COPY_FULL_TRANSCRIPT,
                  () => onCopy(TRANSCRIPT_COPY.FULL),
                  subject,
                ),
                label: TRANSCRIPT_WAY.FULL,
              },
            ],
          },
        ]),
  ];

  const named: MenuEntry[] = [
    ...(onRename === undefined ? [] : [commandAction(PANEL_COMMAND.RENAME, onRename, subject)]),
    ...(changeFace === undefined ? [] : [changeFace]),
    ...(onSettings === undefined
      ? []
      : [commandAction(PANEL_COMMAND.SETTINGS, onSettings, subject)]),
  ];

  const opened: MenuEntry[] = [
    ...(onOpenTerminal === undefined
      ? []
      : [commandAction(PANEL_COMMAND.SHOW_TERMINAL, onOpenTerminal, subject)]),
    ...(onOpenLocal === undefined
      ? []
      : [commandAction(PANEL_COMMAND.SHOW_LOCAL, onOpenLocal, subject)]),
    ...(onOpenBrowser === undefined
      ? []
      : [commandAction(PANEL_COMMAND.SHOW_BROWSER, onOpenBrowser, subject)]),
    ...(run === undefined ? [] : [run]),
    ...(onOpenInTask === undefined
      ? []
      : [commandAction(PANEL_COMMAND.OPEN_IN_TASK, onOpenInTask, subject)]),
    ...(onOpenInSlack === undefined
      ? []
      : [commandAction(PANEL_COMMAND.OPEN_IN_SLACK, onOpenInSlack, subject)]),
  ];

  return [
    copies,
    named,
    opened,
    [...(moveTo === undefined ? [] : [moveTo]), ...(archive === undefined ? [] : [archive])],
    // Note that the delete names the agent it deletes, which the menu's own subject stands in for where it is drawn as a tab or a row.
    deletion === undefined ? [] : [subject === undefined ? deletion : { ...deletion, subject }],
  ].filter((group) => group.length > 0);
}

/** What an agent offers on itself wherever it is drawn: the doors of its menu that are the agent's own, which a surface adds its own to. */
export type AgentDoors = Pick<
  AgentMenuDoors,
  | "onCopy"
  | "onRename"
  | "changeFace"
  | "onSettings"
  | "onOpenTerminal"
  | "onOpenLocal"
  | "onOpenBrowser"
  | "run"
  | "onOpenInSlack"
  | "moveTo"
  | "archive"
  | "deletion"
  | "links"
>;

/**
 * The doors an agent offers that its sidebar row leaves out, each with why,
 * and the one place that says so. Every other door this hook answers
 * stands in an agent row's menu (`agent-list-row.tsx`): a door added to
 * `AgentDoors` either is placed on the row or is named here.
 */
const NOT_ON_A_ROW = {
  onOpenTerminal: "The terminal opens in a side panel, and a row has none.",
  onOpenLocal: "The Local tab opens in a side panel, and a row has none.",
  onOpenBrowser: "The browser opens in a side panel, and a row has none.",
  run: "A run action's shell opens in a side panel, and a row has none.",
  onCopy: "A task's row offers no transcript copy either, so an agent's row offers none.",
} as const satisfies Partial<Record<keyof AgentDoors, string>>;

/** The doors an agent's row offers: every one but those `NOT_ON_A_ROW` names. */
export type RowDoors = Omit<AgentDoors, keyof typeof NOT_ON_A_ROW>;

/** The doors a row offers of those an agent offers, `NOT_ON_A_ROW`'s left out. */
export function rowDoors(doors: AgentDoors): RowDoors {
  const offered = Object.entries(doors).filter(([door]) => !Object.hasOwn(NOT_ON_A_ROW, door));

  return Object.fromEntries(offered);
}

/**
 * An agent's row's menu, in the order every row's menu keeps
 * (`rowMenuGroups`), so its acts stand where a task row's stand: Copy
 * link and Open in new tab; Rename, Change face, and Settings…; Archive,
 * where a task's Status holds Done; Open in Slack, where a task's Task
 * relation stands; Pin and Move to; and Permanently delete,
 * last and alone. A Manager's sections stand under Move to, as a task's do,
 * unless the agent's own Move to (the places it may run) stands beside them,
 * where they keep the name Move to section. Each item prints its chord
 * where it acts on `subject`, the row as it is drawn.
 */
export function agentRowMenuGroups(
  doors: RowDoors,
  row: {
    readonly subject: ShortcutSubject;
    /** Pin or Unpin, none for an archived agent. */
    readonly pin: readonly MenuEntry[];
    /** Move to section, a Manager's where the reader keeps sections; none otherwise. */
    readonly section: MenuEntry | undefined;
  },
): MenuEntry[][] {
  const { subject, pin, section } = row;
  const { links, onRename, changeFace, onSettings, onOpenInSlack } = doors;
  const { moveTo, archive, deletion } = doors;

  // Note that the sections are the one Move to, as a task's are, unless the agent's own Move to already holds that name.
  const sections =
    section === undefined
      ? []
      : moveTo === undefined && "items" in section
        ? [{ ...section, label: MOVE_TO }]
        : [section];

  return rowMenuGroups({
    links: links ?? [],
    naming: [
      ...(onRename === undefined ? [] : [commandAction(PANEL_COMMAND.RENAME, onRename, subject)]),
      ...(changeFace === undefined ? [] : [changeFace]),
      ...(onSettings === undefined
        ? []
        : [commandAction(PANEL_COMMAND.SETTINGS, onSettings, subject)]),
    ],
    standing: archive === undefined ? [] : [archive],
    relations:
      onOpenInSlack === undefined
        ? []
        : [commandAction(PANEL_COMMAND.OPEN_IN_SLACK, onOpenInSlack, subject)],
    keeping: [...pin, ...sections, ...(moveTo === undefined ? [] : [moveTo])],
    work: [],
    removal: deletion === undefined ? [] : [{ ...deletion, subject }],
  });
}

/** The doors a column opens an agent's terminals through, by the agent; each none where it is not offered. */
export interface AgentTerminalDoors {
  /** Shows the agent's own Terminal tab in the side panel, adding no shell; none where the platform runs no terminals. */
  readonly onOpenTerminal: ((agentId: string) => void) | undefined;
  /** Shows a cloud agent's Local tab viewed last in the side panel, opening no new terminal; none where the platform mirrors no agent's files. */
  readonly onOpenLocal?: ((agentId: string) => void) | undefined;
  /** Whether the platform runs terminals, which ⌘J and New terminal stand on. */
  readonly terminals: boolean;
  /** Shows a shell the service started for the agent, as a run action's, in a Terminal tab of its own; none where the platform runs no terminals. */
  readonly onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
}

/** A shell the service or this Mac started, as a Terminal or Local tab names and attaches to it, and the run action it runs where it is one's. */
export interface ShownShell {
  readonly id: string;
  readonly title: string;
  readonly action?: HeldAction | undefined;
  /** Where the shell runs: on this Mac for a local agent's run action, in the agent's sandbox otherwise. */
  readonly kind?: TerminalKind | undefined;
}

/**
 * A Manager's face being picked in its name's field (`FACE_IN.EDITOR`):
 * whether the picker stands open, which the surface's face well holds and
 * hears (`ManagerFaceWell`'s `open` and `onOpenChange`), and the pick, saved
 * at once, which puts the picker away and leaves the name's field open.
 */
export interface AgentFaceEdit {
  readonly picking: boolean;
  readonly onPicking: (open: boolean) => void;
  readonly onPick: (face: ManagerFace) => void;
}

/** An agent's actions as a surface draws them: its doors, its rename where it is renamed, and the questions its Archive and its delete ask through, drawn beside them. */
export interface AgentActions {
  readonly doors: AgentDoors;
  /** The agent, as a menu of it names what it acts on, which a surface's own drawing of it may stand in for (`AgentMenuDoors`'s `subject`). */
  readonly subject: ShortcutSubject;
  /** Opens the agent in a tab of its own, which a middle-click on its row takes; none where the window opens no tabs. */
  readonly openInTab: (() => void) | undefined;
  /** The rename its Rename and a Manager's Change face open, whose end puts the face's picker away too; none while what it stands under is archived. */
  readonly rename: InlineRename | undefined;
  /** A Manager's face picked in its name's field, while Change face opens it there (`FACE_IN.EDITOR`); none otherwise. */
  readonly face: AgentFaceEdit | undefined;
  readonly dialog: React.JSX.Element;
}

/** A coding agent's transcript read whole from the service under the title given, since its tab holds it only while shown. */
function agentTranscriptRead(
  readTranscript: AgentsControl["readTranscript"],
  agentId: string,
  title: string,
  brief: AgentBrief | undefined,
): TranscriptRead {
  return () =>
    readWholeTranscript(readTranscript, { agentId }).then((messages) =>
      "unread" in messages ? messages : agentTranscript({ title, messages, brief }),
    );
}

/**
 * The doors a column opens its agents' terminals through: the agent's
 * Terminal tab shown in the side panel, handing the panel the keys
 * (`onShown`).
 */
export function useAgentTerminalDoors(
  sidePanel: Pick<SidePanelControl, "onChoose" | "terminals" | "locals" | "viewedAt">,
  onShown: () => void,
): AgentTerminalDoors {
  const terminals =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.TERMINALS) }).data ===
    true;

  const locals =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.LOCAL_TERMINALS) })
      .data === true;

  const openTerminal = useOpenTerminal(sidePanel, onShown);
  const openLocal = useOpenTerminalTab(TERMINAL_KIND.LOCAL, sidePanel, onShown);
  const showShell = useShowShellTab(sidePanel, onShown);

  return {
    terminals,
    onShowShell: terminals ? showShell : undefined,
    onOpenTerminal: terminals ? (agentId) => openTerminal(agentId, TERMINAL_ASK.SHOW) : undefined,
    onOpenLocal: locals ? (agentId) => openLocal(agentId, false) : undefined,
  };
}

/** The doors an agent's pane opens a fork or a continue of the agent through, each as the place's draft; none while what it stands under is archived. */
export interface AgentDraftDoors {
  readonly onFork: ((fork: AgentFork) => void) | undefined;
  readonly onContinue:
    | ((agentId: string, words: string, attachments: readonly AgentAttachment[]) => void)
    | undefined;
  readonly onSuggest: SuggestDoor | undefined;
}

/**
 * The doors a surface opens a fork or a continue of one of its agents
 * through: the control's draft, the task's or the agent page's, made a fork
 * of the message or a continue of the agent, then shown where the surface
 * shows a draft (`onOpenDraft`), by its key. Each is steady across renders
 * (`useSteadyDoor`), and none while what the agents stand under is archived.
 */
export function useAgentDraftDoors(
  agents: Pick<AgentsControl, "onForkDraft" | "onContinueDraft" | "onSuggestDraft">,
  archived: boolean,
  onOpenDraft: (draftId: string) => void,
): AgentDraftDoors {
  const onFork = useSteadyDoor(
    archived ? undefined : (fork: AgentFork) => onOpenDraft(agents.onForkDraft(fork)),
  );

  const onContinue = useSteadyDoor(
    archived
      ? undefined
      : (agentId: string, words: string, attachments: readonly AgentAttachment[]) =>
          onOpenDraft(agents.onContinueDraft(agentId, words, attachments)),
  );

  const onSuggest = useSteadyDoor(
    archived
      ? undefined
      : (suggestion: DraftSuggestion, words: string, choice: ModelChoice | undefined) =>
          onOpenDraft(agents.onSuggestDraft(suggestion, words, choice)),
  );

  return { onFork, onContinue, onSuggest };
}

/** One agent's actions, as every surface that draws it offers them. */
export function useAgentActions(
  agent: AgentSummary & Pick<ManagerSettingsSubject, "repository">,
  agents: AgentsControl,
  input: {
    /** The agent's name as the surface draws it, which a transcript copied is headed by. */
    readonly label: string;
    /** Whether the surface is on screen, which the Archive's question asks on. */
    readonly shown: boolean;
    readonly terminals: Pick<AgentTerminalDoors, "onOpenTerminal" | "onOpenLocal">;
    /** Opens a new tab of an agent's cloud browser in the side panel; none where the surface offers none, as off a phone. */
    readonly onOpenBrowser?: ((agentId: string) => void) | undefined;
    /** Run ›, the agent's run actions, where the surface offers them in its menu, as a phone's ⋯ does; none elsewhere. */
    readonly run?: MenuSubmenu | undefined;
    /** Closes what shows the agent, its tab or its page, once its delete landed. */
    readonly onDeleted?: (() => void) | undefined;
    /** Where a Manager's Change face picks its face (`FaceIn`): in a panel beside the item where none is named. */
    readonly faceIn?: FaceIn | undefined;
  },
): AgentActions {
  const { label, shown, terminals, onOpenBrowser, run, onDeleted } = input;
  const faceIn = input.faceIn ?? FACE_IN.PANEL;
  const [picking, setPicking] = useState(false);
  const subject = shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id);
  // Note that a surface builds the agent's menu on its draw, so it is drawn again as the keys acting on the agent change.
  useShortcutTargetOn(subject);
  const copied = useTranscriptCopier();
  const links = useLinkItems()(agentPlace(agent.id));
  const openInTab = useOpenInTab()(agentPlace(agent.id));
  const renaming = useMutation(agents.rename.options);
  const rename = useInlineRename(agent.id, renameWrite(renaming, agents.rename));
  const archive = useAgentArchive(agent, agents, shown);
  const unarchive = useAgentUnarchive(agent.id, agents);
  const deletion = useAgentDelete(agent, agents, { shown, onDeleted });
  const moveTo = useMoveToEntry(agent, agents);
  // Note that an Unarchive stands while what the agent stands under is archived, and it is not
  // renamed then; an archived agent's tab on its task is renamed as a live one's is.
  const manager = agent.kind === AGENT_KIND.MANAGER;
  const renamable = agents.onUnarchive === undefined;

  const settings = useManagerSettingsDialog(
    agent,
    agents,
    {
      archive: agent.archivedAt === undefined ? archive.action : unarchive,
      archiving: archive.reading,
      deletion: deletion.action,
    },
    shown,
  );

  const toast = useToast();
  const { onOpenTerminal, onOpenLocal } = terminals;

  const macTerminal =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.MAC_TERMINAL) }).data ===
    true;

  const { mutate: openMacTerminal } = useMutation(pressMutation(ACT_KIND.MAC_TERMINAL_LOCAL_AGENT));
  const thisMac = useThisMac();
  const local = agent.machine === AGENT_MACHINE.DEVICE;
  // Note that a local agent runs in a worktree on its device, which no relayed tab reaches, so its
  // Terminal opens the Mac's own Terminal there, offered only where that device is This Mac.
  const onThisMac = thisMac?.deviceId !== undefined && agent.mac?.deviceId === thisMac.deviceId;

  const terminal = local
    ? macTerminal && onThisMac
      ? () => openMacTerminal({ agentId: agent.id })
      : undefined
    : onOpenTerminal === undefined
      ? undefined
      : () => onOpenTerminal(agent.id);

  // Note that the host draws the face at once and takes it back should the service refuse it, so a refusal is said in a toast, the menu being gone.
  const changeFace = (face: ManagerFace) => {
    void agents.onFace(agent.id, face).then((answer) => {
      if (!("failure" in answer)) return;

      toast({
        replayUnmasked: true,
        words: MANAGER_FACE_FAILED,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.MANAGER_FACE,
          cause: answer,
          about: { agentId: agent.id },
        },
      });
    });
  };

  // Note that a face is picked only while its name's field stands, so ending the field puts the picker away too, and a plain Rename opens it with none.
  const renamed: InlineRename = {
    ...rename,
    begin: () => {
      setPicking(false);
      rename.begin();
    },
    end: (name) => {
      setPicking(false);
      rename.end(name);
    },
  };

  const faced = manager && renamable;
  const editsFace = faced && faceIn === FACE_IN.EDITOR;

  const face: AgentFaceEdit | undefined = editsFace
    ? {
        picking: picking && rename.editing,
        onPicking: setPicking,
        onPick: (next) => {
          changeFace(next);
          setPicking(false);
        },
      }
    : undefined;

  const read = agentTranscriptRead(agents.readTranscript, agent.id, label, agent.brief);
  const slackUrl = agent.source?.kind === AGENT_SOURCE.SLACK ? agent.source.url : undefined;

  return {
    doors: {
      onCopy: copied(read),
      onRename: renamable ? renamed.begin : undefined,
      changeFace: !faced
        ? undefined
        : editsFace
          ? {
              label: CHANGE_FACE,
              icon: <SmileIcon />,
              onSelect: () => {
                rename.begin();
                setPicking(true);
              },
            }
          : {
              label: CHANGE_FACE,
              icon: <SmileIcon />,
              width: POPOVER_WIDTH.FIT,
              panel: ({ close }) => (
                <RecentManagerFaceMenuPanel
                  face={agent.face}
                  onChange={(next) => {
                    changeFace(next);
                    close();
                  }}
                />
              ),
            },
      onSettings: manager && agents.onUnarchive === undefined ? settings.ask : undefined,
      // Note that an archived agent's sandbox takes no shell, so it offers no terminal.
      onOpenTerminal: agent.archivedAt !== undefined ? undefined : terminal,
      // Note that only a cloud agent has a mirror, so an agent on a Mac offers no Local tab.
      onOpenLocal:
        agent.archivedAt !== undefined || local || onOpenLocal === undefined
          ? undefined
          : () => onOpenLocal(agent.id),
      // Note that only a cloud sandbox runs a browser, so an agent on a Mac offers none.
      onOpenBrowser:
        agent.archivedAt !== undefined || local || onOpenBrowser === undefined
          ? undefined
          : () => onOpenBrowser(agent.id),
      run: agent.archivedAt !== undefined ? undefined : run,
      onOpenInSlack: slackUrl === undefined ? undefined : () => appPlatform().openWeb(slackUrl),
      moveTo,
      archive: agent.archivedAt === undefined ? archive.action : unarchive,
      deletion: deletion.action,
      links,
    },
    subject,
    openInTab,
    rename: renamable ? renamed : undefined,
    face,
    dialog: (
      <>
        {archive.dialog}
        {deletion.dialog}
        {manager ? settings.dialog : null}
      </>
    ),
  };
}
