import type { AgentStatus, AgentSummary } from "@repo/features/agent-wire";
import { ROW_SEARCH } from "@repo/features/search-score";
import { APP_COMMAND, commandKeys, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  IconButton,
  type MenuRow,
  PANE_BAR_FRAME,
  PANE_BAR_SIZE,
  PaneBar,
  type PaneBarMenu,
  PlusIcon,
  POPOVER_ALIGN,
  POPOVER_BOUNDS,
  SearchableMenu,
  type StatusTone,
  Tooltip,
} from "@repo/ui";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { Store } from "@tanstack/react-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import type { ShortcutSubject } from "../shortcut-target.js";
import type { HeldTranscript } from "../tasks/agent-tab-card.js";
import type { NewAgentTalk } from "../tasks/agent-talk.js";
import {
  actingCommand,
  barMenu,
  type MenuAction,
  type MenuEnds,
  type MenuEntry,
} from "./action-menu.js";
import { type AgentMenuDoors, agentMenuGroups } from "./agent-actions.js";
import { PlaceMore } from "./phone-head.js";
import { MenuTab } from "./tab-strip.js";

export const CHOSEN_TAB_KEYS: readonly KeyedCommand[] = [
  APP_COMMAND.CLOSE_TAB,
  APP_COMMAND.CLOSE_OTHER_TABS,
  APP_COMMAND.COPY_CONTENT,
  APP_COMMAND.COPY_FULL_TRANSCRIPT,
  APP_COMMAND.OPEN_IN_TASK,
  APP_COMMAND.DELETE,
];

export interface TabPin {
  pinned: boolean;
  onToggle: () => void;
  agent?: boolean;
}

function pinItem(pin: TabPin, subject: ShortcutSubject): MenuAction {
  const pinned = pin.agent === true ? PANEL_COMMAND.UNPIN_AGENT : PANEL_COMMAND.UNPIN_TAB;
  const unpinned = pin.agent === true ? PANEL_COMMAND.PIN_AGENT : PANEL_COMMAND.PIN_TAB;
  const command = pin.pinned ? pinned : unpinned;

  return {
    ...commandAction(command, pin.onToggle, subject),
    label: `${command.verb} ${command.noun}`,
  };
}

export interface DocumentMenu extends MenuEnds {
  readonly groups: () => readonly (readonly MenuEntry[])[];
}

export interface TabDoors
  extends Pick<
    AgentMenuDoors,
    | "onCopy"
    | "onRename"
    | "onOpenTerminal"
    | "onOpenBrowser"
    | "run"
    | "onOpenInTask"
    | "archive"
    | "deletion"
    | "links"
  > {
  chosen: boolean;
  subject: ShortcutSubject;
  onClose: (() => void) | undefined;
  onCloseOthers: (() => void) | undefined;
  pin: TabPin | undefined;
  handed?: TabActionGroups | undefined;
  document?: DocumentMenu | undefined;
}

export interface ShownTab {
  readonly label: string;
  readonly subject: ShortcutSubject;
  readonly groups: (opener: HTMLElement) => MenuEntry[][];
}

type TabAction =
  | MenuEntry
  | (Omit<MenuAction, "onSelect"> & { readonly onAsk: (opener: HTMLElement) => void });

export type TabActionGroups = readonly (readonly TabAction[])[];

export type HandTabActions = (actions: TabActionGroups | undefined) => void;

export const HandTabActionsContext = createContext<HandTabActions | undefined>(undefined);

export function handedCommand(
  groups: TabActionGroups,
  command: KeyedCommand,
): (() => void) | undefined {
  for (const action of groups.flat()) {
    if ("onSelect" in action && actingCommand(action) === command) return action.onSelect;
  }

  return undefined;
}

function tabActionItems(
  groups: readonly (readonly TabAction[])[],
  opener: HTMLElement,
): MenuEntry[][] {
  return groups.map((group) =>
    group.map((action) => {
      if (!("onAsk" in action)) return action;
      const { onAsk, ...item } = action;

      return { ...item, onSelect: () => onAsk(opener) };
    }),
  );
}

