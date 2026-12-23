import type { ServerRow } from "@repo/features/agent-servers-model";
import { CONNECTION_HEALTH, type ConnectionHealth } from "@repo/features/integration-health";
import {
  disconnectQuestion,
  grantLabel,
  INTEGRATION_REFUSED,
  INTEGRATION_ROW_WORDS,
} from "@repo/features/integration-settings-words";
import {
  SIGN_IN,
  SIGN_IN_ACTION,
  type SignIn,
  signInLine,
} from "@repo/features/integration-sign-in";
import { INTEGRATION_STATUS_WORDS } from "@repo/features/integration-status-words";
import type { IntegrationStatusView } from "@repo/features/integration-view";
import {
  INTEGRATION_ACCOUNTS_MAX,
  INTEGRATION_LABEL_MAX,
  INTEGRATION_NAME,
  INTEGRATION_PURPOSE,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
  integrationAccountLabel,
} from "@repo/features/integration-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { andList, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  AccountWords,
  BUTTON_VARIANT,
  Button,
  CONFIRM_LOSS,
  ConfirmDialog,
  GAP,
  type InlineEditEnd,
  ProviderMark,
  RenamableName,
  RetryButton,
  SETTINGS_ROW_CONTROLS,
  SETTINGS_ROW_STATE,
  SettingsLinkRow,
  SettingsRow,
  SettingsRowMark,
  type SettingsRowState,
  SettingsRowStateLine,
  SPINNER_SIZE,
  SpinnerRing,
  Stack,
  useConfirmDialog,
} from "@repo/ui";
import { GLYPH, PlusIcon, RefreshCwIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useInlineRename } from "@repo/ui/use-inline-rename";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { ActResult, ActVariables } from "./act.js";
import { sendAct } from "./act.js";
import { actMutation } from "./act-mutations.js";
import { sameAnswer, useConfirmAct } from "./confirm-act.js";
import { useCurrentWorkspaceId } from "./current-workspace.js";
import { confirmFailure, refusedShown } from "./failure-report.js";
import { type GitHubConnectControl, useGitHubConnection } from "./github-connect.js";
import {
  GRANT_OUTCOME,
  type GrantOutcome,
  grantedBySignIn,
  useIntegrationGrant,
} from "./integration-grant.js";
import type { IntegrationStatuses } from "./integration-statuses.js";
import { type RenameTerms, renameWrite } from "./rename-write.js";
import { Highlighted } from "./search-field.js";
import { MenuRow } from "./settings/menu-row.js";

const ROW_LINE = {
  CONNECTED: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.CONNECTED],
  CHECKING: INTEGRATION_ROW_WORDS.CHECKING,
  TOOLS_NOT_READ: readFailedWords("the tools"),
  NOT_OPENED: INTEGRATION_ROW_WORDS.NOT_OPENED,
  GITHUB_SIGN_IN: INTEGRATION_ROW_WORDS.GITHUB_SIGN_IN,
} as const;

const ROW_ACT = {
  RECONNECT: INTEGRATION_ROW_WORDS.RECONNECT,
  ADD_ACCOUNT: INTEGRATION_ROW_WORDS.ADD_ACCOUNT,
  RENAME: INTEGRATION_ROW_WORDS.RENAME,
} as const;

const ROW_GRANT = {
  IDLE: "idle",
  CONNECTING: "connecting",
  CANCELING: "canceling",
} as const;

type RowGrant = (typeof ROW_GRANT)[keyof typeof ROW_GRANT];

const ACCEPTED: ActionResult = { status: ACTION_RESULT_STATUS.ACCEPTED };

const LINE_STATE = {
  CONNECTED: "connected",
  ATTENTION: "attention",
  WAITING: "waiting",
  PLAIN: "plain",
} as const;

type LineState = (typeof LINE_STATE)[keyof typeof LINE_STATE];

