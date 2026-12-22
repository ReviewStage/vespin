import {
  namedServers,
  SERVER_ACTION,
  SERVER_ROW,
  SERVER_SECTION,
  SERVERS_LABEL,
  type ServerRow,
  searchServers,
  serverGroups,
  serverRows,
  serversOnWords,
  switchedServers,
} from "@repo/features/agent-servers-model";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { connectionHealth } from "@repo/features/integration-health";
import { SIGN_IN_ACTION } from "@repo/features/integration-sign-in";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  INTEGRATION_STATUS,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import {
  AccountWords,
  AnchoredPopover,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  type ButtonVariant,
  CHIP_LOOK,
  CHIP_WIDTH,
  Chip,
  GearIcon,
  LIST_DENSITY,
  LIST_ROW_CURRENT,
  List,
  ListRow,
  type ListRowHint,
  McpIcon,
  type MenuPanel,
  MenuSection,
  OneLine,
  type OneLineHint,
  POPOVER_ALIGN,
  POPOVER_PANEL_LOOK,
  PopoverPanel,
  PROVIDER_MARK_SIZE,
  ProviderMark,
  SCROLL_SIZE,
  ScrollArea,
  SEARCH_FIELD_LOOK,
  SearchField,
  SPINNER_MEANS,
  Spinner,
  Switch,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Tooltip,
  VisuallyHidden,
  wholeWordsHint,
} from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";
import {
  cloneElement,
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useIntegrationGrant } from "../integration-grant.js";
import type { IntegrationStatuses } from "../integration-statuses.js";
import { useIntegrationTools } from "../integration-tools.js";
import { revealWithin } from "../scroll-within.js";
import { CUSTOM_MCP_WORDS } from "../settings/custom-mcp-form.js";
import {
  type CustomServerSwitch,
  customServersFound,
  customServersOnWords,
  useCustomServers,
} from "./custom-servers.js";

export interface AgentServersControl {
  readonly workspaceId: string | undefined;
  readonly disabled: readonly string[];
  readonly onSwitch: (next: readonly string[]) => void;
  readonly onOpenSettings: () => void;
}

const GITHUB = INTEGRATION_PROVIDER.GITHUB;

const SERVERS_SCROLL_CLASS = "flex max-h-servers-list flex-col";

const SERVERS_SETTINGS = "Manage in Settings";

const SERVERS_NONE = "No MCP servers available";

const SEARCH = {
  PLACEHOLDER: "Search MCP servers",
  NONE: "No MCP servers match",
} as const;

const WORKING_ACT = {
  CONNECT: "connect",
  CANCEL: "cancel",
} as const;

type WorkingAct = (typeof WORKING_ACT)[keyof typeof WORKING_ACT];

function keepFieldFocus(event: React.MouseEvent): void {
  event.preventDefault();
}

function ServerSwitch({
  row,
  servers,
}: {
  row: ServerRow;
  servers: AgentServersControl;
}): React.JSX.Element {
  return (
    <Switch
      checked={row.on}
      label={`${row.name} for this agent`}
      onMouseDown={keepFieldFocus}
      onChange={(on, event) => {
        event.stopPropagation();
        servers.onSwitch(switchedServers(servers.disabled, row.connection, on));
      }}
    />
  );
}

function ServerName({ name }: { name: string }): React.JSX.Element {
  return <OneLine className="agent-servers-name flex-initial">{name}</OneLine>;
}

function problemHint(problem: string, said: string | undefined): OneLineHint {
  if (said === undefined) return wholeWordsHint(problem);

  return (line) => <Tooltip label={`${problem} ${said}`}>{line}</Tooltip>;
}

