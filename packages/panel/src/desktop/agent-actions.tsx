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
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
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

const CHANGE_FACE = "Change face";

export const FACE_IN = {
  EDITOR: "editor",
  PANEL: "panel",
} as const;

export type FaceIn = (typeof FACE_IN)[keyof typeof FACE_IN];

const COPY_TRANSCRIPT = "Copy transcript";
const TRANSCRIPT_WAY = { CONCISE: "Concise", FULL: "Full" } as const;

export interface AgentMenuDoors {
  subject?: ShortcutSubject | undefined;
  links?: readonly MenuAction[] | undefined;
  onCopy?: ((copy: TranscriptCopy) => void) | undefined;
  onRename?: (() => void) | undefined;
  changeFace?: MenuEntry | undefined;
  onSettings?: (() => void) | undefined;
  onOpenTerminal?: (() => void) | undefined;
  onOpenLocal?: (() => void) | undefined;
  onOpenBrowser?: (() => void) | undefined;
  run?: MenuSubmenu | undefined;
  onOpenInTask?: (() => void) | undefined;
  onOpenInSlack?: (() => void) | undefined;
  archive?: MenuAction | undefined;
  deletion?: MenuAction | undefined;
}

export function agentMenuGroups(doors: AgentMenuDoors): MenuEntry[][] {
  const { links, onCopy, onRename, changeFace, onSettings, onOpenTerminal, onOpenLocal } = doors;
  const { onOpenInTask } = doors;
  const { onOpenBrowser, onOpenInSlack, run } = doors;
  const { archive, deletion, subject } = doors;

  const copies: MenuEntry[] = [
    ...(links ?? []),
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
    archive === undefined ? [] : [archive],
    deletion === undefined ? [] : [subject === undefined ? deletion : { ...deletion, subject }],
  ].filter((group) => group.length > 0);
}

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
  | "archive"
  | "deletion"
  | "links"
>;

const NOT_ON_A_ROW = {
  onOpenTerminal: "The terminal opens in a side panel, and a row has none.",
  onOpenLocal: "The Local tab opens in a side panel, and a row has none.",
  onOpenBrowser: "The browser opens in a side panel, and a row has none.",
  run: "A run action's shell opens in a side panel, and a row has none.",
  onCopy: "A task's row offers no transcript copy either, so an agent's row offers none.",
} as const satisfies Partial<Record<keyof AgentDoors, string>>;

export type RowDoors = Omit<AgentDoors, keyof typeof NOT_ON_A_ROW>;

export function rowDoors(doors: AgentDoors): RowDoors {
  const offered = Object.entries(doors).filter(([door]) => !Object.hasOwn(NOT_ON_A_ROW, door));

  return Object.fromEntries(offered);
}

export function agentRowMenuGroups(
  doors: RowDoors,
  row: {
    readonly subject: ShortcutSubject;
    readonly pin: readonly MenuEntry[];
    readonly section: MenuEntry | undefined;
  },
): MenuEntry[][] {
  const { subject, pin, section } = row;
  const { links, onRename, changeFace, onSettings, onOpenInSlack } = doors;
  const { archive, deletion } = doors;

  const sections =
    section === undefined ? [] : "items" in section ? [{ ...section, label: MOVE_TO }] : [section];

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
    keeping: [...pin, ...sections],
    work: [],
    removal: deletion === undefined ? [] : [{ ...deletion, subject }],
  });
}

export interface AgentTerminalDoors {
  readonly onOpenTerminal: ((agentId: string) => void) | undefined;
  readonly onOpenLocal?: ((agentId: string) => void) | undefined;
  readonly terminals: boolean;
  readonly onShowShell?: ((agentId: string, terminal: ShownShell) => void) | undefined;
}

export interface ShownShell {
  readonly id: string;
  readonly title: string;
  readonly action?: HeldAction | undefined;
  readonly kind?: TerminalKind | undefined;
}

