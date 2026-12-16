import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  type SlackManagerAppFailure,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRenameAnswer,
  type SlackManagerAppRow,
  slackHandleClashingChannel,
} from "@repo/features/slack-manager-app-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import {
  BUTTON_VARIANT,
  Button,
  DIALOG_TONE,
  Dialog,
  DialogActions,
  ErrorLine,
  Inline,
  SettingsRow,
  TEXT_FIELD_AUTO_COMPLETE,
  TextField,
  useConfirmDialog,
} from "@repo/ui";
import { ArrowUpRightIcon, PencilIcon, RefreshCwIcon } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { askAct } from "../act.js";
import { ANSWER_ACCEPTED, refusedWith, useConfirmAct } from "../confirm-act.js";
import { useFormDialog } from "../desktop/use-form-dialog.js";
import { confirmFailure, refusedShown } from "../failure-report.js";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { useOpenLink } from "../tasks/use-open-link.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
import { MenuRow } from "./menu-row.js";
import {
  SLACK_MARK,
  slackConfigTokenMissing,
  slackConfigTokenQuery,
  useSignedInAccountId,
  useSlackConfigTokenForm,
} from "./slack-config-token.js";
import { ConnectButton, useSlackConnect } from "./workspace-integrations.js";

const FAILURE_WORDS: Record<SlackManagerAppFailure, string> = {
  [SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING]:
    "Add your Slack app configuration tokens, then create the app.",
  [SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED]:
    "Slack refused your configuration tokens. Paste new ones, then try again.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_REFUSED]: "Slack turned down this Manager's app.",
  [SLACK_MANAGER_APP_FAILURE.SLACK_UNANSWERED]: "Slack didn't answer. Try again.",
};

const WORDS = {
  SLACK: "Slack",
  THROUGH_BOT: `Posts in Slack through ${PRODUCT_NAME}, under this Manager's own name and face.`,
  OWN_APP: "Give it its own app",
  LABEL: "Slack app",
  INSTALLED: "Installed",
  INSTALLED_AS: "Installed as",
  CREATED_AS: "Created as",
  OPEN_IN_SLACK: "Open in Slack",
  RENAME: "Rename…",
  RENAME_TITLE: "Rename Slack app",
  SAVE: "Save",
  SAVING: "Saving…",
  RENAME_FAILED: "This Manager's Slack app couldn't be renamed. Try again.",
  CREATE: "Add to Slack",
  INSTALL: "Install",
  REINSTALL: "Reinstall",
  OPENING: "Opening Slack",
  INSTALL_FAILED: "Slack could not be opened to install the app. Try again.",
  READ_FAILED: "This Manager's Slack app couldn't be read.",
  HANDLE: "Slack handle",
  HANDLE_HINT: "The name it goes by in Slack. Pick it before you create the app.",
  CONNECT_FIRST: `Connect Slack to this workspace, and this Manager posts there through ${PRODUCT_NAME}.`,
  ASK_TO_CONNECT: `Slack isn't connected to this workspace yet. Once an owner or admin connects it, this Manager posts there through ${PRODUCT_NAME}.`,
} as const;

const TOKEN_FAILURES = [
  SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING,
  SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
] as const;

const INSTALL_POLL_MS = 2_000;

const INSTALL_POLL_LIMIT_MS = 120_000;

type TokenFailure = (typeof TOKEN_FAILURES)[number];

type ListAnswer = SlackManagerAppListAnswer | { readonly failure: string };

function listQueryKey(workspaceId: string) {
  return [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId] as const;
}

function standingOf(
  answer: ListAnswer | undefined,
  agentId: string,
): SlackManagerAppRow | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  return answer.managers.find((manager) => manager.agentId === agentId);
}

function clashingChannel(answer: ListAnswer | undefined, handle: string): string | undefined {
  if (answer === undefined || "failure" in answer) return undefined;

  return slackHandleClashingChannel(handle, answer.channelNames ?? []);
}

function clashWords(channel: string): string {
  return `#${channel} already has this name, and the app's username would block it. Pick another handle.`;
}

function refusalWords(refused: {
  readonly failure?: SlackManagerAppFailure;
  readonly detail?: string;
}): string | undefined {
  if (refused.failure === undefined) return undefined;
  const words = FAILURE_WORDS[refused.failure];

  return refused.detail === undefined ? words : `${words} Slack said: ${refused.detail}`;
}