export function handedBarMenu(thing: string, groups: TabActionGroups): PaneBarMenu {
  return barMenu(
    thing,
    groups.map((group) => group.flatMap((action) => ("onAsk" in action ? [] : [action]))),
  );
}

function tabActionGroups(doors: TabDoors): TabActionGroups {
  const { onClose } = doors;

  const close: MenuAction[] =
    onClose === undefined ? [] : [commandAction(PANEL_COMMAND.CLOSE_TAB, onClose, doors.subject)];

  const pin: MenuAction[] = doors.pin === undefined ? [] : [pinItem(doors.pin, doors.subject)];

  const closeOthers: MenuAction[] =
    doors.onCloseOthers === undefined || doors.document !== undefined
      ? []
      : [commandAction(PANEL_COMMAND.CLOSE_OTHER_TABS, doors.onCloseOthers, doors.subject)];

  return [[...close, ...closeOthers, ...pin], ...tabContentGroups(doors)].filter(
    (group) => group.length > 0,
  );
}

function contentActionGroups(doors: Omit<TabDoors, "handed">): MenuEntry[][] {
  const { onCopy, onRename, onOpenTerminal, onOpenInTask, archive, deletion, links, subject } =
    doors;

  if (doors.document !== undefined) return doors.document.groups().map((group) => [...group]);

  return agentMenuGroups({
    subject,
    links,
    onCopy,
    onRename,
    onOpenTerminal,
    onOpenBrowser: doors.onOpenBrowser,
    run: doors.run,
    onOpenInTask,
    archive,
    deletion,
  });
}

function tabContentGroups(doors: TabDoors): TabActionGroups {
  const { handed, links } = doors;

  if (handed === undefined || links === undefined || links.length === 0) {
    return [...(handed ?? []), ...contentActionGroups(doors)].filter((group) => group.length > 0);
  }

  return [[...links], ...handed, ...contentActionGroups({ ...doors, links: undefined })].filter(
    (group) => group.length > 0,
  );
}

function sameAction(one: TabAction, other: TabAction | undefined): boolean {
  if (other === undefined || one.label !== other.label) return false;

  if ("panel" in one || "panel" in other) return "panel" in one && "panel" in other;

  if ("groups" in one || "groups" in other) return false;

  if ("items" in one || "items" in other) {
    return (
      "items" in one &&
      "items" in other &&
      one.items.length === other.items.length &&
      one.items.every((item, at) => sameAction(item, other.items[at]))
    );
  }

  return (
    one.detail === other.detail &&
    one.disabled === other.disabled &&
    one.checked === other.checked &&
    one.danger === other.danger &&
    one.opens === other.opens &&
    one.command === other.command &&
    one.subject?.id === other.subject?.id &&
    "onAsk" in one === "onAsk" in other
  );
}

function sameActions(a: TabActionGroups | undefined, b: TabActionGroups | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  return (
    a.length === b.length &&
    a.every((group, at) => {
      const other = b[at];

      return (
        other !== undefined &&
        group.length === other.length &&
        group.every((one, place) => sameAction(one, other[place]))
      );
    })
  );
}

function throughLatest(
  actions: TabActionGroups,
  latest: React.RefObject<TabActionGroups | undefined>,
): TabActionGroups {
  return actions.map((group, at) =>
    group.map((action, place) => {
      const now = () => latest.current?.[at]?.[place];

      if ("items" in action || "panel" in action || "groups" in action) return action;

      if ("onAsk" in action) {
        return {
          ...action,
          onAsk: (opener: HTMLElement) => {
            const held = now();

            if (held !== undefined && "onAsk" in held) held.onAsk(opener);
          },
        };
      }

      return {
        ...action,
        onSelect: () => {
          const held = now();

          if (held !== undefined && "onSelect" in held) held.onSelect();
        },
      };
    }),
  );
}

export function useHandedTabActions(
  hand: HandTabActions | undefined,
  actions: TabActionGroups | undefined,
): void {
  const told = useRef(hand);
  told.current = hand;
  const latest = useRef<TabActionGroups | undefined>(actions);
  latest.current = actions;
  const handed = useRef<TabActionGroups | undefined>(undefined);
  useEffect(() => {
    if (sameActions(handed.current, actions)) return;
    handed.current = actions;
    told.current?.(actions === undefined ? undefined : throughLatest(actions, latest));
  });
  useEffect(
    () => () => {
      handed.current = undefined;
      told.current?.(undefined);
    },
    [],
  );
}

