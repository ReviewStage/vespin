import { readFailed } from "@repo/features/read-failed";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { SLACK_APP_PAGE_WORDS } from "@repo/features/slack-app-page-view";
import { slackConfigTokenMissing } from "@repo/features/slack-config-token-view";
import {
  SLACK_MANAGER_APP_WORDS,
  type SlackManagerAppListRead,
  type SlackManagerAppRenamed,
  type SlackTokenFailure,
  slackHandleClashWords,
  slackInstalledHandleWords,
  slackManagerAppRefusalWords,
  slackManagerAppRenameRefusal,
  slackManagerAppStandingOf,
  slackTokenFailureOf,
} from "@repo/features/slack-manager-app-view";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  slackHandleClashingChannel,
} from "@repo/features/slack-manager-app-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { useRead, workspaceIntegrationsQuery } from "@repo/host/react";
import {
  AccountWords,
  BUTTON_VARIANT,
  Button,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  Inline,
  SETTINGS_ROW_CONTROLS,
  SettingsRow,
  TEXT_FIELD_AUTO_COMPLETE,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { ArrowUpRightIcon, PencilIcon, RefreshCwIcon } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { askAct } from "../act.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { usePhoneRoom } from "../stage-room.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import {
  SLACK_MARK,
  slackConfigTokenQuery,
  useSignedInAccountId,
  useSlackConfigTokenForm,
} from "./slack-config-token.js";
import { type Connect, ConnectButton, useSlackConnect } from "./workspace-integrations.js";

const WORDS = {
  ...SLACK_MANAGER_APP_WORDS,
  SLACK: "Slack",
  CONNECT: "Connect",
  INSTALLED: "Installed",
  OPEN_IN_SLACK: SLACK_APP_PAGE_WORDS.OPEN_IN_SLACK,
  RENAME: "Rename…",
  SAVE: "Save",
  SAVING: "Saving…",
  CREATE: SLACK_APP_PAGE_WORDS.ADD_TO_SLACK,
  INSTALL: "Install",
  REINSTALL: SLACK_APP_PAGE_WORDS.REINSTALL,
  OPENING: "Opening Slack",
  INSTALL_FAILED: SLACK_APP_PAGE_WORDS.INSTALL_FAILED,
  HANDLE: SLACK_APP_PAGE_WORDS.HANDLE,
  HANDLE_HINT: "The name it goes by in Slack. Pick it before you create the app.",
} as const;

const INSTALL_POLL_MS = 2_000;

const INSTALL_POLL_LIMIT_MS = 120_000;

function listQueryKey(workspaceId: string) {
  return [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId] as const;
}

export function slackManagerAppsQuery(workspaceId: string) {
  return {
    queryKey: listQueryKey(workspaceId),
    queryFn: (): Promise<SlackManagerAppListRead> =>
      askAct(ACT_KIND.SLACK_MANAGER_APP_LIST, { workspaceId }),
    refetchOnWindowFocus: "always" as const,
  };
}

function clashingChannel(
  answer: SlackManagerAppListRead | undefined,
  handle: string,
): string | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  return slackHandleClashingChannel(handle, answer.channelNames ?? []);
}