type RenameAnswer = SlackManagerAppRenameAnswer | { readonly failure: string };

function renamed(answer: RenameAnswer): answer is SlackManagerAppRenameAnswer {
  return "handle" in answer;
}

function renameRefusalWords(answer: RenameAnswer | undefined): string {
  if (answer === undefined || !renamed(answer)) return WORDS.RENAME_FAILED;

  if (answer.clashingChannel !== undefined) return clashWords(answer.clashingChannel);

  return refusalWords(answer) ?? WORDS.RENAME_FAILED;
}

function renameAnswered(answer: RenameAnswer): ActionResult {
  if (renamed(answer) && answer.handle !== null) return ANSWER_ACCEPTED;

  return { status: ACTION_RESULT_STATUS.REJECTED, reason: renameRefusalWords(answer) };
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
    mutationFn: (): Promise<RenameAnswer> =>
      askAct(ACT_KIND.SLACK_MANAGER_APP_RENAME, { workspaceId, agentId, handle: picked }),
    onSettled,
  });

  const confirmAct = useConfirmAct(renaming, {
    send: () => renaming.mutateAsync(),
    answered: renameAnswered,
    failed: refusedWith,
  });

  const confirm = useConfirmDialog(
    { subject: handle !== undefined, surfaceOpen: true },
    confirmAct,
    confirmFailure(FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP, { agentId }),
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
        replayUnmasked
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

function tokenFailureOf(
  answer: { readonly failure?: string } | undefined,
): TokenFailure | undefined {
  return TOKEN_FAILURES.find((each) => each === answer?.failure);
}

function ConnectSlackRow({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const installing = useSlackConnect(workspaceId);

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.SLACK}
      description={manages ? WORDS.CONNECT_FIRST : WORDS.ASK_TO_CONNECT}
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

function ThroughBotRow({ onOwnApp }: { onOwnApp: () => void }): React.JSX.Element {
  return (
    <SettingsRow leading={SLACK_MARK} label={WORDS.SLACK} description={WORDS.THROUGH_BOT}>
      {() => (
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={onOwnApp}>
          {WORDS.OWN_APP}
        </Button>
      )}
    </SettingsRow>
  );
}

function TokenRow({
  workspaceId,
  refused,
  onSaved,
}: {
  workspaceId: string;
  refused: boolean;
  onSaved: () => void;
}): React.JSX.Element {
  const form = useSlackConfigTokenForm(workspaceId, { refused, onSaved });

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.LABEL}
      description={form.description}
      error={form.error}
      below={form.below}
    />
  );
}