export function useTabActions(actions: TabActionGroups | undefined): void {
  useHandedTabActions(useContext(HandTabActionsContext), actions);
}

function useShownTab(
  onShown: ((shown: ShownTab | undefined) => void) | undefined,
  look: TabLook,
  content: TabActionGroups,
  subject: ShortcutSubject,
): void {
  const groups = useRef<TabActionGroups>(content);
  useLayoutEffect(() => {
    groups.current = content;
  });
  const { selected, label } = look;
  const { kind, id } = subject;
  useEffect(() => {
    if (onShown === undefined || !selected) return;
    onShown({
      label,
      subject: { kind, id },
      groups: (opener) => tabActionItems(groups.current, opener),
    });

    return () => onShown(undefined);
  }, [onShown, selected, label, kind, id]);
}

export interface TabLook {
  id?: string | undefined;
  controls?: string | undefined;
  icon: React.JSX.Element;
  glyphless?: boolean | undefined;
  label: string;
  labelReplayMasked?: boolean | undefined;
  detail?: string | undefined;
  detailTone?: StatusTone | undefined;
  endMark?: React.JSX.Element | undefined;
  selected: boolean;
  unread?: boolean;
  card?: React.ReactNode;
  quiet?: boolean;
  anchored?: boolean;
  onSelect: () => void;
}

export function DoorsTab({
  look,
  doors,
  editor,
  tabRef,
  onShown,
}: {
  look: TabLook;
  doors: TabDoors;
  editor?: React.ReactNode;
  tabRef?: React.RefObject<HTMLButtonElement | null> | undefined;
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
}): React.JSX.Element {
  const content = tabContentGroups(doors);
  useShownTab(onShown, look, content, doors.subject);

  return (
    <MenuTab
      {...look}
      icon={look.glyphless === true ? undefined : look.icon}
      editor={editor}
      tabRef={tabRef}
      onClose={doors.onClose}
      groups={(opener) => tabActionItems(tabActionGroups(doors), opener)}
      ends={doors.document}
    />
  );
}

export function DoorsHead({
  thing,
  look,
  doors,
  actions,
  onShown,
  bare = false,
}: {
  thing: string;
  look: TabLook;
  doors: TabDoors;
  actions?: React.ReactNode;
  onShown?: ((shown: ShownTab | undefined) => void) | undefined;
  bare?: boolean | undefined;
}): React.JSX.Element {
  const content = tabContentGroups(doors);
  useShownTab(onShown, look, content, doors.subject);

  if (bare) {
    return (
      <>
        {actions}
        {content.length === 0 ? null : (
          <PlaceMore
            thing={thing}
            shown={look.selected}
            groups={(opener) => tabActionItems(content, opener)}
            ends={() => doors.document}
          />
        )}
      </>
    );
  }

  return (
    <PaneBar
      frame={PANE_BAR_FRAME.BARE}
      size={PANE_BAR_SIZE.HEAD}
      mark={look.glyphless === true ? undefined : look.icon}
      title={look.label}
      titleReplayMasked={look.labelReplayMasked}
      actions={
        actions === undefined && content.length === 0 ? undefined : (
          <>
            {actions}
            {content.length === 0 ? null : (
              <PlaceMore
                thing={thing}
                shown={look.selected}
                groups={(opener) => tabActionItems(content, opener)}
                ends={() => doors.document}
              />
            )}
          </>
        )
      }
    />
  );
}

export interface AddEntry {
  row: MenuRow;
  endMark?: React.JSX.Element | undefined;
  card?: React.ReactNode;
  onPick: () => void;
  agent?: AgentSummary | undefined;
}

export function entryRow({ row, endMark, card }: AddEntry): MenuRow {
  return { ...row, end: endMark ?? row.end, card: card ?? row.card };
}