function renameAnswered(answer: SlackManagerAppRenamed): ActionResult {
  const reason = slackManagerAppRenameRefusal(answer);

  return reason === undefined ? ANSWER_ACCEPTED : { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

function useRenameDialog({
  workspaceId,
  agentId,
  handle,
  onSettled,
}: {
  workspaceId: string;
  agentId: string;
  handle: string | undefined;
  onSettled: () => void;
}) {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement | null>(null);
  const refusalId = useId();
  const picked = typed.trim();

  const renaming = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_RENAME, workspaceId, agentId],
    mutationFn: (): Promise<SlackManagerAppRenamed> =>
      askAct(ACT_KIND.SLACK_MANAGER_APP_RENAME, { workspaceId, agentId, handle: picked }),
    onSettled,
  });

  const confirmAct = useConfirmAct(renaming, {
    send: () => renaming.mutateAsync(),
    answered: renameAnswered,
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(
    confirmAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP, { agentId }),
    { subject: handle !== undefined },
  );

  const form = useFormDialog(confirm, picked !== "" && picked !== handle);

  const change = (next: string) => {
    setTyped(next);

    if (confirm.rejection !== undefined) confirm.ask();
  };

  const dialog =
    handle === undefined ? null : (
      <Dialog
        open={form.open}
        title={WORDS.RENAME_TITLE}
        busy={form.settling}
        refused={form.refusal !== undefined}
        initialFocus={field}
        onDismiss={form.dismiss}
        actions={
          <DialogActions
            onCancel={form.dismiss}
            act={{
              verb: WORDS.SAVE,
              tone: DIALOG_TONE.PRIMARY,
              running: WORDS.SAVING,
              ...form.act,
            }}
          />
        }
      >
        <TextField
          ref={field}
          label={WORDS.HANDLE}
          describedBy={form.refusal === undefined ? undefined : refusalId}
          invalid={form.refusal !== undefined}
          autoComplete={TEXT_FIELD_AUTO_COMPLETE.OFF}
          autoCorrect={false}
          spellCheck={false}
          maxLength={SLACK_MANAGER_HANDLE_MAX_CHARS}
          value={typed}
          disabled={form.settling}
          onEnter={form.submit}
          onChange={change}
        />
        <ErrorLine id={refusalId} error={form.refusal} />
      </Dialog>
    );

  return {
    ask: () => {
      setTyped(handle ?? "");
      confirm.ask();
    },
    dialog,
  };
}

function ConnectSlackRow({
  manages,
  installing,
}: {
  manages: boolean;
  installing: Connect;
}): React.JSX.Element {
  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.SLACK}
      description={manages ? undefined : SLACK_APP_PAGE_WORDS.ASK_TO_CONNECT}
      error={replayMaskedError(
        refusedShown(installing.refusal, FAILURE_SURFACE.WORKSPACE_SLACK_BOT),
      )}
    >
      {() =>
        manages ? (
          <ConnectButton
            running={installing.running}
            busyLabel={WORDS.OPENING}
            onConnect={installing.connect}
          />
        ) : null
      }
    </SettingsRow>
  );
}

export interface SlackManagerIdentity {
  readonly name: string;
  readonly mark: React.JSX.Element;
}

function OwnAppRow({
  manager,
  onOwnApp,
}: {
  manager: SlackManagerIdentity | undefined;
  onOwnApp: () => void;
}): React.JSX.Element {
  if (manager !== undefined) {
    return (
      <SettingsRow leading={manager.mark} label={<ReplayPrivate>{manager.name}</ReplayPrivate>}>
        {() => (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOwnApp}>
            {WORDS.CREATE}
          </Button>
        )}
      </SettingsRow>
    );
  }

  return (
    <SettingsRow leading={SLACK_MARK} label={WORDS.SLACK}>
      {() => (
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOwnApp}>
          {WORDS.CONNECT}
        </Button>
      )}
    </SettingsRow>
  );
}

function TokenRow({
  workspaceId,
  teamName,
  manager,
  refused,
  onSaved,
}: {
  workspaceId: string;
  manager: SlackManagerIdentity | undefined;
  teamName: string;
  refused: boolean;
  onSaved: () => void;
}): React.JSX.Element {
  const form = useSlackConfigTokenForm(workspaceId, teamName, { refused, onSaved });

  return (
    <SettingsRow
      leading={manager?.mark ?? SLACK_MARK}
      label={manager === undefined ? WORDS.LABEL : <ReplayPrivate>{manager.name}</ReplayPrivate>}
      description={form.description}
      error={form.error}
      below={form.below}
    />
  );
}