export interface AgentFaceEdit {
  readonly picking: boolean;
  readonly onPicking: (open: boolean) => void;
  readonly onPick: (face: ManagerFace) => void;
}

export interface AgentActions {
  readonly doors: AgentDoors;
  readonly subject: ShortcutSubject;
  readonly openInTab: (() => void) | undefined;
  readonly rename: InlineRename | undefined;
  readonly face: AgentFaceEdit | undefined;
  readonly dialog: React.JSX.Element;
}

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

export interface AgentDraftDoors {
  readonly onFork: ((fork: AgentFork) => void) | undefined;
  readonly onContinue:
    | ((agentId: string, words: string, attachments: readonly AgentAttachment[]) => void)
    | undefined;
  readonly onSuggest: SuggestDoor | undefined;
}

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

export function useAgentActions(
  agent: AgentSummary & Pick<ManagerSettingsSubject, "workspaceId">,
  agents: AgentsControl,
  input: {
    readonly label: string;
    readonly shown: boolean;
    readonly terminals: Pick<AgentTerminalDoors, "onOpenTerminal" | "onOpenLocal">;
    readonly onOpenBrowser?: ((agentId: string) => void) | undefined;
    readonly run?: MenuSubmenu | undefined;
    readonly onDeleted?: (() => void) | undefined;
    readonly faceIn?: FaceIn | undefined;
  },
): AgentActions {
  const { label, shown, terminals, onOpenBrowser, run, onDeleted } = input;
  const faceIn = input.faceIn ?? FACE_IN.PANEL;
  const [picking, setPicking] = useState(false);
  const subject = shortcutSubject(SHORTCUT_SUBJECT.AGENT, agent.id);
  useShortcutTargetOn(subject);
  const copied = useTranscriptCopier();
  const links = useLinkItems()(agentPlace(agent.id));
  const openInTab = useOpenInTab()(agentPlace(agent.id));
  const renaming = useMutation(agents.rename.options);
  const rename = useInlineRename(agent.id, renameWrite(renaming, agents.rename));
  const archive = useAgentArchive(agent, agents, shown);
  const unarchive = useAgentUnarchive(agent.id, agents);
  const deletion = useAgentDelete(agent, agents, { shown, onDeleted });
  const manager = agent.kind === AGENT_KIND.MANAGER;
  const listed = agents.onUnarchive === undefined;
  // Note that a Chief of Staff keeps its name and is never archived or deleted, so it is offered none of the three.
  const lasting = isChiefOfStaff(agent);
  const renamable = listed && !lasting;
  const deleting = lasting ? undefined : deletion.action;

  const archiving = lasting
    ? undefined
    : agent.archivedAt === undefined
      ? archive.action
      : unarchive;

  const settings = useManagerSettingsDialog(
    agent,
    agents,
    { renamable, archive: archiving, archiving: archive.reading, deletion: deleting },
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
  const onThisMac = thisMac?.deviceId !== undefined && agent.mac?.deviceId === thisMac.deviceId;

  const terminal = local
    ? macTerminal && onThisMac
      ? () => openMacTerminal({ agentId: agent.id })
      : undefined
    : onOpenTerminal === undefined
      ? undefined
      : () => onOpenTerminal(agent.id);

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

  const faced = manager && listed;
  const editsFace = faced && renamable && faceIn === FACE_IN.EDITOR;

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
      onSettings: manager && listed ? settings.ask : undefined,
      onOpenTerminal: agent.archivedAt !== undefined ? undefined : terminal,
      onOpenLocal:
        agent.archivedAt !== undefined || local || onOpenLocal === undefined
          ? undefined
          : () => onOpenLocal(agent.id),
      onOpenBrowser:
        agent.archivedAt !== undefined || local || onOpenBrowser === undefined
          ? undefined
          : () => onOpenBrowser(agent.id),
      run: agent.archivedAt !== undefined ? undefined : run,
      onOpenInSlack: slackUrl === undefined ? undefined : () => appPlatform().openWeb(slackUrl),
      archive: archiving,
      deletion: deleting,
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
