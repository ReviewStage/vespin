import {
  namedServers,
  SERVER_ROW,
  type ServerRow,
  serverRows,
} from "@repo/features/agent-servers-model";
import {
  CONNECTION_HEALTH,
  type ConnectionHealth,
  connectionHealth,
} from "@repo/features/integration-health";
import {
  disconnectQuestion,
  grantLabel,
  INTEGRATION_REFUSED,
  INTEGRATION_ROW_WORDS,
} from "@repo/features/integration-settings-words";
import { SIGN_IN, SIGN_IN_ACTION } from "@repo/features/integration-sign-in";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import { INTEGRATION_CALL_FAILURE } from "@repo/features/integration-view";
import {
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_LABEL_MAX,
  INTEGRATION_NAME,
  INTEGRATION_PURPOSE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  integrationAccountLabel,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { andList } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  askForName,
  type ConnectionLine,
  GLYPH,
  type MemberRowAct,
  TRY_AGAIN_WORDS,
} from "@repo/ui-native";
import { createContext, type ReactNode, use, useCallback, useEffect, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useWrite } from "../use-write.js";
import { type IntegrationStatuses, useIntegrationStatuses } from "./use-integration-statuses.js";
import { type IntegrationToolReads, useIntegrationTools } from "./use-integration-tools.js";

const UNREAD_HEALTH: ConnectionHealth = { kind: CONNECTION_HEALTH.CHECKING };

const NONE_READ: readonly string[] = [];

const NONE_OFF: readonly string[] = [];

function grantWords(label: string): string {
  return label === SIGN_IN_ACTION.TRY_AGAIN ? TRY_AGAIN_WORDS : label;
}

function renameTitle(provider: IntegrationProvider): string {
  return `${INTEGRATION_ROW_WORDS.RENAME} ${INTEGRATION_NAME[provider]} account`;
}

function cutLabel(typed: string): string {
  let kept = "";

  for (const character of typed) {
    if (kept.length + character.length > INTEGRATION_LABEL_MAX) break;
    kept += character;
  }

  return kept.trim();
}

function bySignIn(provider: IntegrationProvider): boolean {
  return INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN;
}

interface ConnectDoors {
  readonly acts: ReturnType<typeof useHostActs>;
  readonly write: ReturnType<typeof useWrite>;
  readonly statuses: Pick<IntegrationStatuses, "signInBegun" | "workspaceId">;
}

export function connectWrite(
  { acts, write, statuses }: ConnectDoors,
  asked: {
    readonly provider: IntegrationProvider;
    readonly connection: string;
    readonly name: string;
    readonly anew: boolean;
  },
  inPlace?: ((words: string) => void) | undefined,
): Promise<boolean> {
  const { provider, connection, name, anew } = asked;

  return write(
    () =>
      acts[ACT_KIND.INTEGRATIONS_CONNECT]({
        provider,
        ...(statuses.workspaceId === undefined ? undefined : { workspaceId: statuses.workspaceId }),
        ...(anew ? { add: true } : connection === provider ? undefined : { connection }),
      }).then((answer) => {
        if (!("failure" in answer)) statuses.signInBegun(answer.connection ?? connection);

        return answer;
      }),
    {
      refused: (answer) =>
        "failure" in answer
          ? answer.failure === INTEGRATION_CALL_FAILURE.NOT_OPENED
            ? INTEGRATION_ROW_WORDS.NOT_OPENED
            : INTEGRATION_REFUSED.CONNECT(name)
          : undefined,
      ...(inPlace === undefined ? undefined : { inPlace }),
    },
  );
}

export function rowLines(row: ServerRow, refusal: string | undefined): readonly ConnectionLine[] {
  const purpose = INTEGRATION_PURPOSE[row.provider];

  const standing: ConnectionLine | undefined =
    row.problem !== undefined
      ? { text: row.problem, problem: true }
      : row.note !== undefined
        ? { text: row.note }
        : row.kind === SERVER_ROW.RECONNECT
          ? { text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.EXPIRED], problem: true }
          : row.kind === SERVER_ROW.CONNECT && purpose !== undefined
            ? { text: purpose }
            : undefined;

  return [
    ...(standing === undefined ? [] : [standing]),
    ...(row.said === undefined ? [] : [{ text: row.said }]),
    ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
  ];
}