export function useManagerSlackSetup(workspaceId: string, agentId: string) {
  const client = useQueryClient();
  const key = listQueryKey(workspaceId);
  const [problem, setProblem] = useState<string>();
  const [tokenRefusal, setTokenRefusal] = useState<SlackTokenFailure>();
  const [ownAppAsked, setOwnAppAsked] = useState<string>();

  const [waitingInstall, setWaitingInstall] = useState<{
    readonly workspaceId: string;
    readonly agentId: string;
    readonly since: number;
  }>();

  const asked = { workspaceId, agentId };
  const slack = heldValue(useRead(workspaceIntegrationsQuery(workspaceId)))?.slack;
  const tokenRead = useQuery(slackConfigTokenQuery(workspaceId, useSignedInAccountId()));

  const waitingSince =
    waitingInstall !== undefined &&
    waitingInstall.workspaceId === workspaceId &&
    waitingInstall.agentId === agentId
      ? waitingInstall.since
      : undefined;

  const read = useQuery({
    ...slackManagerAppsQuery(workspaceId),
    refetchIntervalInBackground: true,
    refetchInterval: (query) => {
      if (waitingSince === undefined || Date.now() - waitingSince >= INSTALL_POLL_LIMIT_MS) {
        return false;
      }

      return slackManagerAppStandingOf(query.state.data, agentId)?.state ===
        SLACK_MANAGER_APP_ROW_STATE.INSTALLED
        ? false
        : INSTALL_POLL_MS;
    },
  });

  const settle = (tokens: SlackTokenFailure | undefined, shown: string | undefined) => {
    setTokenRefusal(tokens);
    setProblem(shown);
  };

  const installing = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, workspaceId, agentId],
    mutationFn: (handle: string | undefined) =>
      askAct(
        ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL,
        handle === undefined ? asked : { ...asked, handle },
      ),
    onSuccess: (opened) => {
      settle(slackTokenFailureOf(opened), slackManagerAppRefusalWords(opened));

      if (opened.failure === undefined) {
        setWaitingInstall({ workspaceId, agentId, since: Date.now() });
      }
    },
    onError: () => setProblem(WORDS.INSTALL_FAILED),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  const standing = slackManagerAppStandingOf(read.data, agentId);
  const installed = standing?.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED;

  useEffect(() => {
    if (installed) return;

    const refetchOnFocus = () => {
      void client.invalidateQueries(
        { queryKey: listQueryKey(workspaceId) },
        { cancelRefetch: false },
      );
    };

    window.addEventListener("focus", refetchOnFocus);

    return () => window.removeEventListener("focus", refetchOnFocus);
  }, [client, installed, workspaceId]);

  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const connectingWorkspace = useSlackConnect(workspaceId);

  const install = (handle: string | undefined) => {
    setProblem(undefined);
    installing.mutate(handle);
  };

  const unmade = standing?.state === SLACK_MANAGER_APP_ROW_STATE.NONE;
  const workspaceMissing = unmade && slack?.team === undefined;
  const tokensMissing = unmade && slackConfigTokenMissing(tokenRead.data);

  const nameRefused =
    problem !== undefined && installing.data?.failure === SLACK_MANAGER_APP_FAILURE.NAME_REFUSED;

  const askOwnApp = () => setOwnAppAsked(agentId);

  const connect = () => {
    askOwnApp();

    if (workspaceMissing) connectingWorkspace.connect();
    else if (!tokensMissing) install(undefined);
  };

  return {
    workspaceId,
    agentId,
    slack,
    standing,
    installed,
    manages,
    connectingWorkspace,
    ownAppAsked: ownAppAsked === agentId,
    unmade,
    workspaceMissing,
    tokensMissing,
    tokenRefusal,
    nameRefused,
    tokensSaved: () => settle(undefined, undefined),
    installing,
    install,
    askOwnApp,
    connect,
    problem,
    clearProblem: () => setProblem(undefined),
    read,
    reread: () => client.invalidateQueries({ queryKey: key }),
  };
}

export type ManagerSlackSetup = ReturnType<typeof useManagerSlackSetup>;

export function ManagerSlackAppRow({
  workspaceId,
  agentId,
}: {
  workspaceId: string;
  agentId: string;
}): React.JSX.Element | null {
  return <ManagerSlackSetupRow setup={useManagerSlackSetup(workspaceId, agentId)} />;
}