function ServerRowWords({ row }: { row: ServerRow }): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-auto items-center gap-icon-gap">
      <ServerName name={INTEGRATION_NAME[row.provider]} />
      {row.accountName !== undefined ? (
        <AccountWords words={row.accountName}>
          <ReplayMask>{row.accountName}</ReplayMask>
        </AccountWords>
      ) : null}
      {row.kind === SERVER_ROW.SIGNING_IN ? (
        <Tooltip label={row.note}>
          <span className="agent-servers-waiting flex">
            <Spinner label={row.note ?? ""} means={SPINNER_MEANS.PROGRESS} />
          </span>
        </Tooltip>
      ) : null}
      {row.problem !== undefined ? (
        <OneLine
          hint={problemHint(row.problem, row.said)}
          className="agent-servers-problem flex-auto text-caption-inline text-attention"
        >
          <ReplayMask>{row.problem}</ReplayMask>
        </OneLine>
      ) : null}
      {row.note !== undefined && row.kind !== SERVER_ROW.SIGNING_IN ? (
        <OneLine
          hint={wholeWordsHint(row.note)}
          className="agent-servers-problem flex-auto text-caption-inline text-muted-foreground"
        >
          <ReplayMask>{row.note}</ReplayMask>
        </OneLine>
      ) : null}
    </span>
  );
}

export function useServerRows(
  statuses: IntegrationStatuses,
  disabled: readonly string[],
  only?: string,
): readonly ServerRow[] {
  const reads = useIntegrationTools(
    namedServers({
      statusOf: statuses.statusOf,
      accountsOf: statuses.accountsOf,
      standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
    })
      .map((server) => server.connection)
      .filter((connection) => only === undefined || connection === only),
  );

  return serverRows({
    statusOf: statuses.statusOf,
    healthOf: (server) =>
      connectionHealth(integrationConnectionOf(server)?.provider ?? GITHUB, reads[server]),
    signInOf: statuses.signInOf,
    accountsOf: statuses.accountsOf,
    readFailed: statuses.readFailed,
    disabled,
  });
}