const ROW_STATE: Record<LineState, SettingsRowState> = {
  [LINE_STATE.CONNECTED]: SETTINGS_ROW_STATE.CONNECTED,
  [LINE_STATE.ATTENTION]: SETTINGS_ROW_STATE.ATTENTION,
  [LINE_STATE.WAITING]: SETTINGS_ROW_STATE.PLAIN,
  [LINE_STATE.PLAIN]: SETTINGS_ROW_STATE.PLAIN,
};

interface RowLine {
  readonly text: string;
  readonly state: LineState;
  readonly said?: string;
}

function saidOf(said: string | undefined): Pick<RowLine, "said"> {
  return said === undefined ? {} : { said };
}

function connectedLine(health: ConnectionHealth): RowLine {
  switch (health.kind) {
    case CONNECTION_HEALTH.WORKING:
      return { text: ROW_LINE.CONNECTED, state: LINE_STATE.CONNECTED };
    case CONNECTION_HEALTH.BROKEN:
      return { text: health.problem, state: LINE_STATE.ATTENTION, ...saidOf(health.said) };
    case CONNECTION_HEALTH.CHECKING:
      return { text: ROW_LINE.CHECKING, state: LINE_STATE.PLAIN };
    case CONNECTION_HEALTH.FAILED:
      return { text: ROW_LINE.TOOLS_NOT_READ, state: LINE_STATE.ATTENTION };
  }
}

function signInRowLine(provider: IntegrationProvider, signIn: SignIn): RowLine {
  const { text, problem, said } = signInLine(provider, signIn);

  if (signIn.kind === SIGN_IN.WAITING) return { text, state: LINE_STATE.WAITING };

  return { text, state: problem ? LINE_STATE.ATTENTION : LINE_STATE.PLAIN, ...saidOf(said) };
}

function rowLine(
  provider: IntegrationProvider,
  status: IntegrationStatus | undefined,
  health: ConnectionHealth,
  signIn: SignIn | undefined,
): RowLine | undefined {
  if (status === INTEGRATION_STATUS.CONNECTED) return connectedLine(health);

  if (signIn !== undefined) return signInRowLine(provider, signIn);

  switch (status) {
    case INTEGRATION_STATUS.EXPIRED:
      return {
        text: INTEGRATION_STATUS_WORDS[INTEGRATION_STATUS.EXPIRED],
        state: LINE_STATE.ATTENTION,
      };
    case INTEGRATION_STATUS.PENDING:
    case INTEGRATION_STATUS.DISCONNECTED:
    case undefined:
    case INTEGRATION_STATUS.UNAVAILABLE:
      return undefined;
  }
}

function RowLineText({ line }: { line: RowLine }): React.JSX.Element {
  const state = (
    <SettingsRowStateLine state={ROW_STATE[line.state]} block={line.said !== undefined}>
      {line.state === LINE_STATE.WAITING ? <SpinnerRing size={SPINNER_SIZE.SMALL} /> : null}
      {line.text}
    </SettingsRowStateLine>
  );

  if (line.said === undefined) return state;

  return (
    <>
      {state}
      <SettingsRowStateLine block>
        <ReplayMask>{line.said}</ReplayMask>
      </SettingsRowStateLine>
    </>
  );
}

const NO_TOKENS: readonly string[] = [];

function disconnectAccount(
  disconnectIntegration: (
    variables: ActVariables<typeof ACT_KIND.INTEGRATIONS_DISCONNECT>,
  ) => Promise<ActResult<typeof ACT_KIND.INTEGRATIONS_DISCONNECT>>,
  github: GitHubConnectControl,
  row: ServerRow,
  workspaceId: string | undefined,
): Promise<ActionResult> {
  const { provider, connection, name } = row;

  const refused: ActionResult = {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: INTEGRATION_REFUSED.DISCONNECT(name),
  };

  if (grantedBySignIn(provider)) return github.disconnect().then(() => ACCEPTED);

  return disconnectIntegration({
    provider,
    ...(connection === provider ? undefined : { connection }),
    ...(workspaceId === undefined ? undefined : { workspaceId }),
  }).then(
    (answer: IntegrationStatusView) => ("failure" in answer ? refused : ACCEPTED),
    () => refused,
  );
}

