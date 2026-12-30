import { readFailed } from "@repo/features/read-failed";
import {
  slackManagerGroups,
  SLACK_APP_PAGE_WORDS as WORDS,
} from "@repo/features/slack-app-page-view";
import {
  SLACK_CONFIG_TOKEN_WORDS,
  slackConfigTokenMissing,
  slackConfigTokenSaved,
} from "@repo/features/slack-config-token-view";
import {
  SLACK_HANDLE_TOO_LONG_WORDS,
  type SlackTokenFailure,
  slackHandleClashWords,
  slackInstalledHandleWords,
  slackManagerAppRefusalWords,
  slackTokenFailureOf,
} from "@repo/features/slack-manager-app-view";
import {
  SLACK_MANAGER_APP_FAILURE,
  SLACK_MANAGER_APP_ROW_STATE,
  SLACK_MANAGER_HANDLE_MAX_CHARS,
  type SlackManagerAppRow,
  slackHandleClashingChannel,
} from "@repo/features/slack-manager-app-wire";
import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import { ACT_UNREACHED_WORDS, loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import {
  askForWords,
  ConnectionRow,
  GLYPH,
  ListSection,
  LoadingRow,
  type MemberRowAct,
  ReadFailedSection,
  useAsyncAction,
  WORDS_KIND,
} from "@repo/ui-native";
import { useState } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { useHostActs } from "../host/host-provider.js";
import { openInSafari } from "../open-link.js";
import {
  RENAME_SLACK_APP,
  useRereadSlackManagerApps,
  useSlackManagerAppRename,
  useSlackManagerApps,
} from "../screens/manager-slack-app-section.js";
import { SlackTokenSteps, useSlackConfigTokens } from "../slack-config-token-section.js";
import { refusalOf, useWrite } from "../use-write.js";

const HEADING = {
  ALL: "Managers",
  IN: "Managers in Slack",
  OUT: "Managers not in Slack",
} as const;

const NO_MANAGERS: readonly SlackManagerAppRow[] = [];

const NO_CHANNELS: readonly string[] = [];

function handleRefusal(handle: string, channelNames: readonly string[]): string | undefined {
  if (handle.length > SLACK_MANAGER_HANDLE_MAX_CHARS) return SLACK_HANDLE_TOO_LONG_WORDS;
  const clash = slackHandleClashingChannel(handle, channelNames);

  return clash === undefined ? undefined : slackHandleClashWords(clash);
}

function ManagerRow({
  workspaceId,
  manager,
  channelNames,
  onTokenFailure,
}: {
  readonly workspaceId: string;
  readonly manager: SlackManagerAppRow;
  readonly channelNames: readonly string[];
  readonly onTokenFailure: (failure: SlackTokenFailure) => void;
}) {
  const { agentId, state, handle, slackUrl } = manager;
  const acts = useHostActs();
  const write = useWrite();
  const reread = useRereadSlackManagerApps(workspaceId);
  const rename = useSlackManagerAppRename(workspaceId, agentId, onTokenFailure);
  const installing = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const face = useWorkspaceManagers(workspaceId).find((each) => each.id === agentId)?.face;
  const name = manager.title ?? MANAGER_WORDS;
  const installed = state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED;
  const handleShown = slackInstalledHandleWords(manager);
  const refusal = installing.refusal ?? rename.note;

  const install = (picked: string | undefined) =>
    void installing
      .run(() =>
        refusalOf(
          write,
          () =>
            acts[ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]({
              workspaceId,
              agentId,
              ...(picked === undefined ? undefined : { handle: picked }),
            }),
          (answer) => {
            const tokenFailure = slackTokenFailureOf(answer);

            if (tokenFailure !== undefined) onTokenFailure(tokenFailure);

            return slackManagerAppRefusalWords(answer);
          },
        ),
      )
      .then(reread);

  const add = () => {
    if (state !== SLACK_MANAGER_APP_ROW_STATE.NONE) {
      install(undefined);

      return;
    }

    const initial = (manager.defaultHandle ?? name).slice(0, SLACK_MANAGER_HANDLE_MAX_CHARS);

    askForWords({
      title: WORDS.HANDLE,
      initial,
      kind: WORDS_KIND.NAME,
      acts: [
        {
          label: WORDS.ADD_TO_SLACK,
          onWords: (picked) => {
            const refused = handleRefusal(picked, channelNames);

            if (refused === undefined) install(picked === initial ? undefined : picked);
            else installing.refuse(refused);
          },
        },
      ],
    });
  };

  const menu: readonly MemberRowAct[] = installed
    ? [
        ...(slackUrl === undefined
          ? []
          : [
              {
                label: WORDS.OPEN_IN_SLACK,
                symbol: GLYPH.OPEN_EXTERNALLY,
                onPress: () => openInSafari(slackUrl),
              },
            ]),
        ...(handle === undefined
          ? []
          : [{ label: RENAME_SLACK_APP, symbol: GLYPH.RENAME, onPress: () => rename.ask(handle) }]),
        { label: WORDS.REINSTALL, symbol: GLYPH.RETRY, onPress: () => install(undefined) },
      ]
    : [];

  return (
    <ConnectionRow
      name={name}
      face={face ?? undefined}
      symbol={GLYPH.MANAGER}
      lines={[
        ...(handleShown === undefined ? [] : [{ text: handleShown }]),
        ...(refusal === undefined ? [] : [{ text: refusal, problem: true }]),
      ]}
      act={
        installed
          ? undefined
          : {
              label: WORDS.ADD_TO_SLACK,
              disabled: installing.running,
              testId: `add-to-slack-${agentId}`,
              onPress: add,
            }
      }
      menu={installing.running || rename.running ? [] : menu}
    />
  );
}

export function SlackManagersSections({
  workspaceId,
  teamName,
  failed,
  onRemoveTokens,
}: {
  readonly workspaceId: string;
  readonly teamName: string | undefined;
  readonly failed: SlackTokenFailure | undefined;
  readonly onRemoveTokens: () => void;
}) {
  const apps = useSlackManagerApps(workspaceId);
  const tokens = useSlackConfigTokens(workspaceId, teamName !== undefined);
  const [tokenFailure, setTokenFailure] = useState(failed);

  if (apps.isError) {
    return (
      <ReadFailedSection
        title={HEADING.ALL}
        words={readFailedWords("your managers")}
        onRetry={() => void apps.refetch()}
      />
    );
  }

  if (apps.data === undefined || (teamName !== undefined && tokens.isPending)) {
    return (
      <ListSection title={HEADING.ALL}>
        <LoadingRow words={loadingWords("your managers")} />
      </ListSection>
    );
  }

  const { managers = NO_MANAGERS, channelNames = NO_CHANNELS } = apps.data;
  const saved = slackConfigTokenSaved(tokens.data);
  const missing = slackConfigTokenMissing(tokens.data);
  const unread = readFailed(tokens) && !saved && !missing;

  const { inSlack, notInSlack, asksTokens } = slackManagerGroups(managers, {
    botConnected: teamName !== undefined,
    tokensMissing: missing,
    tokensFailed: tokenFailure !== undefined,
  });

  if (managers.length === 0 && !saved && !unread) return null;

  const rowsOf = (rows: readonly SlackManagerAppRow[]) =>
    rows.map((manager) => (
      <ManagerRow
        key={manager.agentId}
        workspaceId={workspaceId}
        manager={manager}
        channelNames={channelNames}
        onTokenFailure={setTokenFailure}
      />
    ));

  const outShown = teamName === undefined ? notInSlack.length > 0 : notInSlack.length > 0 || saved;

  return (
    <>
      {inSlack.length === 0 ? null : (
        <ListSection title={HEADING.IN}>{rowsOf(inSlack)}</ListSection>
      )}
      {unread ? (
        <ReadFailedSection
          title={SETTINGS_SECTIONS[SECTION.SLACK_TOKEN_STEPS].head}
          words={SLACK_CONFIG_TOKEN_WORDS.READ_FAILED}
          onRetry={() => void tokens.refetch()}
        />
      ) : null}
      {teamName !== undefined && asksTokens ? (
        <SlackTokenSteps
          workspaceId={workspaceId}
          teamName={teamName}
          refused={tokenFailure === SLACK_MANAGER_APP_FAILURE.TOKEN_REFUSED}
          onSaved={() => setTokenFailure(undefined)}
        />
      ) : null}
      {outShown ? (
        <ListSection
          title={HEADING.OUT}
          footer={
            teamName === undefined
              ? WORDS.BOT_FIRST
              : notInSlack.length === 0
                ? WORDS.NO_MANAGERS
                : undefined
          }
          options={
            saved
              ? {
                  label: `More for ${WORDS.TOKENS}`,
                  symbol: GLYPH.MORE,
                  choices: [],
                  actions: [
                    {
                      label: `${SLACK_CONFIG_TOKEN_WORDS.REMOVE} your ${WORDS.TOKENS}`,
                      symbol: GLYPH.DELETE,
                      destructive: true,
                      onPress: onRemoveTokens,
                    },
                  ],
                }
              : undefined
          }
        >
          {teamName === undefined ? null : rowsOf(notInSlack)}
        </ListSection>
      ) : null}
    </>
  );
}