function SearchRow({
  field,
  value,
  placeholder,
  onChange,
  onKeyDown,
}: {
  field: React.RefObject<HTMLInputElement | null>;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys are the field's; the box only hears them.
    <div onKeyDown={onKeyDown}>
      <SearchField
        ref={field}
        look={SEARCH_FIELD_LOOK.MENU}
        label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}

function ServersNote({ words }: { words: string }): React.JSX.Element {
  return (
    <div className="flex min-h-10 items-center justify-center px-list-inset py-tight-gap text-center">
      <Text as={TEXT_ELEMENT.P} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {words}
      </Text>
    </div>
  );
}

const RowHighlight = createContext<(() => void) | undefined>(undefined);

const PointerHighlight: ListRowHint = ({ children }) => {
  const highlight = useContext(RowHighlight);

  return cloneElement(children, {
    onPointerEnter: (event) => {
      children.props.onPointerEnter?.(event);
      highlight?.();
    },
  });
};

function ServersPopover({
  open: standing,
  id,
  servers,
  statuses,
  onClose,
  onBack = onClose,
  takesFocus = true,
  onLeave,
  onExited,
}: {
  open: boolean;
  id: string;
  servers: AgentServersControl;
  statuses: IntegrationStatuses;
  onClose: () => void;
  onBack?: (() => void) | undefined;
  takesFocus?: boolean | undefined;
  onLeave: (left: EventTarget | null) => void;
  onExited: () => void;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rowsId = useId();
  const rows = useServerRows(statuses, servers.disabled);
  const own = useCustomServers(servers.workspaceId, servers.disabled);
  const ownServers = own.switches;

  const [working, setWorking] = useState<{ server: string; act: WorkingAct } | undefined>(
    undefined,
  );

  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const grant = useIntegrationGrant(statuses);

  const groups = serverGroups(searchServers(rows, query));

  const picks = groups
    .flatMap((group) => group.rows)
    .filter((row) => row.kind !== SERVER_ROW.QUIET);

  const custom = customServersFound(ownServers, query);

  const before = groups
    .filter((group) => group.heading !== SERVER_SECTION.NOT_CONNECTED)
    .flatMap((group) => group.rows)
    .filter((row) => row.kind !== SERVER_ROW.QUIET).length;

  const placeOf = (pick: number) => (pick < before ? pick : pick + custom.length);
  const total = picks.length + custom.length;
  const at = Math.min(highlight, Math.max(total - 1, 0));
  const ownAt = at - before;
  const pickAt = at < before ? at : at - custom.length;

  const switchCustom = (server: CustomServerSwitch) =>
    servers.onSwitch(switchedServers(servers.disabled, server.name, !server.on));

  useLayoutEffect(() => {
    const row = document.getElementById(`${rowsId}-${at}`);

    if (list.current !== null && row !== null) revealWithin(list.current, row);
  }, [at, rowsId]);

  const connect = (server: string) => {
    setWorking({ server, act: WORKING_ACT.CONNECT });
    void grant.begin(server).then(() => setWorking(undefined));
  };

  const cancel = (server: string) => {
    setWorking({ server, act: WORKING_ACT.CANCEL });
    void statuses.cancelSignIn(server).then(() => setWorking(undefined));
  };

  const press = (row: ServerRow): (() => void) | undefined => {
    switch (row.kind) {
      case SERVER_ROW.SWITCH:
        return () => servers.onSwitch(switchedServers(servers.disabled, row.connection, !row.on));
      case SERVER_ROW.CONNECT:
      case SERVER_ROW.RECONNECT:
      case SERVER_ROW.SIGNING_IN:
      case SERVER_ROW.TRY_AGAIN:
        return () => connect(row.connection);
      case SERVER_ROW.RETRY:
        return () => void statuses.read();
      case SERVER_ROW.QUIET:
        return undefined;
    }
  };

  const onKey = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlight(Math.min(Math.max(at + step, 0), Math.max(total - 1, 0)));
    } else if (event.key === "Enter") {
      const own = ownAt >= 0 ? custom[ownAt] : undefined;
      const row = own === undefined ? picks[pickAt] : undefined;

      if (row === undefined && own === undefined) return;
      event.preventDefault();

      if (row !== undefined) press(row)?.();
      else if (own !== undefined) switchCustom(own);
    }
  };

  const workingOn = (server: string, mine: WorkingAct, busyLabel: string) => {
    if (working?.server !== server) return {};

    return working.act === mine ? { busy: true, busyLabel } : { disabled: true };
  };

  const rowButton = (
    label: string,
    onPress: () => void,
    waiting: ReturnType<typeof workingOn> = {},
    variant: ButtonVariant = BUTTON_VARIANT.OUTLINE,
  ) => (
    <Button
      variant={variant}
      size={BUTTON_SIZE.COMPACT}
      keepFocus
      {...waiting}
      onClick={(event) => {
        event.stopPropagation();
        onPress();
      }}
    >
      {label}
    </Button>
  );

  const end = (row: ServerRow): React.JSX.Element | null => {
    switch (row.kind) {
      case SERVER_ROW.SWITCH:
        return <ServerSwitch row={row} servers={servers} />;
      case SERVER_ROW.CONNECT:
      case SERVER_ROW.RECONNECT:
        return rowButton(
          row.kind === SERVER_ROW.CONNECT ? SERVER_ACTION.CONNECT : SERVER_ACTION.RECONNECT,
          () => connect(row.connection),
          workingOn(row.connection, WORKING_ACT.CONNECT, "Connecting"),
        );
      case SERVER_ROW.SIGNING_IN:
        return (
          <>
            {rowButton(
              SIGN_IN_ACTION.REOPEN,
              () => connect(row.connection),
              workingOn(row.connection, WORKING_ACT.CONNECT, "Reopening the sign-in"),
              BUTTON_VARIANT.QUIET,
            )}
            {rowButton(
              SIGN_IN_ACTION.CANCEL,
              () => cancel(row.connection),
              workingOn(row.connection, WORKING_ACT.CANCEL, "Canceling the sign-in"),
            )}
          </>
        );
      case SERVER_ROW.TRY_AGAIN:
        return rowButton(
          SIGN_IN_ACTION.TRY_AGAIN,
          () => connect(row.connection),
          workingOn(row.connection, WORKING_ACT.CONNECT, "Connecting"),
        );
      case SERVER_ROW.RETRY:
        return rowButton(SERVER_ACTION.RETRY, () => void statuses.read());
      case SERVER_ROW.QUIET:
        return null;
    }
  };

  const serverRow = (row: ServerRow) => {
    const pick = picks.indexOf(row);
    const index = pick < 0 ? pick : placeOf(pick);

    return (
      <RowHighlight
        key={row.connection}
        value={index < 0 || index === at ? undefined : () => setHighlight(index)}
      >
        <ListRow
          id={index < 0 ? undefined : `${rowsId}-${index}`}
          leading={<ProviderMark provider={row.provider} size={PROVIDER_MARK_SIZE.ICON} />}
          title={<ServerRowWords row={row} />}
          actions={end(row)}
          current={index >= 0 && index === at ? LIST_ROW_CURRENT.ITEM : undefined}
          keepFocus
          tabbable={false}
          onPress={press(row)}
          hint={{ Hint: PointerHighlight, label: row.name }}
        />
      </RowHighlight>
    );
  };

  const customRow = (server: CustomServerSwitch, place: number) => {
    const index = before + place;

    return (
      <RowHighlight key={server.name} value={index === at ? undefined : () => setHighlight(index)}>
        <ListRow
          id={`${rowsId}-${index}`}
          leading={<EntityGlyph kind={ENTITY_KIND.SERVER} />}
          title={
            <span className="flex min-w-0 flex-auto items-center gap-icon-gap">
              <ReplayMask>
                <ServerName name={server.name} />
              </ReplayMask>
            </span>
          }
          actions={
            <Switch
              checked={server.on}
              label={`${server.name} for this agent`}
              onMouseDown={keepFieldFocus}
              onChange={(_on, event) => {
                event.stopPropagation();
                switchCustom(server);
              }}
            />
          }
          current={index === at ? LIST_ROW_CURRENT.ITEM : undefined}
          keepFocus
          tabbable={false}
          onPress={() => switchCustom(server)}
          hint={{ Hint: PointerHighlight, label: server.name }}
        />
      </RowHighlight>
    );
  };

  const groupList = (group: (typeof groups)[number]) =>
    group.heading === undefined ? (
      <List key="unread" label={SERVERS_LABEL} density={LIST_DENSITY.COMPACT}>
        {group.rows.map(serverRow)}
      </List>
    ) : (
      <MenuSection
        key={group.heading}
        heading={group.heading}
        count={group.heading === SERVER_SECTION.CONNECTED ? serversOnWords(group.rows) : undefined}
      >
        <List label={group.heading} density={LIST_DENSITY.COMPACT}>
          {group.rows.map(serverRow)}
        </List>
      </MenuSection>
    );

  return (
    <PopoverPanel
      open={standing}
      id={id}
      look={POPOVER_PANEL_LOOK.MENU}
      title={SERVERS_LABEL}
      takesFocus={takesFocus}
      initialFocus={field}
      onDismiss={onBack}
      onLeave={onLeave}
      onExited={onExited}
    >
      <div className="agent-servers-menu contents">
        <SearchRow
          field={field}
          value={query}
          placeholder={SEARCH.PLACEHOLDER}
          onChange={(value) => {
            setQuery(value);
            setHighlight(0);
          }}
          onKeyDown={onKey}
        />
        <ReplayUnmask>
          <div className={SERVERS_SCROLL_CLASS}>
            <ScrollArea ref={list} size={SCROLL_SIZE.CONTENT}>
              <div className="agent-servers-list p-menu-inset">
                {rows.length === 0 && ownServers.length === 0 ? (
                  <ServersNote words={SERVERS_NONE} />
                ) : null}
                {rows.length + ownServers.length > 0 && total === 0 ? (
                  <ServersNote words={SEARCH.NONE} />
                ) : null}
                {groups
                  .filter((group) => group.heading !== SERVER_SECTION.NOT_CONNECTED)
                  .map(groupList)}
                {own.failed && query === "" ? (
                  <MenuSection heading={CUSTOM_MCP_WORDS.SECTION}>
                    <List label={CUSTOM_MCP_WORDS.SECTION} density={LIST_DENSITY.COMPACT}>
                      <ListRow
                        title={<ServerName name={CUSTOM_MCP_WORDS.READ_FAILED} />}
                        actions={rowButton(SERVER_ACTION.RETRY, own.retry)}
                        keepFocus
                        tabbable={false}
                      />
                    </List>
                  </MenuSection>
                ) : null}
                {custom.length === 0 ? null : (
                  <MenuSection
                    heading={CUSTOM_MCP_WORDS.SECTION}
                    count={customServersOnWords(custom)}
                  >
                    <List label={CUSTOM_MCP_WORDS.SECTION} density={LIST_DENSITY.COMPACT}>
                      {custom.map(customRow)}
                    </List>
                  </MenuSection>
                )}
                {groups
                  .filter((group) => group.heading === SERVER_SECTION.NOT_CONNECTED)
                  .map(groupList)}
              </div>
            </ScrollArea>
          </div>
        </ReplayUnmask>
        <div className="task-compose-menu-foot block flex-none border-t border-border p-menu-inset">
          <Button
            variant={BUTTON_VARIANT.QUIET}
            icon={<GearIcon />}
            keepFocus
            onClick={() => {
              onClose();
              servers.onOpenSettings();
            }}
          >
            <ReplayUnmask>{SERVERS_SETTINGS}</ReplayUnmask>
          </Button>
        </div>
      </div>
    </PopoverPanel>
  );
}