type RenameKind = typeof ACT_KIND.INTEGRATIONS_RENAME;

function integrationRename(
  provider: ServerRow["provider"],
  workspaceId: string | undefined,
): RenameTerms<ActResult<RenameKind>, ActVariables<RenameKind>> {
  return {
    ask: (connection, label) => ({
      provider,
      connection,
      label,
      ...(workspaceId === undefined ? undefined : { workspaceId }),
    }),
    asked: ({ connection, label }) => ({ subjectId: connection, name: label }),
    refused: (answer) => "failure" in answer,
  };
}

export interface RowGrantControl {
  readonly stage: RowGrant;
  readonly busy: boolean;
  readonly rejection: string | undefined;
  readonly connect: () => void;
  readonly add: () => void;
  readonly cancel: () => void;
}

export function useRowGrant(
  statuses: IntegrationStatuses,
  { provider, connection, name }: Pick<ServerRow, "provider" | "connection" | "name">,
): RowGrantControl {
  const { cancelSignIn } = statuses;
  const grant = useIntegrationGrant(statuses);
  const [stage, setStage] = useState<RowGrant>(ROW_GRANT.IDLE);
  const [rejection, setRejection] = useState<string | undefined>(undefined);

  const began = (outcome: GrantOutcome) => {
    setStage((now) => (now === ROW_GRANT.CANCELING ? now : ROW_GRANT.IDLE));

    if (outcome === GRANT_OUTCOME.NOT_OPENED) setRejection(ROW_LINE.NOT_OPENED);

    if (outcome === GRANT_OUTCOME.REFUSED) {
      setRejection(INTEGRATION_REFUSED.CONNECT(name));
    }
  };

  const connect = () => {
    setStage(ROW_GRANT.CONNECTING);
    setRejection(undefined);
    void grant.begin(connection).then(began);
  };

  const add = () => {
    setStage(ROW_GRANT.CONNECTING);
    setRejection(undefined);
    void grant.add(provider).then(began);
  };

  const cancel = () => {
    setStage(ROW_GRANT.CANCELING);
    setRejection(undefined);
    void cancelSignIn(connection).then((canceled) => {
      setStage(ROW_GRANT.IDLE);

      if (!canceled) setRejection(INTEGRATION_REFUSED.CANCEL(name));
    });
  };

  return { stage, busy: stage !== ROW_GRANT.IDLE, rejection, connect, add, cancel };
}

interface RowStanding {
  readonly row: ServerRow;
  readonly status: IntegrationStatus | undefined;
  readonly health: ConnectionHealth;
  readonly signIn: SignIn | undefined;
}

function rowControl(
  { row, status, health, signIn }: RowStanding,
  grant: RowGrantControl,
  onRetryTools: () => void,
  describedBy?: string,
): ReactNode {
  const { name } = row;
  const connected = status === INTEGRATION_STATUS.CONNECTED;
  const broken = connected && health.kind === CONNECTION_HEALTH.BROKEN && health.reconnect;
  const waiting = !connected && signIn?.kind === SIGN_IN.WAITING;

  if (waiting) {
    return (
      <>
        <Button
          variant={BUTTON_VARIANT.QUIET}
          busy={grant.stage === ROW_GRANT.CONNECTING}
          busyLabel="Reopening the sign-in"
          disabled={grant.stage === ROW_GRANT.CANCELING}
          onClick={grant.connect}
        >
          {SIGN_IN_ACTION.REOPEN}
        </Button>
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          busy={grant.stage === ROW_GRANT.CANCELING}
          busyLabel="Canceling the sign-in"
          disabled={grant.stage === ROW_GRANT.CONNECTING}
          onClick={grant.cancel}
        >
          {SIGN_IN_ACTION.CANCEL}
        </Button>
      </>
    );
  }

  if (connected && health.kind === CONNECTION_HEALTH.FAILED) {
    return <RetryButton onRetry={onRetryTools} />;
  }

  const granting = !(
    status === undefined ||
    status === INTEGRATION_STATUS.UNAVAILABLE ||
    (connected && !broken)
  );

  if (!granting) return null;

  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      label={`${grantLabel(status, signIn)} ${name}`}
      aria-describedby={describedBy}
      busy={grant.busy}
      busyLabel={`Connecting ${name}`}
      onClick={grant.connect}
    >
      {grantLabel(status, signIn)}
    </Button>
  );
}