function useIntegrationActs(
  statuses: IntegrationStatuses,
  tools: IntegrationToolReads,
  healthOf: (server: string) => ConnectionHealth,
  onAsk: (row: ServerRow) => void,
) {
  const acts = useHostActs();
  const write = useWrite();
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map());

  const said = (server: string, words: string | undefined) =>
    setRefusals((now) => {
      const next = new Map(now);

      if (words === undefined) next.delete(server);
      else next.set(server, words);

      return next;
    });

  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const held = (server: string, act: () => Promise<boolean>) => {
    if (busy.has(server)) return;
    setBusy((now) => new Set(now).add(server));
    void act().finally(() =>
      setBusy((now) => {
        const next = new Set(now);
        next.delete(server);

        return next;
      }),
    );
  };

  const connect = (row: ServerRow, add = false) => {
    const { provider, connection, name } = row;
    const place = integrationConnectionOf(connection)?.place ?? 1;
    const ended = statuses.signIns.get(connection)?.kind !== SIGN_IN.WAITING;
    const anew = add || (place > 1 && !statuses.listed(connection) && ended);
    said(connection, undefined);
    held(connection, () =>
      connectWrite({ acts, write, statuses }, { provider, connection, name, anew }, (words) =>
        said(connection, words),
      ),
    );
  };

  const cancel = (row: ServerRow) => {
    said(row.connection, undefined);
    held(row.connection, () =>
      statuses.cancelSignIn(row.connection).then((canceled) => {
        if (!canceled) said(row.connection, INTEGRATION_REFUSED.CANCEL(row.name));

        return canceled;
      }),
    );
  };

  const disconnect = (row: ServerRow) => {
    const { provider, connection, name } = row;
    said(connection, undefined);
    held(connection, () =>
      write(
        () =>
          acts[ACT_KIND.INTEGRATIONS_DISCONNECT]({
            provider,
            ...(statuses.workspaceId === undefined
              ? undefined
              : { workspaceId: statuses.workspaceId }),
            ...(connection === provider ? undefined : { connection }),
          }),
        {
          refused: (answer) =>
            "failure" in answer ? INTEGRATION_REFUSED.DISCONNECT(name) : undefined,
          inPlace: (words) => said(connection, words),
        },
      ),
    );
  };

  const askRename = (row: ServerRow, account: NonNullable<ServerRow["account"]>) =>
    askForName({
      title: renameTitle(row.provider),
      act: INTEGRATION_ROW_WORDS.RENAME,
      name: integrationAccountLabel(account),
      onName: (typed) => {
        const label = cutLabel(typed);
        said(row.connection, undefined);
        void write(
          () =>
            acts[ACT_KIND.INTEGRATIONS_RENAME]({
              provider: row.provider,
              connection: row.connection,
              label,
              ...(statuses.workspaceId === undefined
                ? undefined
                : { workspaceId: statuses.workspaceId }),
            }),
          {
            refused: (answer) =>
              "failure" in answer ? INTEGRATION_REFUSED.RENAME(row.name) : undefined,
            inPlace: (words) => said(row.connection, words),
          },
        );
      },
    });

  const actOf = (
    row: ServerRow,
  ): { label: string; disabled: boolean; onPress: () => void } | undefined => {
    if (
      row.kind === SERVER_ROW.SWITCH &&
      healthOf(row.connection).kind === CONNECTION_HEALTH.FAILED
    ) {
      return {
        label: TRY_AGAIN_WORDS,
        disabled: false,
        onPress: () => tools.retry(row.connection),
      };
    }

    if (bySignIn(row.provider)) return undefined;
    const disabled = busy.has(row.connection);

    switch (row.kind) {
      case SERVER_ROW.CONNECT:
      case SERVER_ROW.RECONNECT:
      case SERVER_ROW.TRY_AGAIN:
        return {
          label: grantWords(
            grantLabel(statuses.statusOf(row.connection), statuses.signIns.get(row.connection)),
          ),
          disabled,
          onPress: () => connect(row),
        };
      case SERVER_ROW.SIGNING_IN:
        return { label: SIGN_IN_ACTION.CANCEL, disabled, onPress: () => cancel(row) };
      case SERVER_ROW.SWITCH:
      case SERVER_ROW.QUIET:
      case SERVER_ROW.RETRY:
        return undefined;
    }
  };

  const menuOf = (row: ServerRow, whileBusy = false): readonly MemberRowAct[] => {
    if (bySignIn(row.provider) || (!whileBusy && busy.has(row.connection))) return [];

    if (row.kind === SERVER_ROW.SIGNING_IN) {
      return [{ label: SIGN_IN_ACTION.REOPEN, onPress: () => connect(row) }];
    }

    const connected = statuses.statusOf(row.connection) === INTEGRATION_STATUS.CONNECTED;
    const expired = statuses.statusOf(row.connection) === INTEGRATION_STATUS.EXPIRED;

    if (!connected && !expired) return [];

    const { account } = row;

    return [
      ...(row.accounts > 1 && account !== undefined
        ? [{ label: INTEGRATION_ROW_WORDS.RENAME, onPress: () => askRename(row, account) }]
        : []),
      ...(row.kind === SERVER_ROW.SWITCH
        ? [{ label: INTEGRATION_ROW_WORDS.RECONNECT, onPress: () => connect(row) }]
        : []),
      {
        label: INTEGRATION_ROW_WORDS.DISCONNECT,
        symbol: GLYPH.DISCONNECT,
        destructive: true,
        onPress: () => onAsk(row),
      },
    ];
  };

  const addOf = (
    rows: readonly ServerRow[],
  ): { label: string; disabled: boolean; onPress: () => void } | undefined => {
    const first = rows[0];

    if (first === undefined || !opensPage(rows, statuses) || !statuses.canAdd(first.provider)) {
      return undefined;
    }

    return {
      label: INTEGRATION_ROW_WORDS.ADD_ACCOUNT,
      disabled: busy.has(first.connection),
      onPress: () => connect({ ...first, name: INTEGRATION_NAME[first.provider] }, true),
    };
  };

  const retry = () => {
    const { workspaceId } = statuses;

    if (workspaceId === undefined) return;

    void acts[ACT_KIND.INTEGRATIONS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch integrations.", cause),
    );
  };

  return { refusals, busy, actOf, menuOf, addOf, disconnect, retry };
}