export function ManagerSlackSetupRow({
  setup,
  manager,
}: {
  setup: ManagerSlackSetup;
  manager?: SlackManagerIdentity | undefined;
}): React.JSX.Element | null {
  const { workspaceId, agentId, slack, standing, installed, installing, problem, read } = setup;
  const { unmade, tokenRefusal, nameRefused, install, clearProblem } = setup;
  const [typed, setTyped] = useState<string>();
  const openLink = useOpenLink();
  const phone = usePhoneRoom();
  const failed = readFailed(read);

  const rename = useRenameDialog({
    workspaceId,
    agentId,
    handle: standing?.handle,
    onSettled: setup.reread,
  });

  if (slack?.configured === false) return null;

  if (!failed && standing === undefined) return null;

  if (unmade && slack === undefined) return null;

  if (setup.workspaceMissing) {
    return <ConnectSlackRow manages={setup.manages} installing={setup.connectingWorkspace} />;
  }

  if (unmade && !setup.ownAppAsked) {
    return <OwnAppRow manager={manager} onOwnApp={setup.askOwnApp} />;
  }

  const team = slack?.team;

  if (team !== undefined && (setup.tokensMissing || tokenRefusal !== undefined)) {
    return (
      <TokenRow
        workspaceId={workspaceId}
        teamName={team.name}
        manager={manager}
        refused={tokenRefusal === SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED}
        onSaved={setup.tokensSaved}
      />
    );
  }

  const shown = failed ? WORDS.READ_FAILED : problem;
  const prefilled = standing?.defaultHandle ?? standing?.title ?? "";
  const handle = typed ?? prefilled.slice(0, SLACK_MANAGER_HANDLE_MAX_CHARS);
  const clash = unmade ? clashingChannel(read.data, handle) : undefined;

  const change = (next: string) => {
    setTyped(next);
    clearProblem();
  };

  const handleWords = clash === undefined ? WORDS.HANDLE_HINT : slackHandleClashWords(clash);
  const named = standing?.handle;
  const slackUrl = installed ? standing?.slackUrl : undefined;

  const nameWords =
    named === undefined
      ? undefined
      : `${installed ? WORDS.INSTALLED_AS : WORDS.CREATED_AS} ${named}`;

  const standingWords = installed && named === undefined ? WORDS.INSTALLED : nameWords;
  const shownWords = manager === undefined ? standingWords : undefined;

  const handleShown =
    manager === undefined || standing === undefined
      ? undefined
      : slackInstalledHandleWords(standing);

  const description = unmade ? handleWords : shownWords;

  const renameAction =
    named === undefined || (manager !== undefined && !installed)
      ? []
      : [
          {
            label: WORDS.RENAME,
            icon: <PencilIcon />,
            onSelect: () => {
              clearProblem();
              rename.ask();
            },
          },
        ];

  const openAction =
    slackUrl === undefined
      ? []
      : [
          {
            label: WORDS.OPEN_IN_SLACK,
            icon: <ArrowUpRightIcon />,
            onSelect: () => openLink(slackUrl),
          },
        ];

  const reinstallAction = installed
    ? [
        {
          label: WORDS.REINSTALL,
          icon: <RefreshCwIcon />,
          disabled: installing.isPending,
          onSelect: () => install(undefined),
        },
      ]
    : [];

  const actions = [[...openAction, ...renameAction], reinstallAction];

  const control = unmade ? (
    <Inline wrap={phone} growFirst={phone}>
      <ReplayPrivate>
        <TextField
          label={WORDS.HANDLE}
          autoCorrect={false}
          spellCheck={false}
          maxLength={SLACK_MANAGER_HANDLE_MAX_CHARS}
          invalid={clash !== undefined || nameRefused}
          disabled={installing.isPending}
          value={handle}
          onChange={change}
        />
      </ReplayPrivate>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        busy={installing.isPending}
        busyLabel={WORDS.OPENING}
        disabled={handle.trim() === ""}
        onClick={() => install(typed)}
      >
        {WORDS.CREATE}
      </Button>
    </Inline>
  ) : standing !== undefined && !installed ? (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      busy={installing.isPending}
      busyLabel={WORDS.OPENING}
      onClick={() => install(undefined)}
    >
      {manager === undefined ? WORDS.INSTALL : WORDS.CREATE}
    </Button>
  ) : undefined;

  return (
    <>
      <MenuRow
        thing={manager?.name ?? WORDS.LABEL}
        actions={actions}
        row={{
          leading: manager?.mark ?? SLACK_MARK,
          label:
            manager === undefined ? WORDS.LABEL : <ReplayPrivate>{manager.name}</ReplayPrivate>,
          adornment:
            handleShown === undefined ? undefined : (
              <AccountWords words={handleShown}>
                <ReplayPrivate>{handleShown}</ReplayPrivate>
              </AccountWords>
            ),
          description:
            description === undefined ? undefined : <ReplayPrivate>{description}</ReplayPrivate>,
          error: refusedShown(shown, FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP, { agentId }),
          control,
          controls: unmade ? SETTINGS_ROW_CONTROLS.DROP : SETTINGS_ROW_CONTROLS.BESIDE,
        }}
      />
      {rename.dialog}
    </>
  );
}