export function AddTabButton({
  label,
  placeholder,
  noMatch,
  entries,
  onOpen,
  asked,
  answers,
  onAnswered,
}: {
  label: string;
  placeholder: string;
  noMatch: string;
  entries: readonly AddEntry[];
  onOpen: (() => void) | undefined;
  asked: boolean;
  answers: boolean;
  onAnswered: () => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const drawn = useDisclosure(open);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!asked || !answers) return;
    onAnswered();
    setOpen(true);
    onOpen?.();
  }, [asked, answers, onAnswered, onOpen]);

  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  const pick = (id: string) => {
    const entry = entries.find((each) => each.row.id === id);
    close();
    entry?.onPick();
  };

  return (
    <div ref={root} className="tab-add-anchor relative flex flex-none">
      <Tooltip label={label} keys={commandKeys(APP_COMMAND.NEW_TAB)}>
        <IconButton
          ref={opener}
          icon={<PlusIcon />}
          label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => {
            if (open) {
              close();

              return;
            }

            setOpen(true);
            onOpen?.();
          }}
        />
      </Tooltip>
      {drawn.mounted ? (
        <SearchableMenu
          search={ROW_SEARCH}
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={menuId}
          label={label}
          placeholder={placeholder}
          rows={entries.map(entryRow)}
          value={undefined}
          noMatch={noMatch}
          align={POPOVER_ALIGN.START}
          bounds={POPOVER_BOUNDS.WINDOW}
          replayUnmasked
          onPick={pick}
          onClose={close}
          onLeave={(left) => {
            if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

export interface HeldTranscripts {
  agents: ReadonlyMap<string, HeldTranscript>;
  workers: ReadonlyMap<string, HeldTranscript>;
}

export type WorkerStandings = ReadonlyMap<string, AgentStatus>;

export interface TabViews {
  held: HeldTranscripts;
  standings: WorkerStandings;
  onAgentHeld: (agentId: string, held: HeldTranscript) => void;
  onWorkerHeld: (callId: string, held: HeldTranscript) => void;
  onWorkerStatus: (callId: string, status: AgentStatus) => void;
  draftTalk: Store<NewAgentTalk | undefined>;
}

function sameTitles(
  a: ReadonlyMap<string, string> | undefined,
  b: ReadonlyMap<string, string> | undefined,
): boolean {
  if (a === b) return true;

  if ((a?.size ?? 0) !== (b?.size ?? 0)) return false;

  for (const [key, title] of a ?? []) if (b?.get(key) !== title) return false;

  return true;
}

export function useTabViews(): TabViews {
  const [standings, setStandings] = useState<WorkerStandings>(() => new Map());
  const [draftTalk] = useState(() => new Store<NewAgentTalk | undefined>(undefined));

  const [kept] = useState(() => ({
    agents: new Map<string, HeldTranscript>(),
    workers: new Map<string, HeldTranscript>(),
  }));

  const [held, setHeld] = useState<HeldTranscripts>(() => ({
    agents: kept.agents,
    workers: kept.workers,
  }));

  const retitled = useCallback(
    () => setHeld({ agents: kept.agents, workers: kept.workers }),
    [kept],
  );

  const onWorkerStatus = useCallback((callId: string, status: AgentStatus) => {
    setStandings((was) => (was.get(callId) === status ? was : new Map(was).set(callId, status)));
  }, []);

  const onAgentHeld = useCallback(
    (agentId: string, transcript: HeldTranscript) => {
      const was = kept.agents.get(agentId);
      kept.agents.set(agentId, transcript);

      if (!sameTitles(was?.subagentTitles, transcript.subagentTitles)) retitled();
    },
    [kept, retitled],
  );

  const onWorkerHeld = useCallback(
    (callId: string, transcript: HeldTranscript) => {
      const was = kept.workers.get(callId);
      kept.workers.set(callId, transcript);

      if (was?.title !== transcript.title) retitled();
    },
    [kept, retitled],
  );

  return useMemo(
    () => ({ held, standings, onAgentHeld, onWorkerHeld, onWorkerStatus, draftTalk }),
    [held, standings, onAgentHeld, onWorkerHeld, onWorkerStatus, draftTalk],
  );
}
