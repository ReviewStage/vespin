import {
  SERVER_HANDED,
  SERVER_ROW,
  type ServerHanded,
  type ServerRow,
  serverMentionNote,
} from "@repo/features/agent-servers-model";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { HoverCard, HoverCardHead, HoverCardNote, ProviderMark } from "@repo/ui";
import { createContext, type ReactNode, useContext } from "react";
import { useIntegrationStatuses } from "../integration-statuses.js";
import { useServerRows } from "./agent-servers.js";

export interface MentionedServersPlace {
  readonly disabled: readonly string[];
  readonly steering?: ReadonlySet<string> | undefined;
  readonly handed?: ServerHanded | undefined;
}

const MentionedServersContext = createContext<MentionedServersPlace | undefined>(undefined);

export function MentionedServers({
  value,
  children,
}: {
  value: MentionedServersPlace;
  children: ReactNode;
}): React.JSX.Element {
  return <MentionedServersContext value={value}>{children}</MentionedServersContext>;
}

export function SentToAgent({
  id,
  arrived,
  children,
}: {
  id: string;
  arrived: boolean;
  children: ReactNode;
}): ReactNode {
  const place = useContext(MentionedServersContext);

  if (place === undefined) return children;
  const steered = arrived || place.steering?.has(id) === true;
  const handed = steered ? SERVER_HANDED.STEERS : SERVER_HANDED.OPENS;

  return <MentionedServers value={{ ...place, handed }}>{children}</MentionedServers>;
}

function unreadRow(provider: IntegrationProvider, connection: string): ServerRow {
  return {
    provider,
    connection,
    accounts: 0,
    name: INTEGRATION_NAME[provider],
    kind: SERVER_ROW.QUIET,
    on: true,
  };
}

const SERVER_SWITCHED = {
  ON: "On",
  OFF: "Off",
} as const;

function serverSub(row: ServerRow): React.JSX.Element | undefined {
  const parts = [row.problem, row.note].filter((part) => part !== undefined);

  if (parts.length === 0) return undefined;

  return <span>{parts.join(" · ")}</span>;
}

export function ServerCard({
  provider,
  connection = provider,
  account,
}: {
  provider: IntegrationProvider;
  connection?: string | undefined;
  account?: string | undefined;
}): React.JSX.Element {
  const place = useContext(MentionedServersContext);
  const statuses = useIntegrationStatuses();
  const rows = useServerRows(statuses, place?.disabled ?? [], connection);
  const held = rows.find((each) => each.connection === connection);
  const providerName = INTEGRATION_NAME[provider];
  const own = account === undefined || held?.name === `${providerName} · ${account}`;
  const row = own ? (held ?? unreadRow(provider, connection)) : unreadRow(provider, connection);

  const note =
    account === undefined
      ? serverMentionNote(row, place === undefined ? undefined : { handed: place.handed })
      : undefined;

  const standing = serverSub(row);

  return (
    <HoverCard data-server-card="">
      <HoverCardHead
        glyph={<ProviderMark provider={row.provider} />}
        name={account ?? row.name}
        sub={
          account === undefined ? (
            standing
          ) : (
            <span>
              {providerName}
              {standing === undefined ? null : " · "}
              {standing}
            </span>
          )
        }
        corner={
          place !== undefined && row.kind === SERVER_ROW.SWITCH
            ? row.on
              ? SERVER_SWITCHED.ON
              : SERVER_SWITCHED.OFF
            : undefined
        }
      />
      {note === undefined ? null : <HoverCardNote>{note}</HoverCardNote>}
      {row.said === undefined ? null : <HoverCardNote>{row.said}</HoverCardNote>}
    </HoverCard>
  );
}