function useDisconnect(row: ServerRow, held: boolean, workspaceId: string | undefined) {
  const github = useGitHubConnection();

  const disconnecting = useMutation({
    mutationKey: [ACT_KIND.INTEGRATIONS_DISCONNECT],
    mutationFn: () =>
      disconnectAccount(
        (variables) => sendAct(ACT_KIND.INTEGRATIONS_DISCONNECT, variables),
        github,
        row,
        workspaceId,
      ),
  });

  const disconnectAct = useConfirmAct(disconnecting, {
    send: () => disconnecting.mutateAsync(),
    answered: sameAnswer,
  });

  return useConfirmDialog(
    { subject: held, surfaceOpen: true },
    disconnectAct,
    confirmFailure(FAILURE_SURFACE.INTEGRATION_DISCONNECT),
  );
}

function heldStatus(status: IntegrationStatus | undefined): boolean {
  return status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED;
}

function RowMark({ provider }: { provider: IntegrationProvider }): React.JSX.Element {
  return (
    <SettingsRowMark>
      <ProviderMark provider={provider} />
    </SettingsRowMark>
  );
}

export const INTEGRATION_ROW_NAMED = {
  PROVIDER: "provider",
  ACCOUNT: "account",
} as const;

export type IntegrationRowNamed =
  (typeof INTEGRATION_ROW_NAMED)[keyof typeof INTEGRATION_ROW_NAMED];