function heldRows(rows: readonly ServerRow[], statuses: IntegrationStatuses): readonly ServerRow[] {
  return rows.filter((row) => {
    const status = statuses.statusOf(row.connection);

    return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
  });
}

export function opensPage(rows: readonly ServerRow[], statuses: IntegrationStatuses): boolean {
  return heldRows(rows, statuses).some((row) => !bySignIn(row.provider));
}

export function appLines(
  provider: IntegrationProvider,
  rows: readonly ServerRow[],
  statuses: IntegrationStatuses,
  refusals: ReadonlyMap<string, string>,
): readonly ConnectionLine[] {
  const held = heldRows(rows, statuses);
  const names = held.flatMap((row) => row.accountName ?? []);

  const needing = held.find(
    (row) =>
      row.problem !== undefined ||
      row.kind === SERVER_ROW.RECONNECT ||
      row.kind === SERVER_ROW.SIGNING_IN,
  );

  const owner = held.length > 1 ? needing?.accountName : undefined;
  const purpose = INTEGRATION_PURPOSE[provider];

  const standing =
    needing === undefined
      ? purpose === undefined
        ? []
        : [{ text: purpose }]
      : rowLines(needing, undefined).map((line, at) =>
          at === 0 && owner !== undefined ? { ...line, text: `${owner}: ${line.text}` } : line,
        );

  const refused = rows.flatMap((row) => {
    const text = refusals.get(row.connection);

    return text === undefined ? [] : [{ text, problem: true }];
  });

  return [...(names.length === 0 ? [] : [{ text: andList(names) }]), ...standing, ...refused];
}

export function disconnectAsked(asked: ServerRow | undefined) {
  return asked === undefined
    ? undefined
    : disconnectQuestion(asked.name, asked.provider, {
        bySignIn: bySignIn(asked.provider),
        several: asked.accounts > 1 && asked.account !== undefined,
      });
}

function useIntegrationsPage(active: boolean) {
  const statuses = useIntegrationStatuses(active);
  const [asked, setAsked] = useState<ServerRow | undefined>(undefined);

  const tools = useIntegrationTools(
    active
      ? namedServers({
          statusOf: statuses.statusOf,
          accountsOf: statuses.accountsOf,
          standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
        }).map((server) => server.connection)
      : NONE_READ,
  );

  const healthOf = (server: string): ConnectionHealth => {
    const provider = integrationConnectionOf(server)?.provider;

    return provider === undefined
      ? UNREAD_HEALTH
      : connectionHealth(provider, tools.readOf(server));
  };

  const page = useIntegrationActs(statuses, tools, healthOf, setAsked);

  const rows = serverRows({
    statusOf: statuses.statusOf,
    healthOf,
    signInOf: (server) => statuses.signIns.get(server),
    accountsOf: statuses.accountsOf,
    readFailed: statuses.readFailed,
    disabled: NONE_OFF,
  });

  return { statuses, page, rows, asked, setAsked };
}

type IntegrationsPage = ReturnType<typeof useIntegrationsPage>;

const IntegrationsContext = createContext<
  { readonly view: IntegrationsPage; readonly hold: () => () => void } | undefined
>(undefined);

export function IntegrationsProvider({ children }: { readonly children: ReactNode }) {
  const [holders, setHolders] = useState(0);
  const view = useIntegrationsPage(holders > 0);

  const hold = useCallback(() => {
    setHolders((now) => now + 1);

    return () => setHolders((now) => now - 1);
  }, []);

  return <IntegrationsContext value={{ view, hold }}>{children}</IntegrationsContext>;
}

export function useIntegrations(): IntegrationsPage {
  const held = use(IntegrationsContext);

  if (held === undefined) throw new Error("useIntegrations must stand under IntegrationsProvider.");

  const { hold } = held;
  useEffect(() => hold(), [hold]);

  return held.view;
}