export function ManagerSlackAppRow({
  workspaceId,
  agentId,
}: {
  workspaceId: string;
  agentId: string;
}): React.JSX.Element | null {
  const client = useQueryClient();
  const key = listQueryKey(workspaceId);
  const [problem, setProblem] = useState<string>();
  const [typed, setTyped] = useState<string>();
  const [tokenRefusal, setTokenRefusal] = useState<TokenFailure>();
  const [ownAppAsked, setOwnAppAsked] = useState<string>();

  const [waitingInstall, setWaitingInstall] = useState<{
    readonly workspaceId: string;
    readonly agentId: string;
    readonly since: number;
  }>();

  const asked = { workspaceId, agentId };
  const slack = useQuery(workspaceIntegrationsQuery(workspaceId)).data?.slack;
  const tokenRead = useQuery(slackConfigTokenQuery(workspaceId, useSignedInAccountId()));

  const waitingSince =
    waitingInstall !== undefined &&
    waitingInstall.workspaceId === workspaceId &&
    waitingInstall.agentId === agentId
      ? waitingInstall.since
      : undefined;

  const read = useQuery({
    queryKey: key,
    queryFn: (): Promise<ListAnswer> => askAct(ACT_KIND.SLACK_MANAGER_APP_LIST, { workspaceId }),
    refetchOnWindowFocus: "always",
    refetchIntervalInBackground: true,
    refetchInterval: (query) => {
      if (waitingSince === undefined || Date.now() - waitingSince >= INSTALL_POLL_LIMIT_MS) {
        return false;
      }

      return standingOf(query.state.data, agentId)?.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED
        ? false
        : INSTALL_POLL_MS;
    },
  });

  const settle = (tokens: TokenFailure | undefined, shown: string | undefined) => {
    setTokenRefusal(tokens);
    setProblem(tokens === undefined ? shown : undefined);
  };

  const installing = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, workspaceId, agentId],
    mutationFn: (handle: string | undefined) =>
      askAct(
        ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL,
        handle === undefined ? asked : { ...asked, handle },
      ),
    onSuccess: (opened) => {
      settle(tokenFailureOf(opened), refusalWords(opened));

      if (opened.failure === undefined) {
        setWaitingInstall({ workspaceId, agentId, since: Date.now() });
      }
    },
    onError: () => setProblem(WORDS.INSTALL_FAILED),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  const openLink = useOpenLink();

  const readFailed = read.isError || (read.data !== undefined && "failure" in read.data);
  const standing = standingOf(read.data, agentId);
  const installed = standing?.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED;

  const rename = useRenameDialog({
    workspaceId,
    agentId,
    handle: standing?.handle,
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  useEffect(() => {
    if (installed) return;

    const refetchOnFocus = () => {
      void client.invalidateQueries({ queryKey: listQueryKey(workspaceId) });
    };

    window.addEventListener("focus", refetchOnFocus);

    return () => window.removeEventListener("focus", refetchOnFocus);
  }, [client, installed, workspaceId]);

  if (slack?.configured === false) return null;

  if (!readFailed && standing === undefined) return null;

  const unmade = standing?.state === SLACK_MANAGER_APP_ROW_STATE.NONE;

  if (unmade && slack === undefined) return null;

  if (unmade && slack?.team === undefined) return <ConnectSlackRow workspaceId={workspaceId} />;

  if (unmade && ownAppAsked !== agentId) {
    return <ThroughBotRow onOwnApp={() => setOwnAppAsked(agentId)} />;
  }

  const tokenMissing = unmade && slackConfigTokenMissing(tokenRead.data);

  if (tokenMissing || tokenRefusal !== undefined) {
    return (
      <TokenRow
        workspaceId={workspaceId}
        refused={tokenRefusal === SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED}
        onSaved={() => setTokenRefusal(undefined)}
      />
    );
  }

  const install = (handle: string | undefined) => () => {
    setProblem(undefined);
    installing.mutate(handle);
  };

  const shown = readFailed ? WORDS.READ_FAILED : problem;
  const prefilled = standing?.defaultHandle ?? standing?.title ?? "";
  const handle = typed ?? prefilled.slice(0, SLACK_MANAGER_HANDLE_MAX_CHARS);
  const clash = unmade ? clashingChannel(read.data, handle) : undefined;

  const handleWords = clash === undefined ? WORDS.HANDLE_HINT : clashWords(clash);
  const named = standing?.handle;
  const slackUrl = installed ? standing?.slackUrl : undefined;

  const nameWords =
    named === undefined
      ? undefined
      : `${installed ? WORDS.INSTALLED_AS : WORDS.CREATED_AS} ${named}`;

  const standingWords = installed && named === undefined ? WORDS.INSTALLED : nameWords;
  const description = <ReplayMask>{unmade ? handleWords : standingWords}</ReplayMask>;

  const renameAction =
    named === undefined
      ? []
      : [
          {
            label: WORDS.RENAME,
            icon: <PencilIcon />,
            onSelect: () => {
              setProblem(undefined);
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
          onSelect: install(undefined),
        },
      ]
    : [];

  const actions = [[...openAction, ...renameAction], reinstallAction];

  const control = unmade ? (
    <Inline wrap={false}>
      <ReplayMask>
        <TextField
          label={WORDS.HANDLE}
          autoCorrect={false}
          spellCheck={false}
          maxLength={SLACK_MANAGER_HANDLE_MAX_CHARS}
          invalid={clash !== undefined}
          value={handle}
          onChange={setTyped}
        />
      </ReplayMask>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        busy={installing.isPending}
        busyLabel={WORDS.OPENING}
        disabled={handle.trim() === ""}
        onClick={install(typed)}
      >
        {WORDS.CREATE}
      </Button>
    </Inline>
  ) : standing !== undefined && !installed ? (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      busy={installing.isPending}
      busyLabel={WORDS.OPENING}
      onClick={install(undefined)}
    >
      {WORDS.INSTALL}
    </Button>
  ) : undefined;

  return (
    <>
      <MenuRow
        thing={WORDS.LABEL}
        actions={actions}
        row={{
          leading: SLACK_MARK,
          label: WORDS.LABEL,
          description,
          error: refusedShown(shown, FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP, { agentId }),
          control,
        }}
      />
      {rename.dialog}
    </>
  );
}