export function IntegrationRow({
  row,
  named,
  health,
  statuses,
  tokens = NO_TOKENS,
  leaves = named === INTEGRATION_ROW_NAMED.PROVIDER,
  refusal,
  anchor = named === INTEGRATION_ROW_NAMED.PROVIDER ? row.connection : undefined,
  onRetryTools,
}: {
  row: ServerRow;
  named: IntegrationRowNamed;
  health: ConnectionHealth;
  statuses: IntegrationStatuses;
  tokens?: readonly string[];
  leaves?: boolean;
  refusal?: string | undefined;
  anchor?: string | undefined;
  onRetryTools: () => void;
}): React.JSX.Element {
  const { provider, connection, name, account, accountName } = row;
  const byProvider = named === INTEGRATION_ROW_NAMED.PROVIDER;
  const status = statuses.statusOf(connection);
  const signIn = statuses.signInOf(connection);
  const renaming = useMutation(actMutation(ACT_KIND.INTEGRATIONS_RENAME));

  const rename = useInlineRename(
    account === undefined ? undefined : connection,
    renameWrite(renaming, integrationRename(provider, statuses.workspaceId)),
  );

  const grant = useRowGrant(statuses, row);
  const bySignIn = grantedBySignIn(provider);
  const several = row.accounts > 1 && account !== undefined;
  const connected = status === INTEGRATION_STATUS.CONNECTED;
  const broken = connected && health.kind === CONNECTION_HEALTH.BROKEN && health.reconnect;
  const held = heldStatus(status);
  const disconnect = useDisconnect(row, held && leaves, statuses.workspaceId);

  const line =
    !byProvider && connected && health.kind === CONNECTION_HEALTH.WORKING
      ? undefined
      : rowLine(provider, status, health, signIn);

  const naming = several
    ? [{ label: ROW_ACT.RENAME, icon: <GLYPH.RENAME />, onSelect: rename.begin }]
    : [];

  const adding =
    byProvider && !bySignIn && statuses.canAdd(provider) && row.accounts < INTEGRATION_ACCOUNTS_MAX
      ? [
          {
            label: ROW_ACT.ADD_ACCOUNT,
            icon: <PlusIcon />,
            disabled: grant.busy,
            onSelect: grant.add,
          },
        ]
      : [];

  const reconnect =
    connected && !broken
      ? [
          {
            label: ROW_ACT.RECONNECT,
            icon: <RefreshCwIcon />,
            disabled: grant.busy,
            onSelect: grant.connect,
          },
        ]
      : [];

  const leave =
    leaves && held
      ? [
          {
            label: INTEGRATION_ROW_WORDS.DISCONNECT,
            icon: <GLYPH.DISCONNECT />,
            danger: true,
            onSelect: disconnect.ask,
          },
        ]
      : [];

  const actions = held
    ? [[...naming, ...adding], reconnect, leave].filter((group) => group.length > 0)
    : [];

  const renamed = ({ value: label }: InlineEditEnd) => {
    rename.end(label === account?.label ? undefined : label);
  };

  const words = accountName ?? INTEGRATION_NAME[provider];

  const renamable = (children: ReactNode, value: string) => (
    <RenamableName
      value={value}
      label={`${name} account name`}
      editing={rename.editing}
      onBegin={several && (byProvider || held) ? rename.begin : undefined}
      maxLength={INTEGRATION_LABEL_MAX}
      onEnd={renamed}
    >
      {children}
    </RenamableName>
  );

  const title = byProvider
    ? {
        label: <Highlighted text={INTEGRATION_NAME[provider]} tokens={tokens} />,
        adornment:
          accountName === undefined
            ? undefined
            : renamable(
                <AccountWords words={accountName}>
                  <ReplayMask>
                    <Highlighted text={accountName} tokens={tokens} />
                  </ReplayMask>
                </AccountWords>,
                account === undefined
                  ? accountName
                  : (rename.asked ?? integrationAccountLabel(account)),
              ),
      }
    : {
        label: renamable(
          <ReplayMask>{words}</ReplayMask>,
          account === undefined || accountName === undefined
            ? words
            : (rename.asked ?? integrationAccountLabel(account)),
        ),
      };

  const description =
    line !== undefined ? (
      <RowLineText line={line} />
    ) : byProvider && !connected ? (
      INTEGRATION_PURPOSE[provider]
    ) : undefined;

  return (
    <Stack gap={GAP.NONE}>
      <MenuRow
        thing={name}
        actions={actions}
        {...(anchor === undefined ? undefined : { anchor })}
        {...(bySignIn ? { heading: ROW_LINE.GITHUB_SIGN_IN } : undefined)}
        row={{
          controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
          leading: <RowMark provider={provider} />,
          ...title,
          description,
          error: refusedShown(
            [
              rename.refused ? INTEGRATION_REFUSED.RENAME(name) : undefined,
              grant.rejection,
              refusal,
            ]
              .filter((words) => words !== undefined)
              .join(" "),
            FAILURE_SURFACE.INTEGRATION_RENAME,
          ),
          control: rowControl({ row, status, health, signIn }, grant, onRetryTools),
        }}
      />
      {leaves ? (
        <ConfirmDialog
          open
          confirm={disconnect}
          question={{
            ...disconnectQuestion(name, provider, { bySignIn, several }),
            loss: CONFIRM_LOSS.AFFECTS_OTHERS,
            replayUnmasked: true,
            titleReplayMasked: true,
          }}
        />
      ) : null}
    </Stack>
  );
}

function standingOf(
  row: ServerRow,
  statuses: IntegrationStatuses,
  healthOf: (server: string) => ConnectionHealth,
): RowStanding {
  return {
    row,
    status: statuses.statusOf(row.connection),
    health: healthOf(row.connection),
    signIn: statuses.signInOf(row.connection),
  };
}