function ServersMenuPanel({
  servers,
  statuses,
  entered,
  onBack,
  onClose,
}: {
  servers: AgentServersControl;
  statuses: IntegrationStatuses;
  entered: boolean;
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const id = useId();

  return (
    <ServersPopover
      open
      id={id}
      servers={servers}
      statuses={statuses}
      onClose={onClose}
      onBack={onBack}
      takesFocus={entered}
      onLeave={() => undefined}
      onExited={() => undefined}
    />
  );
}

export function serversMenuPanel(
  servers: AgentServersControl,
  statuses: IntegrationStatuses,
): MenuPanel {
  return {
    label: SERVERS_LABEL,
    icon: <McpIcon />,
    panel: ({ back, close, entered }) => (
      <ServersMenuPanel
        servers={servers}
        statuses={statuses}
        entered={entered}
        onBack={back}
        onClose={close}
      />
    ),
  };
}

export function AgentServersButton({
  servers,
  statuses,
  face,
}: {
  servers: AgentServersControl;
  statuses: IntegrationStatuses;
  face: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const labelId = useId();
  const faceId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [drawn, setDrawn] = useState(open);

  if (open && !drawn) setDrawn(true);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <div className="agent-servers relative flex min-w-0" ref={root}>
      <VisuallyHidden id={labelId}>{SERVERS_LABEL}</VisuallyHidden>
      <Chip
        ref={trigger}
        look={CHIP_LOOK.FIELD}
        width={CHIP_WIDTH.MIN_FIELD}
        chevron
        id={faceId}
        aria-labelledby={`${labelId} ${faceId}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen(!open)}
      >
        {face}
      </Chip>
      <AnchoredPopover open={open} align={POPOVER_ALIGN.END}>
        {drawn ? (
          <ServersPopover
            open={open}
            id={popoverId}
            servers={servers}
            statuses={statuses}
            onClose={close}
            onLeave={(left) => {
              if (!document.hasFocus()) return;

              if (!(left instanceof Node && root.current?.contains(left))) setOpen(false);
            }}
            onExited={() => setDrawn(false)}
          />
        ) : null}
      </AnchoredPopover>
    </div>
  );
}
