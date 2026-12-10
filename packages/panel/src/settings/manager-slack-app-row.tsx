import type { SlackManagerAppCreateAnswerView } from "@repo/features/agent-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  type SlackManagerAppFailure,
  type SlackManagerAppListAnswer,
  type SlackManagerAppRow,
} from "@repo/features/slack-manager-app-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, Inline, SettingsRow, TextField } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { askAct } from "../act.js";
import { refusedShown } from "../failure-report.js";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { replayMaskedError } from "./marks.js";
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
  LABEL: "Slack app",
  INSTALLED: "Installed",
  CREATE: "Create",
  CREATING: "Creating",
  INSTALL: "Install",
  REINSTALL: "Reinstall",
  OPENING: "Opening Slack",
  CREATE_FAILED: "The app could not be created. Try again.",
  INSTALL_FAILED: "Slack could not be opened to install the app. Try again.",
  READ_FAILED: "This Manager's Slack app couldn't be read.",
  HANDLE: "Slack handle",
  HANDLE_HINT: "The name it goes by in Slack. Pick it before you create the app.",
  CONNECT_FIRST: "Connect Slack to this workspace first, then create this Manager's Slack app.",
  ASK_TO_CONNECT:
    "Slack isn't connected to this workspace yet. Ask an owner or admin to connect it, then create this Manager's Slack app.",
} as const;

const TOKEN_FAILURES = [
  SLACK_MANAGER_APP_FAILURE.TOKEN_MISSING,
  SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED,
] as const;

type TokenFailure = (typeof TOKEN_FAILURES)[number];

const SLACK_USERNAME_MAX_CHARS = 21;

const NAME_SEPARATORS = /[\s._-]+/gu;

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

function nameKey(name: string, maxChars: number): string {
  return name.trim().toLowerCase().slice(0, maxChars).replace(NAME_SEPARATORS, "-");
}

function clashingChannel(answer: ListAnswer | undefined, handle: string): string | undefined {
  if (answer === undefined || "failure" in answer) return undefined;
  const key = nameKey(handle, SLACK_USERNAME_MAX_CHARS);

  if (key === "") return undefined;

  return answer.channelNames?.find((name) => nameKey(name, name.length) === key);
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

function tokenFailureOf(
  answer: { readonly failure?: string } | undefined,
): TokenFailure | undefined {
  return TOKEN_FAILURES.find((each) => each === answer?.failure);
}

function createFailureWords(
  answer: SlackManagerAppCreateAnswerView | undefined,
): string | undefined {
  if (answer === undefined || !("app" in answer)) return WORDS.CREATE_FAILED;

  if (answer.app !== null) return undefined;

  return refusalWords(answer) ?? WORDS.CREATE_FAILED;
}

function ConnectSlackRow({ workspaceId }: { workspaceId: string }): React.JSX.Element {
  const workspace = useAppStateSlice(selectWorkspaces)?.find(({ id }) => id === workspaceId);
  const manages = workspace !== undefined && managesWorkspace(workspace);
  const installing = useSlackConnect(workspaceId);

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.LABEL}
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
  const asked = { workspaceId, agentId };
  const slack = useQuery(workspaceIntegrationsQuery(workspaceId)).data?.slack;
  const tokenRead = useQuery(slackConfigTokenQuery(workspaceId, useSignedInAccountId()));

  const read = useQuery({
    queryKey: key,
    queryFn: (): Promise<ListAnswer> => askAct(ACT_KIND.SLACK_MANAGER_APP_LIST, { workspaceId }),
    refetchOnWindowFocus: "always",
  });

  const settle = (tokens: TokenFailure | undefined, shown: string | undefined) => {
    setTokenRefusal(tokens);
    setProblem(tokens === undefined ? shown : undefined);
  };

  const creating = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_CREATE, workspaceId, agentId],
    mutationFn: (handle: string) =>
      askAct(ACT_KIND.SLACK_MANAGER_APP_CREATE, { ...asked, handle }).catch(() => undefined),
    onSuccess: (answer) => {
      settle(tokenFailureOf(answer), createFailureWords(answer));
      void client.invalidateQueries({ queryKey: key });
    },
  });

  const installing = useMutation({
    mutationKey: [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, workspaceId, agentId],
    mutationFn: () => askAct(ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL, asked),
    onSuccess: (opened) => settle(tokenFailureOf(opened), refusalWords(opened)),
    onError: () => setProblem(WORDS.INSTALL_FAILED),
  });

  const readFailed = read.isError || (read.data !== undefined && "failure" in read.data);
  const standing = standingOf(read.data, agentId);

  if (slack?.configured === false) return null;

  if (!readFailed && standing === undefined) return null;

  const unmade = standing?.state === SLACK_MANAGER_APP_ROW_STATE.NONE;

  if (unmade && slack === undefined) return null;

  if (unmade && slack?.team === undefined) return <ConnectSlackRow workspaceId={workspaceId} />;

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

  const begin = (act: { mutate: () => void }) => () => {
    setProblem(undefined);
    act.mutate();
  };

  const shown = readFailed ? WORDS.READ_FAILED : problem;
  const installed = standing?.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED;
  const prefilled = standing?.defaultHandle ?? standing?.title ?? "";
  const handle = typed ?? prefilled.slice(0, SLACK_MANAGER_HANDLE_MAX_CHARS);
  const clash = unmade ? clashingChannel(read.data, handle) : undefined;

  const handleWords = clash === undefined ? WORDS.HANDLE_HINT : clashWords(clash);
  const standingWords = installed ? WORDS.INSTALLED : undefined;
  const description = unmade ? <ReplayMask>{handleWords}</ReplayMask> : standingWords;

  return (
    <SettingsRow
      leading={SLACK_MARK}
      label={WORDS.LABEL}
      description={description}
      error={replayMaskedError(
        refusedShown(shown, FAILURE_SURFACE.WORKSPACE_SLACK_MANAGER_APP, { agentId }),
      )}
    >
      {() => {
        if (unmade) {
          return (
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
                busy={creating.isPending}
                busyLabel={WORDS.CREATING}
                disabled={handle.trim() === ""}
                onClick={begin({ mutate: () => creating.mutate(handle) })}
              >
                {WORDS.CREATE}
              </Button>
            </Inline>
          );
        }

        if (standing === undefined) return null;

        return (
          <Button
            variant={BUTTON_VARIANT.OUTLINE}
            busy={installing.isPending}
            busyLabel={WORDS.OPENING}
            onClick={begin(installing)}
          >
            {installed ? WORDS.REINSTALL : WORDS.INSTALL}
          </Button>
        );
      }}
    </SettingsRow>
  );
}