function neededLine({ row, status, health, signIn }: RowStanding): RowLine | undefined {
  if (!heldStatus(status)) return undefined;
  const line = rowLine(row.provider, status, health, signIn);

  return line?.state === LINE_STATE.ATTENTION || line?.state === LINE_STATE.WAITING
    ? line
    : undefined;
}

export function IntegrationLinkRow({
  provider,
  rows,
  statuses,
  healthOf,
  tokens = NO_TOKENS,
  onRetryTools,
  onOpen,
}: {
  provider: IntegrationProvider;
  rows: readonly ServerRow[];
  statuses: IntegrationStatuses;
  healthOf: (server: string) => ConnectionHealth;
  tokens?: readonly string[];
  onRetryTools: (server: string) => void;
  onOpen: () => void;
}): React.JSX.Element {
  const standings = rows.map((row) => standingOf(row, statuses, healthOf));
  const held = standings.filter((standing) => heldStatus(standing.status));
  const needing = held.find((standing) => neededLine(standing) !== undefined);
  const subject = needing ?? held[0] ?? standings[0];

  const grant = useRowGrant(
    statuses,
    subject?.row ?? { provider, connection: provider, name: INTEGRATION_NAME[provider] },
  );

  const names = held.flatMap((standing) =>
    standing.row.accountName === undefined ? [] : [standing.row.accountName],
  );

  const needed = needing === undefined ? undefined : neededLine(needing);
  const owner = held.length > 1 ? needing?.row.accountName : undefined;

  return (
    <SettingsLinkRow
      leading={<RowMark provider={provider} />}
      label={<Highlighted text={INTEGRATION_NAME[provider]} tokens={tokens} />}
      adornment={
        names.length === 0 ? undefined : (
          <AccountWords words={andList(names)}>
            <ReplayMask>
              <Highlighted text={andList(names)} tokens={tokens} />
            </ReplayMask>
          </AccountWords>
        )
      }
      description={
        needed === undefined ? (
          INTEGRATION_PURPOSE[provider]
        ) : (
          <RowLineText
            line={owner === undefined ? needed : { ...needed, text: `${owner}: ${needed.text}` }}
          />
        )
      }
      error={refusedShown(grant.rejection, FAILURE_SURFACE.INTEGRATION_RECONNECT)}
      onOpen={onOpen}
      control={
        needing === undefined
          ? undefined
          : (ids) =>
              rowControl(
                needing,
                grant,
                () => onRetryTools(needing.row.connection),
                ids["aria-describedby"],
              )
      }
    />
  );
}

export function IntegrationDisconnectRow({ row }: { row: ServerRow }): React.JSX.Element {
  const { provider, name, account } = row;
  const disconnect = useDisconnect(row, true, useCurrentWorkspaceId());
  const several = row.accounts > 1 && account !== undefined;

  const question = disconnectQuestion(name, provider, {
    bySignIn: grantedBySignIn(provider),
    several,
  });

  return (
    <>
      <SettingsRow
        label={
          <ReplayMask>{`${INTEGRATION_ROW_WORDS.DISCONNECT} ${several ? name : INTEGRATION_NAME[provider]}`}</ReplayMask>
        }
        description={question.body}
      >
        {(ids) => (
          <Button
            variant={BUTTON_VARIANT.DANGER_OUTLINE}
            label={`${INTEGRATION_ROW_WORDS.DISCONNECT} ${name}`}
            aria-describedby={ids["aria-describedby"]}
            busy={disconnect.busy}
            busyLabel={question.running}
            onClick={disconnect.ask}
          >
            {INTEGRATION_ROW_WORDS.DISCONNECT}
          </Button>
        )}
      </SettingsRow>
      <ConfirmDialog
        open
        confirm={disconnect}
        question={{
          ...question,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
          titleReplayMasked: true,
        }}
      />
    </>
  );
}
