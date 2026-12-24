import type { GitHubRepository } from "@repo/features";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { CHOOSE_REPOSITORY, NO_REPOSITORY } from "@repo/features/task-list-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { repositoryFailureNote } from "@repo/features/tasks-model";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { countWords, loadingWords, orList } from "@repo/features/words";
import { managesAs } from "@repo/features/workspace-role";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { EVERY_WORKSPACE } from "@repo/host/app-state";
import { SETTINGS_VIEW, type SettingsLink } from "@repo/settings/settings-views";
import {
  AVATAR_SIZE,
  CHIP_LOOK,
  Chip,
  type ChipLook,
  ChipName,
  type ChipWidth,
  ErrorState,
  MARK_PROVIDER,
  MenuNoteRow,
  type MenuRow,
  NoRepositoryGlyph,
  POPOVER_ALIGN,
  type PopoverAlign,
  ProviderMark,
  RepositoryCard,
  RepositoryPicture,
  repositoryMenuRow,
  SEARCHABLE_MENU_LAYER,
  SearchableMenu,
  Spinner,
  Tooltip,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useDisclosure } from "@repo/ui/use-disclosure";
import type { ChangeMessage } from "@tanstack/react-db";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { failureShown } from "../failure-report.js";
import {
  repositoryListsQuery,
  repositoryListsRetryMutation,
  repositoryScope,
  workspaceMembersQuery,
} from "../live-reads.js";
import { useOpenSettings } from "../open-settings.js";
import { useTaskMovesWhile } from "../task-list-collections.js";
import { selectRepositoryList, useAppStateSlice } from "../use-app-state.js";

const NO_RECENT: readonly string[] = [];

function repositoryMoved(change: ChangeMessage<TaskSummary, string>): boolean {
  return (
    change.type !== "update" ||
    change.previousValue?.repository !== change.value.repository ||
    change.previousValue.workspaceId !== change.value.workspaceId
  );
}

export interface RepositoryChooser {
  recent: () => readonly string[];
  reading?: boolean | undefined;
  openGitHub: (url: string) => void;
  pictures: boolean;
  scope?: string | undefined;
  manages: boolean;
  connected?: boolean | undefined;
}

export const CHIP_PLACE = {
  COMPOSER: "composer",
  FIELD: "field",
  ACTION: "action",
} as const;

type ChipPlace = (typeof CHIP_PLACE)[keyof typeof CHIP_PLACE];

const PLACE_LOOK = {
  [CHIP_PLACE.COMPOSER]: CHIP_LOOK.PILL,
  [CHIP_PLACE.FIELD]: CHIP_LOOK.FIELD,
  [CHIP_PLACE.ACTION]: CHIP_LOOK.OUTLINE,
} as const satisfies Record<ChipPlace, ChipLook>;

const READING_LABEL = "Repository";

const NONE_ROW = "none";

const SETTINGS_ROW = "settings";

const SETTINGS_LABEL = "Configure repositories in Settings";

const SETTINGS_ASK = "configure repositories";

const NO_MATCH = "No repositories match";

const GITHUB_LABEL = "GitHub";

const DEAD_END = {
  NOT_CONNECTED: { action: "Connect", ask: "connect" },
  LAPSED: { action: "Reconnect", ask: "reconnect" },
  NONE_REACHED: { action: "Choose repositories", ask: "choose repositories" },
} as const;

type DeadEnd = (typeof DEAD_END)[keyof typeof DEAD_END];

const NAMED_OWNERS = 3;

export const ANY_OWNER = "an owner or admin";

export function otherOwnersWords(rest: number): string {
  return countWords(rest, { one: "other", many: "others" });
}

type UseOwnersToAskResult = {
  readonly named: readonly WorkspaceMember[];
  readonly rest: number;
};

export function useOwnersToAsk(workspaceId: string | undefined): UseOwnersToAskResult {
  const members = useQuery(workspaceMembersQuery(workspaceId)).data?.members;

  const owners = (members ?? []).filter((each) => managesAs(each.role));

  const named = owners.slice(0, NAMED_OWNERS);

  return { named, rest: owners.length - named.length };
}

function useWhomToAsk(workspaceId: string | undefined): string {
  const { named, rest } = useOwnersToAsk(workspaceId);
  const others = rest > 0 ? [otherOwnersWords(rest)] : [];

  return named.length === 0 ? ANY_OWNER : orList([...named.map((each) => each.name), ...others]);
}

function AskOwnersRow({
  workspaceId,
  ask,
}: {
  workspaceId: string | undefined;
  ask: DeadEnd["ask"];
}): React.JSX.Element {
  const whom = useWhomToAsk(workspaceId);

  return (
    <MenuNoteRow
      glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
      label={GITHUB_LABEL}
      end={{ words: `Ask ${whom} to ${ask}` }}
    />
  );
}

function listedIn(reached: readonly GitHubRepository[], repository: string): boolean {
  const wanted = repository.toLowerCase();

  return reached.some((each) => each.fullName.toLowerCase() === wanted);
}

function repositoryRows(
  recent: readonly string[],
  reached: readonly GitHubRepository[] | undefined,
  pictures: boolean,
): MenuRow[] {
  const names =
    reached === undefined ? [...recent] : recent.filter((each) => listedIn(reached, each));

  for (const each of reached ?? []) {
    if (!names.includes(each.fullName)) names.push(each.fullName);
  }

  const onToken = new Set(
    (reached ?? [])
      .filter((each) => each.access === GITHUB_ACCESS.TOKEN)
      .map((each) => each.fullName),
  );

  return names.map((fullName) =>
    repositoryMenuRow(fullName, pictures, { token: onToken.has(fullName) }),
  );
}

function useMenuPlace(controlled?: {
  readonly open?: boolean | undefined;
  readonly onClose?: (() => void) | undefined;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const controlledOpen = controlled?.open === true;
  const open = localOpen || controlledOpen;
  const drawn = useDisclosure(open);
  const menuId = useId();
  const room = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasControlledOpen = useRef(false);

  if (controlledOpen && !wasControlledOpen.current) {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  wasControlledOpen.current = controlledOpen;

  return {
    open,
    drawn,
    menuId,
    room,
    press: (from: HTMLElement) => {
      opener.current = from;

      if (open) {
        setLocalOpen(false);
        controlled?.onClose?.();
      } else {
        setLocalOpen(true);
      }
    },
    close: () => {
      setLocalOpen(false);
      controlled?.onClose?.();
      opener.current?.focus();
    },
    leave: (left: EventTarget | null) => {
      if (!(left instanceof Node && room.current?.contains(left))) {
        setLocalOpen(false);
        controlled?.onClose?.();
      }
    },
  };
}

type MenuPlace = ReturnType<typeof useMenuPlace>;

type SearchableMenuProps = React.ComponentProps<typeof SearchableMenu>;

type ListedMenu = Pick<
  SearchableMenuProps,
  "rows" | "value" | "checked" | "note" | "onPick" | "foot" | "lastLine"
>;

function repositoryMenuProps(menu: ListedMenu, id: string) {
  return {
    ...menu,
    id,
    label: menu.checked === undefined ? "Repository" : "Repositories",
    placeholder: "Search repositories",
    rows: menu.rows.map((row) => ({ ...row, replayMasked: true })),
    noMatch: NO_MATCH,
  };
}

function repositoryMenu(
  place: MenuPlace,
  menu: ListedMenu & { align: PopoverAlign },
): React.ReactNode {
  return place.drawn.mounted ? (
    <SearchableMenu
      {...repositoryMenuProps(menu, place.menuId)}
      align={menu.align}
      leaving={place.drawn.leaving}
      ref={place.drawn.ref}
      onClose={place.close}
      onLeave={place.leave}
    />
  ) : null;
}

function firstPicture(repository: string, pictures: boolean): React.JSX.Element {
  return <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.GLYPH} />;
}

interface RepositoryMenuProps {
  value: string | null;
  chooser: RepositoryChooser;
  onChoose: (repository: string) => void;
  onClear?: (() => void) | undefined;
  onUnreached?: (() => void) | undefined;
  pending?: boolean | undefined;
  owed?: boolean | undefined;
  onListed?: ((repositories: readonly string[]) => void) | undefined;
  open?: boolean | undefined;
  onClose?: (() => void) | undefined;
  align?: PopoverAlign | undefined;
  omit?: readonly string[] | undefined;
}

export interface RepositoryMenu {
  readonly open: boolean;
  readonly menuId: string;
  readonly label: string;
  readonly hint: string | undefined;
  readonly glyph: React.JSX.Element;
  readonly card: React.ReactNode;
  readonly press: (opener: HTMLElement) => void;
  readonly room: React.RefObject<HTMLDivElement | null>;
  readonly menu: React.ReactNode;
}

interface RepositoryListing {
  readonly label: string;
  readonly hint: string | undefined;
  readonly glyph: React.JSX.Element;
  readonly menu: ListedMenu;
}

function useRepositoryListing(
  props: RepositoryMenuProps,
  shown: boolean,
  choose: (pick: () => void) => void,
): RepositoryListing {
  const { chooser, onUnreached, onListed, onClear, value } = props;
  const openSettings = useOpenSettings();
  const scope = chooser.scope ?? EVERY_WORKSPACE;
  const list = useQuery(repositoryListsQuery(scope));
  const retry = useMutation(repositoryListsRetryMutation());

  const keptSelect = useMemo(() => {
    const read = selectRepositoryList(scope);

    return (state: Parameters<typeof read>[0]) => read(state)?.kept === true;
  }, [scope]);

  const kept = useAppStateSlice(keptSelect) ?? false;

  const listed = list.data;
  const live = kept ? undefined : listed;
  const failure = list.isError ? TASK_CALL_FAILURE.UNANSWERED : undefined;
  const unreached = value !== null && live !== undefined && !listedIn(live.repositories, value);
  useEffect(() => {
    if (unreached) onUnreached?.();
  }, [unreached, onUnreached]);
  useEffect(() => {
    if (live !== undefined) onListed?.(live.repositories.map((each) => each.fullName));
  }, [live, onListed]);

  const workspaceGitHub: SettingsLink = {
    page: SETTINGS_VIEW.WORKSPACE,
    sub: INTEGRATION_PROVIDER.GITHUB,
    ...(chooser.scope === undefined ? undefined : { workspaceId: chooser.scope }),
  };

  const omitted = new Set((props.omit ?? []).map((each) => each.toLowerCase()));

  const recentMoves = useTaskMovesWhile(shown, repositoryMoved);

  const recent = useMemo(
    () => (shown ? chooser.recent() : NO_RECENT),
    [shown, chooser, recentMoves],
  );

  const rows = repositoryRows(recent, listed?.repositories, chooser.pictures).filter(
    (row) => !omitted.has(row.id.toLowerCase()),
  );

  const nothingReached = rows.length === 0 && listed !== undefined;
  const settled = nothingReached || (onClear !== undefined && props.pending !== true);
  const none = props.owed !== true && settled;

  const label =
    value ??
    (none
      ? NO_REPOSITORY
      : chooser.reading === true || props.pending === true
        ? READING_LABEL
        : CHOOSE_REPOSITORY);

  const whom = useWhomToAsk(chooser.manages ? undefined : chooser.scope);
  const configure = () => choose(() => openSettings(workspaceGitHub));

  const deadEnd = (way: DeadEnd) =>
    chooser.manages ? (
      <MenuNoteRow
        glyph={<ProviderMark provider={MARK_PROVIDER.GITHUB} />}
        label={GITHUB_LABEL}
        end={{ action: way.action, onClick: configure }}
      />
    ) : (
      <AskOwnersRow workspaceId={chooser.scope} ask={way.ask} />
    );

  const stuck =
    failure !== undefined || listed === undefined
      ? undefined
      : !listed.installed && listed.repositories.length === 0
        ? chooser.connected === true
          ? DEAD_END.LAPSED
          : DEAD_END.NOT_CONNECTED
        : rows.length === 0 && listed.installed
          ? DEAD_END.NONE_REACHED
          : undefined;

  const note =
    failure !== undefined ? (
      <ErrorState
        failure={failureShown({ surface: FAILURE_SURFACE.REPOSITORIES_READ, cause: failure })}
        onRetry={() => retry.mutate(repositoryScope(scope))}
      >
        {repositoryFailureNote(failure)}
      </ErrorState>
    ) : stuck !== undefined ? (
      deadEnd(stuck)
    ) : listed === undefined ? (
      <Spinner delay label={loadingWords("repositories")} />
    ) : undefined;

  const configurable = stuck === undefined;

  return {
    label,
    hint: value ?? undefined,
    glyph:
      value === null ? (
        none ? (
          <NoRepositoryGlyph />
        ) : (
          <GLYPH.REPOSITORY />
        )
      ) : (
        firstPicture(value, chooser.pictures)
      ),
    menu: {
      rows,
      value: value ?? undefined,
      note,
      onPick: (repository) => choose(() => props.onChoose(repository)),
      foot: [
        ...(onClear === undefined
          ? []
          : [
              {
                id: NONE_ROW,
                label: NO_REPOSITORY,
                icon: <NoRepositoryGlyph />,
                onPress: () => choose(onClear),
              },
            ]),
        ...(configurable && chooser.manages
          ? [
              {
                id: SETTINGS_ROW,
                label: SETTINGS_LABEL,
                icon: <GLYPH.SETTINGS />,
                onPress: configure,
              },
            ]
          : []),
      ],
      lastLine:
        configurable && !chooser.manages ? { words: `Ask ${whom} to ${SETTINGS_ASK}` } : undefined,
    },
  };
}

export function useRepositoryMenu(props: RepositoryMenuProps): RepositoryMenu {
  const { open, onClose, value } = props;
  const place = useMenuPlace({ open, onClose });

  const listing = useRepositoryListing(props, place.drawn.mounted, (pick) => {
    place.close();
    pick();
  });

  return {
    ...place,
    label: listing.label,
    hint: listing.hint,
    glyph: listing.glyph,
    card:
      value === null || place.open ? undefined : (
        <RepositoryCard repository={value} pictures={props.chooser.pictures} />
      ),
    menu: repositoryMenu(place, { ...listing.menu, align: props.align ?? POPOVER_ALIGN.END }),
  };
}

export function RepositoryMenuPanel(
  props: RepositoryMenuProps & {
    onBack: () => void;
    onClose: () => void;
  },
): React.JSX.Element {
  const { onBack, onClose } = props;
  const id = useId();

  const listing = useRepositoryListing(props, true, (pick) => {
    onClose();
    pick();
  });

  return (
    <SearchableMenu
      {...repositoryMenuProps(listing.menu, id)}
      layer={SEARCHABLE_MENU_LAYER.EMBEDDED}
      onClose={onBack}
      onLeave={() => undefined}
    />
  );
}

interface ChipStanding {
  place: ChipPlace;
  width?: ChipWidth | undefined;
  describedBy?: string | undefined;
  invalid?: true | undefined;
  held?: string | undefined;
}

export function RepositoryChip(props: RepositoryMenuProps & ChipStanding): React.JSX.Element {
  const menu = useRepositoryMenu(props);

  return (
    <MenuChip
      {...props}
      menu={props.held === undefined ? menu : { ...menu, card: undefined }}
      named={props.value !== null}
    />
  );
}

function MenuChip(
  props: ChipStanding & {
    menu: RepositoryMenu;
    named: boolean;
  },
): React.JSX.Element {
  const { held, menu } = props;
  const hint = menu.open ? undefined : menu.hint;
  const label = held === undefined ? hint : menu.card === undefined ? held : `${held} ${hint}`;

  return (
    <div className="repository-chip relative min-w-0" data-place={props.place} ref={menu.room}>
      <Tooltip label={label} card={menu.card}>
        <Chip
          look={PLACE_LOOK[props.place]}
          width={props.width}
          chevron={props.place === CHIP_PLACE.FIELD}
          aria-describedby={props.describedBy}
          aria-invalid={props.invalid}
          aria-disabled={held === undefined ? undefined : true}
          aria-haspopup="dialog"
          aria-expanded={menu.open}
          aria-controls={menu.open ? menu.menuId : undefined}
          onClick={(event) => {
            if (held === undefined) menu.press(event.currentTarget);
          }}
        >
          {menu.glyph}
          <ChipName>
            {props.named ? <ReplayPrivate>{menu.label}</ReplayPrivate> : menu.label}
          </ChipName>
        </Chip>
      </Tooltip>
      {menu.menu}
    </div>
  );
}
